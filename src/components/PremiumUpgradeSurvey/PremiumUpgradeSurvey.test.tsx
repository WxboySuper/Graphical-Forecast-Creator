import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import PremiumUpgradeSurveyPrompt from './PremiumUpgradeSurveyPrompt';
import { setTelemetryConsent } from '../../lib/telemetry';
import { PREMIUM_UPGRADE_SURVEY_CATEGORY } from '../../config/feedback';
import {
  getPremiumUpgradeSurveyStatus,
  setPremiumUpgradeSurveyStatus,
  startPremiumUpgradeSurveyGrace,
} from '../../lib/premiumUpgradeSurveyState';

const mockUseAuth = jest.fn();
jest.mock('../../auth/AuthProvider', () => ({ useAuth: () => mockUseAuth() }));

const mockUseEntitlement = jest.fn();
jest.mock('../../billing/EntitlementProvider', () => ({ useEntitlement: () => mockUseEntitlement() }));

const mockSubmit = jest.fn();
jest.mock('../../lib/feedbackClient', () => ({
  ...jest.requireActual('../../lib/feedbackClient'),
  submitFeedback: (...args: unknown[]) => mockSubmit(...args),
}));

jest.mock('../../config/feedback', () => ({
  ...jest.requireActual('../../config/feedback'),
  isFeedbackEnabled: () => true,
}));

const globals = globalThis as typeof globalThis & { __GFC_FEEDBACK_API_URL__?: string };

const premiumUser = { uid: 'user-premium', getIdToken: async () => 'token' };
const signedInPremium = { status: 'signed_in', user: premiumUser };

const renderPrompt = (blocked = false) =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <PremiumUpgradeSurveyPrompt blocked={blocked} />
    </MemoryRouter>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  setTelemetryConsent('denied');
  globals.__GFC_FEEDBACK_API_URL__ = 'https://feedback.example';
  mockUseAuth.mockReturnValue(signedInPremium);
  mockUseEntitlement.mockReturnValue({
    premiumActive: true,
    entitlementStatus: 'premium',
  });
  mockSubmit.mockResolvedValue('entry-id');
});

describe('PremiumUpgradeSurveyPrompt', () => {
  test('shows for a Premium user who has not seen the survey', async () => {
    renderPrompt();
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(screen.getByText(/why'd you upgrade/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/your answer/i)).toBeInTheDocument();
  });

  test('does not show for signed-out users', async () => {
    mockUseAuth.mockReturnValue({ status: 'signed_out', user: null });
    renderPrompt();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('does not show for free users', async () => {
    mockUseEntitlement.mockReturnValue({
      premiumActive: false,
      entitlementStatus: 'free',
    });
    renderPrompt();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('does not show again after dismiss', async () => {
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(getPremiumUpgradeSurveyStatus('user-premium')).toBe('dismissed');
    renderPrompt();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('does not show again after submit', async () => {
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/your answer/i), {
      target: { value: 'I wanted cloud saves for my forecasts.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(getPremiumUpgradeSurveyStatus('user-premium')).toBe('submitted');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    renderPrompt();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('submit calls the feedback client with survey category and message only in the submission fields', async () => {
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    const answer = 'Cloud sync and custom products are worth it.';
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: answer } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    const [, submission] = mockSubmit.mock.calls[0];
    expect(submission).toEqual({
      category: PREMIUM_UPGRADE_SURVEY_CATEGORY,
      message: answer,
      contactOk: false,
      page: '/',
    });
  });

  test('stays hidden while another blocking modal is open', async () => {
    renderPrompt(true);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('stays hidden during post-upgrade grace', async () => {
    startPremiumUpgradeSurveyGrace('user-premium', Date.now() + 60_000);
    renderPrompt();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('respects an existing dismissed status in storage', async () => {
    setPremiumUpgradeSurveyStatus('user-premium', 'dismissed');
    renderPrompt();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});