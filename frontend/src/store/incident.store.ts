import { create } from 'zustand';
import type {
  Incident,
  IncidentEvent,
  IncidentSnapshot,
  Message,
  Observation,
  Participant,
} from '@cockpit/protocol';

export type IncidentSocketStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface ParticipantLocation {
  participantId: string;
  latitude: number;
  longitude: number;
  timestamp: number;
}

export interface IncidentState {
  incident: Incident | null;
  participants: Participant[];
  messages: Message[];
  observations: Observation[];
  events: IncidentEvent[];
  assignedDroneIds: string[];
  participantLocations: Record<string, ParticipantLocation>;
  lastSeq: number;
  socketStatus: IncidentSocketStatus;
  currentParticipantId: string | null;
  error: string | null;

  applySnapshot: (snapshot: IncidentSnapshot) => void;
  setIncidentStatus: (status: Incident['status']) => void;
  setSocketStatus: (status: IncidentSocketStatus) => void;
  setCurrentParticipantId: (id: string | null) => void;
  setError: (error: string | null) => void;
  upsertParticipantOnline: (participantId: string) => void;
  setParticipantOffline: (participantId: string) => void;
  setParticipantLocation: (loc: ParticipantLocation) => void;
  addMessage: (message: Message) => void;
  addObservation: (observation: Observation) => void;
  addEvent: (event: IncidentEvent) => void;
  addAssignedDrone: (droneId: string) => void;
  removeAssignedDrone: (droneId: string) => void;
  reset: () => void;
}

const initialState = {
  incident: null,
  participants: [],
  messages: [],
  observations: [],
  events: [],
  assignedDroneIds: [],
  participantLocations: {},
  lastSeq: 0,
  socketStatus: 'disconnected' as IncidentSocketStatus,
  currentParticipantId: null,
  error: null,
};

export const useIncidentStore = create<IncidentState>((set) => ({
  ...initialState,

  applySnapshot(snapshot) {
    set({
      incident: snapshot.incident,
      participants: snapshot.participants,
      messages: snapshot.messages,
      observations: snapshot.observations,
      events: snapshot.events,
      assignedDroneIds: snapshot.assignedDroneIds,
      lastSeq: snapshot.lastSeq,
      error: null,
    });
  },

  setIncidentStatus(status) {
    set((s) => (s.incident ? { incident: { ...s.incident, status } } : s));
  },

  setSocketStatus(socketStatus) {
    set({ socketStatus });
  },

  setCurrentParticipantId(currentParticipantId) {
    set({ currentParticipantId });
  },

  setError(error) {
    set({ error });
  },

  upsertParticipantOnline(participantId) {
    set((s) => ({
      participants: s.participants.map((p) =>
        p.id === participantId ? { ...p, connected: true, last_seen: Date.now() } : p
      ),
    }));
  },

  setParticipantOffline(participantId) {
    set((s) => ({
      participants: s.participants.map((p) =>
        p.id === participantId ? { ...p, connected: false, last_seen: Date.now() } : p
      ),
    }));
  },

  setParticipantLocation(loc) {
    set((s) => ({
      participantLocations: {
        ...s.participantLocations,
        [loc.participantId]: loc,
      },
    }));
  },

  addMessage(message) {
    set((s) => {
      if (s.messages.some((m) => m.id === message.id)) return s;
      return { messages: [...s.messages, message] };
    });
  },

  addObservation(observation) {
    set((s) => {
      if (s.observations.some((o) => o.id === observation.id)) return s;
      return { observations: [...s.observations, observation] };
    });
  },

  addEvent(event) {
    set((s) => {
      if (s.events.some((e) => e.id === event.id)) return s;
      return {
        events: [...s.events, event],
        lastSeq: Math.max(s.lastSeq, event.seq),
      };
    });
  },

  addAssignedDrone(droneId) {
    set((s) =>
      s.assignedDroneIds.includes(droneId)
        ? s
        : { assignedDroneIds: [...s.assignedDroneIds, droneId] }
    );
  },

  removeAssignedDrone(droneId) {
    set((s) => ({
      assignedDroneIds: s.assignedDroneIds.filter((id) => id !== droneId),
    }));
  },

  reset() {
    set(initialState);
  },
}));
