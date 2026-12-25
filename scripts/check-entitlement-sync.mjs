#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const usage = 'Usage: node scripts/check-entitlement-sync.mjs <firestore-export.jsonl> <d1-export.jsonl>';

function parseLines(text, label) {
  return text.split(/\r?\n/).flatMap((line, index) => {
    if (!line.trim()) return [];
    try {
      return [JSON.parse(line)];
    } catch {
      throw new Error(`${label}: invalid JSON on line ${index + 1}`);
    }
  });
}

function entitlementPayload(row, label) {
  let payload = row?.data_json ?? row?.data ?? row;
  if (typeof payload === 'string') return parseEntitlementJson(payload, label);
  if (isEntitlementObject(payload)) return payload;
  throw new Error(`${label}: each row must contain an entitlement object`);
}

function parseEntitlementJson(payload, label) {
  try {
    const parsed = JSON.parse(payload);
    if (isEntitlementObject(parsed)) return parsed;
  } catch {
    throw new Error(`${label}: data_json must contain valid JSON`);
  }
  throw new Error(`${label}: each row must contain an entitlement object`);
}

function isEntitlementObject(payload) {
  return payload !== null && typeof payload === 'object' && !Array.isArray(payload);
}

function summarize(rows, label) {
  let premium = 0;
  for (const row of rows) {
    if (entitlementPayload(row, label).premiumActive === true) premium += 1;
  }
  return { total: rows.length, premium };
}

async function main(args) {
  if (args.length !== 2) throw new Error(usage);
  const [firestorePath, d1Path] = args;
  const [firestoreText, d1Text] = await Promise.all([
    readFile(firestorePath, 'utf8'),
    readFile(d1Path, 'utf8'),
  ]);
  const firestore = summarize(parseLines(firestoreText, 'Firestore export'), 'Firestore export');
  const d1 = summarize(parseLines(d1Text, 'D1 export'), 'D1 export');
  process.stdout.write(`Firestore entitlements: ${firestore.total} total, ${firestore.premium} premium\n`);
  process.stdout.write(`D1 entitlements: ${d1.total} total, ${d1.premium} premium\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

export { parseLines, summarize };
