import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EvidenceEntry, EvidenceReport } from '../helpers/evidence-schema.js';

export type FindingSeverity = 'P1' | 'P2' | 'P3' | 'P4';
export type FindingConfidence = 'high' | 'medium' | 'low';
export type FindingCategory =
  | 'outcome_consistency'
  | 'missing_evidence'
  | 'event_ordering'
  | 'network_error'
  | 'console_error'
  | 'freshness_inconsistency'
  | 'suspicious_pass';

export interface EvaluationFinding {
  id: string;
  severity: FindingSeverity;
  category: FindingCategory;
  featureArea: string;
  testName: string | null;
  finding: string;
  supportingEvidence: string[];
  confidence: FindingConfidence;
  resemblesFaultInjection: boolean;
  rootCauseHypothesis: string;
}

export interface EvaluationReport {
  evaluatorVersion: string;
  evaluatedAt: string;
  runId: string;
  /** Authoritative Playwright outcomes copied verbatim (never altered by the evaluator). */
  playwrightOutcomes: {
    baseUrl: string;
    startedAt: string;
    finishedAt: string;
    total: number;
    passed: number;
    failed: number;
    skipped: number;
    tests: Array<{ testName: string; testFile: string; status: EvidenceEntry['status']; durationMs: number }>;
  };
  /** Non-authoritative AI/heuristic findings and suspicions kept strictly separate from Playwright pass/fail. */
  findings: EvaluationFinding[];
  summary: {
    totalFindings: number;
    bySeverity: Record<FindingSeverity, number>;
    byCategory: Partial<Record<FindingCategory, number>>;
  };
}

const FRESHNESS_ORDER = new Map<string, number>([
  ['live', 0],
  ['delayed', 1],
  ['stale', 2],
  ['disconnected', 3],
  ['unavailable', 4],
]);

const SENSITIVE_QUERY_PARAMS = new Set(['access_token', 'token', 'api_key', 'key']);

export function redactUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    let changed = false;
    for (const param of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_QUERY_PARAMS.has(param.toLowerCase())) {
        parsed.searchParams.set(param, '[REDACTED]');
        changed = true;
      }
    }
    return changed ? parsed.toString().replace(/%5BREDACTED%5D/g, '[REDACTED]') : rawUrl;
  } catch {
    return rawUrl.replace(
      /([?&](?:access_token|token|api_key|key)=)[^&#\s]+/gi,
      '$1[REDACTED]'
    );
  }
}

function redactText(text: string): string {
  return text.replace(
    /([?&](?:access_token|token|api_key|key)=)[^&#\s'"]+/gi,
    '$1[REDACTED]'
  );
}

function classifyFromText(text: string): string | null {
  const f = text.toLowerCase();
  if (f.includes('freshness')) return 'telemetry-freshness';
  if (f.includes('unassign') || f.includes('assigning a drone') || f.includes('drone')) {
    return 'drone-assignment';
  }
  if (f.includes('message') || f.includes('dm') || f.includes('observation')) return 'collaboration';
  if (f.includes('unauthorized') || f.includes('departed') || f.includes('access')) return 'access-control';
  if (f.includes('recover') || f.includes('socket-refuse') || f.includes('disconnect')) return 'network-recovery';
  if (f.includes('close') || f.includes('closing') || f.includes('join') || f.includes('presence') || f.includes('lifecycle')) {
    return 'incident-lifecycle';
  }
  return null;
}

export function inferFeatureArea(entry: Pick<EvidenceEntry, 'testName' | 'testFile'>): string {
  return classifyFromText(entry.testName) ?? classifyFromText(entry.testFile) ?? 'general';
}

function parseLeadingIsoTimestamp(line: string): number | null {
  const match = line.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\b/);
  if (!match) return null;
  const ms = Date.parse(match[1]);
  return Number.isNaN(ms) ? null : ms;
}

