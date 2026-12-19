import { useState } from 'react';
import { assignedDroneTestId, TESTIDS, unassignDroneTestId } from '../testids';

export interface IncidentDroneControlsProps {
  assignedDroneIds: string[];
  selectedDroneId: string | null;
  availableDroneIds: string[];
  isCommander: boolean;
  readOnly: boolean;
  onSelect: (droneId: string) => void;
  onAssign: (droneId: string) => Promise<void>;
  onUnassign: (droneId: string) => Promise<void>;
}

export function IncidentDroneControls({
  assignedDroneIds,
  selectedDroneId,
  availableDroneIds,
  isCommander,
  readOnly,
  onSelect,
  onAssign,
  onUnassign,
}: IncidentDroneControlsProps) {
  const [droneToAssign, setDroneToAssign] = useState('');
  const [busy, setBusy] = useState(false);

  const unassignedOptions = availableDroneIds.filter((id) => !assignedDroneIds.includes(id));

  const handleAssign = async () => {
    const id = droneToAssign.trim();
    if (!id || busy) return;
    setBusy(true);
    try {
      await onAssign(id);
      setDroneToAssign('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h2 className="panel-title">
        <span>Assigned Drones ({assignedDroneIds.length})</span>
      </h2>
      {assignedDroneIds.length === 0 ? (
        <div className="muted">No drones assigned to this incident.</div>
      ) : (
        <ul className="incident-list">
          {assignedDroneIds.map((droneId) => (
            <li
              key={droneId}
              className={`drone-row ${selectedDroneId === droneId ? 'selected' : ''}`}
              data-testid={assignedDroneTestId(droneId)}
            >
              <button
                type="button"
                className="drone-select-btn"
                onClick={() => onSelect(droneId)}
              >
                {droneId}
              </button>
              {isCommander && !readOnly && (
                <button
                  type="button"
                  className="btn-danger-sm"
                  data-testid={unassignDroneTestId(droneId)}
                  onClick={() => void onUnassign(droneId)}
                >
                  Unassign
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {isCommander && !readOnly && (
        <div className="assign-row">
          <select
            data-testid={TESTIDS.droneAssignSelect}
            value={droneToAssign}
            onChange={(e) => setDroneToAssign(e.target.value)}
            aria-label="Select drone to assign"
          >
            <option value="">Select drone…</option>
            {unassignedOptions.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn-primary"
            data-testid={TESTIDS.droneAssignBtn}
            disabled={busy || !droneToAssign}
            onClick={() => void handleAssign()}
          >
            Assign
          </button>
        </div>
      )}
    </section>
  );
}
