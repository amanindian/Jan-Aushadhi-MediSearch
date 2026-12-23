# Jan Aushadhi MediSearch

A dynamic, modern drug-information portal for **all 2,453 Jan Aushadhi / PMBJP products** — medicines, surgicals, medical devices and wellness items — built with plain **HTML, CSS and JavaScript** (no framework, no build step).

## Features

- **Full catalogue** — every product from the PMBJP master list with drug code, name, category, dosage form, unit pack, MRP, therapeutic group, uses, composition, branded equivalents, dosage guidance, side effects, warnings and storage.
- **Search everything** — medicine name, **drug code**, **brand name** (Zerodol-P, Crocin, Calpol…), composition, illness/use, group, side effects, storage. Instant as-you-type results with match highlighting and smart suggestions.
- **Drug code + brand up front** — every card leads with its CODE badge and branded-equivalents badge, ahead of the overview text.
- **Default sort: Drug Code** (official PMBJP order), plus Name, Price ↑ and Price ↓.
- **Full "How it works"** — each product carries a complete, plain-English mechanism-of-action explanation (TL;DR + detailed per-ingredient paragraphs), generated from a curated pharmacology knowledge base.
- **Filters** — category pills (Medicine / Surgical / Medical Device / Wellness), dosage-form dropdown, price dropdown.
- **Saved medicines** — hidden by default; open it with the **Saved** button in the top bar (shows a live count badge, scrolls to your shortlist, click again to hide). Also recent searches, print/download product sheets, share deep links (`?code=…`), Google / WebMD / Drugs.com lookups.
- **About popup** — the "About Jan Aushadhi MediSearch" section lives behind the **About** button in the top bar.
- **Help popup** — the **Help** button opens the complete, fully-explained **"How it works"** guide (6 steps), so the main page stays focused on search.
- **"A pharmacy of the people, by the numbers"** — an insights dashboard (product categories donut, MRP distribution, top dosage forms, affordability stats) at the bottom of the page, hidden until you click **Show the numbers**.
- **SEO / Google-ready** — full metadata (title, description, keywords, author Aman Kumar, publisher Aman Digital Services, Open Graph + Twitter card with 1200×630 social image, canonical URL), JSON-LD `WebApplication` schema with `SearchAction`, `robots.txt` and `sitemap.xml`, plus `?q=…` deep-link search URLs that Google can index.
- Dark / light theme, fully responsive, keyboard shortcuts (`/` to search, `Esc` to close).

## Run it

Any static file server works:

```bash
node server.mjs       # serves on http://localhost:3000
# or: npx serve .
# or just open index.html — the dataset is embedded in js/data.js, no fetch needed
```

## Deploy

The whole folder is static — drag-and-drop to **Netlify**, GitHub Pages, Cloudflare Pages or Vercel. No environment variables, no build.

## Files

| Path | Purpose |
| --- | --- |
| `index.html` | Page structure + complete metadata (title, description, author Aman Kumar, publisher Aman Digital Services, Open Graph, Twitter card, JSON-LD schema with SearchAction) |
| `css/style.css` | Full design system — dark & light themes, cards, dashboard, responsive rules |
| `js/data.js` | The auto-generated dataset: 2,453 products with full "How it works" text + catalogue stats |
| `js/app.js` | Search, filters, sorting, pagination, favourites, suggestions, dashboard, theme, print/share, popups |
| `favicon.svg` | Site icon |
| `og-image.png` | 1200×630 social sharing / SEO image referenced by Open Graph and Twitter card |
| `robots.txt` | Allows all crawlers + points to the sitemap |
| `sitemap.xml` | XML sitemap for Google Search Console |
| `server.mjs` | Tiny gzip static server for local preview (port 3000) |

## Data pipeline (regenerating `js/data.js`)

```bash
python3 scripts/enrich_data.py
```

Reads `upload/Jan_Aushadhi_Drugs_Master_List.json`, normalises every record and enriches it with a curated mechanism-of-action knowledge base (`scripts/mech_kb*.py`, ~300 molecules and device classes) so that **91%+ of medicines get a detailed, ingredient-by-ingredient "How it works" explanation** instead of the one-line summary in the master list.

## Notes

- Prices are indicative MRPs — verify at your nearest Janaushadhi Kendra.
- Dosage text is a standard adult reference for education only.
- This portal is for informational reference only; always consult a qualified healthcare professional.

---
Designed, developed and marketed by **Aman Kumar / Aman Digital Services** · Contact: +91 80025 79962
