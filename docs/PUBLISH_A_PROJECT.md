# Publish a tool on Docksite

## Before you submit

Host your tool on a public HTTPS URL you control. Make its GitHub repository public. You need access to the host to add a small text file. The hosted tool must respond successfully over HTTPS. If it redirects, keep the redirects on the same registered domain.

## 1. Ask for review

Sign in or register in the main Docksite app. Go to **Submit a project** and choose **Submit a working project**. Enter the tool name, a description, the public GitHub repository and the HTTPS address visitors should open. A short tagline helps people understand what the tool does in the directory.

Open **My projects** from your dashboard to see the decision. When the owner approves it, **Open CMS workspace** appears next to the project. Follow the link and sign in with the same account.

## 2. Choose an address

| Option             | What to do                                                                                                                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Docksite subdomain | Choose an available name, such as `sample-tool` for `sample-tool.ds.tech`. Use 3–40 letters, digits or hyphens. Start and end with a letter or digit. Docksite creates the DNS record after verification. |
| Custom domain      | Choose the hostname in your approved HTTPS URL. Add the TXT record the workspace shows at `_docksite.<your-hostname>`. Keep that record in place while the listing is live.                               |

Save the project token somewhere private if you want to use the reports API. The CMS displays it once. The TXT value and ownership file are separate from that credential.

## 3. Verify and publish

On your tool host, serve the exact line from **Domain status** as plain text at `/.well-known/docksite.txt`. It must be publicly accessible without signing in. For a custom domain, wait for the TXT record to appear in DNS.

Return to the workspace and select **Verify and publish**. When the project says **Live**, use **View listing** to check its directory card and landing page. A managed subdomain can stay pending while DNS activation retries. Demo mode uses a path on the local Docksite instance and displays the proposed subdomain.

## 4. Maintain the listing

Use **Listing editor** to keep the title, tagline and description up to date. Changing the repository, tool URL or selected domain sends the project back to review. For a domain or URL change, keep the original host working until you’re ready to take the listing down for verification.

Use **View reports** for directory views, outbound clicks, domain check status and abuse-report summaries. You can rotate or revoke the reports credential in **Project token**. **Archive project** removes the public listing and starts removal of the Docksite DNS record. Your tool stays on your own hosting.

[Project lifecycle and operator details](PROJECT_LIFECYCLE.md)
