import { describe, expect, it } from 'vitest';
import type { EvidenceReport } from '../helpers/evidence-schema.js';
import { evaluateReport, inferFeatureArea, redactUrl, renderMarkdownReport } from './evaluate.js';

function baseReport(overrides: Partial<EvidenceReport> = {}): EvidenceReport {
  return {
    runId: 'synthetic-001',
    startedAt: '2026-12-19T00:00:00.000Z',
    finishedAt: '2026-12-19T00:00:10.000Z',
    baseUrl: 'http://localhost:4010',
    total: 1,
    passed: 1,
    failed: 0,
    skipped: 0,
    entries: [
      {
        testName: '4. verifies freshness transitions',
        testFile: 'tests/e2e/02-drones-and-freshness.spec.ts',
        status: 'passed',
        failureReason: null,
        actualValue: null,
        expectedValue: null,
        screenshotPath: null,
        networkLog: [
          {
            url: 'http://localhost:4010/incidents',
            method: 'GET',
            status: 200,
            timestamp: '2026-12-19T00:00:01.000Z',
          },
        ],
        consoleErrors: [],
        eventSequence: [
          '2026-12-19T00:00:02.000Z freshness=live',
          '2026-12-19T00:00:04.000Z freshness=delayed',
          '2026-12-19T00:00:06.000Z freshness=stale',
          '2026-12-19T00:00:08.000Z freshness=disconnected',
        ],
        durationMs: 8000,
        timestamp: '2026-12-19T00:00:09.000Z',
      },
    ],
    ...overrides,
  };
}

describe('AI evidence evaluator (synthetic)', () => {
  it('produces zero findings for a clean, well-evidenced passing freshness run', () => {
    const res = evaluateReport(baseReport());
    expect(res.playwrightOutcomes.passed).toBe(1);
    expect(res.findings).toEqual([]);
  });

  it('detects summary mismatch, contradictory passed entry, and out-of-order timestamps', () => {
    const report = baseReport({
      passed: 0,
      failed: 1,
      entries: [
        {
          ...baseReport().entries[0],
          status: 'passed',
          failureReason: 'should not be set',
          actualValue: 'stale',
          expectedValue: 'live',
          eventSequence: [
            '2026-12-19T00:00:05.000Z freshness=stale',
            '2026-12-19T00:00:03.000Z freshness=live',
          ],
        },
      ],
    });
    const res = evaluateReport(report);
    const categories = res.findings.map((f) => f.category);
    expect(categories).toContain('outcome_consistency');
    expect(categories).toContain('missing_evidence');
    expect(categories).toContain('event_ordering');
    expect(categories).toContain('freshness_inconsistency');
    // Playwright outcome remains unchanged/separate
    expect(res.playwrightOutcomes.tests[0].status).toBe('passed');
  });

  it('flags suspicious pass with empty evidence, console errors, and HTTP 500 errors', () => {
    const report = baseReport({
      entries: [
        {
          testName: '4. verifies freshness transitions',
          testFile: 'tests/e2e/02-drones-and-freshness.spec.ts',
          status: 'passed',
          failureReason: null,
          actualValue: null,
          expectedValue: null,
          screenshotPath: null,
          networkLog: [
            {
              url: 'http://localhost:4000/api/incidents',
              method: 'POST',
              status: 500,
              timestamp: '2026-12-19T00:00:01.000Z',
            },
          ],
          consoleErrors: ['WebSocket connection failed'],
          eventSequence: [],
          durationMs: 500,
          timestamp: '2026-12-19T00:00:02.000Z',
        },
      ],
    });
    const res = evaluateReport(report);
    expect(res.findings.map((f) => f.category)).toEqual(
      expect.arrayContaining(['network_error', 'console_error', 'suspicious_pass'])
    );
    expect(res.summary.bySeverity.P1).toBeGreaterThanOrEqual(1);
  });

  it('prioritizes testName over testFile so Scenarios 3 and 7 are not flagged as suspicious freshness passes', () => {
    const scenario3 = {
      ...baseReport().entries[0],
      testName: '3. assigning a drone displays telemetry and map entity on the incident room',
      testFile: 'tests/e2e/02-drones-and-freshness.spec.ts',
      eventSequence: [],
    };
    const scenario7 = {
      ...baseReport().entries[0],
      testName: '7. unassigning a drone immediately removes it from all subscribers',
      testFile: 'tests/e2e/02-drones-and-freshness.spec.ts',
      eventSequence: [],
    };

    expect(inferFeatureArea(scenario3)).toBe('drone-assignment');
    expect(inferFeatureArea(scenario7)).toBe('drone-assignment');

    const res = evaluateReport(
      baseReport({
        total: 2,
        passed: 2,
        entries: [scenario3, scenario7],
      })
    );
    expect(res.findings.filter((f) => f.category === 'suspicious_pass')).toEqual([]);
    expect(res.findings).toEqual([]);
  });

  it('redacts sensitive query parameters while preserving URL origin, path, and non-sensitive params', () => {
    const raw =
      'https://api.cesium.com/v1/assets/1/endpoint?access_token=secret1&token=secret2&api_key=secret3&key=secret4&format=json';
    const redacted = redactUrl(raw);
    expect(redacted).toContain('https://api.cesium.com/v1/assets/1/endpoint?');
    expect(redacted).toContain('access_token=[REDACTED]');
    expect(redacted).toContain('token=[REDACTED]');
    expect(redacted).toContain('api_key=[REDACTED]');
    expect(redacted).toContain('key=[REDACTED]');
    expect(redacted).toContain('format=json');
    expect(redacted).not.toContain('secret1');
    expect(redacted).not.toContain('secret2');
    expect(redacted).not.toContain('secret3');
    expect(redacted).not.toContain('secret4');

    const report = evaluateReport(
      baseReport({
        entries: [
          {
            ...baseReport().entries[0],
            networkLog: [
              {
                url: raw,
                method: 'GET',
                status: 401,
                timestamp: '2026-12-19T00:00:01.000Z',
              },
            ],
          },
        ],
      })
    );
    const md = renderMarkdownReport(report);
    const json = JSON.stringify(report);
    for (const secret of ['secret1', 'secret2', 'secret3', 'secret4']) {
      expect(json).not.toContain(secret);
      expect(md).not.toContain(secret);
    }
    expect(md).toContain('access_token=[REDACTED]');
    expect(md).toContain('format=json');
  });
});