function looksLikeFaultNoise(text: string): boolean {
  return /socket|websocket|err_connection|timeout|reconnecting|disconnected|net::err/i.test(text);
}

export function evaluateReport(report: EvidenceReport): EvaluationReport {
  const findings: EvaluationFinding[] = [];
  let seq = 0;

  const push = (f: Omit<EvaluationFinding, 'id'>) => {
    findings.push({
      id: `F-${String(++seq).padStart(3, '0')}`,
      ...f,
      finding: redactText(f.finding),
      supportingEvidence: f.supportingEvidence.map(redactText),
    });
  };

  // 1. Report-level Playwright outcome consistency
  const actualPassed = report.entries.filter((e) => e.status === 'passed').length;
  const actualFailed = report.entries.filter(
    (e) => e.status === 'failed' || e.status === 'timedOut'
  ).length;
  const actualSkipped = report.entries.filter((e) => e.status === 'skipped').length;

  if (
    report.total !== report.entries.length ||
    report.passed !== actualPassed ||
    report.failed !== actualFailed ||
    report.skipped !== actualSkipped
  ) {
    push({
      severity: 'P1',
      category: 'outcome_consistency',
      featureArea: 'reporter',
      testName: null,
      finding: 'Report summary counts do not match entries array.',
      supportingEvidence: [
        `declared: total=${report.total}, passed=${report.passed}, failed=${report.failed}, skipped=${report.skipped}`,
        `actual: total=${report.entries.length}, passed=${actualPassed}, failed=${actualFailed}, skipped=${actualSkipped}`,
      ],
      confidence: 'high',
      resemblesFaultInjection: false,
      rootCauseHypothesis: 'Evidence reporter aggregation bug or truncated JSON input.',
    });
  }

  const startMs = Date.parse(report.startedAt);
  const finishMs = Date.parse(report.finishedAt);
  if (Number.isNaN(startMs) || Number.isNaN(finishMs) || finishMs < startMs) {
    push({
      severity: 'P2',
      category: 'event_ordering',
      featureArea: 'reporter',
      testName: null,
      finding: 'Invalid or non-monotonic run-level timestamps.',
      supportingEvidence: [`startedAt=${report.startedAt}`, `finishedAt=${report.finishedAt}`],
      confidence: 'high',
      resemblesFaultInjection: false,
      rootCauseHypothesis: 'Clock skew or malformed reporter timestamps.',
    });
  }

  // 2. Per-entry checks
  for (const entry of report.entries) {
    const area = inferFeatureArea(entry);

    // 2a. Entry outcome consistency
    if ((entry.status === 'failed' || entry.status === 'timedOut') && !entry.failureReason) {
      push({
        severity: 'P2',
        category: 'outcome_consistency',
        featureArea: area,
        testName: entry.testName,
        finding: 'Failed/timedOut test is missing failureReason.',
        supportingEvidence: [`status=${entry.status}`, 'failureReason=null'],
        confidence: 'high',
        resemblesFaultInjection: false,
        rootCauseHypothesis: 'Reporter dropped error payload during test teardown.',
      });
    }

    if (entry.status === 'passed' && entry.failureReason !== null) {
      push({
        severity: 'P1',
        category: 'outcome_consistency',
        featureArea: area,
        testName: entry.testName,
        finding: 'Passed test contains a non-null failureReason.',
        supportingEvidence: [`status=passed`, `failureReason=${entry.failureReason}`],
        confidence: 'high',
        resemblesFaultInjection: false,
        rootCauseHypothesis: 'Contradictory reporter output or swallowed failure.',
      });
    }

    if (
      entry.status === 'passed' &&
      entry.actualValue !== null &&
      entry.expectedValue !== null &&
      entry.actualValue !== entry.expectedValue
    ) {
      push({
        severity: 'P1',
        category: 'missing_evidence',
        featureArea: area,
        testName: entry.testName,
        finding: 'Passed test has contradictory actualValue vs expectedValue.',
        supportingEvidence: [`expected=${entry.expectedValue}`, `actual=${entry.actualValue}`],
        confidence: 'high',
        resemblesFaultInjection: false,
        rootCauseHypothesis: 'Assertion mismatch was not propagated as a failure.',
      });
    }

    // 2b. Missing evidence on passed tests
    if (entry.status === 'passed' && entry.networkLog.length === 0) {
      push({
        severity: 'P3',
        category: 'missing_evidence',
        featureArea: area,
        testName: entry.testName,
        finding: 'Passed test recorded zero network responses.',
        supportingEvidence: ['networkLog.length=0', `durationMs=${entry.durationMs}`],
        confidence: 'medium',
        resemblesFaultInjection: false,
        rootCauseHypothesis: 'Evidence collector was not attached to the page or test skipped UI.',
      });
    }

    if (entry.durationMs <= 0 || Number.isNaN(Date.parse(entry.timestamp))) {
      push({
        severity: 'P3',
        category: 'missing_evidence',
        featureArea: area,
        testName: entry.testName,
        finding: 'Test has invalid durationMs or timestamp.',
        supportingEvidence: [`durationMs=${entry.durationMs}`, `timestamp=${entry.timestamp}`],
        confidence: 'high',
        resemblesFaultInjection: false,
        rootCauseHypothesis: 'Reporter timing metadata was missing or corrupted.',
      });
    }

    // 2c. Event sequence & network timestamp ordering
    const events = entry.eventSequence ?? [];
    let prevEvMs: number | null = null;
    const freshnessStates: string[] = [];
    for (const ev of events) {
      const ts = parseLeadingIsoTimestamp(ev);
      if (ts !== null) {
        if (prevEvMs !== null && ts < prevEvMs) {
          push({
            severity: 'P2',
            category: 'event_ordering',
            featureArea: area,
            testName: entry.testName,
            finding: 'Event sequence contains out-of-order timestamps.',
            supportingEvidence: [ev, `previousMs=${prevEvMs}`, `currentMs=${ts}`],
            confidence: 'high',
            resemblesFaultInjection: false,
            rootCauseHypothesis: 'Async event logging race or clock adjustment.',
          });
        }
        prevEvMs = ts;
      }
      const fMatch = ev.match(/freshness=(live|delayed|stale|disconnected|unavailable)\b/i);
      if (fMatch) freshnessStates.push(fMatch[1].toLowerCase());
    }

    let prevNetMs: number | null = null;
    for (const net of entry.networkLog) {
      const netMs = Date.parse(net.timestamp);
      if (Number.isNaN(netMs)) {
        push({
          severity: 'P3',
          category: 'event_ordering',
          featureArea: area,
          testName: entry.testName,
          finding: 'Network log entry has an invalid timestamp.',
          supportingEvidence: [`${net.method} ${redactUrl(net.url)}`, `timestamp=${net.timestamp}`],
          confidence: 'high',
          resemblesFaultInjection: false,
          rootCauseHypothesis: 'Malformed network entry timestamp.',
        });
      } else if (prevNetMs !== null && netMs < prevNetMs) {
        push({
          severity: 'P3',
          category: 'event_ordering',
          featureArea: area,
          testName: entry.testName,
          finding: 'Network log entries are out of chronological order.',
          supportingEvidence: [`${net.method} ${redactUrl(net.url)}`, `prevMs=${prevNetMs}`, `currMs=${netMs}`],
          confidence: 'medium',
          resemblesFaultInjection: false,
          rootCauseHypothesis: 'Concurrent responses arrived across multiple browser contexts.',
        });
      }
      if (!Number.isNaN(netMs)) prevNetMs = netMs;
    }

    // 2d. Network errors (HTTP >= 400)
    const httpErrors = entry.networkLog.filter((n) => n.status >= 400);
    if (httpErrors.length > 0) {
      const all5xx = httpErrors.some((n) => n.status >= 500);
      const faultLike = httpErrors.some((n) => /whep|8889|socket\.io|control/i.test(n.url));
      push({
        severity: all5xx ? 'P1' : entry.status === 'passed' ? 'P3' : 'P2',
        category: 'network_error',
        featureArea: area,
        testName: entry.testName,
        finding: `Observed ${httpErrors.length} HTTP error response(s) (>=400).`,
        supportingEvidence: httpErrors
          .slice(0, 5)
          .map((n) => `${n.status} ${n.method} ${redactUrl(n.url)}`),
        confidence: 'high',
        resemblesFaultInjection: faultLike || area === 'network-recovery',
        rootCauseHypothesis: all5xx
          ? 'Backend/upstream service error during test execution.'
          : 'Expected auth/resource rejection or non-fatal asset request failure (e.g., favicon/map tile/WHEP retry).',
      });
    }

    // 2e. Console errors
    if (entry.consoleErrors.length > 0) {
      const faultLike = entry.consoleErrors.some(looksLikeFaultNoise);
      push({
        severity: entry.status === 'passed' ? 'P3' : 'P2',
        category: 'console_error',
        featureArea: area,
        testName: entry.testName,
        finding: `Recorded ${entry.consoleErrors.length} browser console error(s).`,
        supportingEvidence: entry.consoleErrors.slice(0, 5),
        confidence: 'high',
        resemblesFaultInjection: faultLike,
        rootCauseHypothesis: faultLike
          ? 'Likely transient disconnect/WebRTC/network error during fault injection or page reload.'
          : 'Unhandled runtime exception or failed frontend request logged to console.',
      });
    }

    // 2f. Telemetry freshness state progression validation
    if (area === 'telemetry-freshness') {
      if (entry.status === 'passed' && freshnessStates.length < 3) {
        push({
          severity: 'P2',
          category: 'suspicious_pass',
          featureArea: area,
          testName: entry.testName,
          finding: 'Freshness transition test passed with fewer than 3 recorded state transitions.',
          supportingEvidence: [`recordedStates=${JSON.stringify(freshnessStates)}`],
          confidence: 'high',
          resemblesFaultInjection: false,
          rootCauseHypothesis: 'Test may have omitted eventSequence recording or skipped intermediate states.',
        });
      }
      for (let i = 1; i < freshnessStates.length; i++) {
        const prev = FRESHNESS_ORDER.get(freshnessStates[i - 1]) ?? -1;
        const curr = FRESHNESS_ORDER.get(freshnessStates[i]) ?? -1;
        if (curr < prev) {
          push({
            severity: 'P1',
            category: 'freshness_inconsistency',
            featureArea: area,
            testName: entry.testName,
            finding: `Freshness state regressed from '${freshnessStates[i - 1]}' to '${freshnessStates[i]}' without reset.`,
            supportingEvidence: [`sequence=${freshnessStates.join(' -> ')}`],
            confidence: 'high',
            resemblesFaultInjection: false,
            rootCauseHypothesis: 'In-flight delayed telemetry arrived out of order or freshness clock reset erroneously.',
          });
        }
      }
    }

    // 2g. Suspiciously fast / evidence-light passes on recovery/lifecycle flows
    if (
      entry.status === 'passed' &&
      area === 'network-recovery' &&
      events.length < 2
    ) {
      push({
        severity: 'P3',
        category: 'suspicious_pass',
        featureArea: area,
        testName: entry.testName,
        finding: 'Network recovery test passed with fewer than 2 recorded lifecycle events.',
        supportingEvidence: [`eventSequence.length=${events.length}`, `events=${JSON.stringify(events)}`],
        confidence: 'medium',
        resemblesFaultInjection: true,
        rootCauseHypothesis: 'Fault injection or reconnect event may not have been logged in evidence.',
      });
    }
  }

  const bySeverity: Record<FindingSeverity, number> = { P1: 0, P2: 0, P3: 0, P4: 0 };
  const byCategory: Partial<Record<FindingCategory, number>> = {};
  for (const f of findings) {
    bySeverity[f.severity]++;
    byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;
  }

  return {
    evaluatorVersion: '1.0.0',
    evaluatedAt: new Date().toISOString(),
    runId: report.runId,
    playwrightOutcomes: {
      baseUrl: report.baseUrl,
      startedAt: report.startedAt,
      finishedAt: report.finishedAt,
      total: report.total,
      passed: report.passed,
      failed: report.failed,
      skipped: report.skipped,
      tests: report.entries.map((e) => ({
        testName: e.testName,
        testFile: e.testFile,
        status: e.status,
        durationMs: e.durationMs,
      })),
    },
    findings,
    summary: {
      totalFindings: findings.length,
      bySeverity,
      byCategory,
    },
  };
}

