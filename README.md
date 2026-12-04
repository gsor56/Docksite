# Docksite

For checkout locations, the owner's server-first storage preference and ongoing access-documentation rules, start with the [workspace README](../README.md). Keep large operational files on private server storage where practical; follow [deployment storage instructions](DEPLOYMENT.md#sqlite-persistence-and-backups) and preserve required recovery backups.

Docksite connects independently identifiable tools through a dynamic directory, shared accounts and a separate CMS. The URL shortener is the only built-in executable tool. Reviewed externally hosted projects can also be listed; a listing does not deploy a project.

## Current implementation

- Three independently runnable Express apps: platform, CMS and URL shortener.
- SQLite-backed tools, accounts, sessions, categories/tags, private submissions, analytics, media, releases and abuse reports.
- Public developer signup, owner-approved CMS publishing and a durable SMTP review outbox.
- Optional managed project publishing with DNS verification, developer account controls and a separate operator API, panel and CLI.
- Product, help and public developer pages, Privacy and Terms, supporting policy drafts and labeled coming-soon features.
- Shared editorial Instrument Serif/Poppins design. Black developer CMS with the white Docksite lockup.
- No seeded users, tools, release notes or usage events.

## Public library layout

- The homepage centers a serif headline, one line of copy, a blue **Browse tools** pill, a **Submit a project** link and a slim GET search pill that submits to `/tools?search=…`. One large directory screenshot sits below in a browser frame, over the faint Subdomain Stack, and overlaps the next band.
- Four full-width feature bands follow in white, blue, mint and gray: **Find a tool** (filtered directory screenshot and the real published-tool count, shown only when it is above zero), **Each tool gets its own address** (inline-SVG address bar), **Submit your own** (CMS screenshot) and **Open source** (inline-SVG repository and the MIT line). A sand band holds a flat dock illustration, and a white band closes with one button. The full directory and its filters are at `/tools`.
- Tools, Categories, tool details and error pages use centered headers. Login and Register put a centered card on a blue band with the Docksite mark above it. Visitors can register and submit from the library. Signed-in CMS users can find the technical guides under **Developer resources**.
- Shared partials are in `packages/ui/views/partials`, homepage partials are in `apps/platform/views/partials` and tokens are in `packages/ui/public/design.css`. Keep future layout work in EJS views and partials, the shared CSS, and small vanilla JavaScript enhancements in the views. The existing Express routes and SQLite data drive the pages.

## Requirements

Node 20.19+ on a supported release line and npm workspaces. Direct dependencies are pinned; better-sqlite3 remains 12.11.1. Install a native compiler toolchain if no matching SQLite prebuilt binary is available. Rebuild better-sqlite3 after changing Node major versions.

The current machine runs Node 24.15.0; the full suite is tested on that runtime, not Node 20. A previous Node 20 Windows attempt lacked the compiler/prebuilt binary needed for SQLite.

## Install

Run from this toolbox directory:

```powershell
npm install
npm run configure
npm run migrate
npm run dev
```

configure creates an application .env with separate random secrets and never overwrites it. [.env.example](.env.example) is the complete configuration reference. The parent workspace .env is sensitive and is not app configuration.

BASE_DOMAIN=localhost and URL_MODE=path are defaults. Relative storage paths resolve from this repo. SQLite and uploads must be writable and persistent.

## First owner and first tool

Open http://localhost:3001/setup or http://localhost:3000/cms/setup. Direct localhost development supplies the private challenge; remote/proxied/production requests require SETUP_TOKEN. Setup closes when an owner exists. Public signup cannot create owner/admin.

Alternatively set OWNER_USERNAME, OWNER_EMAIL and OWNER_PASSWORD privately and run npm run setup:owner. Clear OWNER_PASSWORD and SETUP_TOKEN afterward.

The database starts without tools. When the URL Shortener is ready, the owner can register it in CMS Tools with slug `url-shortener`, subdomain `link`, implementation **URL Shortener** and status **Published**. Until then, the shortener routes return 404.

## Publish an external tool

The repository-only review extension is opt-in with `PROJECT_REPO_REVIEW_ENABLED=true` alongside managed projects. Volunteers submit only a GitHub repo, prove ownership with a hashed one-time file token, and receive an advisory report. Signed laptop review approves first; domain selection follows; only the final operator activation authorizes guarded DNS. [Local setup, tests and domain recommendation](docs/VOLUNTEER_REVIEW.md). Production keeps all publishing flags off.

