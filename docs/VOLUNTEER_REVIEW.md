# Repository review

This extension reuses managed projects, the CMS, signed admin API, local operator store, guarded DNS providers, reports, account deletion and durable DNS reconciliation. It never clones, builds or runs third-party code.

## Local setup and data

Use disposable SQLite/uploads. Set `PROJECTS_ENABLED=true`, `PROJECT_REPO_REVIEW_ENABLED=true` and the existing separate admin signing settings. Keep production flags off. `GITHUB_READ_TOKEN` is optional and must be read-only. The fixed `https://api.github.com` client never redirects or sends this token to tool hosts. `GITHUB_REPO_MAX_KB` defaults to 102400. Metadata is cached for five minutes (at most 256 entries), with bounded bodies/timeouts and rate-reset backoff. Manual checks refresh metadata while respecting backoff.

`npm run migrate` uses the existing consistent SQLite backup runner before pending changes. Migration `review/011-repository-review.sql` adds review/proof/report/commit data, transitions and an operator blocklist. It is opt-in on first installation and remains discoverable afterward. Existing tables, columns, CHECK constraints and historical states remain intact. `schema-repo-review.sql` is the separate additive schema snapshot. The development database remains untouched. The separately authorized production rollout applied this additive migration after backup/restore and count checks; publishing remains off. [Release record](REPO_REVIEW_RELEASE.md).

`project_repo_reviews.state` holds detailed review states; `projects.state` remains the compatibility publication state. Signed lists/details and volunteer status show detailed states, with `legacy_state` also returned to operators. This avoids rebuilding a populated table. Projects without a review record keep their old workflow.

`PROJECTS_DEMO=true` isolates data, disables SMTP and real Cloudflare, and labels pages. New repository checks must additionally use mocked GitHub responses in tests; demo mode does not invent ownership of real repos. Tests inject API transport, public HTTPS checks and mock DNS through app-factory dependencies. HTTP requests and environment URLs cannot configure those dependencies.

Run `node --test tests/repository-review.test.js` for disposable lifecycle, real CLI, browser and security checks. Browser tests use installed Microsoft Edge headlessly. Run `npm test`, lint and formatting before release. Tests close services and remove temporary data. CLI child tests preload a private credential-input fixture; the normal CLI still requires an interactive terminal and real password/TOTP authentication.

## Operator controls

Follow [ADMIN.md](ADMIN.md) for private operator configuration and enrollment. The API stays disabled unless explicitly configured. The loopback panel enforces CSRF and password/TOTP login. Repository decline, suspend and removal require password re-entry plus a fresh, unreplayed TOTP. Each CLI invocation authenticates with password/TOTP; destructive commands require password re-entry. Possession of the signing key still bypasses laptop authentication, as in the existing threat model. Keep the listener private when possible.

Repository decisions through the old CMS review route are blocked; use the signed panel or CLI. Approval cannot bypass ownership/pin checks, and volunteer verification cannot queue DNS. Final activation needs a current report/commit, unchanged approval, verified domain and **Tool site viewed** note within 24 hours matching the derived URL. Pages uses its previously verified origin, exact binding and post-DNS HTTPS gate. Failed DNS/HTTPS jobs stay tracked for retry; the listing stays private.

Proof and Pages CNAME commits can change HEAD during domain setup. Resync preserves the selected domain/proof when only the commit changed; manual reapproval pins the current checked commit, preserves verification and returns to final check. A site-viewed audit note must match that approved commit as well as the destination. This avoids repeated proof-token regeneration while retaining the final activation gate.

Needs-attention includes health errors, abuse reports and changed approved HEAD commits. Scheduled checks flag repo changes without withdrawing live projects. Orphaned domain rows are flagged, never guessed/deleted. Blocklists accept `owner` or `owner/repo`, case-insensitively. Archived repositories remain reserved against duplicates.

## Domain recommendation

Use **GitHub Pages** for the initial scoped trial, and **verified custom hostnames** for other hosting. Stage 1 created/removed the intended CNAME, but the certificate stayed pending over an hour; it was not a passing HTTPS publication trial. GitHub documents up to 24 hours. The separately authorized retry result follows.

The separately authorized 2026-12-04 retry passed valid hostname HTTPS, browser/directory checks and complete guarded DNS cleanup. Certificate approval followed one controlled Pages domain reattachment; the exact cause of the earlier delay is unproven. Pages is now the recommended tested mode, without a certificate timing guarantee. Redirect/wildcard ingress remains unproven. [Completed trial](STAGING_DNS_TRIAL.md)

Altare currently runs a non-root Generic Node container with allocation `25290`, not a root sandbox controlling 80/443. Its managed HTTPS edge serves configured exact hostnames and rewrites Host. The supervisor accepts the apex/probe hostnames. Altare documents assigned ports and up to five provider names per app, but this does not prove wildcard custom-host forwarding for this account. A wildcard certificate alone cannot route arbitrary DNS-only CNAMEs to port 25290. [Altare ports/domains](https://docs.altare.gg/platform/connecting)

Caddy can obtain a wildcard using a DNS challenge with a suitable Cloudflare module/token. Issuance needs no inbound port, but visitors still need a public HTTPS ingress serving that certificate and preserving Host. No Caddy installation, ACME issuance, wildcard DNS or remote routing changes were made. Redirect selection fails closed outside demos unless `PROJECT_REDIRECT_INGRESS_READY=true` and a target are configured. That flag is an operator assertion after a real ingress test, not automatic proof. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)

Let’s Encrypt currently documents 50 new certificates per registered domain per seven days and five per exact identifier set per seven days. It uses the Public Suffix List. Current PSL includes `dpdns.org` in the private section, and the bundled parser treats `docksite.dpdns.org` as registered when private suffixes are enabled. Do not assume all dpdns.org tenants share one bucket; remaining CA quota and provider issuance policy are unverified. Wildcards reduce per-host issuance but do not solve routing. Use ACME staging for experiments and preserve ACME state. [Rate limits](https://letsencrypt.org/docs/rate-limits/) · [PSL](https://publicsuffix.org/list/public_suffix_list.dat)

Each project can select Pages or redirect separately. Pages targets are derived from the approved repository owner. Apex/reserved/deeper names and untracked records remain protected. `PROJECT_DNS_ALLOWED_HOSTNAME` can restrict a real trial to one label.

## Live read-only evidence

The owner approved reusing the existing [Stage 1 repo](https://github.com/gsor56/docksite-stage1-temporary-tool-20261127-04260f), instead of creating/pushing a new repo. On 2026-12-04 GitHub confirmed it public, unarchived, 5 KB, `main`, Pages enabled, HEAD `a200dcb9c32cc5b15998ca29a6c919285939f86d`. No files/settings/DNS/production flags changed for this check.

## Release gate

The owner subsequently authorized a fresh disposable Pages fixture. Its repository, pending proof-file sequencing, one-host trial, 24-hour certificate polling, cleanup and alternative-host/Altare investigation are in [STAGING_DNS_TRIAL.md](STAGING_DNS_TRIAL.md). Fixture preparation does not authorize the trial or production enablement.

The scoped staging trial and cleanup passed. The owner subsequently approved the production code release on 2026-12-04. Deploy from the reviewed branch without merging main or touching frontend-redesign. Keep managed publishing and the production admin API off during this release; configure and enable them only through an explicit launch decision. Supply private scoped credentials outside Git.

The approved code rollout is complete; [production access and rollback](REPO_REVIEW_RELEASE.md) records the deployed commit and remaining launch decision.
