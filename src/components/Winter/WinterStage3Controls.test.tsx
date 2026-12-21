import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AuthBackendUser } from '../../auth/AuthBackend';
import { WinterStage3Controls } from './WinterStage3Controls';
import { submitFeedback } from '../../lib/feedbackClient';

jest.mock('../../config/feedback', () => ({ isFeedbackEnabled: () => true }));
jest.mock('../../lib/feedbackClient', () => ({
  FeedbackSubmitError: class FeedbackSubmitError extends Error {},
  submitFeedback: jest.fn().mockResolvedValue('feedback-id'),
}));

const user = { uid: 'test-user', getIdToken: jest.fn() } as unknown as AuthBackendUser;

describe('WinterStage3Controls', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.mocked(submitFeedback).mockClear();
  });

  it('shows the optional preference prompt once and dismisses it without blocking the map', () => {
    const onLayoutChange = jest.fn();
    const { rerender } = render(<WinterStage3Controls layout="sidebar" onLayoutChange={onLayoutChange} user={user} />);
    expect(screen.getByRole('heading', { name: 'Which Winter layout do you prefer?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss layout feedback' }));
    expect(screen.queryByRole('heading', { name: 'Which Winter layout do you prefer?' })).not.toBeInTheDocument();
    expect(localStorage.getItem('gfc-winter-layout-feedback-v1')).toBe('1');
    rerender(<WinterStage3Controls layout="bottom" onLayoutChange={onLayoutChange} user={user} />);
    expect(screen.queryByRole('heading', { name: 'Which Winter layout do you prefer?' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Winter layout' })).toBeInTheDocument();
  });

  it('submits the selected preference through the existing feedback client', async () => {
    render(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={user} />);
    fireEvent.click(screen.getByRole('button', { name: 'Prefer bottom tabs' }));
    await waitFor(() => expect(submitFeedback).toHaveBeenCalledWith(user, {
      category: 'idea',
      message: 'Winter layout preference: bottom.',
      contactOk: false,
      page: window.location.pathname,
    }));
    expect(localStorage.getItem('gfc-winter-layout-feedback-v1')).toBe('1');
    expect(screen.queryByRole('heading', { name: 'Which Winter layout do you prefer?' })).not.toBeInTheDocument();
  });

  it('hides the prompt when the user signs out without recording a dismissal', async () => {
    const { rerender } = render(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={user} />);
    expect(screen.getByRole('heading', { name: 'Which Winter layout do you prefer?' })).toBeInTheDocument();
    rerender(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={null} />);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Which Winter layout do you prefer?' })).not.toBeInTheDocument());
    expect(localStorage.getItem('gfc-winter-layout-feedback-v1')).toBeNull();
  });

  it('leaves the switch to the bottom layout header and keeps the prompt below it', () => {
    const { rerender } = render(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={null} />);
    const controls = screen.getByTestId('winter-layout-controls');
    expect(controls).toHaveClass('top-[calc(var(--app-header-height,64px)+0.5rem)]');
    expect(screen.getByRole('group', { name: 'Winter layout' })).toBeInTheDocument();
    rerender(<WinterStage3Controls layout="bottom" onLayoutChange={jest.fn()} user={null} showSwitch={false} />);
    expect(screen.queryByRole('group', { name: 'Winter layout' })).not.toBeInTheDocument();
    expect(controls).toHaveClass('top-[calc(var(--app-header-height,64px)+4.5rem)]');
  });

  it('keeps the prompt closable while a preference submission is in flight', async () => {
    jest.mocked(submitFeedback).mockImplementationOnce(() => new Promise(() => undefined));
    render(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={user} />);
    fireEvent.click(screen.getByRole('button', { name: 'Prefer bottom tabs' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss layout feedback' }));
    expect(screen.queryByRole('heading', { name: 'Which Winter layout do you prefer?' })).not.toBeInTheDocument();
  });

  it('keeps the error when the same account is handed back as a new object', async () => {
    jest.mocked(submitFeedback).mockRejectedValueOnce(new Error('failed'));
    const { rerender } = render(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={user} />);
    fireEvent.click(screen.getByRole('button', { name: 'Prefer bottom tabs' }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    rerender(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={{ ...user }} />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('does not mark the prompt seen for the next account when a signed-out request finishes late', async () => {
    let resolveSubmission: (value: string) => void = () => undefined;
    jest.mocked(submitFeedback).mockImplementationOnce(() => new Promise((resolve) => { resolveSubmission = resolve; }));
    const otherUser = { uid: 'other-user', getIdToken: jest.fn() } as unknown as AuthBackendUser;
    const { rerender } = render(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={user} />);
    fireEvent.click(screen.getByRole('button', { name: 'Prefer bottom tabs' }));
    rerender(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={otherUser} />);
    await act(async () => { resolveSubmission('feedback-id'); });
    expect(localStorage.getItem('gfc-winter-layout-feedback-v1')).toBeNull();
    expect(screen.getByRole('button', { name: 'Prefer bottom tabs' })).toBeEnabled();
  });

  it('clears a prior submission error when another account becomes eligible', async () => {
    const otherUser = { uid: 'other-user', getIdToken: jest.fn() } as unknown as AuthBackendUser;
    jest.mocked(submitFeedback).mockRejectedValueOnce(new Error('first account failed'));
    const { rerender } = render(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={user} />);
    fireEvent.click(screen.getByRole('button', { name: 'Prefer bottom tabs' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not send feedback. Try again.'));
    rerender(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={null} />);
    rerender(<WinterStage3Controls layout="sidebar" onLayoutChange={jest.fn()} user={otherUser} />);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});
