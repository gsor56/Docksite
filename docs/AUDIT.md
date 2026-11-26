# Docksite extension audit

## Baseline verified

The working tree already contains the deployed screenshot homepage and capture tooling. The extension starts from that working tree. The 23 existing tests passed on Node 24.15.0 before implementation.

| App       | Entry points and routes                                                                                                                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform  | Root `index.js` starts Express. `/`, `/tools` and `/tools/:slug` render the directory. `/categories`, `/build`, `/dashboard`, `/api/tools`, information pages, reporting and crawler files use existing controllers. |
| CMS       | `apps/cms/server.js` and the platform's `/cms` mount share the same application. Routes cover the dashboard, tools, taxonomy, submissions, users, media, analytics, activity, settings, releases and reports.        |
| Shortener | `apps/tools/link-shortener/server.js` and the platform's tool mount serve the built-in module when published. Routes cover link creation, editing, redirect, optional password unlock, QR and click limits.          |

The apps share SQLite, EJS partials and assets. Public and CMS browser sessions use separate cookie names and stores in the same database. Express uses bounded parsers, CSRF checks, escaped views and fresh account lookups. CMS access recognizes the owner, staff admin and approved contributor. The public `user` role can submit projects but cannot enter the CMS until granted access. Existing owner review can approve a pinned external URL through the legacy submissions workflow.

## SQLite baseline

- `users`, `sessions`, `settings` and `schema_migrations` cover accounts, configuration and versioning.
- `tools`, `categories`, `tags`, `tool_tags` and `tool_submissions` drive listings and the current review process.
- `short_links` and `short_link_clicks` serve the built-in shortener. `analytics_events` tracks first-party directory and tool events.
- `activity_log`, `abuse_reports`, `media`, `releases` and `email_outbox` cover operations, policy reports, uploads and notifications.
- Applied migrations 001 through 006 are checksummed. Migration 004 is a historical table rebuild. The baseline schema snapshot and tests verify the exact six-migration schema.

The migration entry points will make a consistent SQLite backup before applying pending changes to an existing schema. The project extension uses additive migrations in a feature-gated set. Its snapshot is layered on the baseline.

## Extension plan

- Mount project submission and account pages alongside the existing platform routes. Add workspace and review pages to the CMS using its session, ownership, role, CSRF and partials.
- Add project states, transition enforcement, per-project domain proof and hashed tokens. Link verified projects to existing public listings and reuse directory analytics and the abuse-report queue.
- Add a DNS provider interface, ownership and HTTPS checks, and a reconciliation worker. Docksite redirects visitors to the approved external URL. Developers run their own tools.
- Add account export, password and session management, and deletion with a last-owner guard and project cleanup.
- Add a cookie-free signed admin API and a separate loopback panel and CLI. Keep operator accounts and TOTP enrollment local.
- Run new tests against disposable databases, a mock DNS service and simulated network checks. Flag the workspace and admin API separately from ordinary app startup.

Existing tests cover schema and upgrade checks, first-owner setup, authentication, CMS and contributor permissions, publishing, content and crawler discovery, abuse privacy, the SMTP outbox, uploads, rate limits, Host routing and shortener behavior.
