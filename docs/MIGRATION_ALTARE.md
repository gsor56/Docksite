# Altare production and Bot-Hosting fallback

## Current state

The owner approved migration, the final write freeze, Bot-Hosting's read-only fallback wrapper and automatic recovery. Production cutover completed on 2026-12-04 at 08:23:22 UTC. The apex CNAME points to `edge.go.altare.global`, DNS-only, TTL 60. Read-only verification during the publishing task confirmed this target, HTTP 200 and `{role:primary,ready:true}`. Bot's watchdog reported healthy/Altare desired at 12:41 UTC. Production managed publishing, demo and the admin API remain OFF; the repository-review code release has now been deployed with all publishing/admin flags still off. See [release verification and rollback](REPO_REVIEW_RELEASE.md).

The initial approved production release was the actual Bot source `dc4bf38`. The separately approved repository-review release `75a2bde` now runs on Altare; `frontend-redesign` remains untouched. Bot's original source/data/startup are preserved. Its running startup was changed, with approval, to the read-only fallback described below; it is not an unchanged writable secondary.

## Access and paths

Exact infrastructure identifiers, origin address and private environment locations are intentionally omitted from public source. The ignored operational folder retains a private pre-publication copy of this runbook for authorized recovery. Do not upload it.

Use the private operator `.env` in the workspace parent, never the app environment, Git or command-line credentials. The small ignored helper `toolbox/storage/altare-migration/api.ps1` loads these values privately and defines `Invoke-MigrationApi`. Do not print whole authenticated responses or configuration files.

- Altare API base: `https://console.altare.gg/api`. Tenant `<tenant-id>`, server `<server-id>`. Under `/tenants/{tenant}/servers/{server}`, GET `details`, `startup`, `network/allocations`, `network/domains`, `files?directory=/`, or `files/contents?path=/supervisor-report.json`. Power uses `{signal:restart}`. Files/startup/power mutations require a live-change notice and task authorization.
- Bot API base: `https://bot-hosting.net/api/v1`, deployment `<deployment-id>`. Its authenticated shell endpoint is `/deployments/{id}/shell`; file reads use `files/content?path=...`. Startup changes auto-restart; power uses `{action:restart}`.
- Altare allocation: `sg-sgp03.altare.global:25290`, Singapore, `<private-origin-address>`. SFTP is available separately. This is a Generic Node container, not a root SSH sandbox. Approved operations used the API/file/startup mechanism; do not describe SFTP as shell access.
- Measured runtime: Debian 13.7, Node 24.22.2, UID/GID 988. Limits: 4096 MiB RAM, 20480 MiB disk, 125% shared CPU. Outbound HTTPS to npm, GitHub and Bot passed. No app-controlled public 80/443, root/sudo, systemd or OS firewall was established. Managed HTTPS forwards the assigned port. Container restart recovery passed; host-boot recovery remains unverified.
- Altare source: `/home/container/releases/75a2bde`; startup `node /home/container/docksite-supervisor.cjs`. App listens on 3000 behind the assigned-port adapter. It restores allowed Host/HTTPS values and restricts raw requests using published Cloudflare ranges. This is application filtering, not an exclusive authenticated origin or OS firewall.
- Persistent data: `/home/container/storage/database.sqlite` and `/home/container/storage/uploads`. Private app environment: `<private-app-environment-file>`, mode 0600. Operator tokens were excluded from Altare app configuration.
- Diagnostics: `/home/container/supervisor-report.json`, `backup-report.json`, `offsite-report.json`, `finalize-report.json`, `monitor-report.json`; logs under `/home/container/logs/`, rotated at about 2 MiB with three old files. Health: `https://docksite-migration.go.altare.global/.well-known/docksite-health`.

## Consistent final transfer and backups

The old writer was frozen before the final SQLite online backup at 08:21:05 UTC. The backup included committed WAL contents. Altare restore passed integrity, zero foreign-key violations and all table-count comparisons (including users 3, projects 1, submissions 1, tools 0 and migrations 10). Final database SHA-256: `b1f179d8fe6cedb6bb2499601aff68f93fbafcfcff7d64107f0f426bac50f28d`.

Bot retains `/home/container/storage/altare-final-cutover-20261204` and its archive, plus the pre-migration recovery bundle under `/home/container/storage/altare-migration-20261204`. Preserve private backups; never serve them publicly or upload them to GitHub.

Altare creates `/home/container/backups/daily-*` on supervisor startup and every 24 hours, retaining seven. Each has a SQLite online snapshot, hash and restore/integrity/FK check, uploads archive, manifest and private app settings. These are outside the app release folder.

An independent copy of the post-cutover snapshot was transferred through memory and restore-verified on Bot at 08:25:59 UTC under `/home/container/storage/altare-offsite/daily-2026-12-04T08-21-52-410Z`. Check `offsite-report.json` for the latest receipt; the local backup report alone is insufficient.

