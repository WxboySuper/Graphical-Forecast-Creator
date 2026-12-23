import { chmod, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Injects the production D1 database id into a generated copy of the production Clerk+D1 config at deploy time.
// The id stays out of the repository: the committed config keeps the marker, and the generated file is git-ignored.
// The hostname placeholder is not touched here. Wrangler refuses to deploy while it remains.

export const PRODUCTION_D1_ID_PLACEHOLDER = 'SET_AFTER_CREATING_PRODUCTION_D1';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Returns the trimmed D1 database id, or throws unless it is the UUID wrangler d1 create returns. */
export function productionD1DatabaseIdFrom(value) {
  const databaseId = String(value ?? '').trim();
  if (!UUID_PATTERN.test(databaseId)) {
    throw new Error('PRODUCTION_D1_DATABASE_ID must contain the UUID returned by wrangler d1 create.');
  }
  return databaseId;
}

/** Returns the template with its database id marker replaced. Throws if the marker is missing or survives. */
export function renderProductionClerkD1Config(template, databaseId) {
  if (!template.includes(PRODUCTION_D1_ID_PLACEHOLDER)) {
    throw new Error('Production Clerk+D1 config template is missing its database id marker.');
  }
  const rendered = template.replaceAll(PRODUCTION_D1_ID_PLACEHOLDER, databaseId);
  if (rendered.includes(PRODUCTION_D1_ID_PLACEHOLDER)) {
    throw new Error('Production Clerk+D1 config still contains an unresolved database id marker.');
  }
  return rendered;
}

async function main() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const configPath = path.join(repoRoot, 'cloudflare/wrangler.production.clerk-d1.jsonc');
  const generatedPath = path.join(repoRoot, 'cloudflare/wrangler.production.clerk-d1.generated.jsonc');
  const databaseId = productionD1DatabaseIdFrom(process.env.PRODUCTION_D1_DATABASE_ID);
  let template;
  try {
    template = await readFile(configPath, 'utf8');
  } catch (error) {
    throw new Error(`Production Clerk+D1 config template not found at ${configPath}: ${error.message}`);
  }
  await writeFile(generatedPath, renderProductionClerkD1Config(template, databaseId), { encoding: 'utf8', mode: 0o600 });
  await chmod(generatedPath, 0o600);
  console.log(`Prepared ${generatedPath} using the configured production D1 database id.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
