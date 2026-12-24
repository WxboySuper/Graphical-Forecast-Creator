import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BetaAuthCard from './BetaAuthCard';
import { useAuth } from '../../auth/AuthProvider';

// Mock useAuth
jest.mock('../../auth/AuthProvider', () => ({
  useAuth: jest.fn(),
}));

// Mock lucide-react
jest.mock('lucide-react', () => new Proxy({}, {
  // Named icons the tests look for get test ids; any other icon renders as an empty svg.
  get: (_target, name) => {
    const ids: Record<string, string> = { Cloud: 'cloud-icon', LoaderCircle: 'loader-icon', Mail: 'mail-icon' };
    const Icon = () => (typeof name === 'string' && ids[name] ? <div data-testid={ids[name]} /> : <svg />);
    return name === '__esModule' ? false : Icon;
  },
}));

jest.mock('@clerk/react', () => ({
  GoogleOneTap: () => <div data-testid="clerk-google-one-tap" />,
  SignIn: () => <div data-testid="clerk-sign-in" />,
  SignUp: () => <div data-testid="clerk-sign-up" />,
}));

describe('BetaAuthCard', () => {
  const signInWithEmail = jest.fn();
  const signInWithGoogle = jest.fn();
  const signUpWithEmail = jest.fn();

  const fillEmailPassword = (email: string, password: string) => {
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: email } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/');
    (useAuth as jest.Mock).mockReturnValue({
      status: 'signed_out',
      error: null,
      signInWithEmail,
      signInWithGoogle,
      signUpWithEmail,
    });
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  test('renders basic sign-in form', () => {
    render(<BetaAuthCard title="Beta Title" description="Beta Desc" />);
    expect(screen.getByText('Beta Title')).toBeInTheDocument();
    expect(screen.getByText('Beta Desc')).toBeInTheDocument();
    expect(screen.getByLabelText(/Email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Password/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Confirm Password/i)).not.toBeInTheDocument();
  });

  test('handles google sign-in success', async () => {
    render(<BetaAuthCard title="T" description="D" />);
    const googleButton = screen.getByText('Continue with Google');

    fireEvent.click(googleButton);

    await waitFor(() => expect(signInWithGoogle).toHaveBeenCalled());
  });

  test('handles google sign-in failure', async () => {
    signInWithGoogle.mockRejectedValue(new Error('Google failed'));
    render(<BetaAuthCard title="T" description="D" />);
    const googleButton = screen.getByText('Continue with Google');

    fireEvent.click(googleButton);

    expect(await screen.findByText('Google failed')).toBeInTheDocument();
  });

  test('handles email sign-in success', async () => {
    render(<BetaAuthCard title="T" description="D" />);
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: 'test@example.com' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'password123' } });

    fireEvent.click(screen.getByRole('button', { name: /Sign In with Email/i }));

    await waitFor(() => expect(signInWithEmail).toHaveBeenCalledWith('test@example.com', 'password123'));
  });

  it.each([
    ['handles email sign-up with password mismatch', 'mismatch', 'Passwords do not match.', false],
    ['handles email sign-up success', 'password123', null, true],
  ])('%s', async (_name, confirmPassword, expectedError) => {
    render(<BetaAuthCard title="T" description="D" allowSignUp />);
    fireEvent.click(screen.getByText('Create Account'));
    fillEmailPassword('new@example.com', 'password123');
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), { target: { value: confirmPassword } });
    fireEvent.click(screen.getByRole('button', { name: /Create Beta Account/i }));

    if (expectedError) {
      expect(await screen.findByText(expectedError)).toBeInTheDocument();
      expect(signUpWithEmail).not.toHaveBeenCalled();
      return;
    }

    await waitFor(() => expect(signUpWithEmail).toHaveBeenCalledWith('new@example.com', 'password123'));
  });

  test('handles email sign-in general failure', async () => {
    signInWithEmail.mockRejectedValue('Generic error');
    render(<BetaAuthCard title="T" description="D" />);
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: 'test@example.com' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'password123' } });
    
    fireEvent.click(screen.getByRole('button', { name: /Sign In with Email/i }));

    expect(await screen.findByText('Unable to complete that request right now.')).toBeInTheDocument();
  });

  test('shows loading state when busy', () => {
    (useAuth as jest.Mock).mockReturnValue({
      status: 'loading',
      signInWithEmail, signInWithGoogle, signUpWithEmail
    });
    render(<BetaAuthCard title="T" description="D" />);
    expect(screen.getByTestId('loader-icon')).toBeInTheDocument();
  });

  test('lets a user restart when Clerk verification hash is stale', async () => {
    window.history.replaceState(null, '', '/beta?clerkSignUp=1#/verify-email-address');
    (useAuth as jest.Mock).mockReturnValue({ authProvider: 'clerk', status: 'signed_out' });
    render(<BetaAuthCard title="T" description="D" allowSignUp />);

    const signInButton = screen.getByRole('button', { name: 'Sign in' });
    expect(signInButton).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Restart sign-in' }));

    await waitFor(() => expect(window.location.hash).toBe(''));
    expect(new URLSearchParams(window.location.search).has('clerkSignUp')).toBe(true);
    expect(screen.getByTestId('clerk-sign-up')).toBeInTheDocument();
    expect(signInButton).toBeEnabled();
  });

  test('allows a sign-in-only gate to recover from a stale Clerk verification route', async () => {
    window.history.replaceState(null, '', '/beta#/sso-callback');
    (useAuth as jest.Mock).mockReturnValue({ authProvider: 'clerk', status: 'signed_out' });
    render(<BetaAuthCard title="T" description="D" />);

    const restartButton = await screen.findByRole('button', { name: 'Restart sign-in' });
    fireEvent.click(restartButton);

    await waitFor(() => expect(window.location.hash).toBe(''));
    expect(screen.getByTestId('clerk-sign-in')).toBeInTheDocument();
  });

  test('frames the Clerk card with the account intro and a sign-in / create-account switch', () => {
    window.history.replaceState(null, '', '/account');
    (useAuth as jest.Mock).mockReturnValue({ authProvider: 'clerk', status: 'signed_out', error: null });
    render(<BetaAuthCard title="Sign in to GFC" description="One account." allowSignUp />);

    expect(screen.getByRole('region', { name: 'Sign in to GFC' })).toBeInTheDocument();
    expect(screen.getByText('Bring your existing account')).toBeInTheDocument();
    expect(screen.getByText(/Signed in with an email and password before\?/)).toBeInTheDocument();
    const signIn = screen.getByRole('button', { name: 'Sign in' });
    const createAccount = screen.getByRole('button', { name: 'Create account' });
    expect(signIn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('clerk-sign-in')).toBeInTheDocument();

    fireEvent.click(createAccount);
    expect(createAccount).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('clerk-sign-up')).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).has('clerkSignUp')).toBe(true);
  });

  test('leaves out Google One Tap in the desktop app, which cannot run it', () => {
    (useAuth as jest.Mock).mockReturnValue({ authProvider: 'clerk', status: 'signed_out', error: null });
    const web = render(<BetaAuthCard title="T" description="D" allowSignUp />);
    expect(screen.getByTestId('clerk-google-one-tap')).toBeInTheDocument();
    web.unmount();

    window.gfcDesktop = {} as Window['gfcDesktop'];
    try {
      render(<BetaAuthCard title="T" description="D" allowSignUp />);
      expect(screen.queryByTestId('clerk-google-one-tap')).not.toBeInTheDocument();
    } finally {
      delete window.gfcDesktop;
    }
  });

  test('hides the account switch and password note on a sign-in-only Clerk gate', () => {
    (useAuth as jest.Mock).mockReturnValue({ authProvider: 'clerk', status: 'signed_out', error: null });
    render(<BetaAuthCard title="T" description="D" />);

    expect(screen.queryByRole('group', { name: 'Choose account action' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Signed in with an email and password before/)).not.toBeInTheDocument();
    expect(screen.getByTestId('clerk-sign-in')).toBeInTheDocument();
  });

  test('keeps account mode controls available on normal Clerk routes', async () => {
    window.history.replaceState(null, '', '/beta#/forgot-password');
    (useAuth as jest.Mock).mockReturnValue({ authProvider: 'clerk', status: 'signed_out' });
    render(<BetaAuthCard title="T" description="D" allowSignUp />);

    expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Restart sign-in' })).not.toBeInTheDocument();
  });
});
