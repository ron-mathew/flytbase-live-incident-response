# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: 01-lifecycle-and-presence.spec.ts >> incident lifecycle, presence, late-joiner snapshot, and closure >> 8. closing an incident revokes live access and keeps history readable
- Location: tests\e2e\01-lifecycle-and-presence.spec.ts:106:3

# Error details

```
Error: browserContext.close: EBUSY: resource busy or locked, unlink 'C:\Users\RON MATHEW\Desktop\career\Flytbase\flytbase-ahc-swe-qa-hackathon\tests\ai-evaluator\input\artifacts\.playwright-artifacts-0\traces\982cf266f9d8ca0259cb-387541231a14b96ff5bc-recording11.trace'
```

# Page snapshot

```yaml
- generic [ref=f2e3]:
  - banner [ref=f2e4]:
    - generic [ref=f2e5]:
      - link "← Room" [ref=f2e6] [cursor=pointer]:
        - /url: /incidents/81f4ae7c-91ee-4ab1-a829-7f7d632c2361
      - 'heading "E2E: 8. closing an incident revokes live access and keeps history readable — History" [level=1] [ref=f2e7]'
      - generic [ref=f2e8]: closed (read-only)
  - generic [ref=f2e9]:
    - generic [ref=f2e10]:
      - heading "Participants (1)" [level=2] [ref=f2e11]
      - list [ref=f2e13]:
        - listitem [ref=f2e14]:
          - generic "offline" [ref=f2e15]
          - generic [ref=f2e16]: Commander
          - generic [ref=f2e17]: commander
    - generic [ref=f2e18]:
      - heading "Messages" [level=2] [ref=f2e19]
      - generic [ref=f2e22]:
        - generic [ref=f2e23]:
          - strong [ref=f2e24]: Commander
          - generic [ref=f2e25]: 6:18:10 AM
        - generic [ref=f2e26]: Before close
    - generic [ref=f2e27]:
      - heading "Observations" [level=2] [ref=f2e28]
      - generic [ref=f2e30]: No observations recorded.
    - generic [ref=f2e32]:
      - heading "Event Timeline (3)" [level=2] [ref=f2e33]
      - list [ref=f2e35]:
        - listitem [ref=f2e36]:
          - generic [ref=f2e37]: "#1"
          - generic [ref=f2e38]: incident_created
          - generic [ref=f2e39]: 6:18:09 AM
        - listitem [ref=f2e40]:
          - generic [ref=f2e41]: "#2"
          - generic [ref=f2e42]: message_sent
          - generic [ref=f2e43]: 6:18:10 AM
        - listitem [ref=f2e44]:
          - generic [ref=f2e45]: "#3"
          - generic [ref=f2e46]: incident_closed
          - generic [ref=f2e47]: 6:18:10 AM
```