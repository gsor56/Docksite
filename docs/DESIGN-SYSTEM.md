# Docksite design system

The checked-in implementation is the visual source of truth. Do not introduce a framework, new fonts, gradients, glass effects or unrelated icon sets. The only shadow is `--shot-shadow` (0 20px 60px rgba(17,17,17,0.12)) on public screenshot frames.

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
| --mint-tint               | #e8f6ec                                                                      |
| --gray-tint               | #f0f0f0                                                                      |
| --paper                   | #fff                                                                         |
| --content-width           | 1200px (public)                                                              |
| --headline                | clamp(40px, 6vw, 72px) (public)                                              |
| --hero-overlap            | clamp(80px, 11vw, 180px); 56px below 768px                                   |
| --shot-shadow             | 0 20px 60px rgba(17, 17, 17, 0.12)                                           |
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

Public body text uses Poppins 18px/1.6. Nothing in page copy is under 16px except fine print, metadata and code at 14px. Weights 400/500/600 are hosted locally. Public H1/H2 use Instrument Serif 400, tracking -.03em, balanced wrapping.

- Homepage, inner-page and closing-band headlines use `--headline`, clamp(40px, 6vw, 72px), line-height 1.02. The hero subline is 20px muted Poppins, 18px on mobile.
- Feature band H2: clamp(40px, 4.4vw, 56px), at most about six words.
- Error numbers: clamp(112px, 18vw, 200px).
- Tool cards: Poppins 600 24px titles, 18px taglines and 64px icon tiles.
- Public metadata and code use monospace 14px/1.6. Real subdomains in copy use `code`.
- The public eyebrow is 14px uppercase with .14em tracking.

CMS page H1: Poppins 600, clamp(32px, 4vw, 48px), line-height 1.1. Its ghost words use a smaller sans treatment at .025 opacity.

## Layout and rhythm

.site-platform .container caps the public content at 1200px (`--content-width`) with 32px side gutters on desktop and 20px on mobile. .main has no extra padding. .page-section uses section-space below. Public .page-header is centered, with 96px top and 64px bottom on desktop and 64px/48px on mobile.

`.band` is a full-viewport-width section with section-space padding (112px desktop, 72px below 768px). Its direct child is capped at the content width. Modifiers set `--band-bg`: `.band-white` #fff, `.band-gray` #fafafa, `.band-blue`, `.band-mint` and `.band-sand` use the tints. Alternate them so neighbouring bands differ.

The homepage hero (`.home-hero`) is a white band with centered copy: headline, subline, a 56px `.btn-large` pill, a plain **Submit a project** link and a 48px light `.hero-search` pill. `.hero-visual` holds the Subdomain Stack and one `.hero-shot` screenshot up to 1120px wide. The visual extends `--hero-overlap` below the hero, and `.band-after-hero` adds that amount to its top padding so the screenshot overlaps the first tinted band.

`.feature` is a two-column band layout (1.3fr media, 1fr copy, `.feature-reverse` swaps sides) that stacks below 900px with the copy first. `.feature-copy` holds one H2, one or two short paragraphs and an optional `.feature-link` with the arrow. `.scene` centers an illustration and a caption. `.final` centers the closing headline and one button.

The Tools and Categories grids use three columns on desktop, two below 900px and one below 600px. The tool detail page shows a 144px icon tile in the header, then a centered `.tool-hero` column with the address, description, one `.btn-large`, a `.tool-meta` list and secondary links. Related tools sit in a gray band. Login and Register use `.auth-band` (blue tint, full width) with a centered 480px `.auth-card` containing the dock mark, the heading and a white form card.

The library footer keeps the four-column layout, two columns below 768px, and ends with the large serif wordmark.

.reading-width is max 760px. .information-layout is max 960px. Information paragraphs use 1.8 line-height and pre-line whitespace. .prose-section separates topics by 56px, 40px on mobile. Do not place dense policy prose in three-column cards.

On public pages, information, policy, help and docs articles use one centered 760px column. Sections are divided by a 1px border with 48px spacing, and section links are white pills with a light border. Ghost words are hidden on public headers. The Help and Docs indexes use `.resource-grid`: white cards with a light border, 20px corners, Poppins 600 24px titles and a blue **Read guide** link, in three columns (two below 900px, one below 600px).

## Buttons and links

Public and CMS .btn controls use pill corners. Public buttons are 56px tall with 18px Poppins and white text on blue. `.btn-dark` is the black pill used for the navigation Login link. `.btn-large` adds wider padding for the single primary action of a band. .btn-secondary is outlined and transparent and fills on hover. CMS buttons keep their compact 48px size.

The homepage search is a slim 48px pill with a light border and a transparent arrow button. Tools filters (inputs, selects, chips and pagination) are white pills with a #c8c8c8 border that darkens on hover; the selected category chip is black. .btn-row wraps controls with a 16px gap. Forms use full-width submit buttons where the form layout calls for one.

Body links retain a 1.5px underline and 3px offset; hover turns the underline blue. Nav, buttons and card headline links intentionally remove the underline. Do not leave default browser controls.

## Forms, cards and tables

.input uses a 56px minimum height, 1.5px border, 12px radius and 15px 18px padding. textarea min-height 160px. Labels sit above inputs and supporting .muted text is smaller. Selects use a small inline SVG chevron. Shared checkbox/file styles occur later in design.css.

.card is outlined, rounded and padded. The general grid cycles blue, sand and gray via nth-child. Public directory and category cards are white with a 1px #e5e5e5 border, 20px corners and 32px padding. The border darkens and the card lifts 3px on hover. Icon tiles are 64px with 16px corners and cycle blue, sand, mint and lavender. .tag/.status-badge use existing state tints; public tags and the tool address are pills.

