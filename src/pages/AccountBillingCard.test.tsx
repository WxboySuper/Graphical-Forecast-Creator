import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AccountBillingCard } from './AccountBillingCard';

jest.mock('../billing/EntitlementProvider', () => ({
  useEntitlement: jest.fn(),
}));

const mockUseEntitlement = jest.requireMock('../billing/EntitlementProvider').useEntitlement as jest.Mock;

const baseEntitlement = {
  annualPromoActive: false,
  annualDisplayPrice: '$30/year',
  billingEnabled: true,
  billingStatus: 'inactive',
  checkoutEnabled: true,
  effectiveSource: 'none',
  error: null,
  monthlyDisplayPrice: '$3/month',
  openBillingPortal: jest.fn(),
  planInterval: null,
  premiumActive: false,
  stripeCustomerId: null,
};

describe('AccountBillingCard checkout', () => {
  it('starts checkout for the chosen plan', async () => {
    const openCheckout = jest.fn().mockResolvedValue(undefined);
    mockUseEntitlement.mockReturnValue({ ...baseEntitlement, openCheckout });

    render(<AccountBillingCard />);
    fireEvent.click(screen.getByRole('button', { name: /upgrade annual/i }));

    await waitFor(() => expect(openCheckout).toHaveBeenCalledWith('annual'));
  });

  it('shows an error when checkout throws synchronously or rejects', async () => {
    const openCheckout = jest.fn(() => {
      throw new Error('Checkout is unavailable');
    });
    mockUseEntitlement.mockReturnValue({ ...baseEntitlement, openCheckout });

    render(<AccountBillingCard />);
    fireEvent.click(screen.getByRole('button', { name: /upgrade monthly/i }));

    expect(await screen.findByText('Checkout is unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /upgrade monthly/i })).not.toBeDisabled();
  });

  it('explains why the upgrade buttons are disabled when checkout is off', () => {
    mockUseEntitlement.mockReturnValue({ ...baseEntitlement, checkoutEnabled: false, openCheckout: jest.fn() });

    render(<AccountBillingCard />);

    expect(screen.getByRole('button', { name: /upgrade annual/i })).toBeDisabled();
    expect(screen.getByText(/not available on this deployment yet/i)).toBeInTheDocument();
  });

  it('hides upgrade buttons for premium accounts and links to the marketing pricing page', () => {
    mockUseEntitlement.mockReturnValue({ ...baseEntitlement, premiumActive: true, openCheckout: jest.fn() });

    render(<AccountBillingCard />);

    expect(screen.queryByRole('button', { name: /upgrade/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view pricing/i })).toHaveAttribute('href', 'https://gfcweather.com/pricing/');
  });
});

describe('AccountBillingCard while entitlement loads', () => {
  it('shows a loading plan label and no Free plan claim, upgrade, or trial buttons', () => {
    mockUseEntitlement.mockReturnValue({
      ...baseEntitlement,
      entitlementStatus: 'loading',
      premiumTrialEnabled: true,
      openCheckout: jest.fn(),
    });

    render(<AccountBillingCard />);

    expect(screen.queryByText('Free Plan')).not.toBeInTheDocument();
    expect(screen.getByText('Loading plan')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /upgrade/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /start/i })).not.toBeInTheDocument();
    expect(screen.queryByText('$0')).not.toBeInTheDocument();
  });

  it('shows the Free plan and upgrade buttons once entitlement has loaded', () => {
    mockUseEntitlement.mockReturnValue({
      ...baseEntitlement,
      entitlementStatus: 'free',
      openCheckout: jest.fn(),
    });

    render(<AccountBillingCard />);

    expect(screen.getByText('Free Plan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /upgrade annual/i })).toBeEnabled();
  });
});

describe('AccountBillingCard cancellation', () => {
  it('shows the plan as canceling and the date access ends', () => {
    mockUseEntitlement.mockReturnValue({
      ...baseEntitlement,
      billingStatus: 'active',
      cancelAtPeriodEnd: true,
      currentPeriodEnd: new Date('2027-01-22T12:00:00Z'),
      planInterval: 'annual',
      premiumActive: true,
      stripeCustomerId: 'cus_123',
      openCheckout: jest.fn(),
    });

    render(<AccountBillingCard />);

    expect(screen.getByText('canceling')).toBeInTheDocument();
    // The card shows the viewer's local date.
    const endDate = new Date('2027-01-22T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    expect(screen.getByText(new RegExp(`Cancels on ${endDate}`))).toBeInTheDocument();
  });

  it('does not mention cancellation for a plan that renews normally', () => {
    mockUseEntitlement.mockReturnValue({
      ...baseEntitlement,
      billingStatus: 'active',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: new Date('2027-01-22T12:00:00Z'),
      planInterval: 'annual',
      premiumActive: true,
      stripeCustomerId: 'cus_123',
      openCheckout: jest.fn(),
    });

    render(<AccountBillingCard />);

    expect(screen.getByText('active')).toBeInTheDocument();
    expect(screen.queryByText(/Cancels on/)).not.toBeInTheDocument();
  });

  it('shows no end date while beta access keeps Premium on', () => {
    mockUseEntitlement.mockReturnValue({
      ...baseEntitlement,
      cancelAtPeriodEnd: true,
      currentPeriodEnd: new Date('2027-01-22T00:00:00Z'),
      effectiveSource: 'beta_override',
      premiumActive: true,
      openCheckout: jest.fn(),
    });

    render(<AccountBillingCard />);

    expect(screen.queryByText(/Cancels on/)).not.toBeInTheDocument();
  });
});

describe('AccountBillingCard trial', () => {
  it('keeps the trial choices hidden while the flag is off', () => {
    mockUseEntitlement.mockReturnValue({ ...baseEntitlement, premiumTrialEnabled: false });

    render(<AccountBillingCard />);

    expect(screen.queryByText(/try premium free/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /upgrade monthly/i })).toBeEnabled();
  });

  it.each([
    ['Start without a card', 'no_card'],
    ['Start and add a card', 'with_card'],
  ])('starts the selected trial checkout from %s', async (label, choice) => {
    const openCheckout = jest.fn().mockResolvedValue(undefined);
    mockUseEntitlement.mockReturnValue({ ...baseEntitlement, premiumTrialEnabled: true, openCheckout });

    render(<AccountBillingCard />);
    fireEvent.click(screen.getByRole('button', { name: label }));

    await waitFor(() => expect(openCheckout).toHaveBeenCalledWith('monthly', choice));
  });

  it('keeps standard subscription management on the portal even after a trial pauses', async () => {
    const openBillingPortal = jest.fn().mockResolvedValue(undefined);
    mockUseEntitlement.mockReturnValue({
      ...baseEntitlement, premiumTrialEnabled: true, openBillingPortal,
      billingStatus: 'paused', stripeCustomerId: 'cus_trial', trialEnd: new Date('2026-12-20T12:00:00Z'),
    });

    render(<AccountBillingCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Manage Subscription' }));
    await waitFor(() => expect(openBillingPortal).toHaveBeenNthCalledWith(1));
    fireEvent.click(screen.getByRole('button', { name: 'Add a card and resume' }));
    await waitFor(() => expect(openBillingPortal).toHaveBeenNthCalledWith(2, true));
  });
});

describe('AccountBillingCard live subscription', () => {
  it('shows the Manage Subscription message when checkout refuses a second subscription', async () => {
    const message = 'You already have a subscription. Open Manage Subscription to change it.';
    const openCheckout = jest.fn().mockRejectedValue(new Error(message));
    mockUseEntitlement.mockReturnValue({
      ...baseEntitlement,
      billingStatus: 'past_due',
      stripeCustomerId: 'cus_live',
      openCheckout,
    });

    render(<AccountBillingCard />);
    fireEvent.click(screen.getByRole('button', { name: /upgrade monthly/i }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /manage subscription/i })).toBeInTheDocument();
  });
});

describe('AccountBillingCard for a migrated account', () => {
  it('shows active instead of the internal verification status', () => {
    mockUseEntitlement.mockReturnValue({
      ...baseEntitlement, premiumActive: true, billingStatus: 'pending_verification', openCheckout: jest.fn(),
    });

    render(<AccountBillingCard />);

    expect(screen.queryByText('pending_verification')).not.toBeInTheDocument();
    expect(screen.getByText('active')).toBeInTheDocument();
  });
});

describe('AccountBillingCard trial offer collapsing', () => {
  beforeEach(() => window.localStorage.clear());

  it('folds the offer, remembers it on the next visit, and opens again', () => {
    mockUseEntitlement.mockReturnValue({ ...baseEntitlement, premiumTrialEnabled: true, openCheckout: jest.fn() });
    const heading = () => screen.getByRole('button', { name: 'Try Premium free for one month' });
    const { unmount } = render(<AccountBillingCard />);

    fireEvent.click(heading());
    expect(screen.queryByRole('button', { name: 'Start without a card' })).not.toBeInTheDocument();

    unmount();
    render(<AccountBillingCard />);
    expect(heading()).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(heading());
    expect(screen.getByRole('button', { name: 'Start without a card' })).toBeInTheDocument();
  });
});

describe('AccountBillingCard included versus paid Premium', () => {
  const premium = { ...baseEntitlement, premiumActive: true, planInterval: 'monthly', openCheckout: jest.fn() };

  it('marks granted Premium as included, with no price', () => {
    mockUseEntitlement.mockReturnValue({ ...premium, effectiveSource: 'beta_override', billingStatus: 'pending_verification' });

    render(<AccountBillingCard />);

    expect(screen.getByText('Included Premium')).toBeInTheDocument();
    expect(screen.getByText('Included')).toBeInTheDocument();
    expect(screen.queryByText('Premium Monthly')).not.toBeInTheDocument();
  });

  it.each([
    ['stripe', 'active'],
    ['beta_override', 'past_due'],
  ])('keeps the plan and price for a subscription (%s, %s)', (effectiveSource, billingStatus) => {
    mockUseEntitlement.mockReturnValue({ ...premium, effectiveSource, billingStatus });

    render(<AccountBillingCard />);

    expect(screen.getByText('Premium Monthly')).toBeInTheDocument();
    expect(screen.getByText('$3/month')).toBeInTheDocument();
  });
});