export function renderMarkdownReport(ev: EvaluationReport): string {
  const lines: string[] = [
    `# AI Evidence Evaluation Report — ${ev.runId}`,
    '',
    `- **Evaluated At:** ${ev.evaluatedAt}`,
    `- **Base URL:** ${ev.playwrightOutcomes.baseUrl}`,
    `- **Authoritative Playwright Outcomes:** ${ev.playwrightOutcomes.passed} passed, ${ev.playwrightOutcomes.failed} failed, ${ev.playwrightOutcomes.skipped} skipped (total ${ev.playwrightOutcomes.total})`,
    `- **Evaluator Findings (non-authoritative):** ${ev.summary.totalFindings} (P1: ${ev.summary.bySeverity.P1}, P2: ${ev.summary.bySeverity.P2}, P3: ${ev.summary.bySeverity.P3}, P4: ${ev.summary.bySeverity.P4})`,
    '',
    '---',
    '',
    '## Findings',
    '',
  ];

  if (ev.findings.length === 0) {
    lines.push('No anomalies, missing evidence, or suspicious passes detected.');
  } else {
    for (const f of ev.findings) {
      lines.push(`### [${f.id}] ${f.severity} — ${f.finding}`);
      lines.push(`- **Feature Area:** ${f.featureArea}`);
      lines.push(`- **Category:** ${f.category}`);
      lines.push(`- **Confidence:** ${f.confidence}`);
      lines.push(`- **Test:** ${f.testName ?? '(report-level)'}`);
      lines.push(`- **Resembles Fault Injection:** ${f.resemblesFaultInjection ? 'yes' : 'no'}`);
      lines.push(`- **Root Cause Hypothesis:** ${f.rootCauseHypothesis}`);
      lines.push('- **Supporting Evidence:**');
      for (const s of f.supportingEvidence) {
        lines.push(`  - \`${s.replace(/`/g, "'")}\``);
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const inputPath = process.argv[2] ?? join(process.cwd(), 'tests', 'ai-evaluator', 'input', 'latest.json');
  const raw = readFileSync(inputPath, 'utf-8');
  const report = JSON.parse(raw) as EvidenceReport;
  const evaluation = evaluateReport(report);

  const outDir = join(process.cwd(), 'tests', 'ai-evaluator', 'reports');
  mkdirSync(outDir, { recursive: true });
  const json = JSON.stringify(evaluation, null, 2);
  const md = renderMarkdownReport(evaluation);

  writeFileSync(join(outDir, `evaluation-${evaluation.runId}.json`), json, 'utf-8');
  writeFileSync(join(outDir, 'latest.json'), json, 'utf-8');
  writeFileSync(join(outDir, `evaluation-${evaluation.runId}.md`), md, 'utf-8');
  console.log(
    `Evaluated ${evaluation.playwrightOutcomes.total} tests (${evaluation.playwrightOutcomes.passed} passed, ${evaluation.playwrightOutcomes.failed} failed) -> ${evaluation.summary.totalFindings} finding(s) written to ${outDir}`
  );
}
