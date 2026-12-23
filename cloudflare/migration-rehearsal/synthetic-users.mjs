import { createHash } from 'node:crypto';

/**
 * Synthetic legacy accounts for the Firestore to D1 migration rehearsal.
 *
 * Everything here is invented. Emails use example.invalid, ids use synth
 * prefixes, and payloads are generated filler. No real user data is involved.
 *
 * The snapshot objects mirror the per-user JSON files written by
 * server/export-firestore-beta-snapshot.mjs: uid, email, userProfile,
 * userSettings, userEntitlement, userMetrics, cloudCycles,
 * workflowAwareness, and customProducts. The exporter itself is not imported
 * here because it needs the server package (firebase-admin) installed next to
 * its own package.json. The export stage below restates the exporter's
 * classification and limit rules (classifyProfile, the 300 cycle, 200
 * workflow, and 48 product snapshot limits, and legacy cycle conversion)
 * so the rehearsal stays runnable from the root install alone.
 */

export const LIMITS = {
  maxSnapshotCycles: 300,
  maxSnapshotWorkflowRecords: 200,
  maxSnapshotCustomProducts: 48,
  maxCycleBytes: 750_000,
};

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export const normalizeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');
export const emailHash = (email) => sha256(normalizeEmail(email));
export const byteLength = (value) => Buffer.byteLength(value, 'utf8');

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paddedPayload(rng, minBytes, maxBytes) {
  const target = minBytes + Math.floor(rng() * (maxBytes - minBytes));
  const body = JSON.stringify({
    v: 2,
    features: [{ kind: 'synthetic-area', points: [31.1, -97.2, 32.4, -96.8] }],
    pad: '',
  });
  const padLength = Math.max(0, target - body.length);
  return body.replace('"pad":""', `"pad":"${'x'.repeat(padLength)}"`);
}

/** A valid JSON payload string of exactly byteTarget UTF-8 bytes (ASCII fill). */
export function exactPayload(byteTarget) {
  if (!Number.isInteger(byteTarget) || byteTarget < 2) {
    throw new Error('exactPayload requires an integer byte target of at least 2.');
  }
  const prefix = '{"d":"';
  const suffix = '"}';
  if (byteTarget < prefix.length + suffix.length) return `[${' '.repeat(byteTarget - 2)}]`;
  return `${prefix}${'x'.repeat(byteTarget - prefix.length - suffix.length)}${suffix}`;
}

/** A valid JSON payload near the byte limit whose character count is far lower. */
export function multibytePayload() {
  return `{"d":"${'é'.repeat(370_000)}"}`;
}

function isoDaysAgo(rng, days) {
  return new Date(Date.UTC(2026, 10, 20) - Math.floor(rng() * days) * 86_400_000).toISOString();
}

// The new custom product that the quota probes try to create.
export function buildProbeProduct({ id, userId, label, timestamp }) {
  return {
    schemaVersion: '1.0.0', id, userId, label, version: 1, status: 'active',
    categories: [{ id: 'tornado', label: 'Tornado', order: 0, style: { fillColor: '#ff0000', fillOpacity: 0.4, strokeColor: '#000000', strokeOpacity: 1, strokeWidth: 1, hatch: 'none' } }],
    createdAt: timestamp, updatedAt: timestamp,
  };
}

function makeCycle(person, rng, index, { payloadJson, label, cycleDate } = {}) {
  const resolvedPayload = payloadJson ?? paddedPayload(rng, 240, 2_400);
  const id = `cycle-${String(index).padStart(4, '0')}`;
  const createdAt = isoDaysAgo(rng, 240);
  const metadata = {
    id,
    userId: person.legacyUid,
    label: label ?? `Synthetic cycle ${index}`,
    cycleDate: cycleDate ?? '2026-11-20',
    createdAt,
    updatedAt: createdAt,
    forecastDays: 3,
    totalOutlooks: 4,
    totalFeatures: 12,
    isReadOnly: false,
    payloadHash: `synth-${sha256(resolvedPayload).slice(0, 16)}`,
  };
  return {
    id,
    label: metadata.label,
    cycleDate: metadata.cycleDate,
    metadata,
    payloadJson: resolvedPayload,
    payloadBytes: byteLength(resolvedPayload),
    createdAt,
    updatedAt: createdAt,
  };
}

