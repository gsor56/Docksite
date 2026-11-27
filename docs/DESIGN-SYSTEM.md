# Docksite design system

The checked-in implementation is the visual source of truth. Do not introduce a framework, new fonts, gradients, shadows, glass effects or unrelated icon sets.

## Source and cascade

packages/ui/public/global.css provides reset/layout primitives and the root monospace fallback. packages/ui/public/design.css loads afterward and defines the current presentation under .site-docksite. Every body also has .site-platform, .site-cms or .site-link.

The CMS intentionally overrides the public palette and typography in the .site-docksite.site-cms block. Do not force editorial serif headings onto it.

EJS sources live in packages/ui/views/partials. packages/ui/index.js loads the logo SVGs. Public fonts are self-hosted WOFF2 with SIL OFL files; no Google Fonts request is needed.

## Actual tokens

| Token                     | Public value                                                                 |
| ------------------------- | ---------------------------------------------------------------------------- |
| --bg                      | #fafafa                                                                      |
| --text                    | #111111                                                                      |
| --muted                   | #444                                                                         |
| --border                  | #e5e5e5                                                                      |
| --accent / --accent-hover | #2563eb / #1d4ed8                                                            |
| --blue-tint               | #eaf1ff                                                                      |
| --sand-tint               | #ffe9dc                                                                      |
| --gray-tint               | #f0f0f0                                                                      |
| --font                    | Poppins, system-ui, sans-serif                                               |
| --display-font            | Instrument Serif, Georgia, serif                                             |
| --mono                    | ui-monospace, SFMono-Regular, Consolas, monospace, inherited from global.css |
| --radius                  | 12px                                                                         |
| --input-radius            | Inherits --radius                                                            |
| --pill-radius             | 999px                                                                        |
| --card-padding            | 40px; 28px below 768px                                                       |
| --section-space           | 112px desktop, 72px below 768px                                              |
| --grid-gap                | 24px                                                                         |
| --card-border             | 1.5px solid var(--text)                                                      |
| --transition              | 150ms ease                                                                   |

global.css also defines --space-1 through --space-5: .25rem, .5rem, 1rem, 1.5rem, 2rem. Reuse existing component spacing rather than inventing a second token system.

CMS overrides: background #000, surface #111, text #f5f5f5, muted #aaa, divider #2d2d2d, tints #142340/#35251f/#131313, padding 28px, section space 64px, card border 1px #343434. CMS display font is Poppins, with monospace navigation/labels.

## Typography

Public body text uses Poppins 18px/1.6 with 16px secondary copy and 14px metadata. Weights 400/500/600 are hosted locally. Public H1/H2 use Instrument Serif 400, tracking -.03em, line-height .98, balanced wrapping.

- Hero H1 uses clamp(56px, 7vw, 104px) and line-height .98. Its subline is 22px.
- Inner H1: clamp(48px, 6vw, 88px).
- Section H2: clamp(40px, 4.5vw, 64px).
- Information section H2: clamp(32px, 3vw, 44px).
- Cards: Poppins 600, clamp(28px, 2.8vw, 36px), tracking -.02em.
- Resource cards: clamp(26px, 2.5vw, 34px).
- Page subline: bold sans, clamp(20px, 2vw, 26px).
- Public metadata and code use monospace 14px/1.6.
- The public eyebrow is 14px uppercase with .14em tracking.

CMS page H1: Poppins 600, clamp(32px, 4vw, 48px), line-height 1.1. Its ghost words use a smaller sans treatment at .025 opacity.

## Layout and rhythm

.site-platform .container caps the public content at 1280px with 32px side gutters on desktop and 24px on mobile. .main has no extra padding. .section uses section-space above and below. .page-section uses it below. .page-header uses 88px top and 72px bottom on desktop, with mobile overrides.

.grid has three equal minmax columns and a 24px gap, falling to one on small screens. The homepage directory uses three columns on desktop, two on tablet and one on narrow screens with a 360px minimum section height. The full Tools page has four columns on desktop. The hero centers its content in at least `calc(100vh - 80px)` and uses 64px top padding. The search sits to the left of three browser-framed app captures. At 900px and below, the search comes first and the collage shows the directory and shortener. The builder band uses 56px desktop padding and a 40px serif heading. .tool-detail-layout uses 1.7fr/1fr and a 72px gap. .form-page is a centered narrow form wrapper. .auth-layout splits panel/form and stacks on mobile.

.reading-width is max 760px. .information-layout is max 960px. Information paragraphs use 1.8 line-height and pre-line whitespace. .prose-section separates topics by 56px, 40px on mobile. Do not place dense policy prose in three-column cards.

