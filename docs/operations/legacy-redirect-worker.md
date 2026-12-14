# Legacy redirect Worker operations

The `gfc-legacy-redirect` Worker in `cloudflare/legacy-redirect-worker.mjs` replaces the VPS nginx redirect for the two old hostnames. Page requests get a permanent 308 to the same path and query on the new host. API requests are never redirected. Each host either forwards them untouched to a configured API origin or answers 410 JSON.

| Old hostname | Page target | API mode variable |
| --- | --- | --- |
| `gfc.weatherboysuper.com` | `https://app.gfcweather.com` | `LEGACY_PRODUCTION_API_MODE` |
| `beta-gfc.weatherboysuper.com` | `https://beta.gfcweather.com` | `LEGACY_BETA_API_MODE` |

Merging the Worker code activates nothing. The custom-domain routes stay commented out in `cloudflare/wrangler.legacy-redirect.jsonc`, no workflow deploys this Worker, and no Cloudflare resources were created with the code change. A human enables routes and deploys by hand at cutover time.

## Cutover order

The order below is load bearing. Today the production Worker on `app.gfcweather.com` proxies `/api/*` to `https://gfc.weatherboysuper.com`. If the legacy Worker also forwarded API calls to `app.gfcweather.com`, the two Workers would call each other in a loop. The legacy Worker refuses any API origin on a legacy hostname and answers 503, and a hop header caps any loop that goes through another Worker at 508, but refusing traffic is still an outage. Fix the app Worker first.

1. Give the VPS API a direct hostname that bypasses both Workers. Add a DNS-only record for a name such as `<direct-api-origin>`, install a valid TLS certificate for it, and serve `/api/*` from nginx on the VPS to the local API process. The nginx locations in `server/nginx-legacy-redirect.conf` are the template, with only the server name changed. Keep the record grey-clouded so it resolves straight to the VPS. Do not put the server address in the repository.
2. Point `gfc-production` at that direct origin. Set `API_ORIGIN` in `cloudflare/wrangler.production.jsonc` to the direct origin, deploy through the normal production path, and confirm `https://app.gfcweather.com/api/capabilities/status` works while `gfc.weatherboysuper.com` DNS still points at the VPS. That independence is the proof this step is safe. Do the equivalent check for beta. The beta Worker owns the beta API itself today, so the legacy beta origin can be the beta app host once its API answers match what old beta clients expect.
3. Move the Stripe webhook. In the Stripe dashboard, point the billing webhook at `https://app.gfcweather.com/api/billing/webhook` and send a test event. Confirm the server logs a verified signature. Forwarding on the old hostname preserves raw bodies, so events sent to the old address keep verifying during the transition. Never switch a host to gone mode while Stripe still posts to that hostname.
4. Configure the legacy Worker. Set `LEGACY_PRODUCTION_API_ORIGIN` and `LEGACY_BETA_API_ORIGIN` to the direct origin from step 1. Direct is preferred over the app hostname even after step 2, because it removes one hop and the loop question entirely. Set the secrets with `pnpm dlx wrangler@4 secret put LEGACY_PRODUCTION_WORKER_SHARED_SECRET --config cloudflare/wrangler.legacy-redirect.jsonc`, using the same value as `PRODUCTION_WORKER_SHARED_SECRET` in the VPS API environment, and the beta equivalent. Run the smoke script from the Verification section before touching DNS.
5. Move DNS and deploy. Uncomment the routes in the Wrangler config, deploy by hand with `pnpm dlx wrangler@4 deploy --config cloudflare/wrangler.legacy-redirect.jsonc`, and run the verification requests below. Keep the nginx legacy redirect installed on the VPS during the soak. It stays unused while DNS points at Cloudflare and becomes the rollback path if DNS moves back.

## DNS and TLS

A Worker custom domain needs the `weatherboysuper.com` zone active in the same Cloudflare account. Check that first, well before the cutover window.

If the zone is already on Cloudflare, the custom-domain deploy creates the proxied DNS record and the edge certificate by itself. If the zone still sits at the registrar, there are two honest options. Move the zone to Cloudflare with a nameserver change at the registrar, which has the longest rollback tail and should happen weeks ahead. Or keep registrar DNS and follow the record Cloudflare shows for externally managed custom domains, with a certificate covering the hostname. Pick one path in advance. Do not improvise DNS during the window.

Record the current DNS values for both hostnames in the change ticket before starting. Where the registrar lets you set TTL, drop it to 300 at least a day ahead so rollback propagates quickly. Cloudflare proxied records manage their own TTL.

