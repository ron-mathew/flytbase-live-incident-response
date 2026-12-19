# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: 02-drones-and-freshness.spec.ts >> drones, freshness transitions, and unassignment revocation >> 4. verifies freshness transitions: live -> delayed -> stale -> disconnected/unavailable
- Location: tests\e2e\02-drones-and-freshness.spec.ts:39:3

# Error details

```
Error: expect(locator).toHaveText(expected) failed

Locator: getByTestId('freshness-drone-1-global_position')
Expected: "live"
Error: strict mode violation: getByTestId('freshness-drone-1-global_position') resolved to 2 elements:
    1) <span class="freshness-badge freshness-unavailable" data-testid="freshness-drone-1-global_position">unavailable</span> aka getByTestId('freshness-drone-1-global_position').first()
    2) <span class="freshness-badge freshness-unavailable" data-testid="freshness-drone-1-global_position">unavailable</span> aka getByTestId('freshness-drone-1-global_position').nth(1)

Call log:
  - Expect "toHaveText" getByTestId('freshness-drone-1-global_position') with timeout 10000ms
  - waiting for getByTestId('freshness-drone-1-global_position')

```

# Page snapshot

```yaml
- generic [ref=f1e3]:
  - banner [ref=f1e4]:
    - generic [ref=f1e5]:
      - link "← Incidents" [ref=f1e6] [cursor=pointer]:
        - /url: /incidents
      - 'heading "E2E: 4. verifies freshness transitions: live -> delayed -> stale -> disconnected/unavailable" [level=1] [ref=f1e7]'
      - generic [ref=f1e8]: closed
      - generic [ref=f1e9]: disconnected
    - link "History" [ref=f1e11] [cursor=pointer]:
      - /url: /incidents/8efd8e1b-7697-4c89-913f-3af54f722572/history
  - generic [ref=f1e12]:
    - complementary [ref=f1e13]:
      - generic [ref=f1e14]:
        - heading "Assigned Drones (1)" [level=2] [ref=f1e15]
        - list [ref=f1e17]:
          - listitem [ref=f1e18]:
            - button "drone-1" [ref=f1e19] [cursor=pointer]
      - generic [ref=f1e20]:
        - heading "Telemetry · drone-1" [level=2] [ref=f1e21]
        - generic [ref=f1e23]:
          - generic [ref=f1e24]:
            - term [ref=f1e25]: Heartbeat
            - definition [ref=f1e26]:
              - generic [ref=f1e27]: —
              - generic [ref=f1e28]: unavailable
          - generic [ref=f1e29]:
            - term [ref=f1e30]: Battery
            - definition [ref=f1e31]:
              - generic [ref=f1e32]: —
              - generic [ref=f1e33]: unavailable
          - generic [ref=f1e34]:
            - term [ref=f1e35]: Altitude
            - definition [ref=f1e36]:
              - generic [ref=f1e37]: —
              - generic [ref=f1e38]: unavailable
          - generic [ref=f1e39]:
            - term [ref=f1e40]: H-Speed
            - definition [ref=f1e41]:
              - generic [ref=f1e42]: —
              - generic [ref=f1e43]: unavailable
          - generic [ref=f1e44]:
            - term [ref=f1e45]: Heading
            - definition [ref=f1e46]:
              - generic [ref=f1e47]: —
              - generic [ref=f1e48]: unavailable
          - generic [ref=f1e49]:
            - term [ref=f1e50]: Flight Status
            - definition [ref=f1e51]:
              - generic [ref=f1e52]: unknown
              - generic [ref=f1e53]: unavailable
      - generic [ref=f1e54]:
        - heading "Participants (1)" [level=2] [ref=f1e55]
        - list [ref=f1e57]:
          - listitem [ref=f1e58]:
            - generic "online" [ref=f1e59]
            - generic [ref=f1e60]: Commander (you)
            - generic [ref=f1e61]: commander
    - main [ref=f1e62]:
      - generic [ref=f1e63]:
        - generic [ref=f1e64]: Loading map…
        - generic [ref=f1e65]:
          - generic [ref=f1e66]:
            - generic [ref=f1e67]: Video · drone-1
            - generic [ref=f1e68]: unavailable
          - generic [ref=f1e69]: Video unavailable
    - complementary [ref=f1e70]:
      - generic [ref=f1e71]:
        - heading "Messages" [level=2] [ref=f1e72]
        - generic [ref=f1e74]: No messages yet.
      - generic [ref=f1e76]:
        - heading "Observations" [level=2] [ref=f1e77]
        - generic [ref=f1e79]: No observations recorded.
      - generic [ref=f1e81]:
        - heading "Event Timeline (2)" [level=2] [ref=f1e82]
        - list [ref=f1e84]:
          - listitem [ref=f1e85]:
            - generic [ref=f1e86]: "#1"
            - generic [ref=f1e87]: incident_created
            - generic [ref=f1e88]: 6:18:12 AM
          - listitem [ref=f1e89]:
            - generic [ref=f1e90]: "#2"
            - generic [ref=f1e91]: drone_assigned
            - generic [ref=f1e92]: 6:18:12 AM
```

# Test source

