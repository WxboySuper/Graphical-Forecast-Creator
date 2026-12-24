# Production migration snapshot upload

Puts the final Firestore export into `gfc-production-firestore-migration-snapshot`, the R2 bucket the v3 Worker
reads on a user's first sign-in, and verifies it. Part of #1913. Every command here needs the release owner's
go-ahead. Run it after the export in the [write freeze runbook](cutover-write-freeze.md) and before the Worker
takes real sign-ins.

The script prints only counts and digests. The export directory and the terminal that loads the Firebase
credentials are private: keep both outside the repo.

## 1. Export

Freeze writes first, then export **without** `--include-emails`. The script refuses a filtered export.

```powershell
$env:FIREBASE_ADMIN_PROJECT_ID = '<production Firebase project id>'
$env:BETA_FIREBASE_PROJECT_ID = $env:FIREBASE_ADMIN_PROJECT_ID   # the exporter requires both to match
# Load FIREBASE_ADMIN_CLIENT_EMAIL and FIREBASE_ADMIN_PRIVATE_KEY from the private env file.
node server/export-firestore-beta-snapshot.mjs --output C:\private\gfc-production-snapshot
```

The exporter prints a line per account containing its email hash, so do not paste its output anywhere.

An export with a missing email, a duplicate email, a malformed cycle or an account over a snapshot limit is marked
`complete: false`, and neither this script nor the Worker accepts it. Resolve those accounts and export again. Do
not edit `manifest.json`.

## 2. Dry run (the default, no network)

```powershell
node scripts/upload-production-snapshot.mjs --snapshot C:\private\gfc-production-snapshot --project <production Firebase project id>
```

It checks that the manifest is complete and for that project, that `full-snapshot.jsonl` has the expected number
of documents, and that `by-email` holds exactly the listed accounts, each passing the Worker's identity checks.
Compare the counts with the production inventory, and `full-snapshot.jsonl sha256` with the one in the private
release log. Record `Export sha256`.

It does not check the Worker's import size limits (20 MB per account, 750 KB per cycle). See the
[migration rehearsal](../../cloudflare/migration-rehearsal/README.md).

## 3. Upload and verify

Install the pinned Wrangler (`wranglerVersion` in `cloudflare/workers.json`) outside the repo, and sign in to the
production Cloudflare account:

```powershell
npm install --prefix C:\private\wrangler-tool wrangler@4.160.1
$wrangler = 'C:\private\wrangler-tool\node_modules\wrangler\bin\wrangler.js'
$env:CLOUDFLARE_ACCOUNT_ID = '<production account id>'
node $wrangler login
node $wrangler whoami

node scripts/upload-production-snapshot.mjs --snapshot C:\private\gfc-production-snapshot --project <production Firebase project id> --upload --wrangler $wrangler --expected-sha256 <Export sha256 from step 2>
```

The script refuses to start if the bucket already has a `manifest.json` or part of a different export. It records
the export sha256 in `upload-export.sha256`, uploads the data, downloads every
object again and compares its sha256, and only then publishes `manifest.json`. Success is the line
`Uploaded and verified N export objects`, where N is the account count plus 2. Each object takes two Wrangler calls, so
allow time inside the freeze window.

## Abort and undo

**Stop an upload:** press Ctrl+C. Until `manifest.json` is published the Worker imports nothing. Rerunning step 3
is safe. If you stopped while `manifest.json` itself was being checked, run the undo command and start again.

**Undo, only before the Worker takes real sign-ins:**

```powershell
node scripts/upload-production-snapshot.mjs --snapshot C:\private\gfc-production-snapshot --project <production Firebase project id> --delete --wrangler $wrangler --expected-sha256 <Export sha256 from step 2>
```

It deletes `manifest.json` first, then this export's objects, then `upload-export.sha256`, and leaves everything
else in the bucket (such as `d1-backups/`). It refuses unless `upload-export.sha256` matches this export. To
replace an upload, including a half-finished one, undo it with its own directory before uploading a new export, so
keep each uploaded directory until then. Wrangler cannot list a bucket, so without that directory the objects have to be removed from the
Cloudflare dashboard.

After real sign-ins start, do not delete or replace the snapshot: a user who has not migrated yet would get an
empty account. To abort the cutover itself, follow the [write freeze runbook](cutover-write-freeze.md).

## Cleanup

If a run was killed, delete any `gfc-snapshot-verify-*` folder in the system temp directory, because it can hold
user data. Keep the R2 objects until the maintainer decides the migration source can be deleted. Remove the local
export once cutover is verified.
