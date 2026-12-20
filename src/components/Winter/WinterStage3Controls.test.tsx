import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
});