```ts
  1   | import {
  2   |   assignedDroneTestId,
  3   |   telemetryFreshnessTestId,
  4   |   TESTIDS,
  5   |   unassignDroneTestId,
  6   | } from '../../frontend/src/testids';
  7   | import {
  8   |   apiAssignDrone,
  9   |   apiClearFaults,
  10  |   apiInjectFault,
  11  |   apiJoinIncident,
  12  | } from '../helpers/api';
  13  | import { expect, test } from '../fixtures/incident.fixture';
  14  | 
  15  | test.describe('drones, freshness transitions, and unassignment revocation', () => {
  16  |   test('3. assigning a drone displays telemetry and map entity on the incident room', async ({
  17  |     page,
  18  |     incident,
  19  |     evidence,
  20  |   }) => {
  21  |     evidence.attachToPage(page);
  22  |     const res = await apiAssignDrone(incident.incident.id, incident.sessionToken, 'drone-1');
  23  |     expect(res.status).toBe(201);
  24  | 
  25  |     await page.goto('/incidents');
  26  |     await page.evaluate(
  27  |       ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
  28  |       [incident.incident.id, incident.sessionToken]
  29  |     );
  30  |     await page.goto(`/incidents/${incident.incident.id}`);
  31  | 
  32  |     await expect(page.getByTestId(assignedDroneTestId('drone-1'))).toBeVisible();
  33  |     await expect(page.getByTestId(telemetryFreshnessTestId('drone-1', 'battery'))).toHaveText(
  34  |       'live',
  35  |       { timeout: 10_000 }
  36  |     );
  37  |   });
  38  | 
  39  |   test('4. verifies freshness transitions: live -> delayed -> stale -> disconnected/unavailable', async ({
  40  |     page,
  41  |     incident,
  42  |     evidence,
  43  |   }) => {
  44  |     test.setTimeout(90_000);
  45  |     evidence.attachToPage(page);
  46  |     await apiAssignDrone(incident.incident.id, incident.sessionToken, 'drone-1');
  47  | 
  48  |     await page.goto('/incidents');
  49  |     await page.evaluate(
  50  |       ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
  51  |       [incident.incident.id, incident.sessionToken]
  52  |     );
  53  |     await page.goto(`/incidents/${incident.incident.id}`);
  54  | 
  55  |     const badge = page.getByTestId(telemetryFreshnessTestId('drone-1', 'global_position'));
> 56  |     await expect(badge).toHaveText('live', { timeout: 10_000 });
      |                         ^ Error: expect(locator).toHaveText(expected) failed
  57  |     evidence.recordEvent('freshness=live');
  58  | 
  59  |     await apiInjectFault({ kind: 'socket-delay', value: 2500, seconds: 10 });
  60  |     await expect(badge).toHaveText('delayed', { timeout: 6_000 });
  61  |     evidence.recordEvent('freshness=delayed');
  62  |     await apiClearFaults();
  63  | 
  64  |     await apiInjectFault({ kind: 'socket-drop', value: 100, seconds: 35 });
  65  |     await expect(badge).toHaveText('stale', { timeout: 7_000 });
  66  |     evidence.recordEvent('freshness=stale');
  67  | 
  68  |     await expect(badge).toHaveText(/disconnected|unavailable/, { timeout: 20_000 });
  69  |     evidence.recordEvent(`freshness=${await badge.textContent()}`);
  70  |     await apiClearFaults();
  71  |   });
  72  | 
  73  |   test('7. unassigning a drone immediately removes it from all subscribers', async ({
  74  |     browser,
  75  |     incident,
  76  |     evidence,
  77  |   }) => {
  78  |     const bob = await apiJoinIncident(incident.incident.id, incident.inviteToken, 'Bob');
  79  |     await apiAssignDrone(incident.incident.id, incident.sessionToken, 'drone-1');
  80  | 
  81  |     const ctx1 = await browser.newContext();
  82  |     const ctx2 = await browser.newContext();
  83  |     const cmdPage = await ctx1.newPage();
  84  |     const respPage = await ctx2.newPage();
  85  |     evidence.attachToPage(cmdPage);
  86  |     evidence.attachToPage(respPage);
  87  | 
  88  |     await cmdPage.goto('/incidents');
  89  |     await cmdPage.evaluate(
  90  |       ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
  91  |       [incident.incident.id, incident.sessionToken]
  92  |     );
  93  |     await cmdPage.goto(`/incidents/${incident.incident.id}`);
  94  | 
  95  |     await respPage.goto('/incidents');
  96  |     await respPage.evaluate(
  97  |       ([id, tok]) => localStorage.setItem(`session-token-${id}`, tok),
  98  |       [incident.incident.id, bob.sessionToken]
  99  |     );
  100 |     await respPage.goto(`/incidents/${incident.incident.id}`);
  101 | 
  102 |     await expect(respPage.getByTestId(assignedDroneTestId('drone-1'))).toBeVisible();
  103 |     await cmdPage.getByTestId(unassignDroneTestId('drone-1')).click();
  104 | 
  105 |     await expect(cmdPage.getByTestId(assignedDroneTestId('drone-1'))).toHaveCount(0);
  106 |     await expect(respPage.getByTestId(assignedDroneTestId('drone-1'))).toHaveCount(0);
  107 |     await expect(respPage.getByTestId(TESTIDS.incidentTimeline)).toBeVisible();
  108 | 
  109 |     await ctx1.close();
  110 |     await ctx2.close();
  111 |   });
  112 | });
  113 | 
```