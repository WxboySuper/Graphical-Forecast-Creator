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
    const page = await response.text();
    assert.match(page, /version 3\.0/);
    assert.match(page, /href="https:\/\/status\.gfcweather\.com"/);
  });
  it("returns JSON for API and version paths", async () => {
    for (const path of ["/api", "/api/data", "/version.json"]) {
      const response = await call(path);
      assert.equal(response.status, 503);
      assert.match(response.headers.get("Content-Type"), /application\/json/);
      const body = await response.json();
      assert.equal(body.error, "scheduled_maintenance");
      assert.match(body.message, /3\.0 upgrade\. Updates: https:\/\/status\.gfcweather\.com/);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
    }
  });
  it("bypasses only on a configured exact secret and forwards the original request", async () => {
    let forwarded;
    const binding = { fetch: async request => { forwarded = request; return new Response("new app"); } };
    const response = await worker.fetch(new Request("https://app.gfcweather.com/check", { headers: { "x-gfc-maintenance-bypass": "secret" } }), { BYPASS_SECRET: "secret", CUTOVER_APP: binding });
    assert.equal(await response.text(), "new app");
    assert.equal(forwarded.url, "https://app.gfcweather.com/check");
    assert.equal(forwarded.headers.get("x-gfc-maintenance-bypass"), null);
  });
  it("serves maintenance when the app binding is missing", async () => {
    const response = await call("/", { "x-gfc-maintenance-bypass": "secret" });
    assert.equal(response.status, 503);
    const unbound = await worker.fetch(new Request("https://x.test/", { headers: { "x-gfc-maintenance-bypass": "secret" } }), { BYPASS_SECRET: "secret" });
    assert.equal(unbound.status, 503);
  });
  it("fails closed when unset or mismatched", async () => {
    assert.equal((await worker.fetch(new Request("https://x.test/", { headers: { "x-gfc-maintenance-bypass": "secret" } }), {})).status, 503);
    assert.equal((await worker.fetch(new Request("https://x.test/", { headers: { "x-gfc-maintenance-bypass": "wrong" } }), { BYPASS_SECRET: "secret" })).status, 503);
  });
});

