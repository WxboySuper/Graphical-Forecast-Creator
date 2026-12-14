import React, { Suspense } from 'react';
import { flag } from '../config/flags';
import VerificationMode from '../components/VerificationMode/VerificationMode';
import { lazyWithReload } from '../routing/lazyWithReload';

// Lazily loaded so the Verification v2 dashboard and its grading engine never
// import as a side effect while verificationRelaunch is disabled.
// Verification owns the Turf-backed grading graph; keep it behind this route's lazy boundary.
const ForecastGradeDashboard = lazyWithReload('forecast-grade', () => import('../components/ForecastGrade/ForecastGradeDashboard'));

/** Verification v2 loading placeholder. */
const DashboardFallback = () => (
  <div className="flex h-full items-center justify-center p-6" aria-busy="true" aria-label="Loading Forecast Grade" />
);

/**
 * Routes /verification to the classic VerificationMode by default and to the
 * Forecast Grade dashboard only when verificationRelaunch is exposed on the
 * current build target. Classic remains fully functional when the flag is off.
 */
export const VerificationPage: React.FC = () => {
  if (flag('verificationRelaunch')) {
    return (
      <Suspense fallback={<DashboardFallback />}>
        <ForecastGradeDashboard />
      </Suspense>
    );
  }

  return (
    <>
      <h1 className="sr-only">Forecast Verification</h1>
      <VerificationMode />
    </>
  );
};

export default VerificationPage;
