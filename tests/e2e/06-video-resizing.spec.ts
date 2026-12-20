import { TESTIDS } from '../../frontend/src/testids';
import { apiAssignDrone } from '../helpers/api';
import { expect, test } from '../fixtures/incident.fixture';

test('incident video resizes responsively without replacing the stream element', async ({ page, incident, evidence }) => {
  evidence.attachToPage(page);
  await page.request.post('http://localhost:4000/api/control/video', { data: { action: 'start', deviceId: 'drone-1' } });
  await apiAssignDrone(incident.incident.id, incident.sessionToken, 'drone-1');
  await page.goto('/incidents');
  await page.evaluate(([id, tok]) => localStorage.setItem(`session-token-${id}`, tok), [incident.incident.id, incident.sessionToken]);
  await page.goto(`/incidents/${incident.incident.id}`);

  const tile = page.getByTestId('incident-video-tile');
  const video = tile.locator('video');
  await expect(video).toBeVisible({ timeout: 15_000 });
  const originalBox = await tile.boundingBox();
  expect(originalBox).not.toBeNull();
  const originalVideo = await video.elementHandle();
  const handle = page.getByRole('button', { name: 'Resize video panel' });
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await tile.boundingBox())?.width).toBeGreaterThan(originalBox!.width);
  const beforeVerticalResize = await tile.boundingBox();
  const handleBox = await handle.boundingBox();
  expect(beforeVerticalResize).not.toBeNull();
  expect(handleBox).not.toBeNull();
  await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2 + 36);
  await page.mouse.up();
  await expect.poll(async () => (await tile.boundingBox())?.width).toBeGreaterThan(beforeVerticalResize!.width);
  expect(originalVideo).not.toBeNull();
  expect(await originalVideo!.evaluate((el, current) => el === current, await video.elementHandle())).toBe(true);

  await expect(page.getByTestId(TESTIDS.mapCanvas)).toBeVisible({ timeout: 20_000 });
  await page.getByTestId(TESTIDS.mapView2d).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'tests/ai-evaluator/input/incident-room-resized.png', fullPage: false });

  await page.setViewportSize({ width: 760, height: 650 });
  const compactBox = await tile.boundingBox();
  expect(compactBox).not.toBeNull();
  expect(compactBox!.x).toBeGreaterThanOrEqual(0);
  expect(compactBox!.x + compactBox!.width).toBeLessThanOrEqual(760);
  evidence.recordEvent(`video resized from ${Math.round(originalBox!.width)}px to ${Math.round(compactBox!.width)}px; video element retained`);
});

test('Cockpit video tile keeps its original placement and responsive size', async ({ page, evidence }) => {
  evidence.attachToPage(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const tile = page.locator('.cockpit .video-tile');
  await expect(tile).toBeVisible();
  const desktop = await tile.evaluate((el) => {
    const style = getComputedStyle(el);
    return { left: style.left, bottom: style.bottom, width: style.width };
  });
  expect(desktop).toEqual({ left: '12px', bottom: '12px', width: '320px' });
  await expect(tile.locator('.video-resize-handle')).toHaveCount(0);

  await page.setViewportSize({ width: 760, height: 700 });
  await expect.poll(() => tile.evaluate((el) => getComputedStyle(el).width)).toBe('200px');
  expect(await tile.evaluate((el) => getComputedStyle(el).left)).toBe('12px');
  evidence.recordEvent('Cockpit tile retains its original desktop and compact placement without Incident Room resize controls');
});

test('Cockpit header opens the existing Incident List and preserves Control panel link', async ({ page, evidence }) => {
  evidence.attachToPage(page);
  await page.goto('/');
  const incidentRoomLink = page.getByRole('link', { name: 'Incident Room' });
  const controlPanelLink = page.getByRole('link', { name: 'Control panel →' });
  await expect(incidentRoomLink).toHaveAttribute('href', '/incidents');
  await expect(controlPanelLink).toHaveAttribute('href', /\/dashboard$/);
  await expect(controlPanelLink).toHaveAttribute('target', '_blank');
  await incidentRoomLink.click();
  await expect(page).toHaveURL(/\/incidents$/);
  await expect(page.getByRole('heading', { name: 'Live Incident Response' })).toBeVisible();
  evidence.recordEvent('Cockpit Incident Room link navigated to the existing /incidents route; Control panel link remains available');
});
