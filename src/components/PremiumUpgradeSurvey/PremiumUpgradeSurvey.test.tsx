import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import PremiumUpgradeSurveyPrompt from './PremiumUpgradeSurveyPrompt';
import { setTelemetryConsent } from '../../lib/telemetry';
import { PREMIUM_UPGRADE_SURVEY_CATEGORY } from '../../config/feedback';
import {
  PREMIUM_UPGRADE_SURVEY_PREVIEW_KEY,
  getPremiumUpgradeSurveyStatus,
  getPremiumUpgradeSurveyStatusKey,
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
const freeEntitlement = { premiumActive: false, entitlementStatus: 'free', effectiveSource: 'none' };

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
  window.history.replaceState({}, '', '/');
  setTelemetryConsent('denied');
  globals.__GFC_FEEDBACK_API_URL__ = 'https://feedback.example';
  mockUseAuth.mockReturnValue(signedInPremium);
  mockUseEntitlement.mockReturnValue({
    premiumActive: true,
    entitlementStatus: 'premium',
    effectiveSource: 'stripe',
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

  test.each([
    [
      'signed-out users',
      () => {
        mockUseAuth.mockReturnValue({ status: 'signed_out', user: null });
      },
    ],
    [
      'free users',
      () => {
        mockUseEntitlement.mockReturnValue({
          premiumActive: false,
          entitlementStatus: 'free',
          effectiveSource: 'none',
        });
      },
    ],
  ])('does not show for %s', async (_label, configure) => {
    configure();
    renderPrompt();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('does not show again after dismiss', async () => {
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Don't ask again" }));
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

  test('starts grace and suppresses survey when premium activates mid-session', async () => {
    jest.useFakeTimers();
    mockUseEntitlement.mockReturnValue({
      premiumActive: false,
      entitlementStatus: 'free',
      effectiveSource: 'none',
    });
    const view = render(
      <MemoryRouter initialEntries={['/']}>
        <PremiumUpgradeSurveyPrompt blocked={false} />
      </MemoryRouter>,
    );
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    mockUseEntitlement.mockReturnValue({
      premiumActive: true,
      entitlementStatus: 'premium',
      effectiveSource: 'stripe',
    });
    view.rerender(
      <MemoryRouter initialEntries={['/']}>
        <PremiumUpgradeSurveyPrompt blocked={false} />
      </MemoryRouter>,
    );
    await act(async () => {
      jest.advanceTimersByTime(2_000);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    jest.useRealTimers();
  });

  test('unmounts the dialog immediately when survey becomes ineligible', async () => {
    const view = render(
      <MemoryRouter initialEntries={['/']}>
        <PremiumUpgradeSurveyPrompt blocked={false} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    view.rerender(
      <MemoryRouter initialEntries={['/']}>
        <PremiumUpgradeSurveyPrompt blocked />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('does not submit on Enter when the answer is too short', async () => {
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    const answer = screen.getByLabelText(/your answer/i) as HTMLTextAreaElement;
    fireEvent.change(answer, { target: { value: 'short' } });
    const form = answer.form;
    expect(form).toBeTruthy();
    fireEvent.submit(form as HTMLFormElement);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  test('does not show when localStorage cannot persist survey status', async () => {
    const setItem = Storage.prototype.setItem;
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function mockSetItem(this: Storage, key: string, value: string) {
      if (key.startsWith('gfc-premium-upgrade-survey:')) {
        throw new Error('storage blocked');
      }
      return setItem.call(this, key, value);
    });
    renderPrompt();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    jest.restoreAllMocks();
  });

  test('respects an existing dismissed status in storage', async () => {
    setPremiumUpgradeSurveyStatus('user-premium', 'dismissed');
    renderPrompt();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('does not show for beta override Premium without a paid subscription', async () => {
    mockUseEntitlement.mockReturnValue({
      premiumActive: true,
      entitlementStatus: 'premium',
      effectiveSource: 'beta_override',
    });
    renderPrompt();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('shows for a second Premium account after the first dismisses without remounting layout', async () => {
    const secondUser = { uid: 'user-premium-b', getIdToken: async () => 'token-b' };
    const { rerender } = render(
      <MemoryRouter initialEntries={['/']}>
        <PremiumUpgradeSurveyPrompt blocked={false} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Don't ask again" }));
    expect(getPremiumUpgradeSurveyStatus('user-premium')).toBe('dismissed');

    mockUseAuth.mockReturnValue({ status: 'signed_in', user: secondUser });
    rerender(
      <MemoryRouter initialEntries={['/']}>
        <PremiumUpgradeSurveyPrompt blocked={false} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(getPremiumUpgradeSurveyStatus('user-premium-b')).toBe('pending');
  });

  test('shows for a signed-in free user when the preview override is set', async () => {
    localStorage.setItem(PREMIUM_UPGRADE_SURVEY_PREVIEW_KEY, '1');
    mockUseEntitlement.mockReturnValue(freeEntitlement);
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/why'd you upgrade/i)).toBeInTheDocument();
  });

  test('shows again after dismissal when the preview override is set', async () => {
    localStorage.setItem(PREMIUM_UPGRADE_SURVEY_PREVIEW_KEY, '1');
    setPremiumUpgradeSurveyStatus('user-premium', 'dismissed');
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  test.each([
    ['a signed-out user with the preview key set to 1', { previewValue: '1', signedOut: true, blocked: false }],
    ['the preview key set to 0', { previewValue: '0', signedOut: false, blocked: false }],
    ['a blocking modal open with the preview key set to 1', { previewValue: '1', signedOut: false, blocked: true }],
  ])('does not show for %s', async (_label, setup) => {
    localStorage.setItem(PREMIUM_UPGRADE_SURVEY_PREVIEW_KEY, setup.previewValue);
    if (setup.signedOut) {
      mockUseAuth.mockReturnValue({ status: 'signed_out', user: null });
    }
    mockUseEntitlement.mockReturnValue(freeEntitlement);
    renderPrompt(setup.blocked);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('tags preview submissions from a free user so they can be excluded from results', async () => {
    localStorage.setItem(PREMIUM_UPGRADE_SURVEY_PREVIEW_KEY, '1');
    mockUseEntitlement.mockReturnValue(freeEntitlement);
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/your answer/i), {
      target: { value: 'I wanted cloud saves for my forecasts.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    const [, submission] = mockSubmit.mock.calls[0];
    expect(submission.category).toBe(PREMIUM_UPGRADE_SURVEY_CATEGORY);
    expect(submission.message).toBe('I wanted cloud saves for my forecasts. [Premium survey preview]');
  });

  test('preview URL parameter stores the override and is stripped from the URL', async () => {
    window.history.replaceState({}, '', '/?premiumSurveyPreview=1&keep=me');
    mockUseEntitlement.mockReturnValue(freeEntitlement);
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(localStorage.getItem('gfc.premiumSurvey.preview')).toBe('1');
    expect(new URLSearchParams(window.location.search).has('premiumSurveyPreview')).toBe(false);
    expect(new URLSearchParams(window.location.search).get('keep')).toBe('me');
  });

  test('introduces the survey with an eyebrow, lead-in, and plain privacy note', async () => {
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Premium survey')).toBeInTheDocument();
    const leadIn = screen.getByText(/thanks for upgrading to premium/i);
    expect(leadIn).toBeInTheDocument();
    expect(leadIn.textContent).toMatch(/one optional question/i);
    expect(leadIn.textContent).toMatch(/under a minute/i);
    expect(leadIn.textContent).not.toMatch(/either is fine/i);
    expect(leadIn.className).not.toContain('sr-only');
    expect(screen.getByText(/goes to the GFC team and isn't shown with your name or email/i)).toBeInTheDocument();
    expect(screen.getByText(/only use it to decide what to improve in Premium/i)).toBeInTheDocument();
    expect(screen.queryByText(/anonymous/i)).not.toBeInTheDocument();
  });

  test('wires dialog labelling to the title and lead-in description', async () => {
    renderPrompt();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleName(/why'd you upgrade/i);
    expect(dialog).toHaveAccessibleDescription(/thanks for upgrading/i);
    expect(screen.getByLabelText(/your answer/i)).toBeInTheDocument();
  });

  test('Not now closes without recording dismissal and the survey returns on remount', async () => {
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(getPremiumUpgradeSurveyStatus('user-premium')).toBe('pending');
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  test('closing with the dialog close button defers without recording dismissal', async () => {
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(getPremiumUpgradeSurveyStatus('user-premium')).toBe('pending');
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  test('a rapid second submit while sending does not create a duplicate entry', async () => {
    let resolveSubmit: (id: string) => void = () => undefined;
    mockSubmit.mockImplementationOnce(
      () => new Promise<string>((resolve) => { resolveSubmit = resolve; }),
    );
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/your answer/i), {
      target: { value: 'I wanted cloud saves for my forecasts.' },
    });
    const submitButton = screen.getByRole('button', { name: 'Submit' });
    fireEvent.click(submitButton);
    fireEvent.click(submitButton);
    expect(mockSubmit).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveSubmit('entry-id');
    });
  });

  test('footer actions wrap and dialog body can shrink at narrow widths', async () => {
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    const dismiss = screen.getByRole('button', { name: "Don't ask again" });
    // eslint-disable-next-line testing-library/no-node-access -- layout regression guard for narrow dialog widths
    expect(dismiss.parentElement?.className).toContain('flex-wrap');
    // eslint-disable-next-line testing-library/no-node-access -- layout regression guard for narrow dialog widths
    const scrollArea = screen.getByLabelText(/your answer/i).closest('div.overflow-y-auto');
    expect(scrollArea?.className).toContain('min-w-0');
  });

  test('closes when another tab records dismissal for this account', async () => {
    renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await act(async () => {
      setPremiumUpgradeSurveyStatus('user-premium', 'dismissed');
      window.dispatchEvent(new StorageEvent('storage', { key: getPremiumUpgradeSurveyStatusKey('user-premium') }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  test('a late submit completion for a previous account does not close the new account survey', async () => {
    let resolveSubmit: (id: string) => void = () => undefined;
    mockSubmit.mockImplementationOnce(() => new Promise<string>((resolve) => { resolveSubmit = resolve; }));
    const secondUser = { uid: 'user-premium-b', getIdToken: async () => 'token-b' };
    const { rerender } = renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: 'I wanted cloud saves for my forecasts.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    mockUseAuth.mockReturnValue({ status: 'signed_in', user: secondUser });
    rerender(<MemoryRouter initialEntries={['/']}><PremiumUpgradeSurveyPrompt blocked={false} /></MemoryRouter>);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await act(async () => { resolveSubmit('entry-id'); });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(getPremiumUpgradeSurveyStatus('user-premium')).toBe('submitted');
    expect(getPremiumUpgradeSurveyStatus('user-premium-b')).toBe('pending');
  });

  test('a late completion closes the survey when its account is current again', async () => {
    let resolveSubmit: (id: string) => void = () => undefined;
    mockSubmit.mockImplementationOnce(() => new Promise<string>((resolve) => { resolveSubmit = resolve; }));
    const firstUser = { uid: 'user-premium', getIdToken: async () => 'token-a' };
    const secondUser = { uid: 'user-premium-b', getIdToken: async () => 'token-b' };
    const { rerender } = renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: 'I wanted cloud saves for my forecasts.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    mockUseAuth.mockReturnValue({ status: 'signed_in', user: secondUser });
    rerender(<MemoryRouter initialEntries={['/']}><PremiumUpgradeSurveyPrompt blocked={false} /></MemoryRouter>);
    mockUseAuth.mockReturnValue({ status: 'signed_in', user: firstUser });
    rerender(<MemoryRouter initialEntries={['/']}><PremiumUpgradeSurveyPrompt blocked={false} /></MemoryRouter>);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await act(async () => { resolveSubmit('entry-id'); });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(getPremiumUpgradeSurveyStatus('user-premium')).toBe('submitted');
  });

  test('a late submit failure restores the answer when its account is current again', async () => {
    let rejectSubmit: (error: Error) => void = () => undefined;
    mockSubmit.mockImplementationOnce(() => new Promise<string>((_resolve, reject) => { rejectSubmit = reject; }));
    const firstUser = { uid: 'user-premium', getIdToken: async () => 'token-a' };
    const secondUser = { uid: 'user-premium-b', getIdToken: async () => 'token-b' };
    const { rerender } = renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    const answer = 'I wanted cloud saves for my forecasts.';
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: answer } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

    mockUseAuth.mockReturnValue({ status: 'signed_in', user: secondUser });
    rerender(<MemoryRouter initialEntries={['/']}><PremiumUpgradeSurveyPrompt blocked={false} /></MemoryRouter>);
    mockUseAuth.mockReturnValue({ status: 'signed_in', user: firstUser });
    rerender(<MemoryRouter initialEntries={['/']}><PremiumUpgradeSurveyPrompt blocked={false} /></MemoryRouter>);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    await act(async () => { rejectSubmit(new Error('Network error')); });
    expect(await screen.findByText('Feedback could not be sent right now. Please try again.')).toBeInTheDocument();
    expect(screen.getByLabelText(/your answer/i)).toHaveValue(answer);
  });

  test('a late submit failure does not bring back an answer the user has since cleared', async () => {
    let rejectSubmit: (error: Error) => void = () => undefined;
    mockSubmit.mockImplementationOnce(() => new Promise<string>((_resolve, reject) => { rejectSubmit = reject; }));
    const firstUser = { uid: 'user-premium', getIdToken: async () => 'token-a' };
    const secondUser = { uid: 'user-premium-b', getIdToken: async () => 'token-b' };
    const { rerender } = renderPrompt();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: 'I wanted cloud saves for my forecasts.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

    mockUseAuth.mockReturnValue({ status: 'signed_in', user: secondUser });
    rerender(<MemoryRouter initialEntries={['/']}><PremiumUpgradeSurveyPrompt blocked={false} /></MemoryRouter>);
    mockUseAuth.mockReturnValue({ status: 'signed_in', user: firstUser });
    rerender(<MemoryRouter initialEntries={['/']}><PremiumUpgradeSurveyPrompt blocked={false} /></MemoryRouter>);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: 'Something else' } });
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: '' } });

    await act(async () => { rejectSubmit(new Error('Network error')); });
    expect(await screen.findByText('Feedback could not be sent right now. Please try again.')).toBeInTheDocument();
    expect(screen.getByLabelText(/your answer/i)).toHaveValue('');
  });
});
