import { useFreshness } from '../hooks/useFreshness';
import { useTelemetryStore } from '../store/telemetry.store';
import { telemetryFreshnessTestId } from '../testids';

function fmt(v: number | undefined, unit: string, digits = 1): string {
  return v === undefined || !Number.isFinite(v) ? '—' : `${v.toFixed(digits)} ${unit}`;
}

export interface IncidentTelemetryPanelProps {
  droneId: string | null;
}

export function IncidentTelemetryPanel({ droneId }: IncidentTelemetryPanelProps) {
  const data = useTelemetryStore((s) => (droneId ? s.data[droneId] : undefined));
  const batteryFresh = useFreshness(droneId ?? undefined, 'battery');
  const posFresh = useFreshness(droneId ?? undefined, 'global_position');
  const attitudeFresh = useFreshness(droneId ?? undefined, 'attitude');
  const statusFresh = useFreshness(droneId ?? undefined, 'flight_status');
  const hbFresh = useFreshness(droneId ?? undefined, 'heartbeat');

  if (!droneId) {
    return (
      <section className="panel incident-telemetry-panel">
        <h2 className="panel-title">Drone Telemetry</h2>
        <div className="muted empty-state">Select an assigned drone to monitor telemetry.</div>
      </section>
    );
  }

  const pos = data?.global_position;
  const rows = [
    { label: 'Heartbeat', value: data?.heartbeat ? (data.heartbeat.connected ? 'OK' : 'Lost') : '—', testKey: 'heartbeat', freshness: hbFresh },
    { label: 'Battery', value: fmt(data?.battery?.percent, '%', 0), testKey: 'battery', freshness: batteryFresh },
    { label: 'Altitude RLT', value: fmt(pos?.position.height, 'm'), testKey: 'altitude_rlt', freshness: posFresh },
    { label: 'Altitude AGL', value: fmt(pos?.position.height, 'm'), testKey: 'altitude_agl', freshness: posFresh },
    { label: 'Altitude ASL', value: fmt(pos?.position.elevation, 'm'), testKey: 'altitude_asl', freshness: posFresh },
    { label: 'H-Speed', value: fmt(pos?.speed.horizontal, 'm/s'), testKey: 'h_speed', freshness: posFresh },
    { label: 'V-Speed', value: fmt(pos?.speed.vertical, 'm/s'), testKey: 'v_speed', freshness: posFresh },
    { label: 'Heading', value: fmt(data?.attitude?.yaw, '°', 0), testKey: 'attitude', freshness: attitudeFresh },
    { label: 'Flight Status', value: data?.flight_status?.flight_status ?? '—', testKey: 'flight_status', freshness: statusFresh },
    // Wind comes from dock telemetry. Incident sockets intentionally authorize assigned drones only.
    { label: 'Wind', value: '—', testKey: 'wind', freshness: 'unavailable' as const },
    { label: 'Dist. from home', value: fmt(pos?.home_position.distance, 'm', 0), testKey: 'home_distance', freshness: posFresh },
  ];

  return (
    <section className="panel incident-telemetry-panel">
      <h2 className="panel-title"><span>Telemetry · {droneId}</span></h2>
      <dl className="telemetry incident-telemetry">
        {rows.map((r) => (
          <div key={r.testKey} className="telemetry-row telemetry-row-fresh">
            <dt>{r.label}</dt>
            <dd className="telemetry-val-group">
              <span>{r.value}</span>
              <span className={`freshness-badge freshness-${r.freshness}`} data-testid={telemetryFreshnessTestId(droneId, r.testKey)}>
                {r.freshness}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
