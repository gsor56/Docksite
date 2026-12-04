# Managed project lifecycle

Repository-only review is an opt-in extension with `PROJECT_REPO_REVIEW_ENABLED=true`. Its ownership file, advisory report, detailed states and final operator-only activation are documented in [Repository review](VOLUNTEER_REVIEW.md) and [Publishing guide](PUBLISH_A_PROJECT.md). The original state table and volunteer-publication steps below describe legacy projects without a repository review record; they cannot bypass the new gate. New review states are stored additively alongside the compatibility publication state. Production managed publishing remains off.

Developers operate their own tools. Docksite reviews the submitted destination, verifies ownership, hosts the directory landing page and optionally issues a redirect hostname. It does not deploy third-party code.

[Developer publishing guide](PUBLISH_A_PROJECT.md)

## Configuration and migration

- `PROJECTS_ENABLED=true` adds the CMS project workspace, public submission, account controls and reports API. Existing tools, submissions, roles, routes and data remain in use. Existing approved legacy listings keep their original workflow.
- `PROJECTS_DEMO=true` enables managed projects, including on an HTTPS hosted demo. Its `PROJECTS_DEMO_DATA_DIR` must be separate from the normal SQLite and upload paths. It forces path URLs, disables SMTP delivery and production DNS credentials, simulates GitHub and ownership checks, and adds `noindex` to public pages. Use fake accounts and example URLs.
- `PROJECT_LIMIT` defaults to five projects per account, excluding archived and rejected projects. The submission form permits five requests per account and eight per IP in the configured authentication rate window. `PROJECT_DNS_RECORD_LIMIT` defaults to 25 records and pending DNS allocations across the deployment. `PROJECT_CHECK_INTERVAL_SECONDS` controls the minimum interval between scheduled checks for a live project.
- Apply `npm run migrate` before starting standalone services. Root `index.js` migrates on startup. The runner makes a consistent SQLite copy in `migration-backups/` beside an existing database before pending migrations. Treat those copies as private data and apply a backup retention policy.

## States and review

| State         | What makes it change                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Submitted     | A developer requests review. The owner can approve or reject it.                                                                                                                            |
| Approved      | The approved tool URL is pinned and CMS contributor access is granted. The developer can select one domain.                                                                                 |
| Domain chosen | The developer can verify ownership. A managed subdomain also waits for DNS reconciliation before going live.                                                                                |
| Live          | The directory card, landing page and outbound URL are available. Listing text can be edited in the CMS. A destination, domain or repository change takes the listing down for a new review. |
| Suspended     | Staff action removes the listing from the directory and queues removal of managed DNS. Restoration sends it back through verification.                                                      |
| Rejected      | The review reason appears in the developer’s project list. A revised destination or repository can be resubmitted.                                                                          |
| Archived      | The owner or an operator withdrew the project. Its listing and tokens are inactive and managed DNS is removed.                                                                              |

SQLite’s transition table and trigger enforce transitions. The active token is scoped to one project. Only its SHA-256 hash and display prefix are stored. Use `Authorization: Bearer <project token>` with `GET /api/projects/:id/reports`. The returned abuse entries contain the reason, status and time. Reporter contact and descriptions are restricted to the CMS inbox.

## Domain verification and DNS

1. Reserve one available managed label or the hostname in the approved tool URL. The project workspace shows the required proof at `/.well-known/docksite.txt`. Custom domains additionally need a TXT record at `_docksite.<hostname>` matching the value shown in the workspace.
2. The verification client checks the proof and the approved HTTPS URL with bounded responses and timeouts. It resolves and pins a public IP and checks redirects are HTTPS within the same registered domain, including private public-suffix boundaries.
3. Set `PROJECT_DOMAIN_SUFFIX` (default `ds.tech`), `CLOUDFLARE_DNS_ZONE_ID` and `CLOUDFLARE_DNS_TOKEN` for the managed zone. With the default `PROJECT_DNS_MODE=redirect`, set `PROJECT_DNS_TARGET` to a Docksite-controlled redirect ingress. Configure TLS for the issued hostnames and preserve the `Host` header when routing to Docksite. Verify the ingress and zone in staging before enabling managed publication.
4. The Cloudflare adapter checks the exact configured zone and accepts one label under that zone. The apex, `www`, reserved names and deeper hostnames are protected. The adapter creates a DNS-only CNAME only at an unused eligible hostname. SQLite records the returned ID, hostname and project, and the audit record also includes the zone ID. A retry or delete checks the recorded ID, hostname, CNAME target, DNS-only mode and creation marker. Untracked records and mismatches go to operator review.
5. DNS removal is durable. If Cloudflare is unavailable, the listing stops resolving in Docksite immediately and the worker retries record cleanup. A hostname stays reserved during cleanup. Keep the hosting configuration in place until DNS removal finishes and cached records expire.

For a scoped GitHub Pages trial, set `PROJECT_DNS_MODE=github-pages`, `PROJECT_DNS_TARGET` to the approved `ACCOUNT.github.io` host, and `PROJECT_DNS_ALLOWED_HOSTNAME` to the single trial hostname. The workspace first verifies the default Pages site and its ownership file. After the developer attaches the exact hostname in Pages, Docksite checks the redirect returned by that repository’s default Pages URL without following it. It creates the tracked CNAME and waits for the custom hostname to serve the tool and its ownership file over valid HTTPS. Retries back off while the certificate is pending. The listing stays private until both HTTPS checks pass. Keep the Pages hostname attached through suspension if you plan to restore it. [Developer steps](PUBLISH_A_PROJECT.md)

For the Stage 1 retry, read the certificate state from the repository’s Pages API and the DNS result from its Pages health endpoint. Check the zone’s CAA policy and the exact test hostname’s DNS records before creating the one managed CNAME. Once Pages validates DNS, check certificate status every 15–30 minutes for up to 24 hours. A passing trial needs valid HTTPS on the test hostname and a working public directory link, followed by verified DNS cleanup on suspension and archive. Turn off managed publishing after the trial.

Scheduled checks recheck ownership and the approved HTTPS destination. Failed checks and open abuse reports appear in the owner’s **Review projects** queue. Staff decide whether to suspend or archive. The review queue also shows interrupted DNS changes. Individual reports are available in **CMS → Manage → Abuse reports**.

The operator can pause submissions, approvals, verification and new DNS operations from the local admin panel or CLI. The setting persists across restarts. The pause returns the managed DNS inventory and keeps current records and pending jobs in place. A provider request already sent may finish, and Docksite records its result if it can verify it. If Cloudflare created a record but Docksite never received and saved its ID, review the pending action and provider inventory before unpausing. Docksite refuses to adopt a record by its marker alone. [Operator controls](ADMIN.md)

## Accounts and data

The main dashboard links to **Account settings** for password change, active sessions, signing out other sessions, JSON export and account deletion. Tokens are managed in the project workspace. Password changes and session revocations apply across the public app, shortener and CMS.

Deletion requires the current password and `DELETE`, and protects the last active owner. It archives the account’s projects, revokes tokens and sessions, clears identifying account data and hosted link destinations, and expires owned uploads for removal. Archived IDs and used address labels remain for audit and address reservation. Audit records, existing backups and copies held elsewhere follow their own retention policies.

[Admin panel and API](ADMIN.md)