function makeLegacyCycleEntry(rng, label) {
  const payloadJson = paddedPayload(rng, 200, 900);
  const createdAt = isoDaysAgo(rng, 400);
  return {
    label,
    cycleDate: '2025-08-14',
    createdAt,
    updatedAt: createdAt,
    payloadJson,
  };
}

function makeProduct(person, index, { dataId, builtIn } = {}) {
  const resolvedId = dataId ?? `product-${String(index).padStart(3, '0')}`;
  return {
    id: `doc-product-${String(index).padStart(3, '0')}`,
    data: {
      id: resolvedId,
      name: `Synthetic product ${index}`,
      version: 7,
      userId: person.legacyUid,
      builtIn: builtIn ?? false,
      layers: ['synthetic-radar', 'synthetic-satellite'],
      style: { opacity: 0.8 },
    },
  };
}

function makeWorkflow(person, rng, index) {
  const cycleId = `workflow-cycle-${String(index).padStart(3, '0')}`;
  return {
    id: cycleId,
    data: {
      metadata: { cycleId, userId: person.legacyUid },
      awareness: { level: index % 5, note: `synthetic-${index}` },
    },
  };
}

function makeSettings(rng, { legacyCycles } = {}) {
  return {
    darkMode: rng() > 0.5,
    units: rng() > 0.5 ? 'F' : 'C',
    defaultWorkspace: 'severe',
    map: { basemap: 'synthetic', zoom: 6 },
    notifications: { severeEnabled: true },
    ...(legacyCycles ? { cloudCycles: legacyCycles } : {}),
  };
}

function makeMetrics(person, rng, cycleCount) {
  return {
    uid: person.legacyUid,
    cyclesCreated: cycleCount,
    cloudCyclesSaved: cycleCount,
    accountSignups: 1,
    lastActiveAt: isoDaysAgo(rng, 30),
  };
}

function freeEntitlement(person) {
  return {
    uid: person.legacyUid,
    premiumActive: false,
    billingStatus: 'inactive',
    betaOverrideActive: false,
    effectiveSource: 'none',
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    planInterval: null,
    cancelAtPeriodEnd: false,
    currentPeriodEnd: null,
  };
}

function premiumEntitlement(person, { betaOverrideActive = false, billingStatus = 'active' } = {}) {
  return {
    uid: person.legacyUid,
    premiumActive: true,
    billingStatus,
    betaOverrideActive,
    effectiveSource: betaOverrideActive ? 'beta_override' : 'stripe',
    stripeCustomerId: person.stripeIntent.customerId,
    stripeSubscriptionId: person.stripeIntent.subscriptionId,
    planInterval: person.stripeIntent.interval === 'year' ? 'annual' : 'monthly',
    cancelAtPeriodEnd: person.stripeIntent.cancelAtPeriodEnd,
    currentPeriodEnd: '2027-05-18T00:00:00.000Z',
  };
}

