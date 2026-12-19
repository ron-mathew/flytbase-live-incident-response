import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { IncidentDroneControls } from './IncidentDroneControls';
import { MessagePanel } from './MessagePanel';
import { TESTIDS, unassignDroneTestId } from '../testids';

describe('incident UI components', () => {
  it('hides message composer in read-only mode', () => {
    render(
      <MessagePanel
        messages={[
          {
            id: 'm-1',
            incident_id: 'inc-1',
            sender_id: 'p-1',
            sender_name: 'Alice',
            recipient_id: null,
            content: 'Historical update',
            created_at: 1000,
          },
        ]}
        participants={[]}
        currentParticipantId={null}
        readOnly
        onSend={async () => undefined}
      />
    );

    expect(screen.getByText('Historical update')).toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.messageInput)).not.toBeInTheDocument();
  });

  it('allows commanders to unassign drones and hides controls when read-only', () => {
    const onUnassign = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <IncidentDroneControls
        assignedDroneIds={['drone-1']}
        selectedDroneId="drone-1"
        availableDroneIds={['drone-1', 'drone-2']}
        isCommander
        readOnly={false}
        onSelect={() => undefined}
        onAssign={async () => undefined}
        onUnassign={onUnassign}
      />
    );

    fireEvent.click(screen.getByTestId(unassignDroneTestId('drone-1')));
    expect(onUnassign).toHaveBeenCalledWith('drone-1');

    rerender(
      <IncidentDroneControls
        assignedDroneIds={['drone-1']}
        selectedDroneId="drone-1"
        availableDroneIds={['drone-1', 'drone-2']}
        isCommander
        readOnly
        onSelect={() => undefined}
        onAssign={async () => undefined}
        onUnassign={onUnassign}
      />
    );
    expect(screen.queryByTestId(unassignDroneTestId('drone-1'))).not.toBeInTheDocument();
  });
});
