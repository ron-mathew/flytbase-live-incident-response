import { TESTIDS } from '../../frontend/src/testids';
import {
  apiClearFaults,
  apiGetHistory,
  apiInjectFault,
  apiJoinIncident,
} from '../helpers/api';
import { expect, test } from '../fixtures/incident.fixture';

test.describe('access control and network recovery', () => {
  test('9. rejects unauthorized and previously departed participants', async ({
    page,
    incident,
    evidence,
  }) => {
    evidence.attachToPage(page);

    // Invalid token cannot read history
    const unauthRes = await apiGetHistory(incident.incident.id, 'bogus-token');
    expect(unauthRes.status).toBe(401);

    // Bob joins, leaves, and can no longer access history
    const bob = await apiJoinIncident(incident.incident.id, incident.inviteToken, 'Bob');
    await page.goto('/incidents');
    await page.evaluate(
      ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
      [incident.incident.id, bob.sessionToken]
    );
    await page.goto(`/incidents/${incident.incident.id}`);
    await page.getByTestId(TESTIDS.incidentLeaveBtn).click();

    await expect(page).toHaveURL(/\/incidents$/);
    const afterLeave = await apiGetHistory(incident.incident.id, bob.sessionToken);
    expect(afterLeave.status).toBe(403);
  });

  test('10. recovers after temporary socket-refuse fault and rejoins room', async ({
    page,
    incident,
    evidence,
  }) => {
    evidence.attachToPage(page);
    await page.goto('/incidents');
    await page.evaluate(
      ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
      [incident.incident.id, incident.sessionToken]
    );
    await page.goto(`/incidents/${incident.incident.id}`);
    await expect(page.getByTestId(TESTIDS.incidentSocketStatus)).toHaveText('connected');

    await apiInjectFault({ kind: 'socket-refuse', seconds: 4 });
    await apiInjectFault({ kind: 'socket-kick' });
    await expect(page.getByTestId(TESTIDS.incidentSocketStatus)).toHaveText(
      /reconnecting|disconnected/,
      { timeout: 5_000 }
    );
    evidence.recordEvent('socket fault injected');

    await apiClearFaults();
    await expect(page.getByTestId(TESTIDS.incidentSocketStatus)).toHaveText('connected', {
      timeout: 12_000,
    });
    evidence.recordEvent('socket reconnected');
  });
});