With `PROJECTS_ENABLED=true`, sign in to the main app, submit a public GitHub repo and a working HTTPS tool, and follow the owner’s decision in **My projects**. Approval opens the CMS workspace. Choose a Docksite or custom domain, verify ownership and publish a directory listing and landing page. Developers host their tools. Docksite manages DNS only for its own subdomains and redirects visitors to the approved URL.

The older submission workflow stays available for existing listings and for ideas. With managed projects disabled, working-tool submissions still use **CMS → Submissions** and the existing draft and publish flow.

The managed domain stepper supports a scoped GitHub Pages trial. It checks the repository’s Pages binding and shows **Waiting for certificate** when the tracked hostname fails certificate validation. Allow up to 24 hours after Pages validates DNS. [Publishing guide](docs/PUBLISH_A_PROJECT.md)

[Developer publishing guide](docs/PUBLISH_A_PROJECT.md) · [Project lifecycle and DNS configuration](docs/PROJECT_LIFECYCLE.md)

## Try managed publishing locally

Set `PROJECTS_DEMO=true` and choose a fresh `PROJECTS_DEMO_DATA_DIR` in the app environment. Run `npm run migrate` before starting all three apps. Demo mode labels the UI, uses separate SQLite and upload paths, serves path URLs, and simulates verification and DNS. Use only demo accounts and example URLs. The main dashboard’s **Account settings** offers password and session management, JSON export and deletion.

Enable the operator API separately with `ADMIN_API_ENABLED=true`, a private prefix and a random signing key. Set a loopback API port for use over SSH where the host supports it. The separate local panel and CLI use CLI-created operator accounts with TOTP. [Admin setup and threat model](docs/ADMIN.md)

Run `node tools/admin-local/cli.js requests my-operator` from the repository to see waiting and approved projects together. If an incident requires a pause, use `pause-publishing` with the same operator or the dashboard button. The pause keeps the tracked DNS records in place and lists them for review. [Operator commands](docs/ADMIN.md)

## Crawler discovery

`/sitemap.xml` and `/llms.txt` list public indexable pages, including published tool pages, categories and releases. `/robots.txt` allows every user agent to crawl the site. `/humans.txt` describes the project and credits its source. `/robot.txt` and `/human.txt` redirect to the standard names.

Private routes still require authentication. Draft policies, coming-soon pages and private pages keep their existing indexing rules.

Use the full deployment hostname when testing crawler access. Docksite serves its own crawler rules alongside its public pages.

## Run apps

```powershell
npm run dev --workspace @docksite/platform
npm run dev --workspace @docksite/cms
npm run dev --workspace @docksite/link-shortener
```

Use npm start --workspace with the same workspace names for non-watch execution. npm run dev starts all three and npm run start:all runs all three without watch. The platform startup file is `index.js` in the project root. `npm start` runs that entry point and applies pending migrations before it serves the platform and its mounts. The three app listeners bind to `0.0.0.0`. The separate admin panel and optional private admin API listener bind to `127.0.0.1`.

| Surface         | Local URL                       |
| --------------- | ------------------------------- |
| Platform        | http://localhost:3000           |
| CMS             | http://localhost:3001           |
| Shortener       | http://localhost:3002           |
| CMS mount       | http://localhost:3000/cms       |
| Shortener mount | http://localhost:3000/t/link    |
| Directory       | http://localhost:3000/tools     |
| JSON API        | http://localhost:3000/api/tools |
| API reference   | http://localhost:3000/api/docs  |

## Live deployment and debugging

Altare is production primary on the approved `dc4bf38` release. Bot-Hosting runs the approved read-only fallback with a visible banner and an apex-only automatic failover/recovery watchdog. Final SQLite/WAL restore/count checks and independent backup restore passed. The apex CNAME is DNS-only to Altare with TTL 60; no publishing-task production changes were made. The 24-hour observation is still pending. [Access, storage, backup tasks and rollback](docs/MIGRATION_ALTARE.md).

The **Docksite** deployment on Bot-Hosting.net runs release `7c613da` on Node 24 from `/home/container/release-7c613da/index.js`. The panel entry file is `index.js`, and the custom start command selects the active release. The app listens on the assigned `SERVER_PORT`. SQLite and uploads use absolute paths under `/home/container/storage`. The volume-root source remains available for rollback. [Live startup and storage](DEPLOYMENT.md)

