import { Router } from 'express';
import type Database from 'better-sqlite3';
import type { Message } from '@cockpit/protocol';
import {
  getAuthContext,
  requireActiveIncident,
  requireParticipant,
} from '../auth/middleware.js';
import { createMessage, listMessages } from './service.js';

export interface MessagesRouterDeps {
  db: Database.Database;
  onMessageCreated: (message: Message) => void;
}

export function messagesRouter(deps: MessagesRouterDeps): Router {
  const r = Router({ mergeParams: true });
  const auth = requireParticipant(deps.db);

  r.get('/:id/messages', auth, (req, res) => {
    const { participant } = getAuthContext(res);
    res.json({ messages: listMessages(deps.db, req.params.id, participant.id) });
  });

  r.post('/:id/messages', auth, requireActiveIncident, (req, res) => {
    const body = req.body as Record<string, unknown>;
    if (typeof body?.content !== 'string' || body.content.trim().length === 0) {
      res.status(400).json({ error: 'content is required' });
      return;
    }
    if (body.recipientId !== undefined && body.recipientId !== null && typeof body.recipientId !== 'string') {
      res.status(400).json({ error: 'recipientId must be a string or null' });
      return;
    }

    const { participant } = getAuthContext(res);
    const result = createMessage(deps.db, {
      incidentId: req.params.id,
      senderId: participant.id,
      senderName: participant.display_name,
      recipientId: typeof body.recipientId === 'string' ? body.recipientId : null,
      content: body.content.trim(),
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    deps.onMessageCreated(result.message);
    res.status(201).json({ message: result.message });
  });

  return r;
}
