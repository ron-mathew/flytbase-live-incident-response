import { beforeEach, describe, expect, it } from 'vitest';
import { useIncidentStore } from './incident.store';

describe('incident store', () => {
  beforeEach(() => {
    useIncidentStore.getState().reset();
  });

  it('applies snapshots, deduplicates messages/events, and immediately removes unassigned drones', () => {
    const store = useIncidentStore.getState();
    store.applySnapshot({
      incident: {
        id: 'inc-1',
        name: 'Alpha',
        description: '',
        status: 'active',
        created_at: 1000,
        closed_at: null,
        invite_token: 'inv-1',
        creator_id: 'p-1',
      },
      participants: [
        {
          id: 'p-1',
          incident_id: 'inc-1',
          display_name: 'Alice',
          role: 'commander',
          joined_at: 1000,
          left_at: null,
          last_seen: 1000,
          connected: true,
        },
      ],
      messages: [],
      observations: [],
      events: [],
      assignedDroneIds: ['drone-1', 'drone-2'],
      lastSeq: 1,
    });

    const msg = {
      id: 'm-1',
      incident_id: 'inc-1',
      sender_id: 'p-1',
      sender_name: 'Alice',
      recipient_id: null,
      content: 'Hello team',
      created_at: 1200,
    };
    store.addMessage(msg);
    store.addMessage(msg);
    expect(useIncidentStore.getState().messages).toHaveLength(1);

    store.setParticipantOffline('p-1');
    expect(useIncidentStore.getState().participants[0].connected).toBe(false);

    store.upsertParticipantOnline('p-1');
    expect(useIncidentStore.getState().participants[0].connected).toBe(true);

    store.removeAssignedDrone('drone-1');
    expect(useIncidentStore.getState().assignedDroneIds).toEqual(['drone-2']);
  });
});