| Surface           | Live URL                               |
| ----------------- | -------------------------------------- |
| Platform          | https://docksite.dpdns.org/            |
| Directory         | https://docksite.dpdns.org/tools       |
| Categories        | https://docksite.dpdns.org/categories  |
| JSON API          | https://docksite.dpdns.org/api/tools   |
| API reference     | https://docksite.dpdns.org/api/docs    |
| CMS login         | https://docksite.dpdns.org/cms/login   |
| First owner setup | https://docksite.dpdns.org/cms/setup   |
| Shortener mount   | https://docksite.dpdns.org/t/link      |
| Crawler rules     | https://docksite.dpdns.org/robots.txt  |
| Sitemap           | https://docksite.dpdns.org/sitemap.xml |
| LLM discovery     | https://docksite.dpdns.org/llms.txt    |
| Project credits   | https://docksite.dpdns.org/humans.txt  |

The live site uses `BASE_DOMAIN=docksite.dpdns.org`, `NODE_ENV=production`, `URL_MODE=path`, `URL_SCHEME=https` and `TRUST_PROXY=1`. Cloudflare resolves the DNS-only CNAME to Bot-Hosting’s ingress. Bot-Hosting serves TLS and redirects HTTP to HTTPS. `LEGACY_PLATFORM_HOST` redirects requests from `jra1rczj3i.apps.bot-hosting.cloud` to the custom domain, with the path and query preserved for GET and HEAD.

The live shortener mount returns 404 while its listing is unpublished. First-owner setup uses the private setup token and closes when an owner exists. Managed publishing and the admin API are off for this rollout. [Deployment instructions](DEPLOYMENT.md) · [Domain setup and rollback](docs/DOMAIN_SWAP.md)

### Hosting access

