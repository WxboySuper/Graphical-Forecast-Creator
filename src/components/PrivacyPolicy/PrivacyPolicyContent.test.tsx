/**
 * Both in-app policy bodies must disclose the same telemetry fields as privacy_policy.md.
 */
import { render, screen } from '@testing-library/react';
import { PrivacyPolicyContentV4 } from './PrivacyPolicyContentV4';
import { PrivacyPolicyContentV5 } from './PrivacyPolicyContentV5';

describe('in-app privacy policy feature statistics', () => {
  test.each([
    ['V4', PrivacyPolicyContentV4],
    ['V5', PrivacyPolicyContentV5],
  ])('%s says desktop statistics include the operating system', (_name, Content) => {
    render(<Content />);
    expect(screen.getByText(/in the desktop app, which operating system it is running on/)).toBeInTheDocument();
  });
});
