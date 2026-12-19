import { useState, type FormEvent } from 'react';
import type { Message, Participant } from '@cockpit/protocol';
import { TESTIDS } from '../testids';

export interface MessagePanelProps {
  messages: Message[];
  participants: Participant[];
  currentParticipantId: string | null;
  readOnly: boolean;
  onSend: (content: string, recipientId: string | null) => Promise<void>;
}

export function MessagePanel({
  messages,
  participants,
  currentParticipantId,
  readOnly,
  onSend,
}: MessagePanelProps) {
  const [content, setContent] = useState('');
  const [recipientId, setRecipientId] = useState<string>('');
  const [sending, setSending] = useState(false);

  const others = participants.filter((p) => p.id !== currentParticipantId && p.left_at === null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (!trimmed || readOnly || sending) return;
    setSending(true);
    try {
      await onSend(trimmed, recipientId || null);
      setContent('');
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="panel" data-testid={TESTIDS.messagePanel}>
      <h2 className="panel-title">
        <span>Messages</span>
      </h2>
      <div className="message-feed">
        {messages.length === 0 ? (
          <div className="muted">No messages yet.</div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`message-item ${m.recipient_id ? 'message-dm' : ''}`}>
              <div className="message-meta">
                <strong>{m.sender_name}</strong>
                {m.recipient_id && <span className="pill pill-dm">DM</span>}
                <span className="muted">{new Date(m.created_at).toLocaleTimeString()}</span>
              </div>
              <div className="message-body">{m.content}</div>
            </div>
          ))
        )}
      </div>
      {!readOnly && (
        <form className="incident-form" onSubmit={handleSubmit}>
          <select
            data-testid={TESTIDS.messageRecipient}
            value={recipientId}
            onChange={(e) => setRecipientId(e.target.value)}
            aria-label="Recipient"
          >
            <option value="">All (Group)</option>
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                DM: {p.display_name}
              </option>
            ))}
          </select>
          <input
            type="text"
            data-testid={TESTIDS.messageInput}
            placeholder="Type a message..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <button
            type="submit"
            className="btn-primary"
            data-testid={TESTIDS.messageSendBtn}
            disabled={sending || !content.trim()}
          >
            Send
          </button>
        </form>
      )}
    </section>
  );
}
