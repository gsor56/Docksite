# Publish a tool on Docksite

Docksite reviews and lists tools hosted by their developers. It never runs a submitted repository. Production managed publishing is currently off. This workflow requires `PROJECTS_ENABLED=true` and `PROJECT_REPO_REVIEW_ENABLED=true`; older projects retain their existing workflow.

## 1. Submit your repository

Sign in and open **Submit a project**. Enter a name, short description and one link: `https://github.com/owner/repo`. A trailing slash is allowed. Other hosts, HTTP, `.git`, extra paths, queries, fragments and URL credentials are rejected. You cannot enter a tool address.

Docksite reads public GitHub metadata, pins the default branch commit and attaches an advisory report. README/license information, archive status, account age, size and suspicious root files are reported for manual review. GitHub errors and rate limits never approve a project. The operator can rerun checks later. Repository/owner blocklists, duplicate detection and account/IP limits apply.

## 2. Prove ownership

Copy the token shown after submission. Commit a root file named `docksite-verify.txt` containing only that token to the repository's default branch. Select **Check now** on **Submission status**. The token is shown once, stored only as a hash, expires after seven days and works once. **Create new verification token** invalidates the old token if you lost it.

Until this succeeds, the submission cannot be approved. Invalid links are rejected before creation; ownership is proved after creation, before review.

Docksite derives the tool address from GitHub Pages or the repository's HTTPS website field. Change those settings on GitHub, then resync; you cannot override the address in Docksite. Missing addresses allow review, but block domain setup and activation. Checks reject private/local addresses, pin public DNS results and inspect each redirect. Redirects to another registered domain are flagged without following them.

## 3. Wait for review

States are submitted (ownership unverified), verified, in review, approved, domain requested, awaiting final check and live; also declined, changes requested, suspended and archived. Decision reasons appear on **Submission status**. Approval is always manual.

After a decline or change request, improve the repository, select **Resync from GitHub / resubmit**, then create a new ownership token and verify again. Resync pins the current commit. A changed approved commit or destination needs another review and withdraws the existing listing when you request resync. Scheduled change detection only flags live projects; it does not remove their listing or DNS automatically.

Approval opens the CMS workspace. The directory listing stays private until final activation and required HTTPS checks pass.

## 4. Choose an address last

After approval, choose an available label of 3–40 ASCII letters, digits or hyphens under the configured suffix. Start and end with a letter or digit. Reserved, profane, basic brand/look-alike and already-used names are blocked. No apex or deeper name can be issued.

- **GitHub Pages (recommended):** the approved tool must use its repository's default Pages URL. Docksite derives the CNAME target, such as `owner.github.io`. Put the workspace's separate ownership line at `.well-known/docksite.txt` in the Pages source; plain static branch sites may need `.nojekyll`. First select **Verify domain and request final check** while the default Pages site still works. Then add the exact issued hostname in **GitHub → Settings → Pages → Custom domain**. Tell the operator it is ready. Only the operator's **activate** action checks the binding and creates the tracked DNS-only CNAME.
- **Docksite redirect:** available only after the operator proves HTTPS coverage/routing for issued hostnames and explicitly configures the redirect ingress. Docksite redirects visitors to the approved tool. This mode is not proven on the current Altare deployment.
- **Your custom hostname:** it must match the GitHub-derived tool hostname. Attach it at your hosting provider, ensure valid HTTPS, add the displayed `_docksite.<hostname>` TXT record, and serve the displayed `/.well-known/docksite.txt` file. Verify it in the workspace. The operator activates the listing; Docksite does not edit your DNS zone.

No volunteer button creates DNS. Domain verification only puts the project in the final-check queue. The operator records **Tool site viewed**, checks the current commit and runs **activate**.

Attaching a Pages custom hostname can redirect its default URL before DNS or the certificate works. Verify the default origin before binding. Activation checks the exact binding, creates the CNAME, then waits for the custom hostname to serve valid HTTPS and the ownership file. The directory stays private during this wait.

Adding the proof file or saving the Pages custom domain may create a new commit. Use **Resync from GitHub** to send that commit back for review. During domain setup Docksite keeps the selected hostname and matching proof. The operator reviews and approves the new commit, records a new **Tool site viewed** check for that commit, then activates. Approval alone still creates no DNS.

**Waiting for certificate** means the tracked CNAME exists but GitHub has not presented a valid certificate for it. Provisioning can take up to 24 hours. Enable **Enforce HTTPS** in Pages when available. Avoid repeatedly removing/re-adding the domain. Ask the operator to inspect DNS conflicts, Pages status and CAA if it stays pending. [GitHub HTTPS troubleshooting](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https#troubleshooting-certificate-provisioning-certificate-not-yet-created-error)

## 5. Maintain or withdraw

The CMS keeps its listing editor, views/clicks and abuse summaries, project tokens, rotation and revocation. Tokens are shown once and scoped to one project's reports API. Keep them private.

Use **Submission status** to resync or withdraw. Suspension, decline after activation, removal and account deletion hide the listing, revoke tokens and durably queue deletion of tracked managed DNS. Provider outages can delay cleanup; the worker retries. A hostname stays reserved until cleanup finishes. Account deletion retains audit/reservation data and does not delete historical backups.

[Operator commands](ADMIN.md) · [Lifecycle](PROJECT_LIFECYCLE.md) · [Local review setup and domain decision](VOLUNTEER_REVIEW.md)
