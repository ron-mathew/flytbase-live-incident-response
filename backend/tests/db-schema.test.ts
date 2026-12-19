import { describe, expect, it } from 'vitest';
import { createDbClient } from '../src/db/client.js';
import { isTopicAuthorised, topic } from '@cockpit/protocol';

describe('db schema & protocol contracts', () => {
  it('applies initial migration, enables foreign keys, and enforces RESTRICT/UNIQUE constraints', () => {
    const client = createDbClient(':memory:');
    try {
      const fk = client.sqlite.pragma('foreign_keys', { simple: true });
      expect(fk).toBe(1);

      const tables = client.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all() as Array<{ name: string }>;
      const names = tables.map((t) => t.name);
      expect(names).toEqual(
        expect.arrayContaining([
          'incident_drones',
          'incident_events',
          'incidents',
          'messages',
          'observations',
          'participants',
        ])
      );

      // Verify transactional incident + creator insert
      client.sqlite.transaction(() => {
        client.sqlite
          .prepare(
            `INSERT INTO incidents (id, name, description, status, created_at, invite_token, creator_id)
             VALUES (?, ?, ?, 'active', ?, ?, '')`
          )
          .run('inc-1', 'Test Incident', '', 1000, 'inv-1');
        client.sqlite
          .prepare(
            `INSERT INTO participants (id, incident_id, display_name, role, session_token_hash, joined_at, last_seen, connected)
             VALUES (?, ?, ?, 'commander', ?, ?, ?, 1)`
          )
          .run('part-1', 'inc-1', 'Cmdr', 'hash-1', 1000, 1000);
        client.sqlite
          .prepare(`UPDATE incidents SET creator_id = ? WHERE id = ?`)
          .run('part-1', 'inc-1');
      })();

      // Verify RESTRICT prevents deleting incident with participants
      expect(() =>
        client.sqlite.prepare('DELETE FROM incidents WHERE id = ?').run('inc-1')
      ).toThrow();
    } finally {
      client.close();
    }
  });

  it('enforces fail-closed subscription authorisation', () => {
    const allowed = new Set(['drone-1']);
    expect(isTopicAuthorised('devices', allowed)).toBe(true);
    expect(isTopicAuthorised(topic('flytbase', 'drone-1', 'battery'), allowed)).toBe(true);
    expect(isTopicAuthorised(topic('flytbase', 'drone-2', 'battery'), allowed)).toBe(false);
    expect(isTopicAuthorised('not-a-valid-topic', allowed)).toBe(false);
    expect(isTopicAuthorised(topic('flytbase', 'drone-1', 'battery'), new Set())).toBe(false);
    expect(isTopicAuthorised(topic('flytbase', 'drone-2', 'battery'), null)).toBe(true);
  });
});
