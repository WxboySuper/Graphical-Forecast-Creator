# Cloud-cycle storage contract

Issue: [#709](https://github.com/WxboySuper/Graphical-Forecast-Creator/issues/709)

## Ownership

Each `cloudCycles/{cycleId}` document contains metadata and the server-derived
`payloadBytes` value. The serialized forecast is stored separately at
`cloudCycles/{cycleId}/payload/payload`.

The client lists metadata only. Loading or deleting one cycle performs the
additional payload-document operation for that cycle. The server validates the
payload size and derives the UTF-8 byte count from the received JSON; clients do
not define the persisted byte count.

## Premium rules

Saving a new cycle and renaming one are premium writes. Reading, loading, and
deleting an owned cycle stay open to a lapsed premium account, so users can get
their data out or remove it. The rule is enforced in three places that must
agree:

| Operation | Clerk + D1 worker (`cloudflare/beta-clerk-d1-worker.mjs`) | Firestore rules | Client (`useCloudCycles`, Cloud Library) |
| --- | --- | --- | --- |
| Save (POST) | `requirePremiumCloudStorage` | `create`/`update` need `hasPremiumAccess()` | save blocked without premium |
| Rename (PATCH) | `requirePremiumCloudStorage` | `update` needs `hasPremiumAccess()` | rename control shown only with premium |
| Read / load | owner only | owner only | open for all owners |
| Delete | owner only | owner only | shown for all owners |

## Bounded operations

The save endpoint checks each workspace's quota (`CLOUD_CYCLE_QUOTA_BY_WORKSPACE`
in `server/cloud-cycle-quota.js`) with one metadata-only query, bounded by
`MAX_CLOUD_CYCLES_TOTAL + 1`. It never downloads payload documents or scans an
unbounded tenancy-wide set while saving one cycle. A cycle with no `workspaceId`
is legacy Severe and counts against Severe. A cycle cannot move to another
workspace on overwrite (409), so a move cannot bypass the target cap. The D1
Worker enforces the same caps in SQL (`cloudflare/migrations/0006`). Admin storage metrics use Firestore count and sum
aggregates. The capped scan is an emulator/test-double fallback only and is
limited to 1,001 documents.

## Migration and rollback

Legacy inline payloads remain readable. A legacy read writes the metadata and
payload to the new locations in one batch, then clears the old user-settings
field. If the batch or cleanup fails, the legacy source remains available and
the next read retries the migration. The old field is removed only after the
new documents have been committed, so rollback is a matter of retaining the
legacy source until the new path has been verified.

## Reconciliation

`payloadBytes` is the exact UTF-8 byte length of each stored JSON payload.
Storage metrics sum those per-cycle values and add documented fixed metadata
overhead estimates for the admin dashboard. The aggregate path is the source
of truth; the short cache reduces repeated admin reads without changing the
stored data contract.
