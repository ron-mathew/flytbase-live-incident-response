import { TESTIDS } from '../../frontend/src/testids';
import { apiAssignDrone, apiClearFaults, apiInjectFault } from '../helpers/api';
import { expect, test } from '../fixtures/incident.fixture';

test.describe('real MediaMTX video-freeze freshness', () => {
  test('11. frozen MediaMTX stream never remains live', async ({
    page,
    incident,
    evidence,
  }) => {
    test.setTimeout(60_000);
    evidence.attachToPage(page);

    await apiAssignDrone(incident.incident.id, incident.sessionToken, 'drone-1');

    await page.goto('/incidents');
    await page.evaluate(
      ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
      [incident.incident.id, incident.sessionToken]
    );
    await page.goto(`/incidents/${incident.incident.id}`);

    const videoBadge = page.getByTestId(TESTIDS.incidentVideoState);
    await expect(videoBadge).toHaveText('live', { timeout: 15_000 });
    evidence.recordEvent('videoFreshness=live');

    await apiInjectFault({ kind: 'video-freeze', deviceId: 'drone-1', seconds: 15 });
    evidence.recordEvent('fault=video-freeze');

    // A connected but frozen stream must transition away from 'live' (to delayed/stale/disconnected/unavailable).
    await expect(videoBadge).not.toHaveText('live', { timeout: 12_000 });
    const afterFreeze = (await videoBadge.textContent())?.trim() ?? '';
    expect(['delayed', 'stale', 'disconnected', 'unavailable']).toContain(afterFreeze);
    evidence.recordEvent(`videoFreshness=${afterFreeze}`);

    await apiClearFaults();
  });
});
