import { describe, it } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";

const call = (path, headers = {}) => worker.fetch(new Request(`https://gfcweather.com${path}`, { headers }), {});

describe("maintenance worker", () => {
  it("returns uncached 503 HTML for arbitrary browser paths", async () => {
    const response = await call("/some/route");
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Retry-After"), "300");
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.match(response.headers.get("Content-Type"), /text\/html/);
    assert.match(await response.text(), /scheduled maintenance/);
  });
  it("returns JSON for API and version paths", async () => {
    for (const path of ["/api", "/api/data", "/version.json"]) {
      const response = await call(path);
      assert.equal(response.status, 503);
      assert.match(response.headers.get("Content-Type"), /application\/json/);
      assert.equal((await response.json()).error, "scheduled_maintenance");
      assert.equal(response.headers.get("Cache-Control"), "no-store");
    }
  });
  it("bypasses only on a configured exact secret and forwards the original request", async () => {
    const originalFetch = globalThis.fetch;
    let forwarded;
    const binding = { fetch: async request => { forwarded = request; return new Response("new app"); } };
    try {
      const response = await worker.fetch(new Request("https://app.gfcweather.com/check", { headers: { "x-gfc-maintenance-bypass": "secret" } }), { BYPASS_SECRET: "secret", CUTOVER_APP: binding });
      assert.equal(await response.text(), "new app");
      assert.equal(forwarded.url, "https://app.gfcweather.com/check");
    } finally { globalThis.fetch = originalFetch; }
  });
  it("fails closed when unset or mismatched", async () => {
    assert.equal((await worker.fetch(new Request("https://x.test/", { headers: { "x-gfc-maintenance-bypass": "secret" } }), {})).status, 503);
    assert.equal((await worker.fetch(new Request("https://x.test/", { headers: { "x-gfc-maintenance-bypass": "wrong" } }), { BYPASS_SECRET: "secret" })).status, 503);
  });
});

