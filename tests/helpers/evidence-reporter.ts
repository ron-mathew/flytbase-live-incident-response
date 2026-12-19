import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  FullConfig,
  Reporter,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';
import type { EvidenceEntry, EvidenceNetworkEntry, EvidenceReport } from './evidence-schema';

function parseAttachmentJson<T>(result: TestResult, name: string, fallback: T): T {
  const att = result.attachments.find((a) => a.name === name && a.body);
  if (!att?.body) return fallback;
  try {
    return JSON.parse(att.body.toString('utf-8')) as T;
  } catch {
    return fallback;
  }
}

export default class EvidenceReporter implements Reporter {
  private entries: EvidenceEntry[] = [];
  private startedAt = '';
  private baseUrl = 'http://localhost:4010';

  onBegin(config: FullConfig): void {
    this.startedAt = new Date().toISOString();
    this.baseUrl = config.projects[0]?.use.baseURL ?? this.baseUrl;
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const screenshot = result.attachments.find((a) => a.name === 'screenshot');
    const networkLog = parseAttachmentJson<EvidenceNetworkEntry[]>(result, 'network-log', []);
    const consoleErrors = parseAttachmentJson<string[]>(result, 'console-errors', []);
    const eventSequence = parseAttachmentJson<string[]>(result, 'event-sequence', []);
    const errMsg = result.error?.message ?? null;

    this.entries.push({
      testName: test.title,
      testFile: test.location.file,
      status:
        result.status === 'interrupted' ? 'failed' : (result.status as EvidenceEntry['status']),
      failureReason: errMsg,
      actualValue: null,
      expectedValue: null,
      screenshotPath: screenshot?.path ?? null,
      networkLog,
      consoleErrors,
      eventSequence,
      durationMs: result.duration,
      timestamp: new Date().toISOString(),
    });
  }

  onEnd(): void {
    const outDir = join(process.cwd(), 'tests', 'ai-evaluator', 'input');
    mkdirSync(outDir, { recursive: true });
    const finishedAt = new Date().toISOString();
    const runId = finishedAt.replace(/[:.]/g, '-');
    const report: EvidenceReport = {
      runId,
      startedAt: this.startedAt,
      finishedAt,
      baseUrl: this.baseUrl,
      total: this.entries.length,
      passed: this.entries.filter((e) => e.status === 'passed').length,
      failed: this.entries.filter((e) => e.status === 'failed' || e.status === 'timedOut').length,
      skipped: this.entries.filter((e) => e.status === 'skipped').length,
      entries: this.entries,
    };
    const json = JSON.stringify(report, null, 2);
    writeFileSync(join(outDir, `evidence-${runId}.json`), json, 'utf-8');
    writeFileSync(join(outDir, 'latest.json'), json, 'utf-8');
  }
}
