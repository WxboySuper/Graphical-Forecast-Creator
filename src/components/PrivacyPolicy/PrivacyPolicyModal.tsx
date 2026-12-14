/**
 * Privacy-policy modal: this component presents the user-facing privacy
 * document, consent interaction, and accessible dialog lifecycle. It owns
 * modal presentation and local acknowledgment state; policy text and account
 * persistence are supplied by their respective boundaries.
 */
import React, { useState } from 'react';
import './PrivacyPolicyModal.css';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';
import { PrivacyPolicyContentV4 } from './PrivacyPolicyContentV4';
import { PrivacyPolicyContentV5 } from './PrivacyPolicyContentV5';
import {
  getPrivacyPolicyLastUpdated,
  getPrivacyPolicyVersion,
  getWhatsNewItems,
  isClerkD1PrivacyPolicyBuild,
  STORAGE_KEY,
} from './privacyPolicyConfig';

// Records acceptance of the current Privacy Policy version in localStorage.
function acceptPrivacyPolicy(): void {
  try {
    localStorage.setItem(STORAGE_KEY, getPrivacyPolicyVersion());
  } catch {
    // localStorage unavailable — allow usage anyway
  }
}

/** Returns true if the user has accepted the current version of the Privacy Policy. */
export function hasAcceptedPrivacyPolicy(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === getPrivacyPolicyVersion();
  } catch {
    return false;
  }
}

/** Returns true when the user previously accepted an older policy and must re-accept. */
export function isPrivacyPolicyUpgrade(): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored != null && stored !== getPrivacyPolicyVersion();
  } catch {
    return false;
  }
}

/** Returns the version string the user last accepted, or null if never accepted. */
export function getStoredVersion(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

interface PrivacyPolicyModalProps {
  onAccept: () => void;
  viewOnly?: boolean;
  onClose?: () => void;
}

/** Highlights material changes in the current policy version for users who must re-accept. */
const PrivacyPolicyWhatsNew: React.FC<{ items: string[] }> = ({ items }) => (
  <aside className="privacy-whats-new" aria-labelledby="privacy-whats-new-title" role="note">
    <h3 id="privacy-whats-new-title">What&apos;s new in version {getPrivacyPolicyVersion()}</h3>
    <ul>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  </aside>
);

/** Renders the in-app Privacy Policy body for the active build. */
const PrivacyPolicyBody: React.FC = () =>
  isClerkD1PrivacyPolicyBuild() ? <PrivacyPolicyContentV5 /> : <PrivacyPolicyContentV4 />;

/** Renders the current in-app Privacy Policy content for both acceptance and view-only modes. */
const PrivacyPolicyContent: React.FC<{ whatsNewItems?: string[] }> = ({ whatsNewItems }) => (
  <>
    {whatsNewItems && whatsNewItems.length > 0 && <PrivacyPolicyWhatsNew items={whatsNewItems} />}
    <PrivacyPolicyBody />
  </>
);

/** Renders the footer used when the privacy policy is opened in view-only mode. */
const PrivacyPolicyViewOnlyFooter: React.FC<{ onClose?: () => void }> = ({ onClose }) => (
  <div className="privacy-modal-footer">
    <div className="privacy-button-row">
      <button className="privacy-btn-decline" onClick={onClose}>
        Close
      </button>
    </div>
  </div>
);

/** Renders the footer used when the user must acknowledge the privacy policy before continuing. */
const PrivacyPolicyAcceptanceFooter: React.FC<{
  checked: boolean;
  onCheckedChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onDecline: () => void;
  onAccept: () => void;
}> = ({ checked, onCheckedChange, onDecline, onAccept }) => (
  <div className="privacy-modal-footer">
    <label className="privacy-checkbox-row">
      <input type="checkbox" checked={checked} onChange={onCheckedChange} />
      I have read and agree to the Privacy Policy. I understand what data stays local, what data may be stored for
      hosted features, product analytics, and error monitoring as described in this policy.
    </label>
    <div className="privacy-button-row">
      <button className="privacy-btn-decline" onClick={onDecline}>
        Decline
      </button>
      <button className="privacy-btn-accept" onClick={onAccept} disabled={!checked}>
        Accept &amp; Continue
      </button>
    </div>
  </div>
);

/** Renders the privacy policy title block and optional close action. */
const PrivacyPolicyHeader: React.FC<{ viewOnly: boolean; onClose?: () => void }> = ({ viewOnly, onClose }) => (
  <div className="privacy-modal-header">
    <div className="privacy-modal-header-row">
      <div>
        <h2 id="privacy-title">Privacy Policy</h2>
        <p>
          {viewOnly
            ? `Version ${getPrivacyPolicyVersion()} — Last updated ${getPrivacyPolicyLastUpdated()}`
            : `Please read and accept before using Graphical Forecast Creator — Last updated ${getPrivacyPolicyLastUpdated()}`}
        </p>
      </div>
      {viewOnly && (
        <button className="privacy-close-view-btn" onClick={onClose} aria-label="Close">
          &times;
        </button>
      )}
    </div>
  </div>
);

/** Displays the GFC Privacy Policy in either acceptance or read-only mode. */
const PrivacyPolicyModal: React.FC<PrivacyPolicyModalProps> = ({ onAccept, viewOnly = false, onClose }) => {
  const [checked, setChecked] = useState(false);
  const { setModalRef } = useModalFocusTrap({ active: true, onClose: viewOnly ? onClose : undefined });

  /** Accepts the current policy version and lets the user continue into the app. */
  const handleAccept = () => {
    if (!checked) return;
    acceptPrivacyPolicy();
    onAccept();
  };

  /** Redirects away from the app when the user declines the required privacy agreement. */
  const handleDecline = () => {
    window.location.href = 'https://weather.gov';
  };

  /** Keeps local checkbox state in sync with the acceptance form. */
  const handleCheckedChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setChecked(e.target.checked);
  };

  return (
    <div className="privacy-backdrop" role="dialog" aria-modal="true" aria-labelledby="privacy-title" ref={setModalRef}>
      <div className="privacy-modal">
        <PrivacyPolicyHeader viewOnly={viewOnly} onClose={onClose} />
        <div className="privacy-modal-body">
          <PrivacyPolicyContent
            whatsNewItems={!viewOnly && isPrivacyPolicyUpgrade() ? getWhatsNewItems(getStoredVersion()) : undefined}
          />
        </div>

        {viewOnly ? (
          <PrivacyPolicyViewOnlyFooter onClose={onClose} />
        ) : (
          <PrivacyPolicyAcceptanceFooter
            checked={checked}
            onCheckedChange={handleCheckedChange}
            onDecline={handleDecline}
            onAccept={handleAccept}
          />
        )}
      </div>
    </div>
  );
};

export default PrivacyPolicyModal;