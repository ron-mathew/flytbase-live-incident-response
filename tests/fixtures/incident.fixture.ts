import { test as base, expect, type Page } from '@playwright/test';
import {
  apiClearFaults,
  apiCloseIncident,
  apiCreateIncident,
  type CreatedIncident,
} from '../helpers/api';
import type { EvidenceNetworkEntry } from '../helpers/evidence-schema';

export interface EvidenceCollector {
  consoleErrors: string[];
  networkLog: EvidenceNetworkEntry[];
  eventSequence: string[];
  attachToPage: (page: Page) => void;
  recordEvent: (label: string) => void;
}

export const test = base.extend<{
  incident: CreatedIncident;
  evidence: EvidenceCollector;
}>({
  incident: async ({}, use, testInfo) => {
    const created = await apiCreateIncident(`E2E: ${testInfo.title}`, 'Commander');
    await use(created);
    await apiClearFaults();
    await apiCloseIncident(created.incident.id, created.sessionToken).catch(() => undefined);
  },
  evidence: async ({}, use, testInfo) => {
    const consoleErrors: string[] = [];
    const networkLog: EvidenceNetworkEntry[] = [];
    const eventSequence: string[] = [];

    const collector: EvidenceCollector = {
      consoleErrors,
      networkLog,
      eventSequence,
      attachToPage(page) {
        page.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('response', (res) => {
          networkLog.push({
            url: res.url(),
            method: res.request().method(),
            status: res.status(),
            timestamp: new Date().toISOString(),
          });
        });
      },
      recordEvent(label) {
        eventSequence.push(`${new Date().toISOString()} ${label}`);
      },
    };

    await use(collector);

    await testInfo.attach('console-errors', {
      body: Buffer.from(JSON.stringify(consoleErrors), 'utf-8'),
      contentType: 'application/json',
    });
    await testInfo.attach('network-log', {
      body: Buffer.from(JSON.stringify(networkLog), 'utf-8'),
      contentType: 'application/json',
    });
    await testInfo.attach('event-sequence', {
      body: Buffer.from(JSON.stringify(eventSequence), 'utf-8'),
      contentType: 'application/json',
    });
  },
});

export { expect };
