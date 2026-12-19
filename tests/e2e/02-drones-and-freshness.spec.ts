import {
  assignedDroneTestId,
  telemetryFreshnessTestId,
  TESTIDS,
  unassignDroneTestId,
} from '../../frontend/src/testids';
import {
  apiAssignDrone,
  apiClearFaults,
  apiInjectFault,
  apiJoinIncident,
} from '../helpers/api';
import { expect, test } from '../fixtures/incident.fixture';

test.describe('drones, freshness transitions, and unassignment revocation', () => {
  test('3. assigning a drone displays telemetry and map entity on the incident room', async ({
    page,
    incident,
    evidence,
  }) => {
    evidence.attachToPage(page);
    const res = await apiAssignDrone(incident.incident.id, incident.sessionToken, 'drone-1');
    expect(res.status).toBe(201);

    await page.goto('/incidents');
    await page.evaluate(
      ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
      [incident.incident.id, incident.sessionToken]
    );
    await page.goto(`/incidents/${incident.incident.id}`);

    await expect(page.getByTestId(assignedDroneTestId('drone-1'))).toBeVisible();
    await expect(page.getByTestId(telemetryFreshnessTestId('drone-1', 'battery'))).toHaveText(
      'live',
      { timeout: 10_000 }
    );
  });

  test('4. verifies freshness transitions: live -> delayed -> stale -> disconnected/unavailable', async ({
    page,
    incident,
    evidence,
  }) => {
    test.setTimeout(90_000);
    evidence.attachToPage(page);
    await apiAssignDrone(incident.incident.id, incident.sessionToken, 'drone-1');

    await page.goto('/incidents');
    await page.evaluate(
      ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
      [incident.incident.id, incident.sessionToken]
    );
    await page.goto(`/incidents/${incident.incident.id}`);

    const badge = page.getByTestId(telemetryFreshnessTestId('drone-1', 'altitude_rlt'));
    await expect(badge).toHaveText('live', { timeout: 10_000 });
    evidence.recordEvent('freshness=live');

    await apiInjectFault({ kind: 'socket-delay', value: 2500, seconds: 10 });
    await expect(badge).toHaveText('delayed', { timeout: 6_000 });
    evidence.recordEvent('freshness=delayed');
    await apiClearFaults();

    await apiInjectFault({ kind: 'socket-drop', value: 100, seconds: 35 });
    // Account for in-flight socket-delay jitter (up to 2500ms * 1.5 = 3750ms) before the 4000ms stale threshold.
    await expect(badge).toHaveText('stale', { timeout: 10_000 });
    evidence.recordEvent('freshness=stale');

    await expect(badge).toHaveText(/disconnected|unavailable/, { timeout: 20_000 });
    evidence.recordEvent(`freshness=${await badge.textContent()}`);
    await apiClearFaults();
  });

  test('7. unassigning a drone immediately removes it from all subscribers', async ({
    browser,
    incident,
    evidence,
  }) => {
    const bob = await apiJoinIncident(incident.incident.id, incident.inviteToken, 'Bob');
    await apiAssignDrone(incident.incident.id, incident.sessionToken, 'drone-1');

    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const cmdPage = await ctx1.newPage();
    const respPage = await ctx2.newPage();
    evidence.attachToPage(cmdPage);
    evidence.attachToPage(respPage);

    await cmdPage.goto('/incidents');
    await cmdPage.evaluate(
      ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
      [incident.incident.id, incident.sessionToken]
    );
    await cmdPage.goto(`/incidents/${incident.incident.id}`);

    await respPage.goto('/incidents');
    await respPage.evaluate(
      ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
      [incident.incident.id, bob.sessionToken]
    );
    await respPage.goto(`/incidents/${incident.incident.id}`);

    await expect(respPage.getByTestId(assignedDroneTestId('drone-1'))).toBeVisible();
    await cmdPage.getByTestId(unassignDroneTestId('drone-1')).click();

    await expect(cmdPage.getByTestId(assignedDroneTestId('drone-1'))).toHaveCount(0);
    await expect(respPage.getByTestId(assignedDroneTestId('drone-1'))).toHaveCount(0);
    await expect(respPage.getByTestId(TESTIDS.incidentTimeline)).toBeVisible();

    await ctx1.close();
    await ctx2.close();
  });
});