The Windows task **Docksite Altare independent backup** runs the small local `storage/altare-migration/offsite.ps1` daily at 03:00 local with catch-up and seven-copy retention. It needs this computer on, online and signed in. From toolbox, manually run `powershell.exe -NoProfile -File storage/altare-migration/offsite.ps1`. Inspect with `Get-ScheduledTask -TaskName 'Docksite Altare independent backup'`. Do not remove this helper directory until an independent replacement is working. It streams backup bytes through memory rather than accumulating local database downloads.

To restore data: stop Altare writers, preserve current data, choose a restore-verified snapshot, restore SQLite and matching uploads/config, restart and check integrity, counts, routes and cookies. Account for writes after the snapshot. Never overwrite current data with the stale fallback snapshot merely to roll back hosting.

## Automatic read-only fallback

Bot startup is `exec node ./storage/altare-migration-20261204/fallback.cjs`. Its private config is in the same directory as `fallback-config.json` (0600). Original startup is retained in `original-startup.json`; original release is `/home/container/release-dc4bf38`. Do not print the private config.

The fallback child uses a separate database/uploads copy under `/home/container/storage/fallback`. Public ingress accepts GET/HEAD for the public directory, strips cookies/auth and Set-Cookie, and blocks writes, account/CMS routes, publishing and non-directory APIs. SMTP/workers are disabled. Any local session/analytics effects affect only this disposable snapshot. It never writes the primary database.

The visible yellow banner says: **Fallback server is running. Some features and tools are temporarily unavailable. Account changes and publishing are paused until the primary server returns.** Responses have `X-Docksite-Server: fallback`, no-store and noindex. Health/status: `/home/container/storage/altare-migration-20261204/failover-report.json`; log: `fallback.log`.

Every 20 seconds the watchdog probes the direct Altare HTTPS alias. Three consecutive failures request Bot; five successes request Altare. It validates the existing exact apex CNAME ID/name/type, DNS-only setting and known targets before changing only its content. DNS caches mean failover/recovery can take minutes. The fallback must stay running for this watchdog to operate; it is not an independent globally redundant load balancer.

The controlled drill switched the apex to Bot at 08:24:58 UTC after forced primary-health failure. Public fallback/banner, CMS 503 and blocked POSTs were verified, including a 390px browser check. The marker was removed; later checks confirmed automatic recovery to Altare. No current publishing-task DNS changes were made.

## DNS rollback and recovery

Apex record ID: `<apex-record-id>`. Primary target: `edge.go.altare.global`; fallback: `ingress.bot-hosting.cloud`. Preserve DNS-only and all other records, including approved provider verification TXT records. Original TTL was automatic (`1`); current TTL is 60.

For a manual persistent fallback, first disable the watchdog in its private Bot config (otherwise recovery can undo the manual target), then update only that existing apex record to the fallback target. Announce each live change. Serve the read-only fallback while investigating. Re-enable automatic recovery only after primary health/data checks. Never restore Bot's original writable startup while Altare also accepts writes. Reconcile primary writes before promoting any fallback data.

## Monitoring and provider limits

Both Docksite Windows tasks launch through the ignored `run-hidden.vbs` wrapper, which waits for PowerShell without displaying a console and returns its exit status. Their original task XML is retained beside the helper for rollback. Schedules and backup/monitor logic are unchanged.

The same-host monitor samples for 24 hours in `monitor-report.json`. The separate Windows task **Docksite Altare 24 hour monitor** runs `storage/altare-migration/monitor.ps1`, storing only the small `external-monitor.json`. It needs the computer online/signed in. The external window began 08:24:58 UTC; at the documentation check it had 37 samples through 12:26 UTC and no completion timestamp. A 24-hour observation is still pending, with possible sampling gaps. No automatic final user notification was configured.

Free-tier production has no proven uptime guarantee. Provider rules reviewed during discovery: free servers are not a trial requiring AFK renewal; resource allocations are shared and may change; keep independent backups because provider retention/termination can delete data. Marketing/docs disagree on current pool sizes, so use actual API limits. Public abuse proxies, attacks, scanning, mining and spam are prohibited. [Terms](https://altare.gg/en/terms) · [Free-tier rules](https://altare.gg/en/help/billing/free-package-limits) · [Ports/domains](https://docs.altare.gg/platform/connecting) · [Resources/backups](https://docs.altare.gg/platform/resources) · [SLA](https://altare.gg/en/legal/sla)

For repository-issued hostnames and the unresolved wildcard HTTPS question, use [VOLUNTEER_REVIEW.md](VOLUNTEER_REVIEW.md#domain-recommendation). Production publishing stays off until a separate authorized trial and release decision.
