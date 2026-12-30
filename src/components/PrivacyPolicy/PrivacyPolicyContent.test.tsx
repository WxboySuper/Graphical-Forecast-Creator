/**
 * Both in-app policy bodies must disclose the same telemetry fields as privacy_policy.md.
 */
import { render } from '@testing-library/react';
import { PrivacyPolicyContentV4 } from './PrivacyPolicyContentV4';
import { PrivacyPolicyContentV5 } from './PrivacyPolicyContentV5';

describe('in-app privacy policy feature statistics', () => {
  test.each([
    ['V4', PrivacyPolicyContentV4],
    ['V5', PrivacyPolicyContentV5],
  ])('%s says desktop statistics include the operating system', (_name, Content) => {
    const { container } = render(<Content />);
    expect(container.textContent?.replace(/\s+/g, ' ')).toContain('in the desktop app, which operating system it is running on');
  });
});
