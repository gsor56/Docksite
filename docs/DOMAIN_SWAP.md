# Docksite domain setup and rollback

Current apex hosting and automatic read-only fallback are documented in [MIGRATION_ALTARE.md](MIGRATION_ALTARE.md). Repository publishing must never change that apex. Issued-host delivery is separate: see [the Altare/Pages assessment](VOLUNTEER_REVIEW.md#domain-recommendation). A Caddy DNS-challenge certificate does not by itself route public HTTPS from an arbitrary CNAME to an assigned port.

## Current host

Altare is the current primary, with the existing apex-only automatic Bot fallback. Use [the current hosting runbook](MIGRATION_ALTARE.md) and [current release record](REPO_REVIEW_RELEASE.md). Publishing remains off; the following Bot domain notes describe the original setup.

## Historical Bot-Hosting setup

The Bot-Hosting deployment serves `https://docksite.dpdns.org` from `/release-7c613da/index.js` on the assigned `SERVER_PORT`. Cloudflare’s active zone has a DNS-only CNAME from `docksite.dpdns.org` to `ingress.bot-hosting.cloud`. Keep it DNS-only so the Bot-Hosting edge can serve TLS. Public resolvers can return the edge IP because Cloudflare flattens CNAMEs at the zone apex. Keep the existing TXT records while the hostname is attached.

The provider’s original hostname is `jra1rczj3i.apps.bot-hosting.cloud`. It is configured as `LEGACY_PLATFORM_HOST` and sends uncached HTTP 302 redirects for GET and HEAD, preserving the request path and query. The target comes from `BASE_DOMAIN` and `URL_SCHEME`. Forms and signed requests use the canonical hostname directly.

## Move to a .tech or .live domain

1. Record the current domain, flags and storage paths from **Domains** and **Environment**. Make a consistent SQLite backup and save the running source tree and dependency lockfile before the change. Keep the backups off-repo. Verify SQLite integrity, foreign keys and the archive checksums. Keep session keys and other secrets in the host’s environment.
2. In **Domains**, attach the new hostname and add exactly the records shown by Bot-Hosting. Use a DNS-only CNAME for the Bot-Hosting target. Verify public DNS, the hostname in the certificate and the HTTP-to-HTTPS redirect. Arrange HTTPS routing for the former name before replacing the custom hostname if old links need to keep working. [Bot-Hosting domain guide](https://bot-hosting.net/docs/guides/link-a-domain)
3. Set `BASE_DOMAIN` to the verified hostname without scheme or port. Keep `NODE_ENV=production`, `URL_SCHEME=https` and `URL_MODE=path`. Set `LEGACY_PLATFORM_HOST` to a former hostname that still reaches the app with working HTTPS. `TRUST_PROXY=1` assumes one trusted ingress and a private upstream. Keep `PROJECTS_ENABLED=false`, `PROJECTS_DEMO=false` and `ADMIN_API_ENABLED=false` for the public-site rollout. [Deployment settings](../DEPLOYMENT.md)
4. Start `index.js` using the same database and upload locations. Confirm the homepage, directory, CMS login, registration, policy pages, robots.txt, sitemap and LLM discovery over HTTPS. Verify canonical URLs, an old deep link with a query, host-only Secure cookies and any already-published short links. Browser sessions belong to one hostname, so users sign in again after a move.
5. Update public links and the site-address wording in Terms when leaving the free namespace. Review queued email notices for old URLs. Existing bookmarks and short links need the former hostname to keep its TLS coverage and redirect.

## Hostname limits and managed subdomains

Bot-Hosting documents one custom domain field per deployment and a separate provider alias. Confirm simultaneous custom hostnames or wildcards with the provider before relying on them. If the old custom domain needs to stay reachable after replacement, use an HTTPS redirect endpoint on infrastructure you control. [Bot-Hosting Developer API](https://bot-hosting.net/api)

A certificate for `*.docksite.dpdns.org` covers a single issued label such as `tool.docksite.dpdns.org`. Arrange separate TLS coverage for the apex and any deeper names. A DNS record still needs an ingress that serves the requested host over HTTPS and preserves the hostname when forwarding to Docksite.

For a later managed launch, set `PROJECT_DOMAIN_SUFFIX` to the exact managed Cloudflare zone and `PROJECT_DNS_TARGET` to a Docksite-controlled redirect ingress with that TLS and routing capability. Set `CLOUDFLARE_DNS_ZONE_ID` and the private `CLOUDFLARE_DNS_TOKEN` for that zone. Leave the target and DNS credentials unused for this public-site release. When enabled, Docksite creates a DNS-only CNAME to its ingress, and that ingress redirects to the project’s approved HTTPS URL. Developers run the tool on their own host. The custom-domain workflow uses TXT ownership verification and the developer’s own HTTPS hosting. The app manages one suffix at a time, so plan a separate transition for any issued names before changing it. [Project lifecycle](PROJECT_LIFECYCLE.md)

## Roll back

The candidate and a verified archive of the running release were rehearsed on Node 24 with the same disposable SQLite database. The previous release started again after the candidate, and both served the test short link and the same six core migrations.

1. Keep the current and previous source directories and lockfiles until verification is complete. Rehearse both against the same disposable database and uploads.
2. To roll back release `7c613da`, restore **Startup → Start command** to `npm ci --omit=dev --no-audit --no-fund && exec node index.js`. That command uses the previous source at the volume root. Keep Node 24, the assigned port and the absolute database and upload paths. Restart if the provider leaves the process offline. If the original source is unavailable, use the verified source archive and its lockfile.
3. Confirm the previous homepage, CMS login, canonical URL and database path. If SQLite itself must be restored, stop writers first, account for writes since the snapshot, restore through SQLite from the verified copy and check integrity before starting again.