## Buttons and links

Public .btn controls use 12px corners, a 56px minimum height, 18px Poppins and white text on blue. The navigation submission CTA, homepage search and homepage category filters use pill corners. .btn-secondary is outlined and transparent and fills on hover. CMS buttons use compact overrides.

The 64px homepage search uses a circular submit control with the trusted SVG arrow. .btn-row wraps controls with a 16px gap. Forms use full-width submit buttons where the form layout calls for one.

Body links retain a 1.5px underline and 3px offset; hover turns the underline blue. Nav, buttons and card headline links intentionally remove the underline. Do not leave default browser controls.

## Forms, cards and tables

.input uses a 56px minimum height, 1.5px border, 12px radius and 15px 18px padding. textarea min-height 160px. Labels sit above inputs and supporting .muted text is smaller. Selects use a small inline SVG chevron. Shared checkbox/file styles occur later in design.css.

.card is outlined, rounded and padded. The general grid cycles blue, sand and gray via nth-child. Directory cards use a white surface with tinted icons, monospace addresses and a 3px hover lift. .tag/.status-badge use rounded rectangular corners and existing state tints.

.table-wrap scrolls horizontally and contains the table. Row dividers are 1px --border. Never let a wide table expand the whole page. .resource-url wraps long report resources. Do not invent health indicators for the status page.

## Header and footer

partials/header.ejs supplies a skip link, trusted lockup, concise desktop nav and native details mobile menu. The public header is sticky and 80px tall with 17px text links and 44px minimum navigation targets. The divider appears when layout.js adds is-scrolled. CMS uses docksite-lockup-white.svg.

nav-links.ejs has scope-aware navigation and a staff Manage disclosure. Do not put every public page in the header.

library-footer.ejs groups Product, Platform, Legal and Open source beside the brand and directory description. Its links use 16px text and #444. It links to the configured source and ends with the serif wordmark. The footer has four columns and uses two below 768px. CMS keeps its sans override and its existing resources.

## Decorative typography and motion

page-header.ejs accepts a heading, optional eyebrow and subline, and either a ghost word or the compact Subdomain Stack. These backgrounds are clipped, pointer-events none and aria-hidden. The homepage stack is clipped behind the headline and search column below the header.

packages/ui/views/partials/subdomain-stack.ejs renders decorative address rows. The homepage uses three rows at 4% opacity with a fixed blue hue for `link.docksite`. The opacity mask keeps the copy legible. The screenshot frames have 14px corners, a 36px toolbar and a staggered fade-up at 80ms intervals. Parallax and entry animation respect reduced motion.

Sections with data-reveal fade up 16px over 400ms after IntersectionObserver enhancement. They are visible without JavaScript. Reduced motion disables animation/reveals/parallax/cycling and keeps a static active row.

## Information, coming-soon and draft patterns

apps/platform/views/information/page.ejs renders escaped structured sections. index.ejs is the help/docs card list. changelog.ejs renders actual published records or an honest empty state.

coming-soon.ejs uses an outlined card, Docksite geometry, Coming soon pill, specific status and a real return link. No fake dates/progress/forms. controller sets noindex; sitemap excludes it.

draft-notice.ejs visibly identifies implementation-informed legal drafts and unresolved decisions. Drafts remain locally readable with noindex and sitemap exclusion.

empty-state.ejs uses the three-squares/base SVG, a short serif heading and a real CTA. The empty homepage directory uses the larger illustrated card and a primary submission button. errors/404.ejs uses large serif numbering and a real return button. Directory loading states follow catalog requests.

## Example usage

```ejs
<%- include('partials/page-header', {
  heading: 'Help',
  subline: 'Guides for working features.',
  ghost: 'help'
}) %>
<section class="page-section" data-reveal>
  <article class="card">
    <h2>Accounts</h2>
    <a class="btn btn-secondary" href="/help/accounts">Read guide</a>
  </article>
</section>
```

Use trusted includes with raw EJS output; dynamic text uses escaped output.

## Responsive and accessibility checks

Existing primary breakpoints are 1080px, 900px and 767px; the information footer stays in two readable columns on small screens. Test at 360px and desktop. Keep mobile nav, forms, long URLs/code and tables within the viewport.

Focus: 2px accent outline, 3px offset. Native controls, labels, skip link and reduced motion are implemented. Decorative SVG/typography are aria-hidden. There is no formal WCAG assessment or screen-reader audit; do not claim conformance. Check keyboard behavior, contrast, focus visibility and real form errors after edits.
