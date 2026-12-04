# Current handoff

## Working state

Publication preparation verified the owner's GitHub noreply identity, scanned all reachable Git history and current source, and replaced private infrastructure identifiers and local paths in new public documentation with placeholders. Exact operational notes remain in ignored private storage. A new disposable Pages fixture and approval-gated DNS/HTTPS plan are recorded in [STAGING_DNS_TRIAL.md](STAGING_DNS_TRIAL.md). No real DNS trial, production deployment or publishing enablement occurred.

The two Docksite Windows backup/monitor tasks now use a windowless Windows Script Host launcher to avoid PowerShell startup flashes while retaining their triggers and scripts. Previous task XML and the launcher are retained in ignored operational storage for rollback. No unrelated system tasks were changed.

Repository review work is on `codex/volunteer-repo-review`, based on `dc4bf38`. The owner authorized uploading reviewed source to GitHub after verification; this does not authorize merging, production deployment, DNS tests or publishing enablement. The frontend-redesign worktree remains untouched. The final 11-test extension run passed after the Pages setup-commit reapproval fix; all 42 original tests passed unchanged, and lint/formatting passed.

Storage cleanup removed the redundant 8.05 MiB `storage/publication-audit/gitleaks.zip` after comparing its executable hash with the retained extracted tool. Private backups, normal data, dependencies and source were preserved. Automatic approval review blocked removal of the task-created leftover Windows temp folder `<local-disposable-test-folder>`; it contains only a disposable test operator database. Commit identity was verified through the authenticated GitHub account; only its noreply address is used. Public source is uploaded only on the review branch after the full-history and current-file publication scan.

Altare is production primary on the approved `dc4bf38` release after the authorized 2026-12-04 08:23 UTC cutover. Bot runs an authorized read-only snapshot fallback with a banner and apex-only DNS watchdog. Final SQLite/WAL restore/count checks, fallback drill and recovery to Altare passed. Independent backup restore passed; Windows backup/monitor tasks need this computer online and signed in. At 12:41 UTC the watchdog reported primary healthy. The 24-hour observation remains pending. Managed publishing and production admin API stay off. [Current access and rollback](MIGRATION_ALTARE.md).

The new repository-only workflow is local and opt-in: `PROJECT_REPO_REVIEW_ENABLED=true`. It adds strict repo input, GitHub metadata/derived addresses, hashed expiring ownership proof, advisory reports, detailed review states in an additive side table, CLI/panel decisions, final operator activation and commit-change flags. It reuses existing CMS/accounts/tokens/DNS guards/cleanup. No app, route, existing column/table or test was removed. No third-party code runs. No normal database migration, production deployment or real DNS test was performed for this extension. See [implementation/access details](VOLUNTEER_REVIEW.md).

The original 42 tests plus 11 new tests passed (53 total), including mocked browser/real CLI lifecycle, fresh panel TOTP, SSRF/DNS pinning, IDOR, CSRF, XSS, limits, migration backups and operator-gated Pages certificate waiting. Lint and formatting passed. The owner approved a read-only live check of the existing Stage 1 repo; it is public/unarchived at HEAD `a200dcb9c32cc5b15998ca29a6c919285939f86d`. No new repo was created.

Changed view files: `apps/platform/views/projects/submit.ejs`, `apps/cms/views/projects/show.ejs`, `packages/ui/views/partials/project-fields.ejs`, `packages/ui/views/partials/repo-report.ejs` (new), `packages/ui/views/projects/index.ejs`, `packages/ui/views/projects/status.ejs` (new), `tools/admin-local/views/project.ejs`. Shared classes/partials are reused; no CSS or frontend-redesign changes.

Workspace orientation on 2026-12-04 confirmed `toolbox` on `main` and the linked `docksite-frontend` worktree on `frontend-redesign`, both initially clean at `dc4bf38`. The [workspace README](../../README.md) now records the owner's server-first storage preference, access references and ongoing documentation workflow. Playwright's tab inventory was reachable and showed only `about:blank`; authenticated main-browser and hosting access were not verified. No app behavior, existing data, deployment settings or remote files changed during orientation.

