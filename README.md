# jpescudero markets

Editorial research base and visual laboratory for statistical market studies, candle microstructure, and systematic portfolio tracking.

## Visual & Technical Approach

- **Editorial aesthetic:** Inspired by [everyday-needs.com](https://www.everyday-needs.com/) — clean Swiss neo-grotesque typography (`Inter` + `IBM Plex Mono`), sentence-case hierarchy, asymmetric left-rail layout, matte `4:5` specimen plates (`sage`, `slate`, `stone`, `charcoal`), sharp corners (`border-radius: 0`), and minimalist hairline accordions.
- **Motion & transitions:** Preserves the motion language of [jpescudero.github.io](https://jpescudero.github.io/) — `Astro ClientRouter` with transition curtain, square reticle cursor (`#sq-cursor-frame`), scroll progress hairline, masked GSAP + ScrollTrigger reveals, magnetic attraction, and interactive `<canvas>` plates.
- **Research content:** Astro Content Collections in **MDX** with native math equations (**KaTeX**) and interactive labs driven by typed JSON contracts.

## Local Development

```bash
npm install
npm run dev      # http://localhost:4321
npm run check    # TypeScript and Astro diagnostics
npm run build    # Static build into ./dist
npm run preview  # Production preview
```

## Connecting `backtesting-engine` (Private) Without Exposing It

1. **`jpescudero-markets/backtesting-engine`** *(Private)*: runs verified simulations and exports only aggregated JSON files (`streak-reversal-1m.json`, `portfolio.json`).
2. **`jpescudero-markets/research-notebooks`** *(Public, single repo)*: stores reproducible notebooks organized by study folder.
3. **This repository (`jpescudero-markets.github.io`)**: publishes the site on GitHub Pages reading those TypeScript-validated JSON snapshots.

> **Transparency note:** `src/data/studies/streak-reversal-1m.json` (`schemaVersion: "2.0.0"`, `"sourceMode": "backtesting-engine"`) contains verified empirical data (2018–2026, 9.07M 1m candles across EUR/USD, S&P 500, and XAU/USD with observed minute-by-minute bid-ask spreads and Darwinex costs).
>
> `src/data/portfolio.json` stores the public base-100 monthly indexed equity portfolio (gross, nominal, close, EUR — zero EUR amounts or real share counts), updated idempotently by `.github/workflows/update-portfolio.yml` (`scripts/update_portfolio.py` via `yfinance` on days 3, 5, 7, and 10 of each month, starting with `2026-12`).
>
> `src/data/darwin.json` keeps the separate **DARWIN QMO** profile and official widget image configuration (`https://www.darwinex.com/darwin/QMO`).

## Embedding DARWIN QMO

The live DARWIN QMO profile lives on its own page (`/darwin`, `src/pages/darwin.astro`), separate from the monthly indexed equity portfolio (`/portfolio`).

Darwinex serves `X-Frame-Options: SAMEORIGIN` on `darwinex.com/darwin/QMO` (blocking third-party `<iframe>` embeds) and shows a CNMV access prompt to unauthenticated retail visitors from Spain. Two supported upgrade paths are configured via `src/data/darwin.json`:

1. **Official Darwinex image widget (quickest):** Generate a Chart or Signature widget image from your logged-in Darwinex dashboard and set `widgetImageUrl` (and optionally `widgetDarkImageUrl`) in `src/data/darwin.json`.
2. **Darwinex API sync (recommended):** Add a scheduled GitHub Action using OAuth2 secrets to pull QMO quotes/info from `api.darwinex.com` and render live QMO performance on `/darwin` in both light and dark themes.

## Adding a New Study

1. Create `src/content/studies/<slug>.mdx` following the schema in `src/content.config.ts`.
2. Optionally export its aggregated dataset to `src/data/studies/<slug>.json`.
3. Link the accompanying notebook in `notebookUrl`.
