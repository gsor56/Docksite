# Original Docksite logo (archived 2026-12-01)

These are the logo files used before the December 2026 redesign: three blue squares on stems over a black base. They are kept for rollback and are not served by any app.

## Roll back

From the repository root:

```sh
cp packages/ui/brand-archive/2026-12-01-original/docksite-*.svg packages/ui/assets/
cp packages/ui/brand-archive/2026-12-01-original/docksite-favicon-512.png packages/ui/assets/
cp packages/ui/brand-archive/2026-12-01-original/dock-mark.ejs packages/ui/views/partials/
```

Then restore `.dock-pillars, .dock-squares` as the accent selector in `packages/ui/public/design.css` (the new mark uses `.dock-arrival`) and restart the apps, because `packages/ui/index.js` reads the lockups at startup. The new favicon PNGs, apple-touch icon and share image have no older equivalent. Remove their links from `packages/ui/views/partials/head.ejs` if a full rollback is wanted. The homepage illustrations and screenshot frames were redrawn around the new mark and would need reverting from Git history as well.
