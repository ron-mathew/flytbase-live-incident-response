import { TESTIDS } from '../../frontend/src/testids';
import { apiJoinIncident } from '../helpers/api';
import { expect, test } from '../fixtures/incident.fixture';

test.describe('incident lifecycle, presence, late-joiner snapshot, and closure', () => {
  test('1. creates an incident via UI and joins using its invitation link', async ({
    browser,
    evidence,
  }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();
    evidence.attachToPage(page1);
    evidence.attachToPage(page2);

    await page1.goto('/incidents');
    await page1.getByTestId(TESTIDS.incidentCreateName).fill('Wildfire E2E');
    await page1.getByTestId(TESTIDS.incidentCreateDisplayName).fill('Alice');
    await page1.getByTestId(TESTIDS.incidentCreateSubmit).click();

    await expect(page1.getByTestId(TESTIDS.incidentHeader)).toBeVisible();
    await expect(page1.getByTestId(TESTIDS.incidentStatus)).toHaveText('active');
    const inviteUrl = await page1.getByTestId(TESTIDS.incidentInviteLink).getAttribute('title');
    expect(inviteUrl).toBeTruthy();
    evidence.recordEvent(`created incident with inviteUrl=${inviteUrl}`);

    await page2.goto(inviteUrl!);
    await page2.getByTestId(TESTIDS.incidentJoinName).fill('Bob');
    await page2.getByTestId(TESTIDS.incidentJoinRole).selectOption('responder');
    await page2.getByTestId(TESTIDS.incidentJoinSubmit).click();

    await expect(page2.getByTestId(TESTIDS.incidentHeader)).toBeVisible();
    await expect(page2.getByTestId(TESTIDS.participantList)).toContainText('Alice');
    await expect(page2.getByTestId(TESTIDS.participantList)).toContainText('Bob');

    await ctx1.close();
    await ctx2.close();
  });

  test('2. multiple participants see shared online presence', async ({
    browser,
    incident,
    evidence,
  }) => {
    const bob = await apiJoinIncident(incident.incident.id, incident.inviteToken, 'Bob');
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();
    evidence.attachToPage(page1);
    evidence.attachToPage(page2);

    await page1.goto('/incidents');
    await page1.evaluate(
      ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
      [incident.incident.id, incident.sessionToken]
    );
    await page1.goto(`/incidents/${incident.incident.id}`);

    await page2.goto('/incidents');
    await page2.evaluate(
      ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
      [incident.incident.id, bob.sessionToken]
    );
    await page2.goto(`/incidents/${incident.incident.id}`);

    await expect(page1.getByTestId(TESTIDS.participantList)).toContainText('Bob');
    await expect(page2.getByTestId(TESTIDS.participantList)).toContainText('Commander');
    await expect(page1.getByTestId(TESTIDS.incidentSocketStatus)).toHaveText('connected');
    await expect(page2.getByTestId(TESTIDS.incidentSocketStatus)).toHaveText('connected');

    await ctx1.close();
    await ctx2.close();
  });

  test('6. late joiners receive the full snapshot and event history', async ({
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

    await page.getByTestId(TESTIDS.messageInput).fill('Pre-join update');
    await page.getByTestId(TESTIDS.messageSendBtn).click();
    await expect(page.getByTestId(TESTIDS.messagePanel)).toContainText('Pre-join update');

    const late = await apiJoinIncident(incident.incident.id, incident.inviteToken, 'Late Joiner');
    await page.evaluate(
      ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
      [incident.incident.id, late.sessionToken]
    );
    await page.reload();

    await expect(page.getByTestId(TESTIDS.messagePanel)).toContainText('Pre-join update');
    await expect(page.getByTestId(TESTIDS.incidentTimeline)).toContainText('incident_created');
    await expect(page.getByTestId(TESTIDS.incidentTimeline)).toContainText('participant_joined');
  });

  test('8. closing an incident revokes live access and keeps history readable', async ({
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

    await page.getByTestId(TESTIDS.messageInput).fill('Before close');
    await page.getByTestId(TESTIDS.messageSendBtn).click();
    await expect(page.getByTestId(TESTIDS.messagePanel)).toContainText('Before close');

    await page.getByTestId(TESTIDS.incidentCloseBtn).click();
    await expect(page.getByTestId(TESTIDS.incidentStatus)).toHaveText('closed');
    await expect(page.getByTestId(TESTIDS.messageInput)).toHaveCount(0);

    await page.goto(`/incidents/${incident.incident.id}/history`);
    await expect(page.getByTestId(TESTIDS.messagePanel)).toContainText('Before close');
    await expect(page.getByTestId(TESTIDS.incidentTimeline)).toContainText('incident_closed');
  });
});
