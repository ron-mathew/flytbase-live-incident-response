import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const incidents = sqliteTable(
  'incidents',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    status: text('status', { enum: ['active', 'closed'] }).notNull().default('active'),
    created_at: integer('created_at').notNull(),
    closed_at: integer('closed_at'),
    invite_token: text('invite_token').notNull().unique(),
    // Deferred creator reference: populated inside the createIncident transaction after participant insert.
    creator_id: text('creator_id').notNull(),
  },
  (t) => [
    index('incidents_status_idx').on(t.status),
    index('incidents_created_at_idx').on(t.created_at),
  ]
);

export const participants = sqliteTable(
  'participants',
  {
    id: text('id').primaryKey(),
    incident_id: text('incident_id')
      .notNull()
      .references(() => incidents.id, { onDelete: 'restrict' }),
    display_name: text('display_name').notNull(),
    role: text('role', { enum: ['commander', 'responder', 'observer'] })
      .notNull()
      .default('responder'),
    session_token_hash: text('session_token_hash').notNull().unique(),
    joined_at: integer('joined_at').notNull(),
    left_at: integer('left_at'),
    last_seen: integer('last_seen').notNull(),
    connected: integer('connected').notNull().default(1),
  },
  (t) => [
    index('participants_incident_idx').on(t.incident_id),
    index('participants_token_hash_idx').on(t.session_token_hash),
    index('participants_active_idx').on(t.incident_id, t.left_at),
  ]
);

export const messages = sqliteTable(
  'messages',
  {
    id: text('id').primaryKey(),
    incident_id: text('incident_id')
      .notNull()
      .references(() => incidents.id, { onDelete: 'restrict' }),
    sender_id: text('sender_id')
      .notNull()
      .references(() => participants.id, { onDelete: 'restrict' }),
    recipient_id: text('recipient_id').references(() => participants.id, {
      onDelete: 'restrict',
    }),
    content: text('content').notNull(),
    created_at: integer('created_at').notNull(),
  },
  (t) => [
    index('messages_incident_idx').on(t.incident_id),
    index('messages_sender_idx').on(t.sender_id),
    index('messages_recipient_idx').on(t.recipient_id),
    index('messages_incident_created_at_idx').on(t.incident_id, t.created_at),
  ]
);

export const observations = sqliteTable(
  'observations',
  {
    id: text('id').primaryKey(),
    incident_id: text('incident_id')
      .notNull()
      .references(() => incidents.id, { onDelete: 'restrict' }),
    author_id: text('author_id')
      .notNull()
      .references(() => participants.id, { onDelete: 'restrict' }),
    content: text('content').notNull(),
    latitude: real('latitude'),
    longitude: real('longitude'),
    created_at: integer('created_at').notNull(),
  },
  (t) => [
    index('observations_incident_idx').on(t.incident_id),
    index('observations_author_idx').on(t.author_id),
  ]
);

export const incidentEvents = sqliteTable(
  'incident_events',
  {
    id: text('id').primaryKey(),
    incident_id: text('incident_id')
      .notNull()
      .references(() => incidents.id, { onDelete: 'restrict' }),
    seq: integer('seq').notNull(),
    kind: text('kind').notNull(),
    actor_id: text('actor_id'),
    payload: text('payload').notNull().default('{}'),
    created_at: integer('created_at').notNull(),
  },
  (t) => [
    index('incident_events_incident_seq_idx').on(t.incident_id, t.seq),
    uniqueIndex('incident_events_incident_seq_unique').on(t.incident_id, t.seq),
  ]
);

export const incidentDrones = sqliteTable(
  'incident_drones',
  {
    incident_id: text('incident_id')
      .notNull()
      .references(() => incidents.id, { onDelete: 'cascade' }),
    drone_id: text('drone_id').notNull(),
    assigned_at: integer('assigned_at').notNull(),
    assigned_by: text('assigned_by')
      .notNull()
      .references(() => participants.id, { onDelete: 'restrict' }),
  },
  (t) => [
    primaryKey({ columns: [t.incident_id, t.drone_id] }),
    index('incident_drones_incident_idx').on(t.incident_id),
  ]
);