export function generateSyntheticPeople(seed = 20261214) {
  const rng = mulberry32(seed);
  const people = [];
  let counter = 0;

  const addPerson = (cohort, build) => {
    counter += 1;
    const person = {
      index: counter,
      cohort,
      legacyUid: `legacy_synth_${String(counter).padStart(4, '0')}`,
      clerkId: `user_synth_${String(counter).padStart(4, '0')}`,
      firstName: 'Synthetic',
      lastName: `User ${counter}`,
      firebaseEmail: `synth${counter}@example.invalid`,
      clerkEmail: `synth${counter}@example.invalid`,
      betaAccess: false,
      signIn: true,
      signInHold: null,
      profileKind: 'legacy',
      stripeIntent: null,
      rejectReason: null,
      afterMigration: null,
      raw: null,
    };
    build(person);
    Object.defineProperty(person, 'rawBytes', { enumerable: true, configurable: true, get: () => byteLength(JSON.stringify(person.raw ?? {})) });
    people.push(person);
    return person;
  };

  const standardRaw = (person, { cycleCount, products, workflow, entitlement } = {}) => {
    const cycles = Array.from({ length: cycleCount ?? Math.floor(rng() * 9) }, (_, i) => makeCycle(person, rng, i));
    return {
      settings: makeSettings(rng),
      entitlement: entitlement ?? freeEntitlement(person),
      metrics: makeMetrics(person, rng, cycles.length),
      cycles,
      workflowAwareness: Array.from({ length: workflow ?? Math.floor(rng() * 3) }, (_, i) => makeWorkflow(person, rng, i)),
      customProducts: Array.from({ length: products ?? Math.floor(rng() * 4) }, (_, i) => makeProduct(person, i)),
    };
  };

  const withStripeIntent = (person, status) => {
    person.stripeIntent = {
      customerId: `cus_synth_${person.index}`,
      subscriptionId: `sub_synth_${person.index}`,
      status,
      interval: rng() > 0.5 ? 'month' : 'year',
      cancelAtPeriodEnd: rng() > 0.8,
      currentPeriodEndSeconds: 1_800_000_000,
    };
  };

  for (let n = 0; n < 268; n += 1) {
    addPerson('standard-free', (person) => { person.raw = standardRaw(person); });
  }

  for (let n = 0; n < 60; n += 1) {
    addPerson('premium-pending-active', (person) => {
      withStripeIntent(person, 'active');
      person.raw = standardRaw(person, { entitlement: premiumEntitlement(person), cycleCount: 5 + Math.floor(rng() * 30) });
    });
  }

  for (let n = 0; n < 12; n += 1) {
    addPerson('premium-pending-stripe-missing', (person) => {
      withStripeIntent(person, 'missing');
      person.raw = standardRaw(person, { entitlement: premiumEntitlement(person) });
    });
  }

  for (let n = 0; n < 6; n += 1) {
    addPerson('premium-pending-stripe-canceled', (person) => {
      withStripeIntent(person, 'canceled');
      person.raw = standardRaw(person, {
        entitlement: premiumEntitlement(person, { billingStatus: 'active' }),
      });
    });
  }

  for (let n = 0; n < 18; n += 1) {
    addPerson('beta-override-premium', (person) => {
      withStripeIntent(person, n % 2 === 0 ? 'canceled' : 'missing');
      person.betaAccess = true;
      person.raw = standardRaw(person, {
        entitlement: premiumEntitlement(person, { betaOverrideActive: true, billingStatus: 'canceled' }),
      });
    });
  }

  for (const count of [99, 100, 101, 150]) {
    addPerson(`cycles-${count}`, (person) => {
      if (count === 101) {
        person.betaAccess = true;
        withStripeIntent(person, 'canceled');
        person.raw = standardRaw(person, {
          cycleCount: count,
          workflow: 0,
          products: 0,
          entitlement: premiumEntitlement(person, { betaOverrideActive: true, billingStatus: 'canceled' }),
        });
      } else {
        person.raw = standardRaw(person, { cycleCount: count, workflow: 0, products: 0 });
      }
    });
  }

  addPerson('cycles-300', (person) => {
    person.raw = standardRaw(person, { cycleCount: 300, workflow: 0, products: 0 });
    for (const cycle of person.raw.cycles) cycle.payloadJson = '{"d":"tiny"}';
  });

  addPerson('cycles-301-export-fails', (person) => {
    person.raw = standardRaw(person, { cycleCount: 301, workflow: 0, products: 0 });
  });

  addPerson('cycle-just-under-byte-limit', (person) => {
    person.raw = standardRaw(person, { cycleCount: 0, workflow: 0, products: 0 });
    person.raw.cycles = [makeCycle(person, rng, 0, { payloadJson: exactPayload(749_000) })];
  });

  addPerson('cycle-exact-byte-limit', (person) => {
    person.raw = standardRaw(person, { cycleCount: 0, workflow: 0, products: 0 });
    person.raw.cycles = [makeCycle(person, rng, 0, { payloadJson: exactPayload(LIMITS.maxCycleBytes) })];
  });

  addPerson('cycle-over-byte-limit', (person) => {
    person.rejectReason = 'SNAPSHOT_CYCLE_TOO_LARGE';
    person.raw = standardRaw(person, { cycleCount: 0, workflow: 0, products: 0 });
    person.raw.cycles = [makeCycle(person, rng, 0, { payloadJson: exactPayload(LIMITS.maxCycleBytes + 1) })];
  });

  addPerson('cycle-multibyte-under-byte-limit', (person) => {
    person.raw = standardRaw(person, { cycleCount: 0, workflow: 0, products: 0 });
    person.raw.cycles = [makeCycle(person, rng, 0, { payloadJson: multibytePayload() })];
  });

  for (let n = 0; n < 2; n += 1) {
    addPerson('migration-total-too-large', (person) => {
      person.rejectReason = 'SNAPSHOT_MIGRATION_TOO_LARGE';
      person.raw = standardRaw(person, { cycleCount: 0, workflow: 0, products: 0 });
      person.raw.cycles = Array.from({ length: 28 }, (_, i) =>
        makeCycle(person, rng, i, { payloadJson: exactPayload(740_000) }));
    });
  }

  for (const count of [16, 17, 20, 48]) {
    addPerson(`products-${count}`, (person) => {
      if (count === 20) {
        person.betaAccess = true;
        withStripeIntent(person, 'canceled');
        person.raw = standardRaw(person, {
          cycleCount: 2,
          workflow: 0,
          products: count,
          entitlement: premiumEntitlement(person, { betaOverrideActive: true, billingStatus: 'canceled' }),
        });
      } else {
        person.raw = standardRaw(person, { cycleCount: 2, workflow: 0, products: count });
      }
    });
  }

  addPerson('products-49-export-fails', (person) => {
    person.raw = standardRaw(person, { cycleCount: 1, workflow: 0, products: 49 });
  });

  addPerson('workflow-200', (person) => {
    person.raw = standardRaw(person, { cycleCount: 1, workflow: 200, products: 0 });
  });

  addPerson('workflow-201-export-fails', (person) => {
    person.raw = standardRaw(person, { cycleCount: 1, workflow: 201, products: 0 });
  });

  for (let n = 0; n < 6; n += 1) {
    addPerson('legacy-settings-cycles-only', (person) => {
      const legacy = {};
      for (let i = 0; i < 3; i += 1) legacy[`legacy-cycle-${i}`] = makeLegacyCycleEntry(rng, `Legacy cycle ${i}`);
      person.raw = standardRaw(person, { cycleCount: 0, workflow: 0, products: 0 });
      person.raw.settings = makeSettings(rng, { legacyCycles: legacy });
    });
  }

  for (let n = 0; n < 6; n += 1) {
    addPerson('legacy-settings-cycles-overlap', (person) => {
      person.raw = standardRaw(person, { cycleCount: 2, workflow: 0, products: 0 });
      const overlapId = person.raw.cycles[0].id;
      const legacy = {
        [overlapId]: makeLegacyCycleEntry(rng, 'Stale legacy label that the current document replaces'),
        'legacy-extra-0': makeLegacyCycleEntry(rng, 'Legacy only cycle'),
      };
      person.raw.settings = makeSettings(rng, { legacyCycles: legacy });
    });
  }

  for (let pair = 0; pair < 6; pair += 1) {
    const sharedEmail = `duplicate-pair-${pair}@example.invalid`;
    addPerson('duplicate-email-first', (person) => {
      person.firebaseEmail = sharedEmail;
      person.clerkEmail = sharedEmail;
      person.raw = standardRaw(person);
    });
    addPerson('duplicate-email-second', (person) => {
      person.firebaseEmail = ` ${sharedEmail.toUpperCase()} `;
      person.clerkEmail = sharedEmail;
      person.raw = standardRaw(person, { cycleCount: 6 + pair });
    });
  }

  for (let n = 0; n < 8; n += 1) {
    addPerson('missing-email-profile', (person) => {
      person.firebaseEmail = n % 2 === 0 ? '' : null;
      person.raw = standardRaw(person);
    });
  }

  for (let n = 0; n < 8; n += 1) {
    addPerson('email-changed-since-firebase', (person) => {
      person.firebaseEmail = `old-address-${person.index}@example.invalid`;
      person.clerkEmail = `synth${person.index}@example.invalid`;
      person.raw = standardRaw(person);
    });
  }

  for (let n = 0; n < 6; n += 1) {
    addPerson('email-case-and-whitespace', (person) => {
      person.firebaseEmail = `  Synth${person.index}@Example.INVALID `;
      person.raw = standardRaw(person);
    });
  }

  for (let n = 0; n < 15; n += 1) {
    addPerson('deleted-before-login', (person) => {
      person.signIn = false;
      person.raw = standardRaw(person);
    });
  }

  for (let n = 0; n < 3; n += 1) {
    addPerson('deleted-after-migration', (person) => {
      withStripeIntent(person, 'active');
      person.afterMigration = 'delete-account';
      person.raw = standardRaw(person, { entitlement: premiumEntitlement(person) });
    });
  }

  for (let n = 0; n < 20; n += 1) {
    addPerson('sparse-profile-only', (person) => {
      person.raw = {
        settings: null,
        entitlement: null,
        metrics: null,
        cycles: [],
        workflowAwareness: [],
        customProducts: [],
      };
    });
  }

  for (let n = 0; n < 3; n += 1) {
    addPerson('entitlement-extra-fields-dropped', (person) => {
      const entitlement = freeEntitlement(person);
      entitlement.legacyPromoEndsAt = '2026-01-01T00:00:00.000Z';
      entitlement.graceUntil = '2026-02-01T00:00:00.000Z';
      entitlement.internalReviewFlag = true;
      person.raw = standardRaw(person, { entitlement });
    });
  }

  addPerson('export-fails-cycle-label-too-long', (person) => {
    person.raw = standardRaw(person, { cycleCount: 1, workflow: 0, products: 0 });
    const longLabel = 'x'.repeat(201);
    person.raw.cycles[0].label = longLabel;
    person.raw.cycles[0].metadata.label = longLabel;
  });

  addPerson('export-fails-cycle-payload-not-json', (person) => {
    person.raw = standardRaw(person, { cycleCount: 1, workflow: 0, products: 0 });
    person.raw.cycles[0].payloadJson = '{not json';
  });

  addPerson('export-fails-legacy-cycles-unparseable', (person) => {
    person.raw = standardRaw(person, { cycleCount: 0, workflow: 0, products: 0 });
    person.raw.settings = { ...makeSettings(rng), cloudCycles: 'this is not json' };
  });

  addPerson('migration-rejects-settings-string', (person) => {
    person.rejectReason = 'SNAPSHOT_SETTINGS_INVALID';
    person.raw = standardRaw(person);
    person.raw.settings = 'malformed-settings';
  });

  addPerson('migration-rejects-entitlement-array', (person) => {
    person.rejectReason = 'SNAPSHOT_ENTITLEMENT_INVALID';
    person.raw = standardRaw(person);
    person.raw.entitlement = ['not-an-object'];
  });

  addPerson('migration-rejects-builtin-product', (person) => {
    person.rejectReason = 'SNAPSHOT_PRODUCT_INVALID';
    person.raw = standardRaw(person, { cycleCount: 1, workflow: 0, products: 0 });
    person.raw.customProducts = [makeProduct(person, 0, { builtIn: true })];
  });

  addPerson('migration-rejects-duplicate-product-id', (person) => {
    person.rejectReason = 'SNAPSHOT_PRODUCT_DUPLICATE_ID';
    person.raw = standardRaw(person, { cycleCount: 1, workflow: 0, products: 0 });
    person.raw.customProducts = [
      makeProduct(person, 0, { dataId: 'same-product-id' }),
      makeProduct(person, 1, { dataId: 'same-product-id' }),
    ];
  });

  addPerson('migration-rejects-workflow-data-string', (person) => {
    person.rejectReason = 'SNAPSHOT_WORKFLOW_INVALID';
    person.raw = standardRaw(person, { cycleCount: 1, workflow: 0, products: 0 });
    person.raw.workflowAwareness = [{ id: 'bad-workflow', data: 'not-an-object' }];
  });

  addPerson('migration-rejects-legacy-cycle-slash-id', (person) => {
    person.rejectReason = 'SNAPSHOT_CYCLE_ID_INVALID';
    person.raw = standardRaw(person, { cycleCount: 0, workflow: 0, products: 0 });
    person.raw.settings = makeSettings(rng, {
      legacyCycles: { 'bad/id': makeLegacyCycleEntry(rng, 'Slash id cycle') },
    });
  });

  addPerson('migration-rejects-cycle-metadata-string', (person) => {
    person.rejectReason = 'SNAPSHOT_CYCLE_METADATA_INVALID';
    person.raw = standardRaw(person, { cycleCount: 1, workflow: 0, products: 0 });
    person.raw.cycles[0].metadata = 'not-an-object';
  });

  for (let n = 0; n < 15; n += 1) {
    addPerson('clerk-only-no-legacy-profile', (person) => {
      person.profileKind = 'clerk-only';
      person.firebaseEmail = null;
      person.raw = null;
    });
  }

  addPerson('wrong-key-snapshot-owner', (person) => {
    person.firebaseEmail = 'wrong-key-owner@example.invalid';
    person.clerkEmail = 'wrong-key-owner@example.invalid';
    person.raw = standardRaw(person, { cycleCount: 4 });
  });

  addPerson('wrong-key-snapshot-recipient', (person) => {
    person.firebaseEmail = 'wrong-key-recipient@example.invalid';
    person.clerkEmail = 'wrong-key-recipient@example.invalid';
    person.raw = standardRaw(person, { cycleCount: 2 });
  });

  addPerson('webhook-before-migration-clerk-metadata', (person) => {
    withStripeIntent(person, 'missing');
    person.signIn = false;
    person.signInHold = 'webhook-before-migration';
    person.raw = standardRaw(person, { entitlement: premiumEntitlement(person) });
  });

  addPerson('webhook-before-migration-legacy-metadata', (person) => {
    withStripeIntent(person, 'missing');
    person.signIn = false;
    person.signInHold = 'webhook-before-migration';
    person.raw = standardRaw(person, { entitlement: premiumEntitlement(person) });
  });

  addPerson('webhook-checkout-subject', (person) => {
    withStripeIntent(person, 'active');
    person.raw = standardRaw(person);
  });

  return people;
}

