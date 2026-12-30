import { fireEvent, render, screen } from '@testing-library/react';
import { MigrationNotice } from './MigrationNotice';

const message = 'No saved GFC data was found for this sign-in email.';

describe('MigrationNotice', () => {
  beforeEach(() => window.localStorage.clear());

  it('reads as information, not an error alert', () => {
    render(<MigrationNotice message={message} userId="user-1" />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(message);
  });

  it('stays closed for that account after it is dismissed', () => {
    const { unmount } = render(<MigrationNotice message={message} userId="user-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
    expect(screen.queryByText(message)).not.toBeInTheDocument();

    unmount();
    render(<MigrationNotice message={message} userId="user-1" />);
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it('still shows for a different account on the same device', () => {
    window.localStorage.setItem('gfc.migrationNoticeDismissed.user-1', 'true');

    render(<MigrationNotice message={message} userId="user-2" />);

    expect(screen.getByText(message)).toBeInTheDocument();
  });
});
