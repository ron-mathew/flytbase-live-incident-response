import { useFreshness } from '../hooks/useFreshness';
import { useTelemetryStore } from '../store/telemetry.store';
import { telemetryFreshnessTestId } from '../testids';

function fmt(v: number | undefined, unit: string, digits = 1): string {
  return v === undefined || Number.isNaN(v) ? '—' : `${v.toFixed(digits)} ${unit}`;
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
      <section className="panel">
        <h2 className="panel-title">Drone Telemetry</h2>
        <div className="muted">Select an assigned drone to monitor telemetry.</div>
      </section>
    );
  }

  const rows = [
    {
      label: 'Heartbeat',
      value: data?.heartbeat ? (data.heartbeat.connected ? 'ok' : 'lost') : '—',
      testKey: 'heartbeat',
      freshness: hbFresh,
    },
    {
      label: 'Battery',
      value: fmt(data?.battery?.percent, '%', 0),
      testKey: 'battery',
      freshness: batteryFresh,
    },
    {
      label: 'Altitude',
      value: fmt(data?.global_position?.position.height, 'm'),
      testKey: 'altitude',
      freshness: posFresh,
    },
    {
      label: 'H-Speed',
      value: fmt(data?.global_position?.speed.horizontal, 'm/s'),
      testKey: 'h_speed',
      freshness: posFresh,
    },
    {
      label: 'Heading',
      value: fmt(data?.attitude?.yaw, '°', 0),
      testKey: 'attitude',
      freshness: attitudeFresh,
    },
    {
      label: 'Flight Status',
      value: data?.flight_status?.flight_status ?? 'unknown',
      testKey: 'flight_status',
      freshness: statusFresh,
    },
  ];

  return (
    <section className="panel">
      <h2 className="panel-title">
        <span>Telemetry · {droneId}</span>
      </h2>
      <dl className="telemetry">
        {rows.map((r) => (
          <div key={r.label} className="telemetry-row telemetry-row-fresh">
            <dt>{r.label}</dt>
            <dd className="telemetry-val-group">
              <span>{r.value}</span>
              <span
                className={`freshness-badge freshness-${r.freshness}`}
                data-testid={telemetryFreshnessTestId(droneId, r.testKey)}
              >
                {r.freshness}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
