import { TESTIDS } from '../../frontend/src/testids';
import { apiJoinIncident } from '../helpers/api';
import { expect, test } from '../fixtures/incident.fixture';

test.describe('group messaging, direct messaging, and observations', () => {
  test('5. delivers group messages to all, isolates DMs, and shares geo observations', async ({
    browser,
    incident,
    evidence,
  }) => {
    const bob = await apiJoinIncident(incident.incident.id, incident.inviteToken, 'Bob');
    const charlie = await apiJoinIncident(incident.incident.id, incident.inviteToken, 'Charlie');

    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const ctx3 = await browser.newContext();
    const alicePage = await ctx1.newPage();
    const bobPage = await ctx2.newPage();
    const charliePage = await ctx3.newPage();
    evidence.attachToPage(alicePage);
    evidence.attachToPage(bobPage);
    evidence.attachToPage(charliePage);

    for (const [p, tok] of [
      [alicePage, incident.sessionToken],
      [bobPage, bob.sessionToken],
      [charliePage, charlie.sessionToken],
    ] as const) {
      await p.goto('/incidents');
      await p.evaluate(
        ([id, t]) => localStorage.setItem(`session-token-${id}`, t),
        [incident.incident.id, tok]
      );
      await p.goto(`/incidents/${incident.incident.id}`);
    }

    // Group message
    await alicePage.getByTestId(TESTIDS.messageInput).fill('Team alpha ready');
    await alicePage.getByTestId(TESTIDS.messageSendBtn).click();
    await expect(bobPage.getByTestId(TESTIDS.messagePanel)).toContainText('Team alpha ready');
    await expect(charliePage.getByTestId(TESTIDS.messagePanel)).toContainText('Team alpha ready');

    // Direct message to Bob only
    await alicePage.getByTestId(TESTIDS.messageRecipient).selectOption(bob.participant.id);
    await alicePage.getByTestId(TESTIDS.messageInput).fill('Secret for Bob');
    await alicePage.getByTestId(TESTIDS.messageSendBtn).click();
    await expect(bobPage.getByTestId(TESTIDS.messagePanel)).toContainText('Secret for Bob');
    await expect(charliePage.getByTestId(TESTIDS.messagePanel)).not.toContainText('Secret for Bob');

    // Geo-linked observation
    await bobPage.getByTestId(TESTIDS.observationInput).fill('Heat signature detected');
    await bobPage.getByTestId(TESTIDS.observationLat).fill('37.7749');
    await bobPage.getByTestId(TESTIDS.observationLng).fill('-122.4194');
    await bobPage.getByTestId(TESTIDS.observationSubmitBtn).click();
    await expect(charliePage.getByTestId(TESTIDS.observationPanel)).toContainText(
      'Heat signature detected'
    );
    await expect(charliePage.getByTestId(TESTIDS.observationPanel)).toContainText('37.77490');

    await ctx1.close();
    await ctx2.close();
    await ctx3.close();
  });
});