function convertLegacyCycles(person) {
  const settings = person.raw?.settings;
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return [];
  let legacy = settings.cloudCycles;
  if (legacy === undefined || legacy === null) return [];
  if (typeof legacy === 'string') {
    // The real exporter parses valid JSON strings; unparseable ones are
    // recorded as export failures before conversion runs.
    try { legacy = JSON.parse(legacy); } catch { return []; }
  }
  if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) return [];
  return Object.entries(legacy).map(([id, raw]) => {
    const metadata = raw?.metadata ?? raw;
    const payloadJson = typeof (raw?.payloadJson ?? raw?.payload) === 'string'
      ? (raw.payloadJson ?? raw.payload)
      : JSON.stringify(raw?.payloadJson ?? raw?.payload ?? {});
    return {
      id,
      label: metadata?.label,
      cycleDate: metadata?.cycleDate,
      metadata,
      payloadJson,
      payloadBytes: byteLength(payloadJson),
      createdAt: metadata?.createdAt || new Date(0).toISOString(),
      updatedAt: metadata?.updatedAt || metadata?.createdAt || new Date(0).toISOString(),
    };
  });
}

function mergedCycles(person) {
  const byId = new Map();
  for (const cycle of convertLegacyCycles(person)) byId.set(cycle.id, cycle);
  for (const cycle of person.raw?.cycles ?? []) byId.set(cycle.id, cycle);
  return [...byId.values()];
}

