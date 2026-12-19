import { Suspense, lazy, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { DeviceInfo, Observation } from '@cockpit/protocol';
import { apiFetch } from '../api/client';
import {
  clearSessionToken,
  getStoredSessionToken,
  incidentsApi,
} from '../api/incidents';
import { IncidentDroneControls } from '../components/IncidentDroneControls';
import { IncidentHeader } from '../components/IncidentHeader';
import { IncidentTelemetryPanel } from '../components/IncidentTelemetryPanel';
import { IncidentTimeline } from '../components/IncidentTimeline';
import { IncidentVideoTile } from '../components/IncidentVideoTile';
import { MessagePanel } from '../components/MessagePanel';
import { ObservationPanel } from '../components/ObservationPanel';
import { ParticipantList } from '../components/ParticipantList';
import { useIncidentSocket } from '../hooks/useIncidentSocket';
import { useIncidentStore } from '../store/incident.store';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';

const CesiumMap = lazy(() =>
  import('../components/CesiumMap').then((m) => ({ default: m.CesiumMap }))
);

export function IncidentRoomPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const sessionToken = id ? getStoredSessionToken(id) : null;

  const incident = useIncidentStore((s) => s.incident);
  const participants = useIncidentStore((s) => s.participants);
  const messages = useIncidentStore((s) => s.messages);
  const observations = useIncidentStore((s) => s.observations);
  const events = useIncidentStore((s) => s.events);
  const assignedDroneIds = useIncidentStore((s) => s.assignedDroneIds);
  const participantLocations = useIncidentStore((s) => s.participantLocations);
  const socketStatus = useIncidentStore((s) => s.socketStatus);
  const currentParticipantId = useIncidentStore((s) => s.currentParticipantId);
  const error = useIncidentStore((s) => s.error);

  const selectedDroneId = useTelemetryStore((s) => s.selectedDeviceId);
  const selectDrone = useTelemetryStore((s) => s.select);
  const panToDrone = useTelemetryStore((s) => s.panTo);

  const [availableDroneIds, setAvailableDroneIds] = useState<string[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedObs, setSelectedObs] = useState<Observation | null>(null);

  const socket = useIncidentSocket(id, sessionToken);

  useEffect(() => {
    if (!id || !sessionToken) return;
    let active = true;
    incidentsApi
      .rejoin(id, sessionToken)
      .then((res) => {
        if (!active) return;
        useIncidentStore.getState().setCurrentParticipantId(res.participantId);
      })
      .catch(() => {
        // Fallback: load read-only history if incident is closed
      });
    incidentsApi
      .history(id, sessionToken)
      .then((snap) => {
        if (!active) return;
        useIncidentStore.getState().applySnapshot(snap);
      })
      .catch((err) => {
        if (!active) return;
        useIncidentStore.getState().setError((err as Error).message);
      });
    apiFetch<{ devices: DeviceInfo[] }>('/api/devices')
      .then((res) => {
        if (!active) return;
        setAvailableDroneIds(res.devices.filter((d) => d.type === 'drone').map((d) => d.id));
      })
      .catch(() => undefined);

    return () => {
      active = false;
      useIncidentStore.getState().reset();
    };
  }, [id, sessionToken]);

  if (!id || !sessionToken) {
    return (
      <div className="page-shell">
        <section className="panel join-card">
          <h2 className="panel-title">Session Required</h2>
          <p className="muted">Join this incident with an invite link to access the live room.</p>
          <Link className="btn-primary" to={id ? `/incidents/${id}/join` : '/incidents'}>
            Go to Join Page
          </Link>
        </section>
      </div>
    );
  }

  const currentParticipant = participants.find((p) => p.id === currentParticipantId);
  const isCreator = !!incident && incident.creator_id === currentParticipantId;
  const isCommander = currentParticipant?.role === 'commander' || isCreator;
  const readOnly = incident?.status !== 'active';
  const activeDroneId =
    selectedDroneId && assignedDroneIds.includes(selectedDroneId)
      ? selectedDroneId
      : assignedDroneIds[0] ?? null;

  const handleClose = async () => {
    if (!id) return;
    setActionError(null);
    try {
      await incidentsApi.close(id, sessionToken);
      useIncidentStore.getState().setIncidentStatus('closed');
    } catch (e) {
      setActionError((e as Error).message);
    }
  };

  const handleLeave = async () => {
    if (!id) return;
    try {
      socket.leaveIncident();
      await incidentsApi.leave(id, sessionToken).catch(() => undefined);
    } finally {
      clearSessionToken(id);
      navigate('/incidents');
    }
  };

  const handleSendMessage = async (content: string, recipientId: string | null) => {
    setActionError(null);
    const ack = await socket.sendMessage(content, recipientId);
    if (!ack.ok) {
      const res = await incidentsApi.sendMessage(id, sessionToken, { content, recipientId });
      useIncidentStore.getState().addMessage(res.message);
    }
  };

  const handleCreateObservation = async (input: {
    content: string;
    latitude: number | null;
    longitude: number | null;
  }) => {
    setActionError(null);
    const res = await incidentsApi.createObservation(id, sessionToken, input);
    useIncidentStore.getState().addObservation(res.observation);
  };

  const handleAssignDrone = async (droneId: string) => {
    setActionError(null);
    try {
      await incidentsApi.assignDrone(id, sessionToken, droneId);
      useIncidentStore.getState().addAssignedDrone(droneId);
    } catch (e) {
      setActionError((e as Error).message);
    }
  };

  const handleUnassignDrone = async (droneId: string) => {
    setActionError(null);
    try {
      await incidentsApi.unassignDrone(id, sessionToken, droneId);
      useIncidentStore.getState().removeAssignedDrone(droneId);
    } catch (e) {
      setActionError((e as Error).message);
    }
  };

  return (
    <div className="incident-room">
      {incident ? (
        <IncidentHeader
          incident={incident}
          socketStatus={socketStatus}
          isCreator={isCreator}
          onClose={() => void handleClose()}
          onLeave={() => void handleLeave()}
        />
      ) : (
        <header className="incident-header">
          <div className="incident-header-left">
            <Link className="incident-back" to="/incidents">
              ← Incidents
            </Link>
            <h1 className="incident-title">Loading incident…</h1>
          </div>
        </header>
      )}

      {(error || actionError) && <div className="error-banner">{actionError ?? error}</div>}

      <div className="incident-grid">
        <aside className="incident-col">
          <IncidentDroneControls
            assignedDroneIds={assignedDroneIds}
            selectedDroneId={activeDroneId}
            availableDroneIds={availableDroneIds}
            isCommander={isCommander}
            readOnly={readOnly}
            onSelect={(droneId) => {
              selectDrone(droneId);
              panToDrone(droneId);
            }}
            onAssign={handleAssignDrone}
            onUnassign={handleUnassignDrone}
          />
          <IncidentTelemetryPanel droneId={activeDroneId} />
          <ParticipantList
            participants={participants}
            currentParticipantId={currentParticipantId}
          />
        </aside>

        <main className="incident-map-col">
          <div className="incident-map-wrap">
            <Suspense fallback={<div className="map-loading">Loading map…</div>}>
              <CesiumMap
                participants={participants}
                participantLocations={participantLocations}
                observations={observations}
                onSelectObservation={setSelectedObs}
              />
            </Suspense>
            {selectedObs && (
              <div className="obs-detail-card" data-testid={TESTIDS.observationDetailCard}>
                <div className="obs-detail-header">
                  <strong>{selectedObs.author_name}</strong>
                  <button
                    type="button"
                    className="btn-danger-sm"
                    onClick={() => setSelectedObs(null)}
                  >
                    Close
                  </button>
                </div>
                <div className="message-body">{selectedObs.content}</div>
                <div className="muted observation-coords">
                  {new Date(selectedObs.created_at).toLocaleString()}
                  {selectedObs.latitude !== null && selectedObs.longitude !== null
                    ? ` · ${selectedObs.latitude.toFixed(5)}, ${selectedObs.longitude.toFixed(5)}`
                    : ''}
                </div>
              </div>
            )}
            <IncidentVideoTile droneId={activeDroneId} />
          </div>
        </main>

        <aside className="incident-col">
          <MessagePanel
            messages={messages}
            participants={participants}
            currentParticipantId={currentParticipantId}
            readOnly={readOnly}
            onSend={handleSendMessage}
          />
          <ObservationPanel
            observations={observations}
            readOnly={readOnly}
            onCreate={handleCreateObservation}
          />
          <IncidentTimeline events={events} />
        </aside>
      </div>
    </div>
  );
}
