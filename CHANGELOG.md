# Repository development history

This records local implementation work, not public product releases. Public release notes are CMS-managed database records visible at /changelog only after publication. No historical releases are fabricated.

## 2026-12-04

- Deployed the approved review-branch release to Altare after 53 passing tests, clean publication scans, server-side migration/rollback rehearsal and a stopped-writer restore-verified backup. Preserved existing record counts, uploads and the read-only Bot fallback. Automatic failover/recovery handled a handoff restart; browser checks confirmed primary recovery. Publishing and admin flags remain off, with 24-hour monitoring pending.

- Passed the authorized real GitHub/Cloudflare staging workflow, including ownership, review, commit-change reapproval, activation, valid HTTPS, browser/directory checks and protected suspension/removal. One controlled Pages reattachment preceded certificate approval. Confirmed exact DNS baseline restoration and detached Pages; completed/disabled the windowless trial monitor after about 86 minutes. Production publishing remains off.
- Prepared a disposable public Pages fixture and an approval-gated staging DNS/HTTPS plan with 24-hour certificate polling and cleanup. Scanned full reachable history and current source before review-branch publication; kept private operational details outside Git. Changed the two Docksite laptop task launchers to avoid console flashes while preserving their schedules.
- Added opt-in repository-only volunteer review: strict GitHub URLs, bounded/cached GitHub metadata, hashed seven-day ownership challenges, derived tool addresses, advisory reports, commit pins/change flags and additive review states. Reused the CMS, account/token/report system, signed operator API and guarded DNS cleanup. Volunteers cannot create DNS; final operator activation requires a recent manual site check bound to the approved commit.
- Extended laptop CLI and loopback panel with checks, review/change requests/decline, site-viewed notes, final activation, detailed filters/reports and repository blocklists. Repository destructive panel actions require fresh TOTP plus password re-entry. Added disposable security, browser and real CLI tests; original tests are unchanged. Publishing remains disabled in production, with GitHub Pages recommended until Altare redirect HTTPS is proven.
- Completed the authorized Altare primary cutover using the final SQLite/WAL snapshot, restore/count checks and independent restore-verified backup. Bot-Hosting now runs the authorized read-only snapshot fallback with a banner and automatic apex-only failover/recovery. Corrected access/rollback documentation; 24-hour monitoring remains pending.

- Before cutover, added the approved Altare ownership/certificate TXT records, verified custom-host TLS and scheduled independent in-memory backups from the signed-in operator computer.

- Prepared and tested the `dc4bf38` Altare preview, process supervision, ingress adaptation, log rotation and daily backups before the authorized final synchronization/cutover. Lowered only the existing apex CNAME TTL to 60 seconds.

- Documented read-only Altare discovery, verified API allocations, the current Node-container shell blocker, provider constraints and the approval-gated migration outline. No server, DNS or application behavior changed.

- Added a workspace index covering the two Git worktrees, server-first storage preference, hosting and browser access references, and documentation expectations. Linked it from the application README and refreshed the handoff. This was documentation-only orientation; live hosting access was not revalidated.

## 2026-12-01

- Added a public FAQ at `/faq`, linked from the footer. Its answers follow implemented behavior and adapt to the managed-projects flag and configured contacts. Information, policy, help and docs pages now use a centered reading column, divided sections and pill links. The Help and Docs indexes use the white directory-style cards. The About page now says the three apps run as one process in production.
- Replaced the logo with the "Arrival" mark: a black tool on a black base and a blue tool arriving beside it with a short trail. It is drawn on a 4-unit grid so it stays sharp at 16 and 32px. The lockup keeps the Poppins wordmark. Added 16 and 32px PNG favicons, a 180px apple-touch icon, a regenerated 512px PNG and a 1200×630 share image (`og:image`, `summary_large_image`). The dock mark, homepage illustrations, screenshot browser bars and screenshots use the new shapes. The original files are archived in `packages/ui/brand-archive/2026-12-01-original/` with rollback steps.
- Redesigned the public pages on the `frontend-redesign` branch. The homepage has a centered hero with one large directory screenshot, alternating full-width tinted feature bands, a flat inline-SVG dock scene and a single closing call to action.
- Tools, Categories and tool details use centered headers, larger cards with icon tiles and pill filters. Login and Register use a centered card on a blue band. Error pages are centered. The CMS keeps its dense layout and picks up pill buttons.
- Removed the homepage directory grid, the "Add your tool" slots, the split auth panel and the header search icon. The navigation adds Docs, a black Login pill and a blue Submit pill.
- The screenshot script also captures a filtered directory and accepts `SCREENSHOT_PORT` to choose its port base.

