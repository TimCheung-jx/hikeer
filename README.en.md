# hikeer · Bilingual Hiking-Route Decision Engine

[中文](README.md) · [English](README.en.md)

[![License: Apache-2.0](https://img.shields.io/badge/code-Apache--2.0-blue.svg)](LICENSE)
[![Data: CC BY 4.0](https://img.shields.io/badge/data-CC%20BY%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by/4.0/)

> Live site: <https://hikeer.vip> (Chinese & English, HTTPS)

Instead of asking *"which trail is prettier?"*, **hikeer** answers: **"Can I enter this trail right now? Can I enter on my departure date? And based on what evidence?"**

It turns scattered trail intelligence from official notices, trip reports, and OpenStreetMap into **filterable, comparable, source-traceable, bilingual** structured route data.

- Database: **106 routes** / **18 regions** / **1,027 sources**
- Bilingual: Chinese (root path `/`) + English (`/en`), with 100% UI and data coverage
- Every conclusion links back to its original source: title, URL, publication date, fetch timestamp, and confidence level

> Status: Actively maintained personal project. **Code is Apache-2.0; data is CC BY 4.0** (attribution required for derivatives — see [License & Attribution](#license--attribution)). Official notices always take precedence; this site does not constitute an entry permit.

---

## Overview

| Chinese landing | English landing |
|---|---|
| ![Chinese landing](docs/screenshots/readme/landing-zh.jpg) | ![English landing](docs/screenshots/readme/landing-en.jpg) |

| Route workbench (Chinese) | Route workbench (English) |
|---|---|
| ![Route workbench (Chinese)](docs/screenshots/readme/route-zh.jpg) | ![Route workbench (English)](docs/screenshots/readme/route-en.jpg) |

| Annual planner: which trail is open each month | Printable guidebook (PDF layout) |
|---|---|
| ![Annual planner](docs/screenshots/readme/plan-zh.jpg) | ![Printable guidebook](docs/screenshots/readme/print-zh.jpg) |

<p align="center"><img src="docs/screenshots/readme/mobile.jpg" width="300" alt="Mobile view"></p>

---

## The Three Questions It Answers

### 1. Can I enter right now?

Access verdicts rely strictly on **official notices**. When information cannot be verified, the app explicitly says it does not know. Five states map directly to clear actions:

| Verdict | Meaning | What to do |
|---|---|---|
| ✓ Open | Open with standard entry / ticket | Book tickets |
| ⚠ Open · Risk | Official notice highlights hazards (rockfall, avalanche, ice) | Prepare for weather / terrain |
| ▣ Open · Permit Required | Registration, approval, licensed guide, or permit needed | Complete paperwork |
| ⛔ Closed | Officially prohibited or within seasonal closure | Reschedule or pick another trail |
| **? Cannot Determine** | **We don't have reliable data** | **Verify directly with authorities** |

**"Cannot Determine"** is the most important state: many official dates are ambiguous (e.g., *"reopening TBD"*). Outputting a confident yes/no would mislead hikers booking flights. Saying *"we don't know"* is safer.

### 2. Can I enter on my departure date?

Enter your departure date and trip length to get a **day-by-day verdict**: which days are open, which fall inside a closure window, and which are unknown (unknown days neither mask closures nor get masked by them).

- Day-by-day checks cover up to **60 days**; longer thru-hikes (e.g., Via Alpina, 116–150 days) explicitly note that only the first 60 days were checked and guide you to check segments separately.
- Weather uses a **7-day forecast** and clearly states when your chosen dates are outside its window.

### 3. Based on what evidence?

Every route includes a `provenance` object: source list (title, URL, type, published date, fetched date), summary, last verified date, overall confidence, and **per-field confidence**.

- Estimated metrics are clearly labeled *"Estimated"* with the discrepancy noted (e.g., official 50 km vs. mapped track 44.4 km).
- Sources older than 180 days trigger a staleness warning; stale *"Open"* statuses automatically downgrade to *"Cannot Determine."*
- A persistent disclaimer reminds users this is structured public information, not an official notice or permit.

---

## Data Scale (2026-11-28)

| Dimension | Count |
|---|---|
| Routes | 106 (Europe 30 · North America 16 · South Asia 10 · Oceania 8 · South America 7 · Yunnan 6 · Japan 6 · Western Sichuan 4 · Africa 3 · South Korea 3 · Taiwan 3 · SE Asia 3 · South China 2 · Middle East 1 · NW China 1 · North China 1 · Tibet 1 · Other 1) |
| Access status | Open 87 · Controlled 5 · Seasonal closure 5 · Temporary closure 3 · Closed 6 |
| Sources | 1,027 (official notices / official GIS / OSM / trip reports) |
| Photos | 536 (Wikimedia Commons / open data) |
| Geometry quality | Official GIS 20 · OSM relation 18 · OSM routed 16 · Waypoint schematic 52 |
| English overlay | 106 files / 11,002 translated fields |

**Honest geometry**: For the 52 routes without a complete mapped track on OSM, the UI draws only schematic waypoint lines (or no line at all) labeled *"schematic only — not for navigation"*, and does not derive distance or elevation gain from schematic lines.

---

## Features

**Catalog & Filtering**
- Filter by region, duration, max elevation, month, and access status (SQLite index auto-rebuilt from JSON).
- Unmatched search queries are recorded as candidates for future catalog expansion.

**Route Workbench (2-column desktop / single-column mobile)**
- Left: Interactive topographic map (OSM track + slope coloring, satellite/street toggle) linked to an elevation profile.
- Right: Verdict card → key stats → season & window → photos → day-by-day itinerary → weather & risks → access & permits → logistics & lodging → gear checklist → field reports → sources & freshness.
- Sticky section index with scroll-spy highlighting.

**Additional Pages**
- `/plan` Annual planner: 12 / 24-month color bands showing which trails are open each month.
- `/compare` Side-by-side comparison of up to 4 routes.
- `/print/[id]` Print-friendly guidebook layout (ready for `Cmd+P` → PDF).
- `/api/routes/[id]/gpx` GPX export (split by geometry segments; schematic lines export waypoints only).
- Language switcher preserves query strings; English pages note machine translation with a link back to the Chinese source.
- Installable PWA with locale-specific manifests.

---

## Data Discipline

1. **Official notices only for access verdicts.** If unverified, record `null` / unknown — never guess.
2. **Prohibited ≠ Unknown.** One closed day plus one unknown day yields *"Closed"* while still surfacing the unknown day.
3. **Graded geometry.** `official_gis` / `osm_relation` / `osm_routed` / `osm_waypoints`; only the first three derive distance, gain, and max elevation.
4. **Traceable numbers.** Unsourced figures stay `null`; estimates state their basis.
5. **Freshness matters.** Every source tracks `fetchedAt`, with stale warnings and automatic downgrades.
6. **Chinese source of truth.** English is an overlay translation validated by `check:i18n` for missing, stale, or orphaned entries.

---

## Tech Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router · Turbopack) · React 19 |
| Language | TypeScript (strict) |
| Styling | Tailwind v4 `@theme` design tokens |
| Maps | Leaflet + OpenTopoMap / Esri World Imagery |
| Validation | `zod` (110+ field route schema) |
| Index | `node:sqlite` (built into Node 24, zero native dependencies) |
| Tests & audits | `node:test` (152 tests) + 4 data/i18n/token audit scripts |
| Package manager | `pnpm` |

## Directory Structure

```text
src/
  app/[locale]/          Pages (zh at /, en at /en): home / plan / compare / route/[id] / print / about / contact
  app/api/               GPX export & community field-report APIs
  components/            Lists, cards, timelines, badges
  components/workspace/  Map, elevation profile, verdict/access cards, itinerary, sticky index
  i18n/                  Locale config, compile-time checked copy({zh,en}), client helpers
  lib/                   Data layer: schema, availability, display, trackmath, weather, gear, community
  middleware.ts          Rewrites default Chinese paths to /zh; 301-redirects English to /en
data/
  routes/*.json          Authoritative route JSON data
  i18n/routes/*.json     English translation overlays
  hikeer.db              Rebuildable SQLite index (git-ignored)
research/                Research notes & raw knowledge files
scripts/                 Ingest, geometry, metric derivation, audits & tests
docs/                    PRD, design notes, QA logs & screenshots
```

## Local Development

Requires **Node.js 24+** (`node:sqlite`) and `pnpm`.

```bash
pnpm install
pnpm ingest          # data/routes/*.json -> data/hikeer.db
pnpm dev             # http://localhost:3000 (zh) / http://localhost:3000/en
```

Production mode:

```bash
pnpm build
pnpm serve           # http://127.0.0.1:4321
pnpm serve:watch     # Watch src/ and rebuild atomically
```

### Checks & Tests

```bash
pnpm typecheck        # tsc --noEmit
pnpm test             # 152 tests: intelligence, community, freshness, GPX
pnpm check            # typecheck + schema + geometry + design tokens
pnpm check:i18n       # English overlay audit (missing/stale/orphan/untranslated CJK)
pnpm check:i18n:ui    # Ensure no hardcoded Chinese outside copy({zh,en})
pnpm check:i18n:pages # Headless browser check on /en pages
pnpm check:geometry   # Geometry coverage & elevation profile consistency
pnpm check:tokens     # Design token enforcement (no raw hex / arbitrary sizes)
```

---

## License & Attribution

- **Code**: [Apache License 2.0](LICENSE). Derivative distributions must retain the attribution in [NOTICE](NOTICE) (Tim Cheung, hikeer, https://hikeer.vip).
- **Route data & translations** (`data/` and `data/i18n/`): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Attribution required:
  > © 2026 Tim Cheung · hikeer (https://hikeer.vip)
- Upstream data sources retain their respective licenses: [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL), Open-Meteo / Copernicus DEM (CC-BY), OpenTopoMap (CC-BY-SA), Esri World Imagery, Wikimedia Commons, and official government notices.