- Open **Docksite** in the authenticated panel. Use **Console**, **Startup**, **Domains** and **Files** to inspect the deployment. The panel shows the current SFTP address and account details. [Bot-Hosting dashboard](https://bot-hosting.net/a)
- Use the Developer API at `https://bot-hosting.net/api/v1` with a bearer token. The operator's local `../.env` has the `Server API KEY` entry. That file also holds the separate GitHub credential. The app reads its own `toolbox/.env` and the server has its own environment. Keep private files and authentication headers out of commits, uploads and diagnostic output. [Developer API reference](https://bot-hosting.net/api)

From the local `toolbox` directory, look up the deployment by name and check its startup and state.

```powershell
$serverKeyLine = Get-Content -LiteralPath '../.env' | Where-Object {
  $_ -match '^\s*Server\s+API\s+KEY\s*[:=]'
} | Select-Object -First 1
if (-not $serverKeyLine) { throw 'Server API KEY is missing from the operator .env' }
$serverKey = ($serverKeyLine -split '[:=]', 2)[1].Trim().Trim('"', "'")
$serverHeaders = @{ Authorization = "Bearer $serverKey" }
$serverApi = 'https://bot-hosting.net/api/v1'
$siteDeployments = @((
  Invoke-RestMethod "$serverApi/deployments" -Headers $serverHeaders -TimeoutSec 15
).deployments | Where-Object { $_.name -eq 'Docksite' })
if ($siteDeployments.Count -ne 1) { throw 'Expected one Docksite deployment' }
$siteDeployment = $siteDeployments[0]
$siteApi = "$serverApi/deployments/$($siteDeployment.id)"
$siteStartup = Invoke-RestMethod "$siteApi/startup" -Headers $serverHeaders -TimeoutSec 15
$siteResources = Invoke-RestMethod "$siteApi/resources" -Headers $serverHeaders -TimeoutSec 15
[pscustomobject]@{
  URL = $siteDeployment.domains.url
  Runtime = "$($siteStartup.runtime) $($siteStartup.runtimeVersion)"
  Entry = $siteStartup.entryFile
  State = $siteResources.state
  UptimeMs = $siteResources.uptimeMs
}
```

### Diagnose or roll out a change

1. Check the exact live hostname above against the response from the Domains tab or API. Check the homepage and `/api/tools` first. If the homepage fails, read the console or the deployment's API logs and check the startup file, Node version and whether the app bound to the assigned port. The same process serves public pages and CMS. For CMS issues, also check the forwarded HTTPS scheme and Secure cookies.
2. Compare crawler responses on that hostname. The homepage, `/robots.txt`, `/sitemap.xml`, `/llms.txt` and `/humans.txt` should return 200. The sitemap and canonical links should use the live hostname. CMS login and setup carry `noindex`.
3. Before an authorized release, download and verify a consistent SQLite backup and the running source files. Upload the release to a separate folder within the deployment volume. Keep local `.env`, `storage/`, Windows `node_modules/` and `.git/` out of the archive. Verify the new release there with disposable SQLite before changing Startup. [Backup and rollback steps](docs/DOMAIN_SWAP.md)
4. Update the start command to select the verified release and check whether Bot-Hosting restarts it. Confirm that the provider reports a running process and verify the homepage, directory, stylesheet, CMS and former hostname over HTTPS.
5. To roll back, select the previous source through the start command and restart. Keep the existing absolute database and uploads paths. Use disposable data for rehearsal. [Full hosting instructions](DEPLOYMENT.md)

## Review email and contacts

REVIEW_EMAIL is the private project-review recipient, falling back to the active owner email. Locally it uses the user-provided address. SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM remain blank. No email is sent while these are missing.

For Gmail use smtp.gmail.com, port 465, SMTP_SECURE=true, a sender account and its app password. Keep credentials in .env and restart after changes. The platform polls every 30 seconds; the owner can process notifications in CMS Submissions. SMTP acceptance is recorded, not guaranteed inbox delivery.

CMS Settings maintains public contact/privacy/security emails and the repository URL. These are independent of the review recipient. Blank channels display setup pending.

## Checks and maintenance

```powershell
npm run migrate
npm run cleanup
npm test
npm run lint
npm run format
npm run format:check
```

Tests use disposable databases and uploads, local HTTP/SMTP connections, and mock project verification and DNS. Before upgrading an existing schema, migrations create a WAL-consistent copy under `migration-backups/` beside the SQLite file. The cleanup command removes expired sessions and media and old detailed analytics when run or scheduled.

### GitHub-backed local cache

Keep active app assets in the source tree. Use the ignored `storage/github-cache/` folder for disposable local copies of files already in the public GitHub repo. The cache cleanup also checks images under `storage/design-check/`. It removes only copies at least seven days old whose exact Git blob is present on GitHub `main`.

```powershell
node scripts/prune-github-cache.js
node scripts/prune-github-cache.js --apply
```

The first command previews the count. Run the second manually when you want to prune the verified copies. Keep SQLite data, uploads and migration backups in private storage.

## Generate the app screenshots

Install the dev dependencies and Playwright Chromium, then run the screenshot script from `toolbox`.

```powershell
npm exec -- playwright install chromium
npm run screenshots
```

The script migrates a disposable SQLite database and starts the three app instances on loopback. Set `SCREENSHOT_PORT` to choose the first of three ports (default 3000). It uses available ports when those are occupied. Demo credentials are generated in memory. The database and uploads are created under ignored `storage/screenshot-tmp/` and removed after capture.

The public directory, the directory filtered to Developer tools, CMS overview, CMS tools and shortener dashboard are saved as 1x and 2x WebP images in `apps/platform/public/img/shots/`. Their public asset URLs are under `/assets/img/shots/`. The capture viewport is 1440×900. The directory and shortener captures extend below the fold to fit the complete cards and table. The captured records and links are demo data.

## Repository and docs

apps/platform, apps/cms and apps/tools/link-shortener contain the apps. packages/db, auth, config, ui and utils contain shared infrastructure.

- [Agent rules](AGENTS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Design system](docs/DESIGN-SYSTEM.md)
- [Project map](docs/PROJECT-MAP.md)
- [Development guide](docs/DEVELOPMENT.md)
- [Page inventory](docs/PAGES.md)
- [Handoff](docs/HANDOFF.md)
- [Launch checklist](docs/LAUNCH-CHECKLIST.md)
- [Operator launch steps](docs/LAUNCH_CHECKLIST.md)
- [Project publishing guide](docs/PUBLISH_A_PROJECT.md)
- [Project lifecycle](docs/PROJECT_LIFECYCLE.md)
- [Admin setup](docs/ADMIN.md)
- [Deployment](DEPLOYMENT.md)
- [Development changelog](CHANGELOG.md)

Password recovery, email verification, uptime alerts, payments and additional built-in tools remain pending. Rate counters are per process. SMTP credentials, DNS ingress and legal and backup-retention choices remain deployment tasks.

The [source repository](https://github.com/gsor56/Docksite) is public after a files/history audit. Pending local changes are not automatically pushed. See [publication audit](docs/PUBLICATION-AUDIT.md). [MIT license](LICENSE). Font licenses are in packages/ui/public/fonts.
