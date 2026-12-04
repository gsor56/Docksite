# Docksite administration

## Repository-only submissions

With `PROJECT_REPO_REVIEW_ENABLED=true`, the panel/CLI show proof status, advisory report/timestamp, pinned commit, account age, derived address, detailed states and a tool-site-viewed note. Needs-attention includes changed HEAD commits and failed reports. Repository decisions use this signed interface, not the old CMS review route.

```sh
node tools/admin-local/cli.js requests my-operator
node tools/admin-local/cli.js projects my-operator "" awaiting_review
node tools/admin-local/cli.js projects my-operator "" awaiting_final_check
node tools/admin-local/cli.js project my-operator 12
node tools/admin-local/cli.js open-links my-operator 12
node tools/admin-local/cli.js checks my-operator 12
node tools/admin-local/cli.js review my-operator 12
node tools/admin-local/cli.js approve my-operator 12
node tools/admin-local/cli.js decline my-operator 12 "Please improve the README."
node tools/admin-local/cli.js request-changes my-operator 12 "Explain the license."
node tools/admin-local/cli.js viewed my-operator 12 "Tool site viewed; checked its main flow."
node tools/admin-local/cli.js activate my-operator 12
node tools/admin-local/cli.js block-repository my-operator owner/repo "Abuse review."
node tools/admin-local/cli.js unblock-repository my-operator owner/repo "Review completed."
```

`open-links` opens only on explicit invocation; it does not record a manual check. `viewed` records that check. Approval needs proof and a pinned commit. Volunteer domain verification queues a final check, not DNS. `activate` alone authorizes creation; the guarded worker handles retries and Pages HTTPS. Changed commits, missing addresses and missing/mismatched manual checks block activation.

Pages setup can change HEAD when proof/CNAME files are committed. After resync (or `checks` then `review`), `approve` can explicitly approve the new commit while preserving a selected domain with an unchanged destination. It returns to domain verification/final check, never creates DNS, and requires another `viewed` note bound to the new approved commit before activation.

Decline/reject, suspend and remove require password re-entry in the CLI, in addition to TOTP login. For repository projects the panel requires password re-entry and a fresh TOTP per destructive action. Legacy moderation retains compatibility behavior. The signing-key threat model below still applies: the server trusts signatures rather than independently verifying laptop TOTP.

[Local setup and domain recommendation](VOLUNTEER_REVIEW.md)

The owner can review projects in the existing CMS. The optional admin API also supports a loopback panel and CLI on the operator’s computer. The admin API and local operator store are independent of browser sessions and public registration.

## Configure the API

Set `PROJECTS_ENABLED=true` and `ADMIN_API_ENABLED=true` in the service environment. Set `ADMIN_API_PREFIX` to `/api/ops-` followed by 32 or more random lowercase hex characters, and `ADMIN_API_SECRET` to a separate random 32-byte key encoded as 64 lowercase hex characters. Keep these in private environment configuration. Do not reuse a session key.

Set `ADMIN_API_PORT` to a free separate port, such as `4701`, to serve the API on the server’s `127.0.0.1` only. With SSH access, forward a port from your computer to that listener. This keeps the signed API off the public site.

```sh
ssh -N -L 4701:127.0.0.1:4701 your-server
```

If the host only exposes the main application port, leave `ADMIN_API_PORT=0` and use HTTPS on the configured platform hostname. Protect that path in the reverse proxy and keep it out of request logging. `ADMIN_API_IP_ALLOWLIST` accepts comma-separated IP addresses and CIDR ranges. Behind a proxy, set `TRUST_PROXY` for the actual trusted hop and restrict direct access to the upstream app port before relying on client IPs.

## Run the panel and CLI

From the repository root, create an operator in a private terminal and set a password. The command gives you the path to a private QR image. Scan it with your TOTP authenticator and delete the image after enrolling.

```sh
node tools/admin-local/cli.js create-operator my-operator
```

The operator database is in `%LOCALAPPDATA%\Docksite\Admin` on Windows and `~/.local/share/Docksite/Admin` on other platforms by default. `ADMIN_LOCAL_DATA_DIR` overrides that location. Limit directory access to your OS account. Configure the following variables in your environment or a private `.env` inside that directory.