## 2026-11-29

- Added a GitHub Pages certificate status to the CMS and documented the 24-hour wait, conflicting records and CAA checks.

## 2026-11-27

- Tightened managed DNS record checks. Added a publishing pause, a record cap, and laptop visibility for waiting and approved projects.
- Added a scoped GitHub Pages delivery mode for a managed subdomain, with repository binding and HTTPS checks before publication.
- Recorded the live Bot-Hosting release, its startup command, persistent storage paths and rollback command.
- Added a configuration-driven redirect for the previous platform hostname. Updated Privacy and Terms and documented the live custom domain and rollback.
- Enabled isolated HTTPS demos with mock DNS, email suppression and noindex.
- Made application session cookies host-only and replaced CLI TOTP output with a private enrollment QR image.
- Documented environment settings, operator launch and rollback. Removed the local cache cleanup schedule with operator approval.

## 2026-11-26

- Added optional managed project submissions, verified domains, scoped reports tokens, publication and DNS reconciliation in the existing CMS.
- Added account session controls, export and deletion with last-owner protection. Existing databases receive a consistent backup before pending migrations.
- Added a signed admin API, loopback dashboard and CLI with TOTP, and a developer publishing guide.
- Added verified GitHub cache pruning for obsolete local copies in designated folders.
- Expanded the homepage scale and added the illustrated directory empty state. Replaced the hero cards with a directory search and real app screenshots in browser frames.
- Added a Playwright screenshot command that runs with isolated demo data and saves 1x and 2x WebP captures.
- Documented the live Bot-Hosting URLs, Developer API lookup and source-only recovery steps in the README.
- Moved the platform startup to root index.js and added Bot-Hosting.net assigned-port support.
- Approved the pinned native dependency install scripts for npm 12 hosting.
- Owner approval now grants developer CMS access and prepares a draft. Developers edit, publish and unpublish their own approved tools.
- Added configured tool subdomain URLs and preserved the local path redirects.
- Added robots.txt, humans.txt and llms.txt alongside the dynamic sitemap.
- Condensed the homepage into a tool-first hero, directory, project submission band and footer. The shortener preview responds to the module's publication state.
- Simplified shared controls and cards to 12px corners and kept the homepage arrow on Browse tools.

## 2026-11-25

- Extended the editorial design across platform/shortener; applied the black CMS and white lockup.
- Added Subdomain Stack typography with reduced-motion and hidden-tab handling.
- Fixed protected direct-localhost first-owner CMS setup.
- Removed decorative CMS/role labels; enabled safe contributor registration.
- Added private project URLs, owner-reviewed external publication and durable review notifications.
- Added structured product, legal, support, help and developer pages with explicit draft/coming-soon states.
- Added CMS releases, private abuse reports, review activity and public contact settings.
- Added a configured GitHub repository icon link beneath the shared footer groups.
- Extended metadata/sitemap rules for private, draft and coming-soon content.
- Added architecture, design, route, development, handoff and launch docs.
- Added isolated route, publication, privacy, permission and local SMTP tests.

## Public repository checkpoint

- Audited publishable files, Git/reflog history, local unreachable blobs and GitHub resources without printing secrets.
- Found no exposed real secrets or runtime/private artifacts; hardened ignore rules for additional database, credential, upload and report filenames.
- Changed the existing repository to public with explicit user authorization and verified anonymous access. No pending work was pushed and no history was rewritten.

## Existing foundation

The repository already contained the three-app Express/EJS/SQLite foundation, auth/roles, live directory/API, SEO, uploads, analytics and URL shortener. No public release date is asserted.
