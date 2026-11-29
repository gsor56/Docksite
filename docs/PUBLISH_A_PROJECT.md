# Publish a tool on Docksite

## Before you submit

Host your tool on a public HTTPS URL you control. Make its GitHub repository public. You need access to the host to add a small text file. The hosted tool must respond successfully over HTTPS. If it redirects, keep the redirects on the same registered domain.

## 1. Ask for review

Sign in or register in the main Docksite app. Go to **Submit a project** and choose **Submit a working project**. Enter the tool name, a description, the public GitHub repository and the HTTPS address visitors should open. A short tagline helps people understand what the tool does in the directory.

Open **My projects** from your dashboard to see the decision. When the owner approves it, **Open CMS workspace** appears next to the project. Follow the link and sign in with the same account.

## 2. Choose an address

| Option             | What to do                                                                                                                                                                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Docksite subdomain | Choose one available label, such as `sample-tool` for `sample-tool.docksite.dpdns.org`. Use 3–40 letters, digits or hyphens. Start and end with a letter or digit. Docksite creates the DNS record. The workspace shows how HTTPS is served.         |
| Custom domain      | Add the exact hostname to your tool in your hosting provider's settings. Check the certificate and verify the tool works over HTTPS. Submit that HTTPS URL and add the TXT value shown at `_docksite.<your-hostname>`. Keep the TXT record in place. |

Save the project token somewhere private if you want to use the reports API. The CMS displays it once. The TXT value and ownership file are separate from that credential.

### Examples for a custom domain

- **GitHub Pages.** Verify a domain you own in GitHub. In the site's **Settings → Pages**, enter `tool.example.com` as the custom domain. Create a DNS-only CNAME from that hostname to `YOUR-ACCOUNT.github.io`. Wait for the certificate, turn on **Enforce HTTPS**, then open `https://tool.example.com/.well-known/docksite.txt` and check the deployed file. [GitHub Pages custom domains](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)
- **Netlify.** In **Domain management**, add `tool.example.com` to the site. For a DNS zone you manage elsewhere, create the CNAME shown by Netlify, typically from that hostname to `YOUR-SITE.netlify.app`. Wait for Netlify to provision HTTPS, then open the site and its ownership file using the custom hostname. [Netlify external DNS](https://docs.netlify.com/manage/domains/configure-domains/configure-external-dns/)

For a Docksite redirect address, use the tool’s working HTTPS URL in your submission. Docksite’s redirect service serves HTTPS on the issued address. Your tool stays on its own host.

### Docksite subdomains with GitHub Pages

Follow these steps when the workspace offers GitHub Pages for your Docksite subdomain. GitHub Pages must accept the exact issued hostname and serve it with a valid certificate.

1. Publish the repository on Pages and submit its default HTTPS URL, such as `https://YOUR-ACCOUNT.github.io/YOUR-REPO/`, with the trailing slash.
2. Choose the Docksite subdomain in the CMS. Publish the provided line at `.well-known/docksite.txt` in the site's source and select **Verify Pages site**. For a plain static site served from a branch, include an empty `.nojekyll` file so GitHub serves the ownership file.
3. In that repository, open **Settings → Pages → Custom domain** and save the exact hostname shown in the CMS. Return to the CMS and select **Create DNS record**. Docksite checks the Pages binding and creates a DNS-only CNAME from that hostname to `YOUR-ACCOUNT.github.io`.
4. Allow up to 24 hours after the Pages DNS check passes for GitHub to issue the certificate. The workspace shows **Waiting for certificate** when the CNAME is tracked and the host fails certificate validation. Select **Enforce HTTPS** in Pages once available. Docksite checks the site and ownership file over HTTPS on the issued hostname before it publishes. **Check HTTPS and publish** requests an immediate check. [GitHub Pages custom domains](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)

### If the certificate is delayed

- In **Settings → Pages**, check the DNS result and any certificate error for the exact hostname. Compare the public DNS answer with the DNS-only CNAME shown in the workspace.
- Check the exact CNAME name for conflicting A, AAAA, CNAME or TXT records. Keep verification TXT records at the names assigned by the provider, such as `_docksite.<your-hostname>` for a custom Docksite listing. Ask the zone operator to review any conflict.
- Check the applicable CAA policy at the hostname, its parent labels and the CNAME target. If CAA restricts regular certificates, it must authorize `letsencrypt.org` for GitHub Pages. [GitHub Pages certificate troubleshooting](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https#troubleshooting-certificate-provisioning-certificate-not-yet-created-error)

In the Stage 1 trial, the default GitHub Pages HTTPS address loaded the test tool and the Docksite subdomain passed DNS validation. The certificate for the Docksite hostname was still pending at cleanup. The managed-hostname HTTPS test for a second provider is pending.

## 3. Verify and publish

On your tool host, serve the exact line from **Domain status** as plain text at `/.well-known/docksite.txt`. It must be publicly accessible without signing in. For a custom domain, wait for the TXT record to appear in DNS.

For a redirect address or your own domain, return to the workspace and select **Verify and publish**. When the project says **Live**, use **View listing** to check its directory card and landing page. A managed subdomain can stay pending while DNS activation retries. Demo mode uses a path on the local Docksite instance and displays the proposed subdomain.

## 4. Maintain the listing

Use **Listing editor** to keep the title, tagline and description up to date. Changing the repository, tool URL or selected domain sends the project back to review. For a domain or URL change, keep the original host working until you’re ready to take the listing down for verification.

Use **View reports** for directory views, outbound clicks, domain check status and abuse-report summaries. You can rotate or revoke the reports credential in **Project token**. **Archive project** removes the public listing and starts removal of the Docksite DNS record. Your tool stays on your own hosting.

[Project lifecycle and operator details](PROJECT_LIFECYCLE.md)
