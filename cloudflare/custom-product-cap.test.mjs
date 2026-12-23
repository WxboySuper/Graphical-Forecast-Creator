/** The Worker and D1 custom product caps must match the slots firestore.rules allows (#2280). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const rules = read('../firestore.rules');
const slotList = rules.slice(rules.indexOf('function isAllowedCustomProductSlot'));
const firestoreSlots = slotList.slice(0, slotList.indexOf('}')).match(/'product-\d+'/g).length;

test('Worker and migration slot caps equal the Firestore slot count', () => {
  for (const file of ['./beta-clerk-d1-worker.mjs', './beta-user-migration.mjs']) {
    assert.equal(Number(/const MAX_CUSTOM_PRODUCTS = (\d+);/.exec(read(file))[1]), firestoreSlots, file);
  }
});

test('D1 accepts as many custom products as Firestore has slots and refuses the next', () => {
  const db = new DatabaseSync(':memory:');
  const directory = new URL('./migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter((file) => file.endsWith('.sql')).sort()) db.exec(read(`./migrations/${name}`));
  db.prepare(`INSERT INTO users (clerk_id, email, email_verified, created_at, updated_at) VALUES ('u', 'u@example.com', 1, 'now', 'now')`).run();
  const insert = db.prepare(`INSERT INTO custom_products (user_id, slot_id, product_id, data_json) VALUES ('u', ?, ?, '{}')`);
  for (let n = 1; n <= firestoreSlots; n += 1) insert.run(`product-${n}`, `id-${n}`);
  assert.throws(() => insert.run('product-over', 'id-over'), /custom_product_quota_reached/);
});