.table-wrap scrolls horizontally and contains the table. Row dividers are 1px --border. Never let a wide table expand the whole page. .resource-url wraps long report resources. Do not invent health indicators for the status page.

## Header and footer

partials/header.ejs supplies a skip link, trusted lockup, concise desktop nav and native details mobile menu. The public header is white, sticky and 80px tall with 17px text links and 44px minimum navigation targets. The thin bottom divider appears when layout.js adds is-scrolled. Public navigation shows Tools, Categories and Docs, then a black **Login** pill (or Log out) and a blue **Submit a project** pill. CMS uses docksite-lockup-white.svg.

nav-links.ejs has scope-aware navigation and a staff Manage disclosure. Do not put every public page in the header.

library-footer.ejs groups Product, Platform, Legal and Open source beside the brand and directory description. Its links use 16px text and #444. It links to the configured source and ends with the serif wordmark. The footer has four columns and uses two below 768px. CMS keeps its sans override and its existing resources.

## Logo

The mark ("Arrival") is a black base bar, a black square docked on it and a blue square arriving above-right with a two-dash blue trail. It uses a 64-unit viewBox on a 4-unit grid, so it renders on whole pixels at 16, 32 and 64px: ink `M4 48H60V60H4ZM4 20H28V44H4Z`, blue `M36 4H60V28H36ZM44 32H52V36H44ZM44 40H52V44H44Z`. Colors are #111111 and #2563EB only, flat, with no gradients or shadows. The lockup (viewBox 291×64) places the Poppins wordmark to the right.

Files in packages/ui/assets: `docksite-icon.svg` and `docksite-lockup.svg` (color), `-black` (all #111111), `-white` (white ink with the blue tool, used by the CMS), `docksite-favicon-16.png`, `-32.png`, `docksite-apple-touch-icon.png` (180px on white), `docksite-favicon-512.png` (on white) and `docksite-share.png` (1200×630 social image with the headline). They are served at `/assets/brand/`. The PNGs are rendered from the SVGs with Playwright; keep their shapes identical. `partials/dock-mark.ejs` is the inline mark used in empty states, coming-soon pages and auth cards (`.dock-base` ink, `.dock-arrival` accent), and screenshot browser bars show a 16px mark beside the address. The previous logo is archived in packages/ui/brand-archive/2026-12-01-original with rollback steps.

## Decorative typography and motion

page-header.ejs accepts a heading, optional eyebrow, subline and icon (a tool icon tile), and either a ghost word or the compact Subdomain Stack. These backgrounds are clipped, pointer-events none and aria-hidden. On public inner pages the compact stack is masked to the outer edges so it never sits behind the headline.

packages/ui/views/partials/subdomain-stack.ejs renders decorative address rows. The homepage uses three centered rows (notes, link, pdf) behind the hero screenshot at 4.5% ink opacity with `link.docksite` tinted blue at 7%. The stack ends where the screenshot begins overlapping the next band and fades out downward.

Screenshots use `apps/platform/views/partials/screenshot-frame.ejs`: a 16px-corner browser frame (12px on mobile) with a 40px toolbar, the mark and a monospace address, `--shot-shadow`, width/height attributes, lazy loading unless `eager`, and the caption "Demo data shown." A homepage script hides a frame whose image fails to load.

Illustrations are flat inline SVG in #2563eb, #111 and the tints, built from the logo's squares, dotted trail and base bar: `illustration-address.ejs` (the link.docksite address bar and a blue box arriving into an empty slot), `illustration-repo.ejs` (repository with the MIT tag) and `illustration-dock-scene.ejs` (square characters resting on a base while a blue one arrives, decorative). Tools sit directly on the base; do not reintroduce stems. Do not add stock or generated images. The page allows at most two hand-drawn SVG details; the homepage uses the headline underline and the arrow pointing at the screenshot (hidden below 900px).

Sections with data-reveal fade up 16px over 400ms after IntersectionObserver enhancement. They are visible without JavaScript. Reduced motion disables animation/reveals/parallax/cycling, hover lifts and arrow nudges, and keeps a static active row.

## Information, coming-soon and draft patterns

apps/platform/views/information/page.ejs renders escaped structured sections. index.ejs is the help/docs card list. changelog.ejs renders actual published records or an honest empty state.

coming-soon.ejs uses an outlined card, Docksite geometry, Coming soon pill, specific status and a real return link. No fake dates/progress/forms. controller sets noindex; sitemap excludes it.

draft-notice.ejs visibly identifies implementation-informed legal drafts and unresolved decisions. Drafts remain locally readable with noindex and sitemap exclusion.

empty-state.ejs uses the three-squares/base SVG, a short serif heading and a real CTA; public empty states are white cards with a light border. The homepage shows "N tools listed" from the database when N is above zero and "No tools published yet." otherwise. errors/404.ejs and 500.ejs center a large serif number and a real return button. Directory loading states follow catalog requests.

Never add invented numbers, testimonials, customer logos or tools to public pages.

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

Existing primary breakpoints are 1080px, 900px, 767px and 600px; the information footer stays in two readable columns on small screens. Check layout changes at 1920, 1366, 768 and 390px. Keep mobile nav, forms, long URLs/code and tables within the viewport.

Focus: 2px accent outline, 3px offset. Native controls, labels, skip link and reduced motion are implemented. Decorative SVG/typography are aria-hidden. There is no formal WCAG assessment or screen-reader audit; do not claim conformance. Check keyboard behavior, contrast, focus visibility and real form errors after edits.