Edge TLS ends at Cloudflare for the legacy hostnames, so the old nginx certificates stop mattering for public traffic once DNS moves. The direct API origin from step 1 is different. The legacy Worker fetches it over HTTPS and verifies the certificate, so an expired certificate there shows up as 502 responses. Set the zone SSL mode to Full Strict once that origin serves a valid certificate.

Two renewal traps are worth naming. Certbot HTTP-01 renewals for the old hostnames on the VPS will fail while those names resolve to Cloudflare, so keep the existing certificates valid through the soak with DNS-01 renewal or a reissue before cutover. Rollback needs a valid certificate waiting on the VPS. Browsers also cached the old HSTS policy, `max-age=31536000` with no subdomain flag, from the nginx days. The Worker sends the same policy on redirects and API answers. Cached HSTS upgrades plain HTTP on the device before DNS is consulted, which helps rollback and does not affect sibling subdomains.

## Rollback

Roll back in the reverse order of the damage.

1. Worker fault only. Redeploy the previous Worker version with `pnpm dlx wrangler@4 rollback --config cloudflare/wrangler.legacy-redirect.jsonc`. DNS stays put.
2. DNS or TLS fault. Remove the custom-domain routes, redeploy or delete the routes in the dashboard, and restore the recorded DNS values for both hostnames. Lower TTLs from the prep step make this fast.
3. Confirm nginx is live on the VPS. `server/nginx-legacy-redirect.conf` should still be installed. If it was removed, reinstall it from the repository, run `nginx -t`, and reload. Pages should 308 from nginx and `/api/*` should proxy to the local API again.
4. Leave the app Worker alone unless the direct origin itself is at fault. Step 2 of the cutover moved `gfc-production` off the legacy hostname for good reasons, and legacy DNS rollback does not need it moved back. Use the normal production rollback only when the direct origin is the problem.
5. Leave the Stripe webhook where it is if the app API is healthy. Move it back to the legacy hostname only when the app API itself was rolled back.

Delete nothing on the VPS during the soak. The nginx vhosts, certificates, and DNS values are the rollback path.

## Client IP, webhooks, Sentry, and old clients

Forwarding streams the request body through untouched. Nothing parses or re-encodes it, and no content length is rewritten. A Stripe webhook keeps its exact bytes and signature header, so `constructEvent` at the origin verifies the same payload. The unit tests sign a payload, forward it, and verify the signature over the captured bytes.

Client IP handling matches the nginx redirect. Spoofable `X-Forwarded-For`, `X-Real-IP`, worker IP headers, and `X-Forwarded-Proto` from the client are dropped. The Worker sets `X-Forwarded-For` and `X-Real-IP` to the single `cf-connecting-ip` value and forces `X-Forwarded-Proto: https`. Trusted worker headers are added only when the paired shared secret is configured and the address looks like an IP. The server checks that secret before trusting the address. Without the secret, requests still forward, but the server sees a Cloudflare edge address and rate limits get coarser. Set the secret before cutover.

The Sentry tunnel is a relative `/api/sentry-tunnel` POST, so a cached old page sends envelopes to the old hostname. Forward mode passes the body untouched to the origin tunnel, which still enforces its size limit. Gone mode answers 410 and the old SDK drops the event while the app keeps working. That trade is fine after the soak, when few cached pages remain.

Page redirects use 308, which tells clients to resend the same method and body. API paths are deliberately not redirected. Old API clients, webhook senders, and other non-browser callers keep working in forward mode without needing redirect support. Retire forwarding host by host only after logs show the traffic is gone. Pages can redirect forever at near zero cost.

## Verification

Run the unit tests and the local smoke test before any DNS change.

```powershell
node --test cloudflare/legacy-redirect-worker.test.mjs
node cloudflare/legacy-redirect-worker.smoke.mjs
```

The smoke script starts a stub API origin and `wrangler dev`, then checks production and beta page redirects, byte-for-byte webhook forwarding, Sentry tunnel forwarding, and gone mode over real HTTP.

After deploying with routes enabled, check both hostnames by hand.

```powershell
curl.exe -I https://gfc.weatherboysuper.com/forecast/workspace?day=2
curl.exe -I https://beta-gfc.weatherboysuper.com/forecast
curl.exe https://gfc.weatherboysuper.com/api/capabilities/status
```

The page requests should show 308 with the matching `gfcweather.com` location and the HSTS header. The API request should return the same JSON as calling the app hostname directly. Resend one Stripe test event to the new webhook address and confirm a verified signature in the server log before calling the cutover done.
