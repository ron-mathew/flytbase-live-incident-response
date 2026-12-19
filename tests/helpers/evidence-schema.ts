/**
 * Coordinated Evidence JSON Schema shared between Agent 5 (Playwright Reporter)
 * and Agent 6 (AI Evaluator).
 */
export interface EvidenceNetworkEntry {
  url: string;
  method: string;
  status: number;
  timestamp: string;
}

export interface EvidenceEntry {
  testName: string;
  testFile: string;
  status: 'passed' | 'failed' | 'timedOut' | 'skipped';
  failureReason: string | null;
  actualValue: string | null;
  expectedValue: string | null;
  screenshotPath: string | null;
  networkLog: EvidenceNetworkEntry[];
  consoleErrors: string[];
  eventSequence?: string[];
  durationMs: number;
  timestamp: string;
}

export interface EvidenceReport {
  runId: string;
  startedAt: string;
  finishedAt: string;
  baseUrl: string;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  entries: EvidenceEntry[];
}