function exportFailureReason(person) {
  const cycles = mergedCycles(person);
  if (cycles.length > LIMITS.maxSnapshotCycles) return `Snapshot cycle limit exceeded (${cycles.length} > ${LIMITS.maxSnapshotCycles}).`;
  if ((person.raw?.workflowAwareness ?? []).length > LIMITS.maxSnapshotWorkflowRecords) return 'Snapshot workflow record limit exceeded.';
  if ((person.raw?.customProducts ?? []).length > LIMITS.maxSnapshotCustomProducts) return 'Snapshot custom product limit exceeded.';
  for (const cycle of cycles) {
    const label = typeof cycle.label === 'string' ? cycle.label.trim() : '';
    const cycleDate = typeof cycle.cycleDate === 'string' ? cycle.cycleDate : '';
    if (!label || label.length > 200 || !cycleDate || cycleDate.length > 32) {
      return 'Invalid cycle label or date.';
    }
    try { JSON.parse(cycle.payloadJson); } catch { return 'Invalid cycle payload.'; }
  }
  const legacy = person.raw?.settings?.cloudCycles;
  if (typeof legacy === 'string') {
    try { JSON.parse(legacy); return null; } catch { return 'Unparseable legacy cloudCycles.'; }
  }
  return null;
}

/**
 * Restates the beta exporter's per-account decisions over the generated
 * profiles, in generation order (which matches padded document id order).
 * Returns the by-email hash map the Worker reads from R2, plus a per-person
 * export status. The wrong-key cohort is adjusted by the caller, because a
 * misfiled R2 object is an upload accident, not an exporter decision.
 */
