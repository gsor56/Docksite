# Current handoff

## Working state

Docksite has an independent public library, CMS and URL Shortener. The optional managed workflow lets developers submit hosted projects, receive owner approval, verify a Docksite or custom domain and publish from the existing CMS. The existing legacy submission and draft flow serves older listings and remains the default when managed projects are disabled.

All 30 requested public route patterns exist. Unknown/unpublished release details return 404. Privacy, Terms, the remaining policy drafts and coming-soon pages return 200 with noindex and sitemap exclusion. No records are fabricated.

The development database currently contains one existing owner and no tools, submissions, releases, reports or notification records. The shortener implementation is tested but its normal-database routes return 404 until the owner publishes the actual module listing. Do not insert test data there.

The review recipient is configured privately. SMTP remains unset, so owner review notices queue. Developers see approval and their CMS links in the app. The public source repository is linked in the footer.

## Recent changes

- Migrations 007–009 add managed projects, account controls and signed admin request replay protection. They are additive and run behind flags. New migrations back up existing databases before applying changes.
- Managed projects reuse CMS role and ownership checks, directory cards and the report inbox. DNS reconciliation withdraws managed CNAMEs on suspension and archival. Local demos use isolated data and mock DNS.
- The local operator panel and CLI use the signed admin API. The publishing guide covers the full developer workflow and is linked from the submission and CMS screens. [Publishing guide](PUBLISH_A_PROJECT.md) · [Lifecycle](PROJECT_LIFECYCLE.md) · [Admin](ADMIN.md)
- The Windows **Docksite GitHub cache cleanup** schedule was removed with operator approval. The script remains available for manual dry runs and opt-in cleanup.
- HTTPS demos now start with a separate SQLite/uploads directory, mock DNS and noindex. Session cookies are host-only, and CLI operator enrollment uses a private QR image. [Operator launch steps](LAUNCH_CHECKLIST.md)
- Migration 006 adds durable CMS grants and approved destinations, including a backfill for existing approvals.
- Public signup leads to private owner review, followed by contributor publication. New destinations require another review.
- The homepage uses a viewport-height hero with a GET search and demo screenshots of the directory, CMS and shortener. The three-column directory puts the published shortener first and shows one illustrated state for an empty catalog.
- Run `npm run screenshots` after installing Playwright Chromium to refresh the checked-in WebP assets. The capture script uses a disposable database and upload folder and cleans them up.
- The public sitemap and llms.txt follow published content. robots.txt allows all user agents and humans.txt provides project credits.
- Tool subdomains use the configured base domain and require real hosting, DNS and certificates.
- The platform starts from root index.js and honors the assigned SERVER_PORT. Bot-Hosting can run the platform, CMS mount and tool mounts as one Node.js process.
- Release `7c613da` is live with a configurable redirect from the former platform hostname. Privacy and Terms describe live behavior and include contact placeholders and the temporary public address notice. [Domain setup and rollback](DOMAIN_SWAP.md)
- Managed publishing tracks exact DNS record IDs, protects reserved names, caps records and provides a signed pause command. The laptop CLI shows awaiting and approved projects. The signing key and private API prefix are saved in Bot-Hosting’s secret settings and in the laptop operator folder. The live API and managed publishing are off pending the scoped trial. [Operator controls](ADMIN.md)
- Migration 010 adds GitHub Pages delivery for the scoped trial. GitHub Pages serves TLS for the issued test hostname. Docksite verifies the default Pages origin, the exact Pages binding and the custom hostname before publishing. A verified SQLite backup is retained outside the repo and on the host. [DNS workflow](PROJECT_LIFECYCLE.md)

## Checks actually run

- All 41 tests, lint and formatting passed for the managed publishing changes. Mocked Cloudflare tests covered the apex CNAME, reserved names, deeper hostnames, ownership checks and the record cap. A signed loopback CLI run with disposable data printed both request lists after TOTP authentication.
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

Uptime alerts, the roadmap and contributor directory, an integrations catalog, feedback, password recovery, email verification and automated moderation remain pending. The managed project and admin changes are committed locally. The production release keeps both off. Managed DNS and wildcard TLS routing require a separate authorized rollout.

Public legal operator, jurisdiction and age rules, retention, processors and maintained contact channels need decisions and review. Production app cleanup is a separate command. Rate limits are per process. SMTP records recipient acceptance.

Bot-Hosting runs Node 24 from `/release-7c613da/index.js` at `https://docksite.dpdns.org/`. The provider alias redirects to the custom hostname. Persistent SQLite and uploads are under `/home/container/storage`, and the previous source is still at the volume root. The README gives the Developer API lookup, CMS and crawler endpoints, and recovery steps. Initial owner setup uses `/cms/setup`.

## Suggested next work

1. Owner review of policy drafts and actual public channel settings.
2. Publish the implemented shortener listing in CMS if ready to make it available.
3. Supply private Gmail SMTP/app-password values and verify real delivery when authorized.
4. Rehearse the managed workflow in demo mode, then verify DNS ingress and admin API access in staging.
5. Follow [DEPLOYMENT.md](../DEPLOYMENT.md) for the Bot-Hosting hostname and the later custom-domain transition.

Refresh this document after meaningful implementation or verification changes; it is a rolling handoff, not a transcript.
