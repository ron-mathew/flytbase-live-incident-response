import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Message } from '@cockpit/protocol';
import { appendEvent } from '../events/service.js';

export interface CreateMessageInput {
  incidentId: string;
  senderId: string;
  senderName: string;
  recipientId?: string | null;
  content: string;
}

export function createMessage(
  db: Database.Database,
  input: CreateMessageInput
): { ok: true; message: Message } | { ok: false; status: number; error: string } {
  const recipientId = input.recipientId ?? null;

  if (recipientId !== null) {
    const target = db
      .prepare('SELECT id FROM participants WHERE id = ? AND incident_id = ?')
      .get(recipientId, input.incidentId) as { id: string } | undefined;
    if (!target) {
      return { ok: false, status: 404, error: 'recipient not found in incident' };
    }
  }

  const tx = db.transaction(() => {
    const id = randomUUID();
    const now = Date.now();
    db.prepare(
      `INSERT INTO messages (id, incident_id, sender_id, recipient_id, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, input.incidentId, input.senderId, recipientId, input.content, now);

    appendEvent(db, input.incidentId, 'message_sent', input.senderId, {
      messageId: id,
      recipientId,
    });

    const message: Message = {
      id,
      incident_id: input.incidentId,
      sender_id: input.senderId,
      sender_name: input.senderName,
      recipient_id: recipientId,
      content: input.content,
      created_at: now,
    };

    return message;
  });

  return { ok: true, message: tx() };
}

export function listMessages(
  db: Database.Database,
  incidentId: string,
  participantId: string
): Message[] {
  return db
    .prepare(
      `SELECT m.id, m.incident_id, m.sender_id, p.display_name AS sender_name,
              m.recipient_id, m.content, m.created_at
       FROM messages m
       JOIN participants p ON p.id = m.sender_id
       WHERE m.incident_id = ?
         AND (m.recipient_id IS NULL OR m.sender_id = ? OR m.recipient_id = ?)
       ORDER BY m.created_at ASC`
    )
    .all(incidentId, participantId, participantId) as Message[];
}