export function simulateExporterExport(people) {
  const seenEmails = new Set();
  const snapshotByEmailHash = new Map();
  for (const person of people) {
    if (person.profileKind === 'clerk-only') {
      person.exportStatus = 'no-profile';
      continue;
    }
    const email = normalizeEmail(person.firebaseEmail);
    if (!email) {
      person.exportStatus = 'missing-email';
      continue;
    }
    if (seenEmails.has(email)) {
      person.exportStatus = 'duplicate-email';
      continue;
    }
    seenEmails.add(email);
    const failure = exportFailureReason(person);
    if (failure) {
      person.exportStatus = 'account-failure';
      person.exportFailureReason = failure;
      continue;
    }
    person.exportStatus = 'included';
    const snapshot = {
      uid: person.legacyUid,
      email,
      userProfile: { email: person.firebaseEmail, betaAccess: person.betaAccess === true },
      userSettings: person.raw?.settings ?? null,
      userEntitlement: person.raw?.entitlement ?? null,
      userMetrics: person.raw?.metrics ?? null,
      cloudCycles: mergedCycles(person),
      workflowAwareness: person.raw?.workflowAwareness ?? [],
      customProducts: person.raw?.customProducts ?? [],
    };
    person.snapshot = snapshot;
    Object.defineProperty(person, 'snapshotBytes', { enumerable: true, configurable: true, get: () => byteLength(JSON.stringify(snapshot)) });
    snapshotByEmailHash.set(emailHash(email), snapshot);
  }
  return snapshotByEmailHash;
}

/**
 * Builds the R2 manifest fixture for the snapshots that were included in the
 * synthetic export. It models the manifest left after a clean finished export
 * of those per-user files. The profiles the exporter drops are still counted
 * in the report, while the focused tests separately prove that a missing,
 * incomplete, or unlisted manifest is refused before any import.
 */
export function buildSnapshotManifest(snapshotsByHash) {
  const userSnapshotEmailHashes = [...snapshotsByHash.keys()].sort();
  return {
    projectId: 'gfc-migration-rehearsal-synthetic-project',
    fullSnapshotCount: Math.max(1, userSnapshotEmailHashes.length),
    userSnapshotCount: userSnapshotEmailHashes.length,
    userSnapshotEmailHashes,
    skippedNoEmailCount: 0,
    malformedLegacyCycleCount: 0,
    accountFailures: [],
    complete: true,
  };
}