- `ADMIN_LOCAL_API_URL` to the full API URL including the prefix, for example the SSH tunnel’s `http://127.0.0.1:4701` plus the configured prefix.
- `ADMIN_LOCAL_API_SECRET` to the API’s signing key.
- `ADMIN_LOCAL_PORT` to a free loopback port if `4700` is in use.

```sh
node tools/admin-local/server.js
```

Open `http://127.0.0.1:4700` and use the operator password and a fresh authenticator code. Dashboard shows totals by listing state, the review queue and abuse-report counts. Project detail shows the current review, pending DNS work and audit trail. Removing a project or disabling a user requires password re-entry. Staff open abuse-report details in the CMS.

**Past seven days** on the dashboard shows actual submission, approval, abuse report and new health check failure counts for the previous seven days. The panel calculates this report when you open the dashboard.

The CLI prompts for the same factors. Each invocation needs an unused authenticator code. `remove` and `disable-user` prompt for the password again.

```sh
node tools/admin-local/cli.js dashboard my-operator
node tools/admin-local/cli.js projects my-operator "calendar" submitted
node tools/admin-local/cli.js queue my-operator
node tools/admin-local/cli.js requests my-operator
node tools/admin-local/cli.js project my-operator 12
node tools/admin-local/cli.js approve my-operator 12
node tools/admin-local/cli.js reject my-operator 12 "The submitted tool URL is unavailable."
node tools/admin-local/cli.js suspend my-operator 12
node tools/admin-local/cli.js restore my-operator 12
node tools/admin-local/cli.js remove my-operator 12
node tools/admin-local/cli.js users my-operator
node tools/admin-local/cli.js disable-user my-operator 6
node tools/admin-local/cli.js audit my-operator 12
```

**Requests** shows two lists in one terminal command. **Awaiting review** contains submitted projects. **Approved requests** contains approved projects, projects setting up a domain and published projects. Pass a page number after the operator name to find older requests.

## Pause managed publishing

Select **Pause managed publishing** on the local dashboard or run this command in the laptop terminal.

```sh
node tools/admin-local/cli.js pause-publishing my-operator
```

The pause persists in SQLite and returns the managed DNS inventory with project IDs, hostnames, record IDs and pending work. Existing records remain in place. New submissions, approvals, verification and queued DNS work pause. Moderation can still hide a listing, and a Cloudflare request already in flight can finish.

Review the pending actions before resuming. The resume command requires the operator password again.

```sh
node tools/admin-local/cli.js resume-publishing my-operator
```

Project removal archives the listing and queues DNS removal. Suspension also removes the directory entry and queues cleanup. Restore requires completed cleanup and puts the project back into verification. Disabling a user revokes sessions and suspends their approved or live managed projects. The last owner is protected. For a demo, enable `PROJECTS_DEMO` and use a disposable data directory and separate signing key, then point the panel at the demo API.

## Signed requests and threat model

- The API exposes dashboard totals, project list/search/detail, request lists, publishing status and controls, approve/reject/suspend/restore/remove, user list/disable and audit reads. Each operation is protected by the signed API. Changes are recorded with the operator name and time.
- The client signs the method, raw path and query, Unix timestamp in seconds, random nonce, operator name and SHA-256 digest of the raw body using HMAC-SHA256. Requests must be within 30 seconds of server time. SQLite consumes nonces across processes and restarts. The API rejects cookies and rate-limits calls to 40 per minute per IP.
- The unpredictable URL reduces incidental discovery. The signing key authorizes all operator actions. A person or process holding that key can call the API without the local panel. Keep the listener private where possible, restrict key access, and rotate the signing key and prefix together after suspected exposure.
- The panel binds to `127.0.0.1` and validates Host, enforces local CSRF and restrictive browser headers, and uses a ten-minute session with an absolute expiry. The local database stores password hashes and TOTP enrollment keys. It records the last used TOTP step to reject replay. The operator database and enrollment image both need private filesystem access.
- Keep service and operator clocks synchronized. Keep operator data, signing configuration, deployment secrets, private reports and database backups off public GitHub storage.
