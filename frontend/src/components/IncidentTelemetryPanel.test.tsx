import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { IncidentTelemetryPanel } from './IncidentTelemetryPanel';
import { useTelemetryStore } from '../store/telemetry.store';
import { useFreshnessStore } from '../store/freshness.store';

afterEach(() => {
  cleanup();
  useTelemetryStore.getState().reset();
  useFreshnessStore.getState().reset();
});

describe('IncidentTelemetryPanel', () => {
  it('maps Cockpit telemetry sources to operational fields and preserves source freshness', () => {
    const store = useTelemetryStore.getState();
    store.applyPayload('drone-1', 'heartbeat', { connected: true, system_time: 1000, device_heartbeat_timestamp: 1000 });
    store.applyPayload('drone-1', 'battery', { percent: 78, voltage: 25, temperature: 31, remaining_flight_time: 780 });
    store.applyPayload('drone-1', 'global_position', {
      position: { latitude: 1, longitude: 2, height: 30, elevation: 630, gps_satellites: 18 },
      speed: { horizontal: 10, vertical: -3 }, home_position: { latitude: 1, longitude: 2, distance: 42 }, timestamp: 1000,
    });
    store.applyPayload('drone-1', 'attitude', { roll: 0, pitch: 0, yaw: 271 });
    store.applyPayload('drone-1', 'flight_status', { flight_status: 'in_flight', mode: 'auto', in_air: true, armed: true });
    for (const attribute of ['heartbeat', 'battery', 'global_position', 'attitude', 'flight_status'] as const) {
      useFreshnessStore.getState().record('drone-1', attribute, Date.now());
    }

    render(<IncidentTelemetryPanel droneId="drone-1" />);
    for (const value of ['OK', '78 %', '630.0 m', '10.0 m/s', '-3.0 m/s', '271 °', 'in_flight', '42 m']) {
      expect(screen.getByText(value)).toBeInTheDocument();
    }
    expect(screen.getAllByText('30.0 m')).toHaveLength(2);
    expect(screen.getByText('Wind').parentElement).toHaveTextContent('—');
    expect(screen.getByTestId('freshness-drone-1-heartbeat')).toHaveTextContent('live');
    expect(screen.getByTestId('freshness-drone-1-wind')).toHaveTextContent('unavailable');
  });

  it('shows missing values as unavailable rather than zero', () => {
    render(<IncidentTelemetryPanel droneId="drone-1" />);
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.queryByText('0.0 m')).not.toBeInTheDocument();
    expect(screen.getByTestId('freshness-drone-1-battery')).toHaveTextContent('unavailable');
  });

  it('shows an assignment prompt when no drone is selected', () => {
    render(<IncidentTelemetryPanel droneId={null} />);
    expect(screen.getByText('Select an assigned drone to monitor telemetry.')).toBeInTheDocument();
  });
});