Docksite has an independent public library, CMS and URL Shortener. The optional managed workflow lets developers submit hosted projects, receive owner approval, verify a Docksite or custom domain and publish from the existing CMS. The existing legacy submission and draft flow serves older listings and remains the default when managed projects are disabled.

All 30 requested public route patterns exist. Unknown/unpublished release details return 404. Privacy, Terms, the remaining policy drafts and coming-soon pages return 200 with noindex and sitemap exclusion. No records are fabricated.

The development database currently contains one existing owner and no tools, submissions, releases, reports or notification records. The shortener implementation is tested but its normal-database routes return 404 until the owner publishes the actual module listing. Do not insert test data there.

The review recipient is configured privately. SMTP remains unset, so owner review notices queue. Developers see approval and their CMS links in the app. The public source repository is linked in the footer.

## Recent changes

- The `frontend-redesign` branch (worktree `../docksite-frontend`) restyles the public pages: a centered homepage hero with one large directory screenshot overlapping a run of full-width tinted feature bands, inline-SVG illustrations, centered inner-page headers, larger tool cards, pill filters and a centered auth card. The homepage directory grid and its **Add your tool** slots were removed; the full directory stays at `/tools`. The CMS keeps its layout and gains pill buttons. Only views, partials, CSS, screenshot assets and the screenshot script changed. [Design system](DESIGN-SYSTEM.md)
- The same branch replaces the logo with the "Arrival" mark and adds PNG favicons (16, 32, 180, 512) and a 1200×630 share image linked through `og:image`. The original logo files and rollback steps are in `packages/ui/brand-archive/2026-12-01-original/`. Apps read the lockup at startup, so restart them after changing it. [Logo](DESIGN-SYSTEM.md#logo)
- A public FAQ (`/faq`) is in the catalog and footer. Information, help and docs pages share the redesigned centered column and white cards. [Pages](PAGES.md)
- Migrations 007–009 add managed projects, account controls and signed admin request replay protection. They are additive and run behind flags. New migrations back up existing databases before applying changes.
- Managed projects reuse CMS role and ownership checks, directory cards and the report inbox. DNS reconciliation withdraws managed CNAMEs on suspension and archival. Local demos use isolated data and mock DNS.
- The local operator panel and CLI use the signed admin API. The publishing guide covers the full developer workflow and is linked from the submission and CMS screens. [Publishing guide](PUBLISH_A_PROJECT.md) · [Lifecycle](PROJECT_LIFECYCLE.md) · [Admin](ADMIN.md)
- The Windows **Docksite GitHub cache cleanup** schedule was removed with operator approval. The script remains available for manual dry runs and opt-in cleanup.
- HTTPS demos now start with a separate SQLite/uploads directory, mock DNS and noindex. Session cookies are host-only, and CLI operator enrollment uses a private QR image. [Operator launch steps](LAUNCH_CHECKLIST.md)
- Migration 006 adds durable CMS grants and approved destinations, including a backfill for existing approvals.
- Public signup leads to private owner review, followed by contributor publication. New destinations require another review.
- The homepage uses a centered hero with a GET search pill and one large directory screenshot, followed by feature bands with real screenshots of the filtered directory and CMS. The real published-tool count appears only when it is above zero.
- Run `npm run screenshots` after installing Playwright Chromium to refresh the checked-in WebP assets. The capture script uses a disposable database and upload folder and cleans them up.
- The public sitemap and llms.txt follow published content. robots.txt allows all user agents and humans.txt provides project credits.
- Tool subdomains use the configured base domain and require real hosting, DNS and certificates.
- The platform starts from root index.js and honors the assigned SERVER_PORT. Bot-Hosting can run the platform, CMS mount and tool mounts as one Node.js process.
- Release `7c613da` is live with a configurable redirect from the former platform hostname. Privacy and Terms describe live behavior and include contact placeholders and the temporary public address notice. [Domain setup and rollback](DOMAIN_SWAP.md)
- Managed publishing tracks exact DNS record IDs, protects reserved names, caps records and provides a signed pause command. The laptop CLI shows awaiting and approved projects. The signing key and private API prefix are saved in Bot-Hosting’s secret settings and in the laptop operator folder. The live API and managed publishing are off after the scoped trial. [Operator controls](ADMIN.md)
- Migration 010 adds GitHub Pages delivery. Docksite verifies the default Pages origin and its ownership file, then checks the exact binding before creating a CNAME. The listing stays private until the custom hostname serves valid HTTPS and the matching file. [DNS workflow](PROJECT_LIFECYCLE.md) · [Developer guide](PUBLISH_A_PROJECT.md)
- In the November 27 GitHub Pages trial, a loopback operator approved the disposable project. Docksite created the DNS-only CNAME from `test-tool.docksite.dpdns.org` to `gsor56.github.io`, removed it on suspension, recreated it on restore and removed it on archive. Cloudflare’s authoritative servers and both public resolvers returned the intended target. The production apex kept its original record ID. GitHub’s DNS check passed. Its certificate remained pending more than an hour later, after a fresh Pages build and a re-save of the same hostname. The trial listing stayed private.
- The test account was anonymized. Bot-Hosting returned to `7c613da` and the temporary release files and environment settings were removed. Two homepage requests returned 502 during the restart. The homepage, directory, CMS login, sitemap and directory API returned 200 afterward. The verified pre-trial SQLite copy is retained under `/storage/pages-stage1-backup-20261127T135010759Z-F9KHK1/` and in the private laptop backup folder.
- After the test CNAME expired on both resolvers, the custom hostname was detached from Pages. The CNAME and ownership files were removed from the temporary repository’s `main` branch. The remaining static site returned 200 at its default HTTPS address. [Temporary repo](https://github.com/gsor56/docksite-stage1-temporary-tool-20261127-04260f) · [Default Pages site](https://gsor56.github.io/docksite-stage1-temporary-tool-20261127-04260f/)
- The earlier trial found only the tracked CNAME at the test hostname. The resolved CAA policy allowed Let’s Encrypt, and Pages health reported `peer_failed_verification` with HTTPS eligibility. The bundled public-suffix data classifies `dpdns.org` as a private suffix and treats `docksite.dpdns.org` as the registered domain. This makes a quota shared by all `dpdns.org` tenants less likely. The certificate authority’s live quota and the current DNS inventory still need checking. [Let’s Encrypt rate limits](https://letsencrypt.org/docs/rate-limits/#new-certificates-per-registered-domain)
- The CMS now shows **Waiting for certificate** when the tracked Pages hostname fails certificate validation. DNS and ownership failures retain their own messages. The November 29 session’s provider requests returned `EACCES`. The 24-hour live retry and second-host check remain pending. [Retry and cleanup steps](PROJECT_LIFECYCLE.md#domain-verification-and-dns)

## Checks actually run

- For the `frontend-redesign` branch on Node 24.15.0: all 42 tests, lint and formatting passed with no test changes. Playwright checked the homepage, Tools, Categories, Docs, Login, Register and a 404 at 1920, 1366, 768 and 390px against a copy of the development database: no horizontal scroll, no element outside the viewport and no page text under 14px. A disposable seeded database checked populated Tools, Categories, tool detail and the homepage count at 1366 and 390px. The CMS login was checked on its black theme. After the logo change, the 42 tests, lint and formatting passed again with no test changes. The header, footer, auth cards, CMS login and screenshot frames were checked with the new mark at 1366 and 390px, and all favicon, apple-touch and share files returned 200 with image types. Screen-reader and formal contrast audits were not run.
- All 42 tests, lint and formatting passed for the GitHub Pages candidate. Mocked Cloudflare tests covered the apex CNAME, reserved names, deeper hostnames, ownership checks, the record cap and the Pages HTTPS publication gate. A signed loopback CLI run with disposable data printed both request lists after TOTP authentication.
- The launch verification passed all 36 tests on Node 24.15.0. Playwright exercised feature-off pages and the HTTPS demo with disposable SQLite and mock DNS. It checked the submission limits, publishing guide, operator panel and CLI commands, project permissions, and account lifecycle. A connection check confirmed that the local panel rejects connections via the machine’s LAN addresses.
- A consistent SQLite and project backup was verified before testing. The redacted repository and Git scan found documentation placeholders and formatting matches. The app `.env` is ignored.
- Migration 006 applied to the development database. A second run reported up to date and foreign_key_check found zero violations.
- On Node 24.15.0, the 23 original tests passed before the extension. All 33 passed after it, covering backups, project lifecycle, account deletion, admin signatures and replay, and local TOTP.
- npm run lint and npm run format:check passed.
- Headless Edge verified the revised homepage at 360px and 1440px. In disposable databases it checked the published shortener preview, created a link, and completed signup, owner approval, CMS editing and publication.
- Playwright verified the screenshot hero at 1920px, 1366px, 768px and 390px. It checked the GET search with JavaScript disabled, missing-image handling and reduced motion.
- Chromium verified developer signup, project submission, operator TOTP login and approval, the direct CMS login handoff, and mock DNS publication. The guide, workspace, account settings and admin dashboard were checked at 1366px, 768px and 390px using disposable data.
- A fresh `index.js` startup migrated a disposable demo database and served the signed admin API on a separate loopback port.
- The three local services are running. The standard crawler files return 200, their singular aliases redirect and the unpublished shortener returns 404.
- A production-style startup test migrated a clean database, used the assigned SERVER_PORT and served HTTPS canonical links and Secure CMS cookies through simulated ingress.
- Cloudflare and two public resolvers confirmed the DNS-only custom hostname. Playwright opened the approved homepage at `https://docksite.dpdns.org/`. The live sitemap uses that hostname, HTTP redirects to HTTPS, and both login cookies are host-only and Secure. A SQLite online backup and an archive of the actual running source were downloaded and checksum-verified before preparing the release.
- The 38-test suite, lint and formatting checks passed for the domain release. Both the candidate and live-source rollback were exercised on the same disposable SQLite database. The redirect preserved the old path and query, and the rollback preserved the existing test short link and all six core migrations.
- The hosted release passed checks for 14 public pages and assets, the old-address and HTTPS redirects, host-only Secure cookies, policy pages and crawler metadata. The live SQLite and uploads paths match the previous deployment. SQLite passed integrity and foreign-key checks with six core migrations. Managed publishing, demo mode and the admin API are off.

Direct dependencies retain Node 20-compatible engine requirements. Native SQLite availability must be checked on the eventual host. Browser verification artifacts are ignored under storage.

## Known gaps and pending decisions

Uptime alerts, the roadmap and contributor directory, an integrations catalog, feedback, password recovery, email verification and automated moderation remain pending. The managed project and admin changes are committed locally. The production release keeps both off. Stage 1 still needs a GitHub Pages certificate and a working HTTPS directory link. A soft launch requires a passing trial and operator confirmation.

Public legal operator, jurisdiction and age rules, retention, processors and maintained contact channels need decisions and review. Production app cleanup is a separate command. Rate limits are per process. SMTP records recipient acceptance.

Altare now runs `dc4bf38` with persistent data under `/home/container/storage`; Bot preserves the old source/data and runs a separate read-only fallback copy. Use [MIGRATION_ALTARE.md](MIGRATION_ALTARE.md) for current startup paths and safe rollback. Earlier release notes in this handoff describe historical deployments.

## Suggested next work

1. Owner review of policy drafts and actual public channel settings.
2. Publish the implemented shortener listing in CMS if ready to make it available.
3. Supply private Gmail SMTP/app-password values and verify real delivery when authorized.
4. Rehearse the managed workflow in demo mode, then verify DNS ingress and admin API access in staging.
5. Follow [DEPLOYMENT.md](../DEPLOYMENT.md) for the Bot-Hosting hostname and the later custom-domain transition.

Refresh this document after meaningful implementation or verification changes; it is a rolling handoff, not a transcript.
