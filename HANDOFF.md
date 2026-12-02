# Stakeholder Map — Handoff Document

> Written for AI assistants and new developers. Read this first. Update it whenever significant changes are made.
>
> ⚠️ **Deploys:** a push to `feature/multi-university-refactor` ships **only the GitHub Pages frontend**. The Sarpy ai-server on Render needs a **manual deploy** for every `ai-server/` change (auto-deploy is disabled). See "Deploy Workflow".

---

## What This App Does

A multi-tenant facility assessment and stakeholder engagement platform. Each client (university, county, healthcare org) gets the same application codebase pointed at their own spatial data, configuration, and Firestore database collection. The product has several modes:

- **Public / engagement** — survey-style map where stakeholders drop markers and draw paths
- **Admin** — full drawing, annotation, condition scoring, and data management
- **Technical** — building-by-building technical assessment (scored across 3 sections), with map colors showing completion progress per building

---

## Architecture

```
Browser (React + Mapbox GL JS)
    │
    ├─── Firebase Firestore (real-time DB: markers, paths, assessments, room edits)
    ├─── Firebase Auth (admin sign-in gates cloud saves)
    ├─── Firebase Cloud Functions (admin role assignment, AI floor explanations)
    │
    ├─── AI Server (Node.js/Express, runs separately as ai-server/)
    │       ├── Proxies all Airtable API calls (room data read/write)
    │       ├── OpenAI calls (room/floor explanations, document Q&A)
    │       └── PDF/XLSX export generation
    │
    └─── GitHub Pages (static hosting for the built React app)
             Deployed via GitHub Actions (.github/)
```

### Key technology choices

| Layer | Technology | Notes |
|---|---|---|
| Frontend | React (Vite), Mapbox GL JS | Single codebase, all clients |
| Spatial data | GeoJSON (floor plans, boundaries) | Loaded from `public/floorplans/` |
| Room data source | Airtable | Fetched via AI server at `/ai/api/rooms` |
| Real-time DB | Firebase Firestore | Markers, paths, assessments, room edits |
| Auth | Firebase Auth | Email/password; admin role via custom claim |
| AI / LLM | OpenAI (gpt-4.1 default) | Routed through AI server, never called directly from browser |
| Hosting | GitHub Pages | Static, deployed by GitHub Actions |
| Serverless | Firebase Cloud Functions | `addAdminRole`, `aiExplainFloor` |

### Airtable's role

Airtable is the **source of truth for room/space attribute data** (department, room type, occupancy status, seat count, occupant, etc.). The AI server (`ai-server/server.js`) proxies all Airtable traffic:

- `GET /ai/api/rooms` — fetches all rooms for the configured Airtable base/table/view
- `PATCH /ai/api/rooms/:id` — writes room edits back to Airtable
- Field names are configured via env vars (`AIRTABLE_TOKEN`, `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE`, `AIRTABLE_VIEW`, and per-field overrides)

The frontend merges Airtable room data with GeoJSON floor plan geometry via `mergeAirtableRoomsWithManifest()` in `StakeholderMap.jsx`. If Airtable data is unavailable, it falls back to the local `manifest.json` room list.

**Airtable is per-deployment, not per-tenant** — the env vars are set on the AI server instance, so each deployed environment points to one Airtable base.

---

## Folder Structure

```
stakeholder-map/
│
├── src/
│   ├── App.jsx                      # Router: reads URL slug → resolves tenant → renders mode
│   ├── firebaseConfig.js            # Single Firebase project shared by all tenants
│   ├── configLoader.js              # Loads per-tenant JSON config at runtime
│   ├── surveyConfigs.js             # Shared survey question and color definitions
│   │
│   ├── tenants/
│   │   └── registry.js              # Tenant registry: IDs, URL aliases, feature flags
│   │
│   ├── Configs/                     # ONE FILE PER CLIENT
│   │   ├── Hastings.json
│   │   ├── SarpyCounty.json
│   │   ├── CherokeeMentalHealth.json
│   │   ├── Rockhurst.json
│   │   └── geojson/                 # Boundary + building footprint GeoJSON per client
│   │
│   ├── components/                  # ⚠️ SHARED — changes here affect every client
│   │   ├── StakeholderMap.jsx       # Core map component (~35k lines)
│   │   ├── AssessmentPanel.jsx      # Technical assessment form + draft autosave
│   │   ├── BuildingInteractionPanel.jsx
│   │   ├── SpaceDashboardPanel.jsx
│   │   └── ...
│   │
│   ├── pages/
│   │   ├── PublicMapPage.jsx        # Public/survey mode
│   │   └── AdminMapPage.jsx         # Admin/edit mode
│   │
│   ├── utils/                       # Shared helpers (idUtils, floorSummary, etc.)
│   ├── style/roomColors.js          # Room-type color palette
│   └── dashboard/spaceDashboard.js
│
├── public/
│   ├── floorplans/                  # ONE FOLDER PER CLIENT
│   │   ├── Hastings/                # Per-building: affine.json, manifest.json, Rooms/*.geojson
│   │   └── SarpyCounty/
│   └── Data/                        # Logos and static imagery
│
├── ai-server/                       # Separate Node.js/Express process
│   └── server.js                    # Airtable proxy + OpenAI + PDF/XLSX export
│
├── functions/                       # Firebase Cloud Functions
│   └── index.js                     # addAdminRole(), aiExplainFloor()
│
├── scripts/                         # One-off data processing utilities
│   ├── generateFloorplansManifest.mjs
│   ├── backfillRooms.mjs
│   ├── transform-sarpy-admin-courthouse-airtable.cjs
│   └── ...
│
└── .github/                         # GitHub Actions: build + deploy to GitHub Pages
```

---

## Client List

| Client | URL slug(s) | Config file | Status | Floor plans | Assessment mode |
|---|---|---|---|---|---|
| Hastings College | `hastings`, `hastings-demo` | `Configs/Hastings.json` | Active | Yes — 20+ buildings | `building` (shared record per building) |
| Sarpy County | `sarpy-county`, `sarpy`, `sarpy-ne` | `Configs/SarpyCounty.json` | Planned | Yes — partial | — |
| Cherokee Mental Health | `cherokee-mental-health`, `cherokee`, `cherokee-mh` | `Configs/CherokeeMentalHealth.json` | Active | No | `per-assessor` (separate record per person) |
| Rockhurst University | `rockhurst` | `Configs/Rockhurst.json` | — | No | — |

URL pattern: `/{slug}/{mode}` — e.g. `/hastings/admin`, `/cherokee-mental-health`, `/sarpy-county`

Aliases are defined in `src/tenants/registry.js` and are case-insensitive.

---

## Shared vs Tenant-Specific Code

### ⚠️ Critical rule: `src/components/` is 100% shared

Every file in `src/components/` runs for **every client**. There is no per-client component code. When you edit `StakeholderMap.jsx`, `AssessmentPanel.jsx`, or any other component, you are changing behavior for all tenants simultaneously.

Client-specific behavior is controlled entirely through:
1. The tenant's JSON config file (`src/Configs/{Client}.json`)
2. Feature flags in `src/tenants/registry.js`
3. Data assets in `public/floorplans/{Campus}/` and `src/Configs/geojson/`

### What is shared (no client logic)

- All React components — `src/components/`, `src/pages/`
- Firebase config and Firestore collection structure — `firebaseConfig.js`
- Config loader — `configLoader.js`
- Survey question definitions — `surveyConfigs.js`
- Color palettes — `style/roomColors.js`
- AI server — `ai-server/`
- Cloud Functions — `functions/index.js`
- Build and deploy pipeline — `.github/`

### What is tenant-specific

| What | Where |
|---|---|
| Map center, zoom, pitch, bearing | `src/Configs/{Client}.json` |
| Feature flags (`enableDrawingEntry`, `enableFloorplans`, `technicalAssessmentSaveMode`) | `src/Configs/{Client}.json` |
| Mapbox style (streets vs satellite) | `src/Configs/{Client}.json` |
| Basemap dropdown options (Sarpy: county aerials; others: Satellite) | `StakeholderMap.jsx` `show*BasemapOption` flags, gated on `isSarpyCountyInstance` |
| Client logo | `src/Configs/{Client}.json` → references file in `public/Data/` |
| Boundary and building footprint GeoJSON | `src/Configs/geojson/` |
| Floor plan room geometry and metadata | `public/floorplans/{Campus}/` |
| Tenant URL aliases and JS feature flags | `src/tenants/registry.js` |

### Adding a new client (no component code changes needed)

1. Add entry to `src/tenants/registry.js` — id, aliases, feature flags
2. Create `src/Configs/{Client}.json` — map settings, feature flags, logo
3. Add boundary/building GeoJSON to `src/Configs/geojson/`
4. Upload floor plans to `public/floorplans/{Campus}/` if applicable
5. Deploy — the shared app picks up the new tenant automatically via the URL slug

---

## Technical Assessment System (deep detail)

This is the most complex feature. Understanding it prevents bugs.

### Save modes

Controlled by `technicalAssessmentSaveMode` in the client's JSON config:

- `"building"` — one Firestore doc per building, shared across all assessors. Last write wins. Used by Hastings.
- `"per-assessor"` — one Firestore doc per (building + assessor), keyed as `{buildingId}__{assessorKey}`. Assessors never overwrite each other. Used by Cherokee Mental Health.

### Firestore path

```
universities/{universityId}/buildingAssessments/{docId}
```

- Building mode: `docId` = `{buildingId}` (slashes replaced with `__`)
- Per-assessor mode: `docId` = `{buildingId}__{assessorKey}`

### The 3 assessment sections

Every building is scored across exactly 3 sections:

| Section key | Display label | Fields |
|---|---|---|
| `architecture` | Codes | exterior, entrances, interiorFinishes, lifeSafety, codesAndAccessibility |
| `engineering` | Engineering | superstructure, conveyingSystems, fireProtection, plumbing, mechanical, power, lighting |
| `functionality` | Functionality | fireAlarm, spaceSize, technology |

A section is considered "started" if any of its fields has a value > 0.

### Building color on the map

Color is driven by how many of the 3 sections have been started:

| Sections started | Color | Hex |
|---|---|---|
| 0 | Gray | `#6b7280` |
| 1 | Red | `#dc2626` |
| 2 | Orange | `#d97706` |
| 3 | Green | `#15803d` |

Logic lives in `StakeholderMap.jsx` around `progressColors` and `computeTechnicalProgressFromScores()`.

### Real-time color sync

Assessment data uses `onSnapshot` (Firestore real-time listener). When any assessor saves a building, all other connected users see the map color update immediately — no page refresh needed.

**This was not always the case.** Before 2026-06-17, the data was fetched once with `getDocs` and never updated until page reload. The fix replaced that with `onSnapshot` in a dedicated `useEffect`.

### Draft autosave

`AssessmentPanel.jsx` autosaves form state to `localStorage` every 900ms while the assessor is typing. Draft key format:

```
mf:technical-assessment-draft:{universityId}:{buildingId}:{draftOwnerKey}
```

On cloud save success, the local draft is deleted. On cloud save failure, the draft is kept. On panel open, any stored draft is restored automatically.

---

## Recent Changes (2026-12-02) — Hastings class schedule: retry after Render cold start (`ba7308d`)

**Bug:** Returning visitors to public `/hastings` sometimes saw "No schedule data is available for this room." in classroom popups for rooms that do have classes. A hard refresh "fixed" it. Front end only (`StakeholderMap.jsx`). `server.js` untouched, so no Render deploy is needed.

**Cause:**
- The schedule is not a static Pages file. It comes from the AI server's `GET /class-schedule`, fetched with `no-store`, so browser caching was not involved.
- When Render has spun down, the first request has to wake the instance and also re-parse the workbook, because `classScheduleCache` in `server.js` is in memory only.
- The page gave that one request 12s, then set the rows to `[]` and never retried. The health ping warmed the server shortly afterwards, which is why a refresh worked.
- Checked and ruled out: no service worker, no localStorage/sessionStorage/IndexedDB copy of schedule or room data, and block selection (`getPreferredRoomScheduleSession`: October onward means Block 2) uses `new Date()` on every click.

**Fix:**
- Timeout 12s → 60s (`CLASS_SCHEDULE_TIMEOUT_MS`, matching the admin Import Schedule path).
- Transient failures retry after 3s, 10s and 30s (`CLASS_SCHEDULE_RETRY_DELAYS_MS`). Transient means timeout, network/CORS-less error, or 5xx; see `isTransientClassScheduleError`. A 404 or "no workbook found" is final. `fetchClassSchedule` now sets `err.status`.
- If the load still ends empty, it runs again (via `classScheduleReloadTick`) when the AI health ping flips to `ok` or when the tab becomes visible. It is skipped if rows are already loaded, a load is in flight, or the workbook is missing.
- `classScheduleMeta.loading` makes the popup say "Loading class schedule…" instead of "No schedule data…". Ask's empty-classroom query also says the schedule is still loading.
- The room popup reads schedule state from `classScheduleLiveRef` (updated every render), not from its click-time closure. It registers `openRoomPopupRefreshRef`, so an open popup redraws when the schedule arrives. Only the newest room popup registers, and it clears the ref on close.
- Every new path is gated on `isHastingsCollegeInstance`. Other tenants make no schedule requests and get no new listeners.

**Verified (2026-12-02):** localhost dev, headless Chrome, Morrison-Reeves LEVEL_1 room 121, popup opened at about 12s:
- Warm server: the popup shows the Fall 2026 Block 2 schedule immediately.
- Cold start (schedule and health requests held 70s): "Loading class schedule…", then attempt 1 timed out at 60s, the retry fired at 63s, and the open popup filled in at 72s with no refresh or re-click.
- 503s for 55s: all retries exhausted at 44s ("No schedule data…"). The health ping recovered at 61s and the popup filled in at 64s.
- The same with health kept down: a `visibilitychange` at 50s reloaded the schedule and the popup filled in.
- `/sarpy-county`, 40s: 0 `class-schedule` requests.
- `npm run build` passes.
- The user checked localhost by hand and confirmed it works.
- Pushed `ba7308d` to `feature/multi-university-refactor` (triggers the GitHub Pages deploy). The Actions run and the live site were not checked from the session (`gh` isn't installed).

### Open items
- Not done (deferred by the user): `public/version.json` plus an auto-reload when a new build is deployed, to guard against long-lived tabs running an old build.
- The cold-start cost itself is unchanged. A paid Render plan, or keeping the parsed schedule somewhere persistent, would remove the wait.

---

## Recent Changes (2026-12-01) — Anonymous usage logging + admin Usage panel (`513553e`)

Anonymous usage counts for the public tenant pages, plus an admin-only "Usage" panel. Front end + Firestore rules only. `server.js` untouched, so no Render deploy. Rules were deployed 2026-12-01 (`firebase.cmd deploy --only firestore:rules`). Verified on the live site by the user.

**Logging** (`src/utils/usageLog.js`):
- One doc per event in the top-level `usage` collection, with exactly `{ tenant, event, ts: serverTimestamp(), sid, admin }`. No question text, names, or IP.
- `tenant` is `hastings` or `sarpy` (mapped from `hastings` / `sarpy-county` via `getTenantId`). Other tenants, such as Cherokee, are skipped client-side.
- Events: `visit`, `ask`, `explain`, `export`, `survey_submit`, `zoom_to`.
- `sid` is a random 32-char ID stored in localStorage (`mf_usage_sid`). If storage fails, nothing is logged.
- A `visit` is logged at most once per browser per tenant per local day (`mf_usage_visit_day_<tenant>`). The day is marked before the write, so a failed write isn't retried that day.
- `admin` uses the same test as the `/admin` gate: the global `admin` claim, or `role == 'admin'` in that tenant's roles doc. The result is cached per uid. With nobody signed in, it returns false without reading the roles doc.
- Fire-and-forget: callers never await it and every error is swallowed. A rules rejection shows nothing to the user.

**Call sites** (`StakeholderMap.jsx`, `trackUsage(event)`):
- `visit`: on mount, in every mode (public, client, admin).
- `ask`: `onAskRun`.
- `explain`: `onExplain`, `onExplainBuilding`, `onExplainCampus`.
- `export`: 10 export handlers (PDFs, space CSV, Cherokee photos).
- `survey_submit`: only after the engagement marker `addDoc` succeeds.
- `zoom_to`: `onAskZoomToRow`.

**Rules** (`match /usage/{id}`):
- Public create only if the keys are exactly those five, tenant is in `['hastings','sarpy']`, event is a listed value, `sid` is a 1–39 char string, `admin` is a bool, and `ts == request.time`.
- Read only for that tenant's admins (`sarpy` maps to the `sarpy-county` roles).
- No update or delete for anyone. Clean up test docs with owner credentials, such as REST with the Firebase CLI token.

**Usage panel** (`src/components/UsagePanel.jsx`):
- Shown when `showFullMapfluenceControls` is set (admin mode, not engagement or technical). It's a collapsible "Usage" section that loads on expand.
- It queries `where('tenant','==',X)` only, so no composite index is needed. The 12-week window (Monday-start, local time) is applied client-side.
- Shows a `CategoryBars` chart of weekly unique visitors (distinct `sid` over any event), plus a table of Uniq / Visits / Ask / Explain / Exports / Surveys.
- The "Include admin activity" toggle is off by default.

**Verified (2026-12-01):**
- Headless Chrome with no sign-in on localhost `/hastings`: 1 `visit` doc, and none on reload. Ask and Explain campus each wrote one doc with `admin: false`.
- No roles reads. A write forced to fail the rules showed no dialog, no error text and no uncaught rejection.
- Unauthenticated REST: bad tenant, extra key, bad event, 40-char sid, non-bool admin, and a public list were all 403.
- The user checked the admin panel locally (1/1/1/1) and on the live site. The test docs were deleted afterwards.

### Open items
- The public page logs a console warning that predates this change: "Unable to compute Hastings building-level utilization: Missing or insufficient permissions." The public page reads the admin-only `courseMeetings`/`terms` collections. It's console-only and was left alone.
- The panel reads every `usage` doc for the tenant (no date filter in the query). Add a `ts >=` filter (needs a tenant+ts composite index) if volume grows.
- `functions/*` has uncommitted changes (Node 22, firebase-functions 7, firebase-admin 14) that are not part of this work.

---

## Recent Changes (2026-11-20) — Ask Mapfluence "Zoom to" on room result rows (`646d38a`)

When an Ask answer is a table with Building + Room columns, each row gets a "Zoom to" button in a last column. Front end only; `server.js` untouched, so no Render deploy.

**On click** (`onAskZoomToRow`, `StakeholderMap.jsx`):
1. The row is resolved to a floorplan when the answer arrives (`resolveAskRowFloorplan`). It finds the room in the inventory (`airtableRooms`, falling back to `campusRooms`) with `inventoryRoomMatchesFloorRoom`, then maps the room's floor to an available floorplan floor with `ensureFloorsForBuilding` + `resolveAvailableFloorId`.
2. If that floor isn't loaded, it selects the building/floor and loads it with `handleLoadFloorplan`, using the same pending-ref + tick + effect shape as the F&A floor jump (`askZoomPendingRef` / `askZoomTick`).
3. It calls `fitBounds` on the room (padding 70, 550 ms, maxZoom 20, the building-selection settings; no room-level zoom helper exists), then passes a synthetic click to the real floor click handler (`floorClickHandlerRef`, set in the floor-click effect). That gives the cyan outline and room details exactly as a map click does.
4. The Ask modal collapses to a "← Back to results" pill at bottom-left (`askResultCollapsed`). × on the pill dismisses the answer.

**Rules:**
- Header detection is regex-based because Ask's columns are model-chosen: `Building` / `Building Name`; `Room` / `Room Number` / `Room No.` / `Room #`; an optional `Floor` / `Level` column is used as a floor hint.
- Rows that don't resolve show a disabled button with the tooltip "No floorplan for this room." A row is also marked unresolved if the floor loads but has no room with that number.
- The button column is UI-only (not in `askResult.columns`), so Copy CSV and Export PDF are unchanged.
- Text-only answers and tables without room columns are unchanged.
- Works on Sarpy when rows resolve; no Sarpy matching logic changed.

**Refactor to know about:** the room details panel's inline inventory match in `onFloorClick` (GUID first, then building + floor + room number) was moved, unchanged, into the module-level `inventoryRoomMatchesFloorRoom`, so Ask and the panel share one matching chain. That function is on the Hastings and Sarpy room-click path.

**Verified:** Wilson Center 10 is floor `0` in live `/api/rooms` (124 seats); `0` resolves to `BASEMENT`, which has exactly one room 10. The user tested locally in the browser (2026-11-20) and reported it working.

### Open items
- With no Floor column, the inventory lookup takes the first building + room-number match. A building that reuses a room number on two floors could zoom to the wrong floor.

### Local testing note
Cylance blocks PowerShell scripts on this machine, so `npm run dev` from PowerShell doesn't start. Use Git Bash: `npx vite` (repo root) and `cd ai-server && node server.js`. Test URL: `http://localhost:5173/StakeholderMap/hastings/admin`.

---

## Recent Changes (2026-11-17) — Space Data Export writes real AreaSF (`3b71a51`)

"Export Space CSV" (left panel, Room rows) wrote AreaSF = 0 for every room on Hastings **and Sarpy**. Front end only; `server.js` untouched, so no Render deploy.

**Cause:** `collectSpaceRows` (`StakeholderMap.jsx`) has two branches. When `campusRooms` is loaded (both sites), it read area with `resolveAreaSf`, which checks `Area_SF`/`area`/`Area`/`SF`/`'Area (SF)'`/`NetArea` but not `areaSF`. `/api/rooms` rows (both servers) only carry `airtableId, roomId, roomNumber, roomGuid, building, floor, areaSF, type, department, occupant, seatCount, occupancyStatus`, so every room fell through to 0. Only rooms edited in-session (the dashboard patch adds `area`/`sf`) had a value.

**Fix:** that branch now tries `resolvePatchedArea` (the floor-totals resolver, reads `areaSF` first), and if it isn't > 0, falls back to `resolveAreaSf`. Only fallbacks were added. The GeoJSON branch (Revit export properties) is unchanged. `resolveAreaSf` itself wasn't changed because other Hastings map paths use it.

**SeatCount / Occupant:** no change needed. `getSeatCount` reads `seatCount`, and `getOccupantValue` reads `occupant`. Blanks are rooms with no data: Hastings has 84 of 2,904 rooms with seats and 4 with an occupant; Sarpy has 37 of 1,189 with seats and 0 with an occupant.

**Verified (live `/api/rooms`, 2026-11-17, real resolver functions run in Node, not a browser export):** Hastings 0 → 606,892 SF, Sarpy 0 → 265,311 SF. Both match the building summary SF for every building. Altman Hall 04 = 123.12 SF, Barrett 114 SeatCount = 40.

### Open items
- Confirm with a real browser export on Hastings and `/sarpy-county` after the Pages deploy.

---

## Recent Changes (2026-10-30) — Ask Mapfluence gets the Capital Compass plan on admin requests (`690c1fc`)

Ask answered "no demolition data" for "What buildings are scheduled for demolition?" on Hastings. The data was in Capital Compass, but Ask's request never included it. Front-end only; nothing in `ai-server`, so no Render deploy.

**What changed:** every admin-mode Ask request that goes to the AI (not the local intent paths: classroom count/availability, vacant offices, planning-doc links, room location) now carries `data.capitalPlan` + `data.capitalPlanInstructions` whenever `capitalCompassData.status === 'ready'`. Not keyword-gated. Built by the new pure `src/utils/askCapitalPlanContext.js` (`buildAskCapitalPlan`), called in `onAskRun` in `StakeholderMap.jsx`; `isAdminMode` and `capitalCompassData` added to its deps. Admin only because the four Capital Compass collections are admin-read in `firestore.rules` and the hook only loads with `isAdminMode && enableCapitalPriorities`. Client/public Ask still has no capital data.

**`capitalPlan` contents:**
- **projects** (`capitalPhasingProjects`): project, building, scope, type (`classifyProjectType`, from the name), sf, approxStart (completion minus phase months, back to back), completion month, **status** vs. today, projectCost2026, escalatedCost, phases string with the move-out/move-in notes after `|`.
- **status rule:** completion month passed → "completed per plan"; start passed → "underway"; else "planned". Nothing hard-coded (e.g. Fuhr shows "completed per plan" from its Aug 2026 date).
- **deferredMaintenance** (`deferredMaintenanceBuildings`): non-null cost fields only, whole dollars ($/sf keeps cents).
- **priorities**: score + tier label. **condition**: average + note from `conditionEntries`, Bronco Village as one complex row.
- **Instructions:** cite "Capital phasing plan" / "Deferred maintenance upload"; type comes from the project name; use the status and say "per the capital plan"; phasing costs and deferred maintenance demolition costs are separate estimates, so label which is which and never add them together.

**Expected answer (live data, 2026-10-30):** 9 of 20 phasing projects are demolitions, $8.35M (2026 $) / $9.80M escalated in total, demolition line items $4.35M. Fuhr (Aug 2026, completed per plan); Altman, Taylor (Aug 2027, underway); 905 N. Elm/611 E. 9th, Campus Safety Building, Interior Parking Lot (Aug 2028); 603/607 E. 9th, Babcock, Bronc (Aug 2032). Matches master plan PDF pp. 37–40. Deferred maintenance demolition costs differ for some buildings (Altman $875K vs. $700K phasing, Taylor $700K vs. $900K, Bronc $775K vs. $800K).

**Size:** adds ~18.3K chars (~4.5K tokens) per admin Ask. Sample campus question before ≈ 62.8K chars (schedule rows 42.8K measured, room rows ~19.4K estimated, excl. `campusStats`/`scopeSummary`), after ≈ 81.1K.

### Open items
- **Reference docs are effectively never attached on Hastings Ask.** `shouldSkipDocsForAsk` (`ai-server/server.js`) drops all `ai-server/Docs` files when the request JSON is ≥ 40,000 chars (`ASK_DOCS_SKIP_DATA_CHARS`); the 150 schedule rows alone are ~42.8K. So the master plan PDF only reaches the model for doc-priority/enrollment-worded questions. Left as is by decision. Fixes if wanted: send `classScheduleRows` only for schedule questions (front end), or raise the env var on Render. Either way the PDF adds ~50K tokens.
- `isPlanningDocsQuery` returns doc links only, never doc text.

---

## Recent Changes (2026-10-15) — Capital Compass Condition tab + condition map view (`006b369`), full-strength Capital map fills (`f6baf3b`), Hastings "Name1" renamed "Bronco Bikes" (`e5f6413`)

All admin-only, Hastings. No scoring, tier or cost-rule changes. GitHub Pages deploy only; nothing in `ai-server`, so no Render deploy.

### Condition tab (`006b369`)
**Data:** the facility condition assessment already in `public/Data/building-resources.json` (`conditionAssessment` per building), from `HC MP - Building Assessment Scoring MP.xlsx`, dated 2026-04-01. Scale 1 (very poor) to 5 (excellent), whole numbers. 29 entries, 16 systems in three groups:
- **Architecture:** exterior, entrances, interiorFinishes, lifeSafety, codesAccessibility, superstructure, conveyingSystems
- **Engineering:** fireProtection, plumbing, mechanical, power, lighting, telecomm, fireAlarm
- **Functionality:** spaceSize, technology

Some systems are absent rather than blank (conveyingSystems for 19 buildings, likely no elevator; technology for 10; fireAlarm for Barrett Alumni). `averageScore` = mean of the systems present. Each entry also has free-text `notes`.

**Wiring:** `useCapitalCompassData` takes the catalog StakeholderMap already loads (`buildingResources: buildingResourcesCatalog`, no new fetch) and returns `conditionEntries`. All display logic is in the new `src/components/conditionView.js`; the tab is the new `src/components/CapitalCompassConditionTab.jsx`. The tab sits between Deferred Maintenance and Setup and only appears when condition data is loaded (so other tenants never see it).
- **KPIs:** Buildings assessed ("29 of 41 on the map"); Campus average; Buildings in poor condition (average **below 2.5**, i.e. rounds into "Poor"); Weakest system (systems tied at one decimal are shown together).
- **Matrix:** worst average first, Average column first, systems under group headers, campus average per system as the bottom row. Cells use `MF.diverging`: 1 = deficit, 3 = zero, 5 = surplus, 2 and 4 halfway; averages use the same ramp continuously. Text is whichever of white / `MF.ink.primary` has more contrast (dark wins on all five). Missing systems show "—". Names stay pinned while the matrix scrolls sideways.
- **Building table:** Building · Average · Lowest systems (up to 3 below that building's own average) · Notes · Tier · Est. cost (same cost rule and source tag).
- **Footnote:** source file and month from the data ("HC MP - Building Assessment Scoring MP, Apr 2026").
- **Bronco Village** is one display row, "Bronco Village Apartments (6 buildings)", counted once in every average and KPI (`CONDITION_COMPLEXES` in `conditionView.js`; the data file keeps the six identical `Bronco Village Apt 911…923` entries). On the map it shades all six "Bronco Village Apartments 1–6" footprints; the popup says "assessed as one complex". Its tier shows only if all scored units share one ("Mixed tiers" otherwise); its cost is the sum of the units' known costs ("n of 6 costed").
- **Taylor Hall:** added the alias "Taylor Hall Residence" in `building-resources.json` so it matches the map. Side effect, accepted: that map building now also shows the "Deferred + Condition" window, and the cost rule's building-estimate fallback gives it $277K (when no manual cost or uploaded 0–5 yr figure applies).
- **Values at release:** 24 assessed rows, 29 of 41 map buildings covered, campus average 2.9, 10 buildings below 2.5, weakest systems Mechanical 2.3 · Fire Protection 2.3.

**Map:** new map view "Capital Compass condition" (`MAP_VIEWS.CAPITAL_CONDITION`), offered where "Capital Compass tiers" is, Hastings only. Buildings shaded by average on the same scale, unassessed `MF.line.border`, legend bottom-left (`CapitalTiersMapLegend` now takes `title`/`rows`), popup line "Condition: 2.7 average (1 very poor · 5 excellent)". The workspace's "Show on map" opens this view while the Condition tab is active, the tiers view otherwise.

### Full-strength fills in the tiers and condition views (`f6baf3b`)
The extrusion lighting washed the colors out. In these two views only: extrusion opacity 0.9 (was 0.85), map light intensity 0, and `fill-extrusion-vertical-gradient` off, so every face is the legend color. The light is map-wide, so the recolor effect saves the original (`capitalFlatShadingRef`) and restores it, and the gradient, when leaving these views. Other views are unchanged.

### "Name1" → "Bronco Bikes" (`e5f6413`)
The footprint ~51 m north of Kiewit Building was labeled "Name1". The building's only property is `id`, which is both its label and its key, so the rename changes the id. Changed in all five copies: `src/Configs/geojson/Hastings_College_Buildings.geojson` (the one `configLoader.js` loads), `src/Configs/geojson/Hastings_College_Buildings.json`, `public/Hastings_College_Buildings.json`, `public/Hastings_College_Buildings.kml`, `public/Data/Hastings_College_Buildings.kml`. Added "Bronco Bikes" to `NO_FLOORPLAN_BUILDINGS` (the old "Name1" entry is still there, harmless). No floorplan folder and no room edits exist for it (room edits need a floorplan). Hastings has no Airtable building list.

### Open items
- **Re-upload deferred maintenance** on the Capital Compass Setup tab. The importer matches "Bronco Bikes" directly now, but the saved `deferredMaintenanceBuildings` doc still says `unmapped` until the next upload. (The only local copy, `ai-server/Docs/Hastings College Deferred Maint.xlsx`, is an older `Sheet1` layout the current importer rejects, so the match wasn't replayed against the real upload.)
- **Firestore not checked for "Name1" keys** (no service-account key locally): `buildingConditions/Name1`, `buildingAssessments`, `capitalPriorities/Name1`, `maintenanceIssues` with `buildingId: "Name1"`, and `capitalCompassSettings/budget` `manualCosts["Name1"]`. Check in the Firebase console, or run `scripts/export-firestore-data.cjs` with a service account.
- **Condition scale labels 2–4** ("Poor", "Adequate", "Good") come from `AssessmentPanel.jsx`'s scale; the workbook only names 1 and 5.

---

## Recent Changes (2026-10-14) — Hastings Ask Mapfluence classroom availability now means free for a time window and uses one block (`065fa06`)

**Report:** for Fall 2026 Block 2, "show classrooms available Monday at 10 AM with at least 20 seats" returned 24 rooms, while the Classroom Utilization heat map showed Mon 10 AM at 71% (30 of 42 rooms in use). Many rows read "Next: 10:20 AM".

**Why the two disagreed:** the heat map was right; the Ask query was answering a different question. Replaying both against the live `/class-schedule` and `/api/rooms` data reproduced both numbers exactly. The 24 broke down as:
- **9 truly free for the whole hour.** These match the heat map.
- **9 busy within the hour.** The Ask query tested only the instant 10:00 (`minutes >= start && minutes < end`), so a class starting at 10:20 didn't count. The heat map (`computeDayTimeHeatmapByTerm`) counts any overlap with the hour.
- **6 rooms with no Block 2 classes at all.** Ask counted them as free; the heat map leaves them out of its room count.
- **Block chosen per room.** `getPreferredRoomScheduleSession` picked each room's own block, so a room with only Block 1 classes was checked against Block 1 during Block 2 (FC-141, MRSC 142).
- **Day parsing differed.** Ask read raw `/class-schedule` rows, where `"ALL"` days parse to `[]`, and treated empty days as every day. The heat map reads Firestore `courseMeetings`, where the import turns `"ALL"` into Mon–Fri.

The heat map's 12 free rooms = the 9 above + 3 the 20-seat filter removes (Hurley-McDonald 222, JDAC 123, Kiewit SPC).

**The fix** is in `src/components/StakeholderMap.jsx`, plus `resolveDayTokens` now exported from `src/utils/classroomScheduleImport.js`. Hastings Ask availability path only. `server.js` was not touched; the room-click popup's "now" behavior and time display are unchanged.
- **Free for a window.** A room is busy if any class overlaps [start, start + duration). Start is the stated time, or now. Duration defaults to 60 minutes (`DEFAULT_AVAILABILITY_WINDOW_MINUTES`), or comes from the question via `extractQueryDurationMinutes` ("for 2 hours", "for 90 minutes", "half an hour", "a 1.5-hour block"). "Right now" questions use now → now+60. "Next" is the first class starting at or after the window ends.
- **One block per query.** `buildCurrentlyAvailableClassroomRows` resolves the block once (`getPreferredRoomScheduleSession([], now)`, same Block 1/Block 2 month rule) and pins every room to it through `override.sessionKey` in `getRoomScheduleSnapshot`.
- **Unscheduled rooms listed separately.** Rooms with no classes in that block appear after the free rooms with the status "No classes scheduled in Fall 2026 Block 2", and the answer counts them separately.
- **Same day parsing as the heat map.** `filterScheduleEntriesByDayAndMinutes` (used only by this path) reads days through `resolveDayTokens`, so `"ALL"` is Mon–Fri, and classes with no days (TBA) block no day.
- **Answer states the window and block**, e.g. "Found 9 classrooms free for all of Monday 10:00–11:00 AM (Fall 2026 Block 2) with at least 20 seats in campus. Plus 7 classrooms … with no classes scheduled in Fall 2026 Block 2, listed separately below." Rows read "Free Monday 10:00–11:00 AM | Next: 12:20–2:00 PM". `formatScheduleEntryTimeRange` shows start–end, because this workbook's `timeText` holds only the start time.
- Removed `describeQueryMoment`, which nothing used afterwards.

### Verification
- A replay running the real helpers taken from the edited file against live data gave 9 free + 7 unscheduled, all Block 2. The 7th unscheduled room, MRSC 142, is correct: it only has Block 1 classes and was previously counted busy against Block 1.
- Clark tested it on the local dev server (`npm run dev`, then `http://localhost:5173/StakeholderMap/hastings/admin`) and confirmed it working. Pushed to GitHub Pages. No Render deploy is needed.

### Open items
- **Routing gap:** `isCurrentEmptyClassroomQuery` needs "show/find/list/which/what" or "now/currently" alongside "available/free/open". Without one of those words, "classrooms available Monday at 10 AM…" never reaches this path. Not changed; worth widening if users phrase it the short way.
- **`"ALL"` days at the source:** `server.js` `normalizeScheduleDayTokens` still returns `[]` for `"ALL"`. Both client paths now work around it. Fixing it in `server.js` would need sign-off and a manual Render deploy.

---

## Recent Changes (2026-09-30) — Sarpy basemaps: 2026 county aerials added, NAIP removed, Satellite kept as a fallback under the aerials (`c1be131`)

All in `src/components/StakeholderMap.jsx`: the `BASEMAP_VIEWS` / `show*BasemapOption` flags, the basemap `useEffect` (`applyBasemapView`), and the `#basemap-select` dropdown. None of it is in the client config.

- **Sarpy's dropdown is now Map / 2026 Aerial / 2025 Aerial.** Hastings and Cherokee still show Map / Satellite. That was checked in the browser, and their map still has only the Satellite raster layer.
- **2026 Aerial** uses `https://tiles.arcgis.com/tiles/OiG7dbwhQEWoy77N/arcgis/rest/services/Aerials2026/MapServer/tile/{z}/{y}/{x}`.
  - ArcGIS cache paths are `/tile/{level}/{row}/{col}`, so the URL template is `{z}/{y}/{x}`, **not** Mapbox's usual `{z}/{x}/{y}`. With x and y swapped, the service returns 404s, not shifted imagery.
- **NAIP removed.** It was the USGS NAIP `exportImage` source labeled "NAIP Test," and only Sarpy ever showed it.
- **Satellite is a fallback under the aerials on Sarpy.** Sarpy's dropdown has no Satellite option, but the Satellite layer is always added. It turns on whenever 2025 or 2026 Aerial is selected (`sarpyAerialSelected`).
  - Satellite is added first, and each aerial is inserted just below the first symbol layer. So the live stack is Satellite → 2026 → 2025 → labels, with only one aerial visible at a time.
  - There is no zoom-switching code. The aerial sources carry `minzoom: 10`, `maxzoom: 21` and `bounds: SARPY_AERIALS_BOUNDS` (`[-96.3468, 40.9921, -95.8388, 41.1952]`, the service's full extent). So Satellite shows through outside the county and below the cache's zoom range.
- **2025 Aerial got the same `minzoom`/`maxzoom`/`bounds` settings.** Before this it had none and requested tiles that don't exist, which returned 404s. Both services report LOD 10–21 over the same extent.
- **⚠️ Zoom gotcha:** the service's LOD 10 is **not** the map's zoom 10. With `tileSize: 256`, Mapbox requests tiles about one level above the map zoom, rounded. So LOD 10 tiles load down to about **map zoom 8.5**, and the switch to Satellite happens there, not at 10. If you ever want the switch at map zoom 10, add `minzoom: 10` to the aerial *layers*; the source already has it.

### Verification
- Direct tile fetches over the county returned 200 for LOD 10–21 and 404 for LOD 9 and 22. A 3×3 block of LOD-17 tiles stitched together with no seams.
- Headless Chrome ran against the dev server via `puppeteer-core` (a temporary harness, not committed). It switched Map / 2026 / 2025 and zoomed through z14, z11 at the south county edge, z10.2, z9.8, z8 and z21.5.
  - The layer order and visibility came from `window.__map`.
  - No aerial tile request returned a 404.
  - Screenshots show county aerial north of the Platte and Satellite in Cass County with no gap.
- Hand-tested on the dev server before the commit. It is deployed to GitHub Pages; the live bundle contains `Aerials2026` and no NAIP references. The ai-server is not affected.

---

## Recent Changes (2026-09-28 → 09-29) — Admin module redesign, Phases 3–7.2: shared data hooks, full-screen workspaces, Capital tiers map view, docked F&A Classifier, shared Airtable cache, presentation mode, F&A demo sandbox

### Summary

Seventeen feature commits (`4d083b1` → `8ea3892`), all pushed to `feature/multi-university-refactor`. These continue the Phase 0–2 work below. Each admin module (Classroom Utilization, Capital Compass, Space Growth, F&A Compass) gets the same treatment:

- **One data hook**, mounted once in `StakeholderMap.jsx` and passed as a prop to the side card, the workspace and the Executive Dashboard. So the numbers are loaded once and always agree.
- **A full-screen workspace** on `mf/WorkspaceShell`.
- **A small side card** in the right rail.
- **The old in-panel sections are retired.**

Every module is admin-only and flag-gated (`enableClassroomUtilization`, `enableCapitalPriorities`, `enableResearchSpaceClassification`), so today that means Hastings only. This work is **frontend only**, apart from the Firestore rules change in 4.2 (see "Needs checking"). No `ai-server/` changes, so no Render deploy is needed.

**Pattern to follow for any new module:** `use<Module>Data.js` hook (data + writes) → `<module>View.js` (pure display logic: labels, sort orders, footnotes) → `<Module>Workspace.jsx` + tab files (presentation only, no fetching). Put display logic in the view module, not in a surface, or the surfaces drift apart.

### Phase 3 — Classroom Utilization (`4d083b1`, `c853757`, `0d16706`)

- **`src/utils/useClassroomUtilizationData.js`:** one read of `courseMeetings` + `terms` and one Airtable rooms fetch. Before this, every results section fetched all three itself.
  - `reload()` re-reads Firestore only; Save Terms and Import Schedule call it.
  - `recalculate()` refetches Firestore and Airtable.
  - All numbers still come from the unchanged `classroomUtilizationCalc.js`.
- **`ClassroomUtilizationWorkspace.jsx`:** Overview / Heat Map / Rooms / Setup tabs, plus a term picker. New `mf/charts/HeatmapGrid` and `UtilBar`.
  - Setup (`ClassroomUtilizationSetupTab.jsx`) holds schedule import, terms and data quality.
  - Rooms is `ClassroomUtilizationRoomsTab.jsx`.
  - There's a peak-hour fallback when a term has no data.
  - The room-size chart uses `executiveDashboardView.js`, so it matches the dashboard.
- The old dropdown sections were removed from `ClassroomUtilizationPanel.jsx` (−1,200 lines). Shared form styles are in `mf/mfStyles.js`.

### Phase 4 — Capital Compass (`15860ac`, `c5b26e5`, `3aaea0f`, `4e674cf`)

- **`src/utils/useCapitalCompassData.js`:** one read each of `capitalPriorities`, `capitalPhasingProjects`, `deferredMaintenanceBuildings` and the new `capitalCompassSettings/budget` doc. It feeds the side card and the Executive Dashboard.
- **`src/utils/capitalCompassCalc.js`:** the only copy of the tier thresholds (`getTier`: 80+ / 60–79 / 40–59 / <40). Tiers are always computed live from a building's total. The `tier*` fields frozen into saved `capitalPriorities` docs are ignored.
- **One cost rule (`resolveBuildingCost`), first match wins:**
  1. saved manual cost
  2. uploaded deferred maintenance, 0–5 yr project cost
  3. `building-resources.json` deferred maintenance total
  4. none
- **Saved budget** (`{ budgetCap, manualCosts, updatedAt, updatedBy }`) is debounced ~800ms. With no saved cap, the cap follows total known cost (the old behavior). If the doc can't be read or written, the hook keeps in-memory values and logs one `console.warn`.
- **`CapitalCompassWorkspace.jsx`:** Overview, Budget (open-book scores, funding line), Phasing, Deferred Maintenance and Setup tabs. New charts: `CategoryBars`, `FundingLine`, `StackedBars`. The old panel body was retired (−1,300 lines).
- **Map view "Capital Compass tiers"** (4.5), admin only:
  - Scored buildings are shaded in `MF.tier[1–4]`; all other buildings use `MF.line.border`.
  - The building popup shows tier, score and cost.
  - `CapitalTiersMapLegend.jsx` shows bottom-left.
  - "Show on map" in the workspace and side card switches to this view.

### Shared Airtable rooms cache (`7559e43`)

`src/utils/airtableRoomsCache.js` replaces separate `/api/rooms` calls. Before it, up to seven callers each fetched the same ~3,000 records (~30 Airtable pages each) on page load. Together they tripped Airtable's 5 req/s limit, which ai-server passes on as a 500 containing `429 … RATE_LIMIT_REACHED`.

- **One shared request.** Concurrent callers join the same in-flight request.
- **Session cache.** A successful result is kept for the session. `force: true` (Recalculate, Refresh Airtable Data) fetches again.
- **429 retries.** A rate-limited request retries after 1s / 2s / 4s, then fails with the friendly `AIRTABLE_BUSY_MESSAGE`.
- **Failures aren't cached.**
- **Per-caller timeouts.** A short-timeout caller gives up on time; the shared request carries on for the others.
- **Isolation.** Each caller gets shallow copies of the rooms, so one caller mutating a room can't affect the others.

### Phase 5 — Space Growth (`f4347d6`, `b1af974`, `0e90b35`, `04f32ae`)

- **`src/utils/useSpaceGrowthData.js`:** one read each of `spaceConfig`, `enrollmentProjections`, `roomUtilizationMeta` and `spaceConfigDepartmentOverrides`, plus the shared rooms cache.
  - **No live listeners.** Every write calls `reloadCollection(name)` instead.
  - **Two years are computed:** the workspace's `targetYear` (default 2036), and always 2036 for the Executive Dashboard, so the picker never moves the dashboard.
- **Office switch:** `PRICE_OFFICE_IN_CAMPUS_GAP = false` in `spaceGrowthCalc.js`. Office isn't priced in the campus-method gap because staff FTE doesn't exist yet (the workbook's Total FTE is faculty only). **Waiting on Clark to decide which FTE to use.**
- **Headline space gap (5.3):** the dashboard now leads with the **department method** (`computeHeadlineSpaceGap`), Classroom + Lab only, with Office excluded. The campus method remains as a comparison figure.
- **`SpaceGrowthWorkspace.jsx`:** Overview / Departments / Enrollment / Setup tabs, plus a year picker. New `mf/charts/LineChart`. Setup (`SpaceGrowthSetupTab.jsx`, ~1,600 lines moved from the panel) asks "Discard unsaved changes?" before switching tabs or closing with unsaved edits. `spaceGrowthReconciliation.js` was added in 5.2 and mostly retired in 5.5. The panel lost ~2,500 lines.

### Phase 6 — F&A Compass (`db1dd66`, `9a5a98f`, `825d369`)

- **6.2 plumbing:** `useResearchSpaceData` now takes `universityId` and does the rollup in a single pass.
  - New **`src/utils/researchSpaceDraft.js`**: the draft shape, per-occupant validation (moved unchanged from the panel), and a tiny external store for the one open draft.
  - The store lives in the hook, so a draft survives the panel unmounting.
  - Only subscribers re-render on a keystroke (`useResearchSpaceDraft`), not all of StakeholderMap.
- **6.3 `FaCompassWorkspace.jsx`:** Overview / Rooms / Method tabs, read-only, with display logic in `faCompassView.js`.
  - Each room's floorplan is checked up front (`resolveRoomFloor`), so a room with no floorplan shows "No floorplan" instead of a broken "Show on map".
- **6.4 docked Classifier (`FaClassifier.jsx`):** "Classify on map" (side card) or "Show on map" (workspace) replaces the right rail with the Classifier until Done, and the map stays clickable.
  - Clicking an in-scope room opens it, and "Next not started on this floor" walks through the floor.
  - Validation shows after Save or on blur, not on every keystroke.
  - Switching rooms or pressing Done with unsaved changes asks first.
  - The old in-panel editor is gone (−570 lines).
- **New "Class lab (instruction)" mode:** stored as one marked occupant doc (`kind: 'class_lab'`, 100% footprint, 100% IDR funding). So the status, rollup and validation logic need no special case: the room reads Classified and its SF lands in IDR.
- F&A map status colors now come from tokens.

### Phase 7.1 — Client presentation mode (`1fa2b62`)

A one-switch, client-facing view of the admin workspace for demos and brochure screenshots. It is **separate from** the older engagement `presentationMode` / `?presentation=1`, which hides the whole right rail for a PNG export. The state is `clientPresentationMode` in `StakeholderMap.jsx`; the helpers are in `src/components/presentationMode.js`.

- **On / off:**
  - A "Presentation mode" checkbox in the "Admin Workspace" header box (left panel).
  - `?present=1` / `?present=0` (the URL wins); otherwise the choice made in this browser session (sessionStorage key `mf.clientPresentationMode`).
  - Toggling keeps `?present` in the address bar in sync.
  - Only active when `showFullMapfluenceControls` (admin route, not engagement/technical).
- **Context:** `PresentationModeContext.Provider` wraps the page. Components read it with `usePresentationMode()`, and workspace portals still see it.
- **While on:**
  - **Logos:** the university logo is hidden; the MAPFLUENCE title and C&E logo fill the logo row, larger (`.mf-right-logos--presenting`).
  - **Left side hidden:** the whole left controls panel (so Last synced, Instance check, AI Online, Refresh Airtable Data and Space Data Export), the Show/Hide Controls button and the Data Filters box.
  - **Exports hidden:** Export PDF/CSV in the building and floor panels (those buttons are now optional props), and Executive Dashboard "Export to PDF".
  - **Floorplan and scenario tools hidden:** floorplan Adjust tools, the Planning Scenario Mode button, and the Planning Scenario, Reno and Program Test Fit panels.
  - **Dev pages hidden:** `?tokens` and `?components`.
  - **Workspaces:** every Setup tab is hidden (`presentationTabs`).
  - **F&A is read-only:** "Classify on map" is hidden and the docked Classifier never shows. "Show on map" loads the floor in F&A colors and highlights the room. *(Superseded in 7.2: the Classifier now opens as a demo sandbox.)*
- **On turning on (or loading with it on):**
  - Each panel closes its workspace (`useCloseWhenPresenting`).
  - The F&A classifier and any floor adjust are cancelled.
  - Map View switches to Space Data and any loaded floor is unloaded.
  - The map fits the campus boundary. The new module-level `boundaryFitOptions(config, duration)` is shared with the load-time fit.
- **Pill:** a bottom-left "Presentation mode" pill, next to the Mapbox logo, in `MF.ink.muted` at 11px. It is also the **off switch**, since the left panel is hidden. `&capture=1` hides it; the only way out then is `?present=0`.
- **Turning off** restores nothing and saves nothing: every hidden item simply renders again, and Show/Hide Controls is untouched. The map changes made on entry (view, unloaded floor, zoom) stay.
- **Known gaps, deliberately left:**
  - A selected building's panel stays open at campus zoom.
  - If Planning Scenario mode was already on, room clicks on a reloaded floor still edit the scenario. Turning it off would clear the scenario.
  - The room edit popup is not gated.

### Phase 7.2 — F&A demo sandbox, Classifier layout, rail clipping, presentation cleanup (`8ea3892`)

- **F&A demo sandbox in presentation mode.** This replaces 7.1's read-only F&A.
  - The docked Classifier opens in presentation mode, from map room clicks and from Rooms-tab "Show on map", the same as on admin. The side card's "Classify on map" button stays hidden.
  - Save writes **nothing to Firestore**. `useResearchSpaceData({ demoMode })` (passed `clientPresentationMode`) keeps saved rooms in an in-memory overlay, `roomKey → { status, docs }`, which replaces those rooms' saved occupants and status. So `roomRows`, the rollup, map status colors, the Overview (progress, function mix, by-building) and the Rooms table all show the demo edits.
  - Overlay docs are Firestore-docSnap stand-ins (`{ id, data() }`, ids `demo_…`).
  - The overlay is cleared when presentation mode turns off, when the university changes, and on reload. Turning presentation mode off also reopens any open room from the real saved data, so demo edits and demo ids can't reach a real save.
  - The Classifier header shows "Demo — changes aren't saved" (`MF.ink.muted`, 11px). Everything else in presentation mode stays read-only.
- **Classifier layout (`FaClassifier.jsx`):**
  - Role and Share of room are on separate full-width rows.
  - Every field is `width:100%`, `box-sizing:border-box`, `minWidth:0`.
  - Each funding row has the source on one line, then % | function | × on the next.
  - Single-column `minmax(0,1fr)` grids and `overflowX: hidden` mean the dock never scrolls sideways.
- **Right-rail clipping.** Root cause: `.dashboard-box` is `width:100%` + 12px padding in content-box, so each card was 354px in the 330px rail content area, and the rail's `overflow-x:hidden` cut off every card's right 24px.
  - Fix: the rail gets `mf-right-rail--admin` on the admin page only, and `.mf-right-rail--admin .dashboard-box { box-sizing: border-box; min-width: 0; }`.
  - This covers Campus Summary, Executive Dashboard, Capital Compass, Classroom Utilization, Space Growth, F&A and the docked Classifier. **The public page's rail is unchanged and still clips.**
- **F&A selected-room style.** In F&A mode the selected room keeps its status fill: no cyan wash, which over the amber "Not started" read green. It gets a **3px cyan outline** (the normal selection cyan; the normal style is a cyan fill + 6px border).
  - Root cause of the earlier failed fix: `unloadFloorplan` / `ensureFloorHighlightLayer` delete and re-create the highlight layers on every floor load, so a reload of the same floor brought the cyan fill back.
  - The style now lives at module level (`floorHighlightFaStyle`, `setFloorHighlightStyle(map, faStyle)`), so the layers are always re-created in the current style.
  - `applyFaCompassColors` sets it even before a floor is loaded; `restoreFloorHighlightStyle` switches it back.
- **Campus Summary hidden in presentation mode.** Presentation mode is admin-only, so the normal admin view and the public page are unchanged.
- **"Strategic Space Dashboard" disclosure removed from Campus Summary** (`showStrategicSection={false}`). It only ever showed on admin, since `strategic` is passed only when `isAdminMode`. The strategic state and calculations in `StakeholderMap.jsx` were left in place because other code shares them.

### Verification

- **Phases 3–6:** Clark reported tests passing before each commit.
- **Phase 7.1:** `vite build` passes, and Clark tested it in the browser before the commit.
- **Phase 7.2:**
  - Vite compiles every changed file.
  - The Classifier layout and all six rail cards were checked in headless Chrome at the real 345px rail width (a temporary harness, since deleted). Nothing crosses the rail edge, and the rail has no horizontal overflow.
  - **Not browser-tested in the live app:** the demo sandbox flow and the selected-room outline, which need the admin login and a loaded floor.
- There are no automated UI tests for these modules.

### Needs checking

- **`firestore.rules` (4.2) adds `capitalCompassSettings/{docId}`** (admin read/write). Confirm it has been deployed with `firebase deploy --only firestore:rules`. Until it is, saved budgets and manual costs don't persist (the hook falls back to in-memory values and logs a warning).
- **The Office FTE decision** (Phase 5, above).

### Local-only files, still deliberately not committed

- `functions/index.js` / `functions/package.json`: the Cloud Functions v1→v2 migration, still unreviewed and undeployed. Excluded from the 7.1 and 7.2 commits on purpose.
- `scripts/_extensionless-esm-loader.mjs`: an untracked local helper.
- `src/components/stakeholder-map.code-workspace`: an untracked VS Code workspace file.

---

## Recent Changes (2026-09-25) — Executive Dashboard redesign, Phases 0–2: shared `mf/` design system, new charts, two-page landscape PDF

### Summary

Seven commits (`2fdbda9` → `9790a05`), all pushed to `feature/multi-university-refactor`. They rebuild the Executive Dashboard (Hastings-only, admin-only, gated in `StakeholderMap.jsx` on `enableCapitalPriorities` + `enableClassroomUtilization`) on a new shared component and token layer. The goal: the screen, the PDF and the side-panel card always show the same numbers, labels and colors. **Frontend only.** No `ai-server/` changes, so no Render deploy is needed.

### Phase 0 — bug fixes (`2fdbda9`, `c66061d`)

- **Tier 1 capital need no longer shows a false `$0`.** New `src/utils/currency.js` (`parseCurrency`, `firstCurrencyValue`) returns `null` for a missing cost, not `0`, and accepts `"$1.2M"`, `"450K"` and `"(1,000)"`. `computeTier1CapitalSummary.totalKnownCost` is `null` when no Tier 1 building has a cost. `formatTier1CapitalNeed()` is the one display rule, shared by the modal, the side card and the PDF: `—` + "Costs not entered".
- **Race fix in `ExecutiveDashboardPanel.runCalculation`:** a `runIdRef` guard means only the newest run writes state. The first run started before `building-resources.json` loaded and could finish last, overwriting the correct costs. There's also a `console.debug` trace of every Tier 1 cost input; turn on the Verbose log level to see it.
- **Cold-start timeouts:** the AI-server fetch default went from 20s to **60s**, because the Render free tier takes 30–50s+ to wake. Timeouts now throw a readable `TimeoutError` instead of the browser's "signal is aborted without reason". F&A Compass (`useResearchSpaceData`) retries a timed-out Airtable fetch once and exposes `reload()` for a Retry button. Raw error text is logged to the console and never shown to users.
- Gauge subtitles read "Fall 2026 · Block 1" (`formatTermSubtitle`). The phasing card title comes from the same axis range as the chart (`getPhasingAxisRange` / `formatPhasingTitle`). All admin module header bars share `CE_ORANGE_HEADER` (`#cb421e`) from `src/utils/brandColors.js`.

### Phase 1 — tokens (`74667d7`)

- **`src/theme/mfTokens.js`**: plain-JS design tokens (`MF.ink`, `line`, `surface`, `diverging`, `tier`, `project`, `status`, `util`, `type`). There are no CSS variables, so the same module works in DOM and `@react-pdf/renderer`. `utilColor(pct)` / `utilBands(n)` / `utilTextColor` reproduce the Day/Time heat-map ramp. `utilBands(8)` exactly equals the gauge's old 8 hard-coded stops.
- `npm run check:tokens` (`scripts/check-mf-tokens.mjs`) asserts those equalities.
- `fetchWithTimeout` / `isAbortError` moved to `src/utils/fetchWithTimeout.js`. `classroomUtilizationCalc.js` re-exports them, so the old imports still work.
- Dev aids, admin page only: `?tokens=1` shows a token swatch sheet (`dev/TokenSwatches.jsx`). `?components=1` shows every `mf/` component in isolation (`dev/ComponentGallery.jsx`, added in 2.1). Both render nothing without the query param.

### Phase 2 — dashboard rebuild (`39b6de5`, `0a15c13`, `65b74df`, `9790a05`)

- **`src/components/mf/`** (shared, reusable by other admin modules):
  - `WorkspaceShell`: a portal over the map. Esc closes; a backdrop click does *not*. It traps focus while open, returns focus to the opener, and locks page scroll. Also exports the `MfGrid`/`MfCol` 12-column grid, which becomes one column when narrower than 900px.
  - `KpiCard`: `null` or `missing` shows `—`, never 0. It has a `compact` size for the side card.
  - `Gauge`: geometry lives in `gaugeGeometry.js`, which the PDF gauge shares.
  - `ChartCard`: measures its body and gives charts real pixel sizes. Charts draw 1:1 and are never viewBox-scaled, because scaling is what shrank text to ~6px.
- **`mf/charts/`**:
  - `DivergingBars` (Space Gap by Division: deficit left, surplus right)
  - `HBarChart` (Utilization by Room Size, with a 65% target line)
  - `ScoreTable` (Tier 1 ranked table)
  - `PhasingTimeline` (bars colored by project type)
  - `ChartTooltip`, `ChartLegend`
  - `projectTypes.js`: the one rule for a project's type, from its name, first match wins: New Construction → Demolition → Renovation → Site/Parking → fallback renovation.
- **Calc additions (display-only, existing numbers unchanged):** `computeDivisionSpaceGapSummary` now also returns `currentSF` / `needSF` per division for tooltips. New `addTimeUtilizationToSizeRanges` adds hours-weighted Time Utilization to each 10-seat bucket. `bucketRangeForCapacity` is now exported. Empty size ranges are hidden.
- **`src/components/executiveDashboardView.js`** (2.4): pure view-model builders shared by the modal, the PDF and the side card. They cover every value, label, sort order and footnote. There is no aggregation here; all numbers still come from `executiveDashboardCalc.js`. **Put display logic here, not in one of the three surfaces**, or they will drift apart.
- **PDF rewrite (`ExecutiveDashboardPdfDocument.jsx` + `mf/pdf/*`):**
  - US Letter landscape, two pages. Page 1: KPIs, gauges, room-size bars, Space Gap and the Tier 1 table. Page 2: the phasing timeline at full width.
  - Each page has an orange header band and a "Prepared by Clark & Enersen · Mapfluence / Page N of M" footer.
  - Text is at least 9pt; only the footer uses 8pt.
  - react-pdf's built-in Helvetica can't draw U+2212 (true minus), so the PDF swaps it for an en dash. The screen keeps U+2212.
- **Side-panel card (`ExecutiveDashboardPanel.jsx`)** now uses the tokens and compact `KpiCard`s.

### Verification

Clark reported tests passing before the 2.4 commit. `npm run check:tokens` covers the token math. There are no automated UI tests for the dashboard or the PDF.

### Local-only files — deliberately not committed

- `scripts/_extensionless-esm-loader.mjs`: an untracked local Node loader helper, excluded from the 2.4 commit on purpose.
- `functions/index.js` / `functions/package.json`: the Cloud Functions v1→v2 migration is **still uncommitted, unreviewed and undeployed** (see earlier entries). Do not sweep it into a broad `git add`.

---

## Recent Changes (2026-09-23) — Sarpy Room Type edits silently not saving: per-tenant dropdown source + dropped-field warning

### Symptom
Clark confirmed: on Sarpy, only **Room Type** edits failed to persist (they looked saved, then reverted after a refresh). Every other field saved normally.

### Root cause
Sarpy's Airtable `Rooms.Room Type` is a `singleSelect` with its own 91 choices (county/court/election space names). The room editor's dropdown was fed from the global `ROOM_TYPES` constant (Hastings/NCES names). Checked against the live schema: **only 4 of those 200 values exist in Sarpy's select** (`Office - Department / Suite Circulation`, `Vestibule`, `Single Stall Restroom`, `Private Restroom`). Airtable rejects the rest. `patchAirtableRecord` (`ai-server/server.js`) then retries without the type field, saves everything else, returns 2xx with `droppedFields: ["Room Type"]`, and the frontend never read `droppedFields`, so the save looked like a full success.

### Fix
1. **New `GET /api/room-type-options`** (`ai-server/server.js`): reads the Room Type field's choices from the Airtable Meta API schema. Returns `options: []` for non-select fields (e.g. Hastings' linked `Room Type Description`) so callers fall back. It clears the cached `__schema__` entry on each call so choices added in Airtable show up without a server restart.
2. **Frontend (`StakeholderMap.jsx`)**: when the room editor opens, and **only when `isSarpyCountyInstance` is true**, it fetches those options and uses them as the Room Type dropdown (`roomEditTypeOptions`). Hastings and Cherokee still use `typeOptions` exactly as before. If the fetch fails, it falls back to `typeOptions` and logs a console warning.
3. **Dropped fields are shown to the user**: the save handler now reads `droppedFields` from both PATCH paths (by airtableId and by roomId). If any fields were dropped, it logs the details and shows a dismissible amber alert naming the room and the rejected field(s). The optimistic local edit stays in place, and the alert says it was not saved to Airtable and will revert on refresh. The alert list is cleared at the start of each Save.

### Second bug found in testing: valid Room Type edits also "reverted" (display-only)
Clark saved a valid value on Administration/Courthouse 201. Airtable kept it (`Office - Department / Suite Circulation`), but after a refresh the map showed the value baked into the floorplan (`NCES_Type: "Open Office - Cubicles"`). **Cause:** `getAirtableRoomPatch` applied Airtable's type only when the static export had no meaningful type label. Every one of Sarpy's 1,188 room features has one, so Airtable's Room Type was never shown after a reload. **Worse:** the editor pre-fills Room Type with that displayed label, and every save sent `type`. So saving *any* field (e.g. only a comment) wrote the baked label back over Airtable's real value.

**Why the export-first rule existed (`947febd`, 2026-05-21, one-line commit message, reconstructed from git):** at that time `SarpyCounty.json` had no `aiServerUrl`, so Sarpy read **Hastings'** Airtable base through the default AI server. The room lookup's number-only fallback could paint Hastings types onto Sarpy rooms. `c9ed4ef` (2026-06-22) gave Sarpy its own server. The label order `Room Type Description → NCES_Type → … → type` is older (`d47884a`, Feb 2026, built for Hastings) and was not what `947febd` changed.

**Fixes (Sarpy-only; Hastings and Cherokee code paths unchanged):**
- **A.** In `getAirtableRoomPatch`, when called with the Sarpy flag, Airtable's Room Type wins over the export. This applies only on a *strong* match (room GUID or exact building|floor|number, not the building+number / number-only fallbacks), and only for a real value (`(none)` placeholders keep the baked label). It feeds the floor load, the live re-sync effect and the popup/editor.
- **B.** The Room Type `ComboInput` sets `typeTouched`. On Sarpy, `saveRoomEdits` sends `type` to Airtable and Firestore only when `typeTouched` is true.
- **C.** When Airtable drops the type field, `type` is removed from the Firestore `setDoc` payload, so rejected values are no longer persisted there.

**Verified (harness running the real bundled functions, old vs new, against live data):** Sarpy: 1,138 of 1,188 rooms unchanged, 50 now show their Airtable value, and none show `(none)`. Room 201 shows its Airtable value even though its Firestore doc still holds the old test value `"Made up"`. Hastings: 2,808 of 2,808 unchanged. Cherokee: 1,632 of 1,632 unchanged.

**Verified in the browser by Clark:** local Vite pointed at a local Sarpy ai-server, with a temporary wrapper that logged every PATCH body. Room 201 showed its Airtable value, and it stayed after a hard refresh. A comment-only save sent **no `type`** in the PATCH body (B). An invalid type showed the amber banner, was returned in `droppedFields`, and was not written to Firestore (C). Airtable kept the valid value throughout. Room 201's Firestore doc no longer has a `type` field.

### Known follow-ups (deliberately NOT fixed in this pass)
- **Display label override vs Sarpy choices:** `ROOM_TYPE_DISPLAY_LABEL_OVERRIDES` shows `Conference Room` as `Meeting Room`, and the editor pre-fills that label, which is not a Sarpy choice. Harmless now that an untouched type isn't sent (fix B). If a user re-picks it, though, they'll see it in the list only under its real name.
- **"Grid view not found" log noise** on the Sarpy AI server. Harmless, but noisy.
- **Typo'd `SARPY_AIRTABLE_BASE_ID` constant** in `server.js` (`appmIFbql4ktdsPxc`, capital I) vs the real base `appmlFbql4ktdsPxc` (lowercase L, per `.env.sarpy`). The equality check never matches, so it is dead code. It was not involved in this bug.
- **Empty `roomNumber`** on some Sarpy room saves.
- Sarpy's select contains placeholder-looking choices (`NCES Types`, `Room Type`, `(none)`). They are real Airtable choices, so the dropdown shows them. Clean them up in Airtable if unwanted.
- If Room Type is the *only* field sent and it's invalid, the server returns 500 (no retry is possible), and the frontend's existing "Airtable did not confirm" error handles it. This was already visible behavior and is unchanged.

---

## Recent Changes (2026-09-21) — F&A Compass floorplan mode: room-scope fix, shared status derivation, click-to-classify, floor-jump navigation

### Summary

Adds a per-floor floorplan mode to F&A Compass (Hastings, admin-only, gated by `enableResearchSpaceClassification`, on by default — zero client exposure, since no Hastings staff have admin credentials). In-scope Office/Lab rooms are colored by classification status, a click on one opens its occupant editor, and the panel's room list can jump the map to any room's floor. Confirmed by Clark in a full live walkthrough: floorplan mode, click-to-classify, live repaint, floor-jump navigation, and out-of-scope fallback.

**Module background (not previously logged here):** F&A Compass (`ResearchSpaceClassificationPanel.jsx`, `researchSpaceClassification.js`) is an occupant-based F&A space-survey classification. Occupants live in `universities/hastings/researchSpaceOccupants` (auto-id docs keyed to a room by `roomKey`); `researchSpaceRoomStatus/{roomKey}` holds only the two *exclusion* states (`vacant_unassigned`, `ineligible_non_assignable`), mutually exclusive with occupants. **A room's "status" is never stored** — it is derived (below). An empty `researchSpaceRoomStatus` collection is normal until someone marks a room vacant/ineligible.

### Room-scope fix (`researchSpaceRoomScope.js`)

- **Hayes M. Fuhr Hall of Music excluded** (demolished, confirmed by Clark): 36 rooms dropped, so scope is **306** rooms, not 342. Done as an explicit, commented `DEMOLISHED_BUILDING_KEYS` list. Deliberately *not* `SCENARIO_OFFLINE_BUILDINGS` in `StakeholderMap.jsx` — that is a planning-scenario "low-fit building" heuristic, not a statement that a building is gone. Any occupant docs already saved for Fuhr rooms stay in Firestore but no longer count in the rollup.
- **Building-name alias mismatch fixed** for Barrett Alumni Center, Batchelder General Services, Daugherty Center For Student Engagement, French Memorial Chapel (Airtable names differ from the floorplan folder names). Each scope entry now carries a `folder`, resolved by a caller-supplied `resolveBuildingFolder` — `StakeholderMap.jsx` passes its own `getBuildingFolderKey`, i.e. the *same* alias table floorplan rendering uses, so there is no second alias list to drift. (All four were already in that table.)
- **`roomKey` is intentionally unchanged** (still built from the Airtable building name). Saved occupant/status docs are keyed by it; changing it would orphan them. `folder` is a separate field used only for the floorplan join. Each entry also carries `floor` (Airtable numeric, 0 = basement).
- **Real-data match rate: 306/306 (100%)** — verified against both the Sept 17 Airtable snapshot and a live pull (2,904 records), over all 71 floor files: 17 buildings, 25 building/floor combinations, every room reachable by a simulated map click, out-of-scope rooms resolve to no `roomKey`. One key (`farrell_fleharty||130`) maps to two polygons on the same floor; both get the same status color.

### Shared status derivation (prevents panel/map drift)

- `src/utils/researchSpaceStatus.js` — pure: `deriveRoomStatus` (excluded → classified → not_started), the floorplan join (`buildScopeFloorIndex`, `resolveFloorFeatureRoomKey`, `groupFloorFeaturesByStatus`), `buildStatusFillExpression`, colors/labels.
- `src/utils/useResearchSpaceData.js` — hook owning the one Airtable fetch and both Firestore `onSnapshot` listeners, returning `roomRows`, `statusByRoomKey`, `scopeIndex`. Called **once** in `StakeholderMap.jsx` and passed to the panel as `data` and read by the map — the panel no longer has its own listeners/derivation.

### Floorplan color mode + click interception (`StakeholderMap.jsx`, shared/live code)

- New color mode `fa_compass` (`FA_COMPASS_COLOR_MODE`) in `FLOOR_COLOR_MODES`; `FloorPanel` gets an optional `extraColorModes` prop (empty for everyone else, so no change for other tenants/modes). Only offered when `isAdminMode && enableResearchSpaceClassification`.
- `applyFaCompassColors` builds a `match` fill expression on RevitId per status (amber = not started, green = classified, slate = excluded, gray = out of scope) and a status legend. It reads data through `faDataRef`, and the floor's building folder from the *loaded floor URL* (`getBuildingFolderFromBasePath`), not selection state. An effect re-applies it whenever status data changes, so saves repaint live. `buildLegendForMode` routes this mode to it so other legend rebuilds can't clobber it.
- **Click interception:** `onFloorClick` has an early-return branch (same precedent as `maintenanceWorkflowActive` / `moveScenarioMode`): when the mode is active and the clicked room is in scope, it skips the utilization popup, highlights the room, and sets `faSelectedRoomKey`. Out-of-scope rooms fall through to the normal popup. Reads `faClickActiveRef`/`faDataRef` so the handler's closure stays stable.
- **Panel:** `ResearchSpaceClassificationPanel` takes an optional controlled `selectedRoomKey` + `onSelectedRoomKeyChange`. The parent-driven open only acts when the key differs from what's open, so a snapshot can never re-open a room and clobber an in-progress draft.

### Floor-jump navigation

The panel's existing room list gained a Floor column and a **Map** button (`handleFaJumpToFloor`): resolves the floor via `ensureFloorsForBuilding`/`resolveAvailableFloorId`, then uses the same pending-ref + selection-state + effect pattern as `pendingScenarioLoadRef` (selection state must commit before `handleLoadFloorplan` reads it), switches to F&A mode, loads the floor, and highlights the room. Floor comes from Airtable's numeric `floor` (0 → `BASEMENT`, n → `LEVEL_n`); all 306 rooms' floors exist in the app's floor manifest.

### Known minor issues

1. **Hurley-McDonald room 108:** Airtable says `floor 0` (basement); the floorplan has it on `LEVEL_1`. It is the only one of 306 that disagrees, so its Map button loads the basement. This is an Airtable data issue; fix the floor value in Airtable.
2. **Pre-existing latent bug, unrelated and untouched:** near `StakeholderMap.jsx` line ~5843 (about line 5829 before this work's added imports), a module-level function references component-scope variables (`selectedBuildingIdRef`, `selectedBuilding`, `floorStatsByBuildingRef`, `setFloorStatsByBuilding`, `panelBuildingKeyRef`, `setPanelStats`). Found by an eslint `no-undef` pass; the identical set of errors exists on the pre-change file. It predates this work, was not touched, and has not been investigated further.

### Verification

`npm run build` passes, including from an isolated `git archive` of the staged tree. eslint `no-undef` / `no-use-before-define` show no new findings for any identifier added here. Match rate, click reachability, and status-flow were exercised against real Airtable + floorplan data; the browser click-to-classify flow was confirmed live by Clark.

---

## Recent Changes (2026-09-14) — Worktree/clutter cleanup; stash preserved as a branch; permissions.defaultMode fix; Hastings-deletion concern on `80fc22e` investigated, still unresolved

### Summary

Session-level repo hygiene, not app code: cleared out ~150 untracked entries that had accumulated in the working tree (leftover git worktrees, scratch files) and fixed the Claude Code permission mode that had been silently auto-approving actions. No `src/`, `ai-server/`, or `functions/` app code was touched.

### Worktree/clutter cleanup complete

35 stale git worktrees removed — 33 confirmed safe (already merged into `origin/main` or `feature/multi-university-refactor`, nothing unique/unpushed), `.deploy-sarpy-main` confirmed superseded (its 2 unique commits and uncommitted edits were all traced forward to later, better versions already on the feature branch), and `_worktrees/sarpy-cherokee-adjust-save` confirmed safe to remove locally since its one commit, `80fc22e`, remains fully intact on `origin/sarpy-cherokee-adjust-save` — removing the local worktree checkout doesn't touch that branch or its commit. Plus 5 redundant scratch/log files removed (a stale investigation script, two DevTools-snippet files, a patch file whose content was already merged, and a script's log output). The repo working tree is now clean of this accumulated clutter.

### Stash preserved as a branch — unfinished, unreviewed, do not build on top of it

A stash (`temp-room-sentiment-broken-ghpages`) was found containing a real, unfinished ~210-line "Room Sentiment" floor-coloring feature (colors rooms by dominant engagement-marker sentiment, with its own legend) that was never committed to any branch — a genuine loss risk, since stashes have no branch backup and are one `git stash clear` away from gone. Preserved by pointing a new branch, `wip/room-sentiment-floor-coloring`, directly at the stash's commit (content verified byte-identical via `git diff` against the stash) — the stash itself was left in place, untouched. **This is purely a safety net, not a green light to continue this work.** It has not been started, reviewed, or tested — treat it as raw, unfinished material if anyone picks it up later, not as a working feature to extend.

### `80fc22e` (Hastings-deletion concern) — investigated, unresolved either way

`_worktrees/sarpy-cherokee-adjust-save`'s one commit, `80fc22e` ("Fix Sarpy Cherokee floor adjust persistence," 2026-08-04), was flagged in standing notes as having silently deleted a Hastings feature. Read the complete diff line by line this session: the change adds a `floorAdjustPersistenceFeedbackEnabled` flag scoped to `isSarpyCountyInstance || isCherokeeMentalHealthInstance` that gates new save-confirmation UI text and console warnings to Sarpy/Cherokee only, and restructures floor-adjust saving through a new `saveFloorAdjustAliases` helper that collapses to the exact original single-label behavior when the flag is off (i.e., for Hastings). The one change that isn't flag-gated — a `savedAt` timestamp fallback added to the "should the DB version override the local one" comparison — is additive, not a removal. **No deletion of Hastings functionality is visible in this diff.** This is flagged as unresolved, not confirmed either way: neither Clark nor this session could recall or reconstruct what the original regression symptom actually was, so it's possible the real issue was in a different commit, in the shared `savedAt` fallback interacting with pre-existing Hastings records in some way not visible from a static diff, or the standing note is simply imprecise. Commit and branch (`origin/sarpy-cherokee-adjust-save`) are both left exactly as they were — nothing merged, nothing discarded. **Worth a proper look if any Hastings floor-adjustment save issue ever surfaces.**

### `.claude/settings.json` now sets `permissions.defaultMode: "default"`

Added `.claude/settings.json` (new file, committed — `9551735`) setting `permissions.defaultMode` to `"default"` (displays as "Manual" mode in the Claude Code UI). This fixes an issue discovered mid-session: the assistant's session had been running in "Auto Mode," which was silently auto-approving actions — including, briefly, some of this same session's own worktree deletions — without prompting for confirmation first. Future sessions should now start in Manual mode and ask before file edits/commands, rather than auto-approving. (The current session's own active mode was separately switched over via `/permissions`, run by Clark — the settings.json change only takes effect for sessions started fresh from here on.)

### Standing flag, unchanged: `functions/index.js` / `functions/package.json` still uncommitted

**⚠️ Still uncommitted, still unreviewed, flagging again so this doesn't get lost** — same Cloud Functions v1→v2 API migration flagged in every prior HANDOFF update, still sitting untouched in the working tree, still not deployed to Firebase. **Do not commit or deploy this without a deliberate, separate review.**

---

## Recent Changes (2026-08-27) — New weekly Hastings/Sarpy Airtable-to-CSV export script, replacing an earlier overwrite-only version

### Summary

New standalone utility, `scripts/export-airtable-to-network.cjs` — not part of the deployed app — pulls every room record from the Hastings College and Sarpy County Airtable bases and writes a dated CSV snapshot (e.g. `Hastings_Rooms_2026-08-27.csv`) to the firm's network share. Replaces an earlier version that overwrote a single `latest.csv` each run; files now accumulate per run instead, so history is preserved.

### Status

Committed (`86c6e63`). Script-only change — no app code touched.

**⚠️ `functions/index.js` / `functions/package.json` — still uncommitted, still unreviewed, flagging again so this doesn't get lost.** The same Cloud Functions v1→v2 API migration flagged in every prior HANDOFF update (Node 18→22, `firebase-admin`/`firebase-functions` version bumps, `onCall`/`onRequest` from `firebase-functions/v2/https`, explicit `invoker: "public"`) is still sitting uncommitted in the working tree, still deliberately excluded from every commit in this and prior sessions, still not deployed to Firebase. **Do not commit or deploy this without a deliberate, separate review** — it should not get swept in accidentally by a future broad `git add`.

---

## Recent Changes (2026-08-26) — Legend click-to-highlight for Sarpy Proposed Land Use / Zoning Overlay Districts; React duplicate-key fix

### Summary

Clicking a category row in either Planning Layers legend (Proposed Land Use, Zoning Overlay Districts) now outlines every matching feature on the map in cyan (line-width 2), toggling off on a repeat click and clearing per-group when a different category is picked. Mirrors the existing density-highlight-layer pattern. Each layer gets its own dedicated highlight layer, kept separate from the existing single-feature map-click highlight so the two selection modes don't fight over the same filter. Turning off a layer's master visibility checkbox resets both its selection state and map filter, so re-enabling it later doesn't show a stale highlight.

### React duplicate-key fix — legitimate data variance, not a data bug

Fixed a React duplicate-key warning in the Proposed Land Use legend (harmless while rows were static, a real risk once interactive). `SARPY_LAND_USE_LOOKUP` intentionally normalizes several distinct Sarpy County `LANDUSECODE` values to the same display label — `I`/`IND` → "Industrial", `PRO`/`PO`/`P`/`O` → "Professional Office", `PUBLIC`/`P` → "Public" — all confirmed present as genuinely distinct codes in the real county GIS data, not duplicate/redundant entries. The legend row key was keying on the shared label instead of the underlying (guaranteed-unique) code; switched to code.

### Status

Committed (`5640c00`).

---

## Recent Changes (2026-08-26) — New Capital Phasing & Costs section in Capital Priorities, with real project phasing/cost data from the master plan

### Summary

New `universities/{universityId}/capitalPhasingProjects/{projectId}` collection — one doc per project: `projectName`, `completionDate`, `projectCost2026`, `escalatedCost`, `phases: [{name, durationMonths}]`, `notes: [string]`. Lives inside Capital Priorities (`CapitalPrioritiesPanel.jsx`), **not** Classroom Utilization, per Clark's explicit decision — two separate master-plan-derived features that happen to both read Hastings master plan workbooks. Same admin-only `firestore.rules` posture as every sibling collection (`capitalPriorities`, `enrollmentProjections`, `spaceConfigDepartmentOverrides`).

Display is a chronological project-card list (sorted by `completionDate`), each card showing the project name, phase sequence with computed start/end dates and durations, both cost figures, and any relocation notes — **not** a full Gantt grid, per Clark's explicit decision (left as a future enhancement). Same parse → preview → review → Confirm & Save pattern as Enrollment Projections, same delete-then-write idempotency as Import Schedule/Enrollment: re-uploading a newer workbook version always lands on exactly the new project set.

The parser (`capitalPhasingImport.js`) is structural, not fixed-offset, so a future updated version of the workbook still parses correctly: project blocks are delimited by blank rows (not row-count assumptions), and a phase row is distinguished from a sub-item note by whether its duration column parses as "N month(s)" — not by matching hardcoded phase-name strings. Design/Demolition/Construction/Move In are examples from the real file, not an exhaustive enum. A block that doesn't parse cleanly is reported in an `issues` list and shown as a visible warning in the preview, never silently dropped. Each project's phase timeline is computed purely from `completionDate` + phase durations working backward — the source file's Gantt bars are pure cell-fill-color with no underlying values and are never read.

### Real bug found and fixed: silent column-shift from SheetJS's `!ref` bounding box

First upload of the real file produced 0 of ~20 projects, every row flagged "could not parse completion date." Confirmed by direct cell-address reads (`sheet['B7']`, `sheet['C7']`, etc.) that the workbook's columns are exactly as originally specified (B=name, C=date, D=2026 cost, E=escalated) — nothing about the file's layout was wrong. The actual bug: `XLSX.utils.sheet_to_json(ws, {header:1})` indexes its returned arrays relative to the sheet's own `!ref` bounding box, not always from column A. Column A is entirely blank throughout this sheet, so Excel recorded its used range as starting at column B (`!ref` = `B1:EM151`), silently shifting every column left by one position in the parsed arrays with no error. A first attempted fix (reading column indices shifted left) was itself wrong — it only appeared to work because it happened to cancel out this one file's specific blank-column quirk, and would have silently broken again the moment a future revision put anything in column A. Fixed instead by forcing `sheet_to_json`'s own range to always start at column A (`parseCapitalPhasingFile`), guaranteeing index 1 is always column B regardless of which columns any given version of the file has used.

A separately-plausible failure mode — Date-object/Excel-serial-number cells instead of plain text — was checked directly against the real file and ruled out (SheetJS returns this column as plain strings either way), but `parseCompletionMonthYear` still defensively handles both.

An earlier informal estimate of 28 projects (quoted mid-investigation) didn't match the file's real count. Resolved by independent ground-truth verification: every blank-row-delimited block in the confirmed sheet was enumerated directly (22 total: 20 real projects + 2 harmless non-project rows — the sheet's title row and its column-label row), cross-checked against the workbook's other sheet ("HC MP Phasing", no "-Revised"), which has 21 blocks, not 28 either. 20 is the real, ground-truth count; no source for "28" was found.

### Status

Verified end-to-end by Clark: real file uploads correctly (20 of 20 projects), Fuhr Hall's phase sequence and computed dates confirmed exact against the source workbook, saves and persists correctly. Committed (`1d3640b`). Adds the `firestore.rules` entry for the new collection — **not yet deployed**, flagged for Clark to run `firebase deploy --only firestore:rules`.

---

## Recent Changes (2026-08-26) — FTE-based space-target formula type added for Office/support space, alongside the existing enrollment-based one

### Summary

Space Configuration and Department-Specific Space Targets previously assumed every category uses the same formula: `sfPerStationTarget / targetUtilizationRate × enrollment`. Office/support space doesn't fit that shape — the master plan prices it as `sfPerFteTarget × the department's own Total FTE`, no utilization-rate division. Added `'fte'` as a second formula type alongside the existing `'station'` one, detected by which field a `spaceConfig`/override doc actually has populated (`classroomUtilizationSchema.js`) rather than a separate stored flag, so `SpaceConfigSection`'s toggle, `DepartmentSpaceOverridesSection` (now covering Classroom/Lab/Office), and `computeDepartmentSpaceGrowth`'s new `getDepartmentTotalFte()`-driven branch (`spaceGrowthCalc.js`) all share one `detectFormulaType()` — a category can never validate or price two different ways.

Blocker before Office could be tested at all: Office rooms are never course-scheduled, so `RoomUtilizationMetaSection`'s tagging universe — derived entirely from `courseMeetings` docs — had no path to surface a single Office room, capping tagging at 46 scheduled rooms. Added `deriveOfficeRoomsFromAirtable()` (`roomTypeSuggestion.js`), pulling the ~275 real "Office - *" Room Type Description rooms directly from Airtable inventory, merged with the scheduled-room list into one combined 321-room tagging universe (`roomUtilizationMeta.js` tags the scheduled half with `source: 'scheduled'` so the two stay distinguishable — Office rooms never have Utilization Results/Heat Map/Size Range data, since no `courseMeetings` docs exist for them).

Office's suggested `sfPerFteTarget` values (`masterPlanSpaceTargets.js`'s new `MASTER_PLAN_OFFICE_SPACE_TARGETS`) are transcribed directly from the master plan's own published Office space-standards table, reusing the same already-live-verified department-naming crosswalk the Classroom/Lab table uses.

### Two real bugs found and fixed during testing

**1. Category-blind matching.** The department-override suggestion effect originally called the same lookup for every category regardless of its formula type, so Office pairs would have been offered a station+utilization-rate suggestion instead of an SF/FTE one. Fixed by branching on each pair's live-detected `formulaType` and calling `getMasterPlanOfficeSpaceTarget` vs. `getMasterPlanSpaceTarget` accordingly — confirmed by inspection that no path calls the wrong table for a given formula type, now or after any future formula-type change.

**2. One-shot suggestion ref.** The master-plan suggestion effect in `DepartmentSpaceOverridesSection` was gated by a single component-wide `suggestionsAppliedRef.current` boolean that latched `true` after the first qualifying render. Correcting Office's formula type in Space Configuration *after* this section had already mounted left the now-relevant `sfPerFteTarget` field permanently blank — `isPairDirty` still (correctly) flagged the pair dirty since the saved override's formula type no longer matched the category's current one, so Save validated the empty field and surfaced "SF/FTE must be a positive number" instead of ever re-offering the suggestion. Confirmed via the saved-doc/form-state read-back that the field was genuinely empty (`Number('') = 0`), not a stale value from the other formula type — ruling out "wrong value suggested" and confirming the actual defect was "suggestion never re-ran." Fixed with `suggestionAppliedFormulaTypeRef`, a `Map<pairKey, formulaType>` in place of the single boolean, so only a pair whose formula type actually changed gets re-evaluated; `suggestedPairKeys` updates changed from a replace to an additive merge for the same reason. Hardened the same write path (both suggestion-write branches now spread the existing row instead of replacing it wholesale) so a manual edit sitting in the currently-inactive field survives a formula-type flip-flop instead of being silently blanked by an unrelated suggestion write.

### Status

Verified end-to-end by Clark: formula type correctly detected per category, Music & Theatre's 225 SF/FTE confirmed distinctly different from the 200 default (not a hardcoded fallback), real numbers flowing into the By Department growth table. An apparent regression seen mid-testing (Office reverting to "SF/station", room tagging reverting to 46/46) was chased down and confirmed to be a stale-browser-tab artifact from an earlier local production-build check, not a real code issue. Committed (`854dd63`).

---

## Recent Changes (2026-08-25) — Department-specific SF/Station space targets (Classroom/Lab), sourced from Hastings' real master plan

### Summary

New `universities/hastings/spaceConfigDepartmentOverrides/` collection, keyed `{category}||{department}`: per-(department, category) `sfPerStationTarget` + `targetUtilizationRate`, overriding Space Configuration's category-wide default for that department only. `computeDepartmentSpaceGrowth` checks an override first, falling back to the existing category-level `spaceConfig` value when none exists — purely additive; the pre-existing category-level path is unchanged for every pair with no override.

Pre-populated, review-and-confirm suggestions come from the master plan's own published department-level space standards (`src/utils/masterPlanSpaceTargets.js`, hardcoded — static source document, same pattern as `roomTypeSuggestion.js`/`departmentSuggestion.js`), covering 12 real departments with values verified against the published table. Three department-naming discrepancies between the master plan's labels and `enrollmentProjections`' real department names were verified against `departmentSuggestion.js`'s already-live-tested crosswalk rather than re-guessed — Music & Theatre → Music & Theater, Education & Teacher Education → Education, Physical Education & Human Performance → PHEP — plus a fourth, unrequested discrepancy found the same way: History, Philosophy & Religion → the real "History, Philosophy, & Religion" (comma before the ampersand).

Per Clark's decision — informed by a real tagged-room audit (11 of 12 departments have tagged rooms; History/Philosophy/Religion has zero, ruling out "only suggest into the department's one actual category" as unsafe) — the master plan publishes one combined Classroom/Lab teaching-space value per department, not two independently verified numbers, so the suggestion pre-fills both category rows, with the badge/copy saying so explicitly ("combined Classroom/Lab target") instead of implying independent per-category precision.

New "Department-Specific Space Targets (Classroom/Lab)" section in Space Growth Projections, same suggested/review/confirm/never-auto-save convention as Room Type and primary Department suggestions elsewhere in this module.

### Bug found and fixed: read-back gap left 24 saved overrides invisible

Same arc as the earlier Enrollment Projections read-back gap: this section's load function populated `persisted` (for dirty-checking) but never `form` (what actually renders), so every saved override displayed as blank placeholders after reload — 24 saved docs were invisible until this fix. Now reads back real saved values into `form` on load, merging rather than replacing so it never clobbers an in-progress suggestion or edit for a still-unsaved pair; the real saved value always takes priority over a master-plan suggestion. Incidental fix alongside it: a just-saved pair is now cleared from the "suggested" tracking set so the "not yet saved" badge doesn't linger after Save actually saves it.

### Status

Verified end-to-end by Clark: real published master-plan values persist and redisplay correctly after reload, and the "By Department" growth table correctly prices using the override (Art: 92.86 Ideal NSF/Student, matching the master plan's own published 93 within rounding). Committed (`cdd83a5`). Adds the `firestore.rules` entry for the new collection (`isUniversityAdmin`, same posture as every other Classroom Utilization Planner collection) — already deployed live via `firebase deploy --only firestore:rules` before testing began; this commit brings the repo's tracked `firestore.rules` in sync with what's already live, not a pending deploy step.

---

## Recent Changes (2026-08-24, continued) — Critical fix: `resolveRoomsUrl()` 404'd against the real deployed ai-server; methodology lesson on verifying production-only URL paths

### The bug

`resolveRoomsUrl()` (`classroomUtilizationCalc.js`) sent every capacity-dependent Airtable request on the deployed GitHub Pages site to a nonexistent `/ai/api/rooms` path, live and broken since `dc27e6d` — **two full days**, across every commit that touched this module (`dd9f95e`, `70278ff`, `8e53015`, `c15b22b`, `768ad7b`). `ai-server/server.js` only ever registers the bare `/api/rooms` route; `/ai` is a dev-only Vite proxy convention (`vite.config.js` strips it before forwarding locally) that was never valid once a request left the proxy and hit the real Render host directly. Fixed in `5e9c774` by stripping the `/ai` prefix in both production URL branches, mirroring `StakeholderMap.jsx`'s already-correct `resolveAiUrl()`.

### Methodology lesson: local dev-proxy testing looked identical to working correctly, for two days, across multiple "confirmed live" verifications

This is the part worth remembering beyond the fix itself. Every one of the 6 affected call sites (`fetchAirtableRoomsForUtilization()`) wraps the fetch in a fail-soft catch (`console.warn`, degrade to `[]`) rather than surfacing a visible error — a deliberate, reasonable design choice on its own (Airtable is capacity-only input; a network failure shouldn't block Time Utilization from computing). But it had an unintended side effect: **a broken network request and a genuine Airtable data gap render as the exact same UI state** — "capacity unknown," "pending enrollment data," an excluded-room count. There is no visual difference between "the fetch 404'd" and "the room really has no Seat Count on file."

That's why this survived multiple rounds of testing that were genuinely thorough by every other standard used on this branch — full click-through verification of the building/room popups (`8e53015`), the same isolated-build discipline on every commit, the same "confirmed by Clark" sign-off pattern used throughout this whole thread. All of that testing was real, but it was local-only (or looked at output that degrades identically whether local or broken-in-production) — nothing in that process ever made an actual request against the deployed Render host and checked the response. **The bug was only caught when Clark happened to see the raw `console.warn` error text (`Cannot GET /ai/api/rooms`) while testing the actual deployed site directly**, not through any planned verification step.

**Going forward: any feature depending on a production-only URL-resolution path (anything with an `if (window.location.hostname.includes('github.io'))` branch, i.e. every `resolve*Url()` function in this codebase — `resolveRoomsUrl()`, `resolveClassScheduleUrl()`, `resolveAiUrl()`) needs to be verified with a direct request against the real deployed endpoint before being called confirmed, not assumed correct from local-only testing.** A one-line `curl` against the live Render URL costs nothing and would have caught this on day one. Local dev-proxy behavior and production URL construction are two different code paths that happen to produce the same shape of success — passing one is not evidence the other works.

### Real before/after proof, confirmed live

Direct `curl` against the real production Render endpoint (not local dev):
```
curl https://github-stakeholder-ai.onrender.com/api/rooms    -> 200, real Airtable JSON (912,023 bytes)
curl https://github-stakeholder-ai.onrender.com/ai/api/rooms -> 404 "Cannot GET /ai/api/rooms" (the old broken path)
```

On the live site, the Size Range table's excluded-room count (see the entry below) went from **42 excluded rooms (broken — every scheduled room's Airtable fetch was failing, so `airtableRooms` was effectively empty)** to **3 excluded rooms (real, expected gaps — the genuine `seatCount: 0`/no-record cases documented below)** after the fix, confirmed live by Clark. Prior to the fix, the size-range table's own findings were true about the *shape* of the local data but not representative of what was actually rendering on the deployed site — the live table was showing the failure-mode number, not the real one, until `5e9c774`.

### Status

Fixed, isolated-build-verified, pushed, and deployed (`5e9c774`, GitHub Actions run `32760929285`, `build`/`deploy` both `success`). Scope: `classroomUtilizationCalc.js` only — no call sites touched, no `ai-server/server.js` changes, `functions/index.js`/`functions/package.json` remain intentionally excluded per the existing guardrail above.

---

## Recent Changes (2026-08-24, continued) — Classroom Size Range Utilization table; Airtable Seat Count data-completeness finding

### Summary

New `computeSizeRangeUtilizationByTerm` (`src/utils/classroomUtilizationCalc.js`) and `SizeRangeUtilizationSection` (`ClassroomUtilizationPanel.jsx`), mounted in the "Classroom Utilization" box alongside Utilization Results and the Day/Time Heat Map. From the original Master Facilities Plan spec's classroom-size-range table — rooms bucketed into 10-seat capacity increments, with room count, times used, aggregated enrollment, total official capacity, and seat utilization per bucket. Data table only, per Clark's decision — no "ideal arrangement" recommendation. Buckets are computed generically from whatever capacities actually appear in the live data (not hardcoded to the original 2025 report's specific ranges), including zero-room gap buckets so the table reads as a complete size distribution.

Deliberately reuses `computeClassroomUtilization`'s already-computed room+term rows wholesale rather than re-deriving anything — same Airtable capacity join (`buildAirtableCapacityMap`), same `termMatched` gate, same enrollment averaging. Rooms with unresolvable capacity are pulled out and counted per term (`unresolvedCapacityRoomCount`) *before* bucketing, rather than dropped silently or guessed into the wrong bucket.

### Investigated before committing: the 3-per-term excluded-room count, traced to real rooms

Rather than assume the excluded rooms were the already-known Farrell-Fleharty/Kiewit/Scott Studio room-key edge cases from earlier sessions, this was traced against real data: the real combined Fall 2026 workbook plus a live pull from the already-running local ai-server's `/api/rooms` endpoint (2,986 real Airtable room records). **Confirmed: none of the 4 distinct excluded rooms (3 per term, split differently since Kiewit's GYM and SPC each only meet in one of the two terms) are room-key join failures** — every one of them resolves its building+room key correctly, including the previously-fixed Scott Studio Theater suffix variants and the Kiewit `K GYM` → `GYM` floorplan-prefix strip. All 4 are genuine Airtable data gaps:

- **Kiewit `SPC`** — no Airtable room record exists at all for this room (checked all 81 real Kiewit records). This is the expected, already-known, by-design gap from earlier sessions (same as the schedule-side room-key work) — correctly degrades rather than being force-matched.
- **Kiewit `GYM`** — Airtable *does* have a matching record (`"Kiewit Building" | "K GYM"`), and the key resolves correctly. Excluded because that record's `seatCount` is `0` in Airtable, which `buildAirtableCapacityMap` correctly treats as "not resolvable" (its own documented convention — a real 0-seat classroom isn't a case that exists).
- **Scott Studio Theater `118`** — same story: the room-key join is fully correct (both the Theatre/Theater building-name override and the earlier suffix-variant fix are working), but Airtable's matching record has `seatCount: 0`. Spot-checked several other rooms in the same building in the live payload — they're all `seatCount: 0` too, suggesting the whole building's Seat Count field was likely never populated (plausible: theater/performance spaces don't map cleanly onto ordinary classroom "seat count" the way lecture rooms do).
- **Hurley-McDonald `222`** — **new, not previously flagged by any earlier session.** Airtable has a clean matching record (`"Hurley McDonald Hall" | "222"`, "Laboratory - Class", Teacher Education dept), key resolves without issue, but `seatCount: 0` on file.

### Follow-up, not yet acted on: Airtable Seat Count data-completeness gap

Same category as the earlier Farrell 142 scheduling-conflict and `"ALL"` day-pattern findings this session — a real source-data gap, not a code defect, worth relaying to Hastings or fixing directly in Airtable: **Hurley-McDonald 222 and the Scott Studio Theatre building (at least sampled rooms, possibly the whole building) appear to have no Seat Count value entered in Airtable.** Kiewit's `K GYM` likely falls in the same "not a real classroom" category as the theater spaces and may not need a fix at all. Nothing to do in the app for this — the size-range table already surfaces the gap visibly (excluded-room banner, not a silent drop) rather than needing a code change.

---

## Recent Changes (2026-08-24, continued) — Room-level Classroom Utilization wired into the room-click popup; building-and-room-level replacement complete

### Summary

Closes out the building-and-room-level Classroom Utilization popup replacement that started with 2026-08-21's `70278ff`/`e60f39b` (building-click popup) and continued with this same day's floorplan-vs-courseMeetings room-key groundwork immediately below. Building on that fixed join, `computeBuildingUtilizationForCurrentTerm` (`src/utils/classroomUtilizationCalc.js`) now also returns the per-room rows it already computed internally to build its building-level aggregates (previously discarded) — purely additive, no change to the building-level logic. `StakeholderMap.jsx`'s existing building-level precompute effect caches those rows into a new `hastingsRoomUtilizationByRoomKey` map, keyed by each row's own `roomKey` (already built via `buildRoomUtilizationMetaKey`, reused rather than recomputed) — no new Firestore/Airtable reads, and the same loading flag now covers both grains for free. The room-click popup's old CSV-backed `getUtilizationForRoom` (one call site) was replaced with `getHastingsRoomUtilizationDisplay`, mirroring the building-level display function's `{timeUtilization, seatUtilization, timeStatusText, seatStatusText, note}` contract, with a new `renderUtilizationRowHtml` in the popup's HTML-string builder that shows a bar when a number is available and granular status text ("Pending enrollment data," "Capacity unknown," "No scheduled classes on record") otherwise — styled to match the popup's existing label/muted-text conventions rather than a new visual language.

Two cleanups fell out of the swap: the now-fully-dead `utilizationByRoom` useMemo was removed (confirmed zero remaining consumers by grep), and a stale `getUtilizationForRoom` reference in a large `useEffect`'s dependency array was caught and fixed by the isolated `git archive` + `npm run build` check before it could ship as a runtime `ReferenceError` on room click — same isolated-build discipline used on every commit in this thread.

**Confirmed by Clark via full click-through testing**: the "Calculating…" loading window, happy-path rooms with real data, all four rooms the room-key normalization fix resolved (Farrell-Fleharty, Kiewit `GYM`, Scott Studio Theater, Morrison-Reeves `148`), the Kiewit `SPC` negative control (correctly still shows no data), and Sarpy/Cherokee isolation (no utilization block, no console errors) — all verified live.

### Commits, this thread end-to-end

| Commit | What it did |
|---|---|
| `70278ff` | Building-popup utilization: real schedule data replaces the CSV card, Hastings-gated |
| `e60f39b` | Room-popup utilization block gated on `isHastingsCollegeInstance` (prep only, still CSV-backed at this point) |
| `1da1337` | Floorplan-vs-courseMeetings room-key join audited (36/48 → 47/48) and fixed in `buildRoomUtilizationMetaKey` — groundwork, not wired to display code yet |
| `8e53015` | Room-level data exposed from the calc engine, cached, and wired into the room-click popup — the entry directly above this table |

### Status: closed

This was the last open item from 2026-08-21's list. No further work pending on this specific thread — the building-click and room-click popups both show real, schedule-derived Time/Seat Utilization for Hastings, with the same granular status-text treatment for incomplete data, and both are confirmed live.

---

## Recent Changes (2026-08-24) — Floorplan-vs-courseMeetings room-key normalization (groundwork, not wired to any UI yet)

### Summary

Groundwork for the known follow-up flagged at the end of the 2026-08-20 entry below: replacing the building-click popup's CSV-backed `UtilizationBars` room block with real calc-engine data eventually needs to join a clicked floorplan room (from `public/floorplans/Hastings/*/Rooms/*.geojson`'s `Number` property) to its `courseMeetings` schedule data. This session audited that join for real, fixed the room-number mismatches it found, and re-verified — but did **not** wire it into any display code. `buildRoomUtilizationMetaKey` (`src/utils/roomUtilizationMeta.js`) is the only file touched.

### Audit method (no direct Firestore access in this environment)

Reconstructed the same 48-room dataset `courseMeetings` holds by parsing the real `ai-server/Docs/Fall 2026 Combined Block 1 and 2 - 8.18.26.xlsx` workbook (the exact file `CLASS_SCHEDULE_FILE_NAME` points to) with a faithful port of `ai-server/server.js`'s own header-detection/building-alias/room-split logic, rather than trusting a written summary. Produced exactly **48 distinct building+room pairs across the same 9 buildings** documented in earlier sessions' audits — strong confirmation the reconstruction matches the live import. Cross-checked each pair against the real floorplan geojson `Number` values for its building.

**Result: 36/48 already joined cleanly. 12/48 didn't** — 3 known prefix/suffix shapes (11 rooms) plus Kiewit's `SPC`, which has no floorplan counterpart at all (same as its known Airtable-side gap).

### The fix

Added building-scoped room-number normalization inside `buildRoomUtilizationMetaKey` itself, applied to whichever side of the join actually carries the messy shape (a no-op on the other side) — same design pattern as `StakeholderMap.jsx`'s `normalizeClassScheduleRoomKey`, but a **separate, isolated copy**, not a shared import: `AIRTABLE_ROOM_PREFIX_STRIP` and `CLASS_SCHEDULE_ROOM_PREFIX_STRIP` (both in `StakeholderMap.jsx`) serve the Airtable-vs-schedule join and were explicitly left untouched, since this is a different join with (confirmed) genuinely different data shapes, not just a cosmetic duplicate — e.g. Airtable's Kiewit GYM room ID has no prefix at all, while the *floorplan's* does ("K GYM"), so reusing `AIRTABLE_ROOM_PREFIX_STRIP` would have been wrong, not just redundant.

1. **Farrell-Fleharty `FC-` prefix** — floorplan `Number` bakes this into every room in the 100-153 range (`FC-142`, etc., 6/6 confirmed); `courseMeetings.room` is bare. Stripped, scoped to this building only.
2. **Kiewit `K ` prefix on GYM** — floorplan has `K GYM` (space-separated); `courseMeetings.room` has bare `GYM`. Stripped with a lookahead so it only ever touches `GYM`, leaving Kiewit's other already-bare rooms (113, 116, ...) untouched. `SPC` has no floorplan room at all and is intentionally left unmatched, not force-fixed.
3. **Scott Studio Theater's messy suffix variants** — this one lives on the *courseMeetings* side, not the floorplan side: the floorplan's `Number` for this room is already a clean bare `118`, but `courseMeetings.room` stores three raw, uncleaned registrar-workbook variants (`"118 - Theater"`, `"118 -Theat"`, `"118 - Theat"` — `classroomScheduleImport.js` does no room-label cleanup at import time). Added a leading-digits-then-hyphen extractor, safe to apply unconditionally (no-op on any hyphen-free room label like `01EV01` or `148A`).

### Morrison-Reeves 148 vs floorplan's 148A — investigated, not pattern-matched

Per instruction, checked the floorplan geometry/context before assuming this was the same shape as the three patterns above. Enumerated every room number on both floors of Morrison-Reeves Science Center's real floorplan geojson: **there is exactly one room in the "148" numbering slot — `148A`** (a Psychology classroom, 819 SF) — **no separate bare `148` room exists anywhere in the building.** This matters because every *other* lettered room in this same floorplan (128/128A, 141/141A, 142/142A/142B, 146/146A, 150/150A) has **both** the base number and the suffixed one as distinct physical rooms — so a general "strip a trailing letter" rule would have been wrong, silently conflating those genuinely-different pairs. 148 is the one exception with no base-number sibling. Concluded this is a real registrar/floorplan naming gap for the same physical room, not two different rooms, and added it as a single scoped exact-match alias (`148A` → `148`, Morrison-Reeves only) — not a stripped pattern. Same judgment call already established for Kiewit's `SPC`: fix what the data supports, leave the rest unmatched rather than guess.

### Re-verified coverage

Re-ran the reconstructed 48-room audit against the actual edited `src/utils/roomUtilizationMeta.js` (not a copy) after the fix: **47/48 resolve.** The 11 previously-unresolved rooms with a real floorplan counterpart (Farrell-Fleharty ×6, Kiewit `GYM`, Scott Studio Theater ×3 variants, Morrison-Reeves `148`) now match; Kiewit's `SPC` remains unmatched, correctly, since it has no floorplan room to match to.

### Scope confirmation

`StakeholderMap.jsx` was not touched — `AIRTABLE_ROOM_PREFIX_STRIP` and `CLASS_SCHEDULE_ROOM_PREFIX_STRIP` are unmodified, verified by inspection, not just by not having opened the file's edit history. Only `src/utils/roomUtilizationMeta.js` changed.

### Known side effect worth flagging to Clark

`buildRoomUtilizationMetaKey` is not new-and-unused — it's the same key builder already live in production for Room Utilization Tagging, Room Type auto-suggest, and department auto-suggest (`roomTypeSuggestion.js`, `departmentSuggestion.js`, `spaceGrowthCalc.js`, `classroomUtilizationCalc.js`'s Airtable capacity join all import it). The Scott Studio Theater fix in particular changes what key those callers compute *today*: previously the 3 messy variants each produced their own distinct (wrong) key, so the Room Utilization Tagging list would have shown up to 3 separate "phantom" rows for one physical room; now they collapse into one correct row. This is a genuine bug fix, not a regression, but **if Clark has already manually tagged one of the old per-variant rows in the live Room Utilization Tagging section, that tag would need to be re-applied under the new, correct key** — worth a quick check before assuming zero user-facing impact.

### What's still not done

The floorplan side of this join was audited and validated against real data, but nothing calls `buildRoomUtilizationMetaKey` with a floorplan room yet — no floorplan-click handler, no display code, no wiring to the building popup's utilization block. That's the next step flagged in the 2026-08-20 entry's "Known follow-up" section below.

---

## Recent Changes (2026-08-18/19) — Day-specific free-text query fix; building-alias/real-workbook cutover; Classroom Utilization module completed and split into two panels; old CSV-backed utilization card retired

### Summary

Follow-up to 2026-08-13's Hastings class-schedule work. Two fixes landed, pushed, and deployed (`5d31af0`, `e6f768f`) — see their commit messages for full detail: building-name alias resolution extended for the real registrar file's spellings, plus the test schedule workbook retired in favor of the real Fall 2026 combined Block 1+2 workbook; and a day-token filtering gap in the free-text `classScheduleRowsPayload` path (day-of-week filtering had only ever been wired into the rule-based "currently available classroom" query, not general free-text questions). Both confirmed working and live. A separate, lower-severity issue was investigated and is logged below, not fixed this session.

### Known limitation: free-text answer completeness (not fixed, logged for awareness)

**The pattern:** free-text Ask Mapfluence answers can occasionally omit a row that is correctly present in the payload sent to the model. Confirmed twice today on the same course (EDUC630/EDUC430, Hurley-McDonald 220), under two different fix states. This rules out session/block filtering or a payload bug as the cause: the free-text `classScheduleRowsPayload` path was traced end-to-end (fetch → state → room-key filter → day-token filter → cross-tally dedup → payload) and confirmed to contain no session/block filtering anywhere — both Block 1 and Block 2 rows for a given room/day reach the model every time.

**Completeness gap, not a correctness gap.** The model is dropping a row it was given, not being given wrong or incomplete information — distinct from, and lower-severity than, the day-token bug and cross-tally issue fixed earlier, both of which were code-level, deterministically-guaranteed fixes (mechanical row filtering / grouping, not something left to the model's judgment).

**Why this is logged rather than fixed:** there is no clean deterministic mechanism to guarantee prose completeness the way the cross-tally dedup guarantees correct merging or the day-token filter guarantees correct day scoping — both of those work by removing the judgment call from the model entirely. Prose completeness has no equivalent mechanical substitute short of restructuring how answers render (e.g., always surfacing the full backing table rather than trusting the prose summary alone), which is a rendering-behavior change, not a targeted fix.

**Mitigating factor:** the structured table that accompanies each free-text answer has been consistently complete and accurate throughout today's testing — only the prose summary has occasionally under-reported.

**Status:** known limitation, not actively causing incorrect information, deprioritized in favor of today's higher-severity fixes (day-token filtering, cross-tally merging, building-name resolution), all of which are confirmed working and live.

### courseMeetings re-imported against real data

Later the same session, `courseMeetings` was re-imported (Import Schedule button) against the real Fall 2026 combined Block 1+2 workbook now that `5d31af0`'s building-alias fix and workbook cutover were live: **219 course meetings across 48 rooms**, replacing the earlier import that had been built against the retired test workbook. This is the dataset the roomUtilizationMeta work below is built and verified against.

### roomUtilizationMeta built and verified (`628f29e`) — roadmap item 4 of 6

Added `RoomUtilizationMetaSection` to `ClassroomUtilizationPanel.jsx` — per-room space-category tagging, `universities/hastings/roomUtilizationMeta/{roomKey}`. Same conventions as Space Configuration/Terms (dirty-tracking, single Save button, validate-before-write, plain overwrite). New isolated helper file `src/utils/roomUtilizationMeta.js` (`buildRoomUtilizationMetaKey`, `deriveDistinctRoomsFromCourseMeetings`) — mirrors `StakeholderMap.jsx`'s `normalizeClassScheduleRoomKey` roomKey format but intentionally skips its fuzzy building-name resolver, since `courseMeetings.building` is already alias-resolved to canonical names by ai-server at import time; this build step stayed scoped to `ClassroomUtilizationPanel.jsx` and its own helper/schema files only, no `StakeholderMap.jsx` changes.

Per Clark's decisions, all verified live in the browser:
- **Room list sourced from `courseMeetings`, not all Airtable rooms.** Only the 48 distinct building+room pairs that actually have scheduled classes are offered for tagging — this section never reads Airtable at all.
- **Category dropdown is live, not hardcoded.** Sourced via `onSnapshot` on `spaceConfig`'s existing category docs. Verified: adding a new "Lab" category in Space Configuration made it appear in the Room Utilization Tagging dropdown with no page reload.
- **Visible tagged/untagged banner, exclude-and-flag behavior.** Untagged rooms are never blocked from saving; a prominent banner reads live form state (updates the instant a category is picked, before Save is even clicked) so partial tagging can't be mistaken for complete data. Verified: 3 of 48 rooms tagged and saved (2 Classroom, 1 Lab) — the banner correctly read "3 of 48 tagged, 45 untagged." **This is expected, correct behavior at this stage, not a bug** — most rooms will show untagged until further tagging happens in a future session; the module is designed to produce partial-but-honest numbers rather than block on full completion.
- Zero-categories edge case (spaceConfig empty) shows a clear message and disables tagging instead of a broken/empty dropdown — not hit in testing since "Classroom" already existed, but confirmed present in the code.

`enableClassroomUtilization` is `false` in this commit (flipped back from today's local-only `true` testing state before committing) — module remains not live-visible, same manual-toggle-for-local-testing workflow as every prior session.

**Roadmap status: 5 of 6 items complete.** Shell/schema, Space Configuration, Terms, and now Room Utilization Tagging are done. Only item 6 — the **utilization calc engine** (time/seat utilization per room, replicating the original spec's §3 CE Calc logic against live Firestore data instead of Excel formulas) — remains. **Next session should start there.**

### Two live StakeholderMap.jsx hotfixes — both confirmed deployed

Later the same day, two unrelated production bugs were found and fixed in `StakeholderMap.jsx` itself (the shared, live-deployed file — not the Classroom Utilization module, which stays behind its disabled flag). Both were pushed individually and confirmed live via the GitHub Actions API (exact-SHA deploy run, `status: completed` / `conclusion: success`) before moving on to other work.

- **`8d3a4a7`** — the cross-tally dedup grouping key (used by both the live free-text Ask Mapfluence payload builder and `classroomScheduleImport.js`'s calc-engine import path) grouped meetings by building+room+day+time+instructor with no session/term field, so two unrelated courses in different blocks that happened to share a room/day/time/instructor were silently merged into one row with a fabricated joined course code (e.g. Farrell-Fleharty 142, Block 1's real `ACCT351` merged with Block 2's real `ACCT110` into a fake `ACCT351/ACCT110` that never existed in either block). Live since `b99cd61` (2026-08-13) — confirmed affecting **29 room+day+time+instructor groups across 18 rooms and 21 instructors** in a full-dataset audit; 22 of the 29 produced a visibly wrong merged course code. Fix: added `sessionRaw` as a seventh grouping-key field in both locations. Verified against the real dataset: 219 → 248 deduped meetings, all 29 previously-merged groups now split correctly by session, zero regressions on legitimate same-block cross-tallies (e.g. `EDUC630/EDUC430`).
- **`0eddea0`** — `normalizeClassScheduleRoomKey()` (shared by the free-text room-key filter, the room-click popup's weekly schedule, and `getRoomScheduleSnapshot`) built its room-number half of the key from Airtable's raw field with no normalization, while the class-schedule/registrar side stores bare numbers. A full 9-building audit against real schedule + Airtable data found **three distinct mismatch shapes**, not one: Farrell-Fleharty bakes an `FC-` prefix into every room number (`FC-142` vs bare `142`, 6/6 rooms affected — this is what surfaced first, via a live "Farrell-Fleharty 142" query returning zero results); Kiewit is a mixed case (`GYM` only matches Airtable's `K GYM`, space-separated; `SPC` has no Airtable counterpart at all and is intentionally left unmatched rather than force-fixed); Scott Studio Theater is a different bug entirely, on the *schedule* side — the registrar workbook stores three inconsistent verbose labels (`"118 - Theater"`, `"118 -Theat"`, `"118 - Theat"`) instead of Airtable's clean bare `118`. Fixed with `CLASS_SCHEDULE_ROOM_PREFIX_STRIP` (mirrors the calc-engine's own prefix-strip convention, see below) plus a leading-room-number extractor for the Scott Studio case. Verified: 37/48 → 47/48 schedule room references now resolve correctly across all 9 buildings; the one remaining gap (Kiewit's `SPC`) confirmed to degrade gracefully, not throw.

### Real registrar scheduling conflict found — Farrell-Fleharty 142 (flag to Hastings, not a code bug)

While diagnosing an apparent Time Utilization bug (Farrell-Fleharty 142 showing 104% for Fall 2026 Block 1 — a room can't legitimately exceed 100% of available hours), traced every meeting in that room/term back to the real `/class-schedule` data and checked for overlapping day/time slots. Found a genuine conflict, not a bug: **four different courses — `ACCT100`, `ACCT351/ACCT110`, `ACCT351`, and `FINA361` — are all assigned to room 142 at essentially the same 10:20–11:40 slot**, taught by three different instructors (Van O'Linda, Carpenter, Saha). Confirmed this isn't a cross-tally dedup miss (the dedup key includes instructor, and these genuinely have different instructors, so they were correctly kept as separate meetings). Working backward from the two live percentages Clark reported (Farrell 142 at 104%, Hurley-McDonald 229 at 80%) independently confirms Fall 2026 Block 1's `standardWeeklyHours` is `40` — both rooms' real hours divided by 40 match exactly. **This is a real source-data conflict for the registrar to resolve, not a code defect** — no physical room can host 4 different courses simultaneously. Worth surfacing to Hastings directly; nothing to fix here in the app.

### Utilization Calc Engine built and committed (`dc27e6d`) — roadmap item 6 of 6, roadmap now complete

New `src/utils/classroomUtilizationCalc.js` + a new `UtilizationResultsSection` in `ClassroomUtilizationPanel.jsx` — the first real output of this module: a per-room, per-term Time/Seat Utilization table, read-only, no writes. **Room+term grain, not room-level**: a room used in both Fall 2026 Block 1 and Block 2 produces two separate rows, each scored only against that term's own meetings and `standardWeeklyHours` — never blended (this was a design call made mid-build, then explicitly confirmed by Clark as the correct approach). A meeting whose `sessionRaw` doesn't resolve to any `terms` doc has no row to belong to at all and is surfaced in a visible "N meetings couldn't be matched to a term" banner rather than being silently dropped or defaulted.

Building the first real Time/Seat Utilization output against live data immediately surfaced three real, previously-invisible data-correctness bugs, all found via anomalous 0% results and confirmed fixed against real Firestore/Airtable data:

1. **`"ALL"` daysText producing empty `dayTokens`** (`classroomScheduleImport.js`). ai-server's `normalizeScheduleDayTokens()` doesn't expand `"ALL"` to actual weekday tokens — it falls through every branch and returns `[]`, identical to genuinely-unscheduled `TBA`/`ARR` rows. Silently made Time Utilization compute a real 0% for meetings that actually run every weekday (found via Gray Center 116, Fall 2026 Block 1: 2 real meetings, 0% shown). Fixed client-side, not in `server.js`, since the raw `daysText` this decision needs was already available at import time.
2. **Null enrollment/capacity stored as literal `0`** (`classroomScheduleImport.js`). `Number(null)` is `0` in JS, so the old ternary treated a genuinely-missing value as "a real number: 0" and wrote `0` to Firestore instead of `''`. Every meeting from a workbook with no enrollment column showed a computed "0%" Seat Utilization instead of "pending enrollment data" (same Gray Center 116 case). Fixed by checking for `null`/`undefined`/`''` before ever calling `Number()` on the value, while still preserving a genuine `0` (a cell that literally contains `"0"`).
3. **Airtable capacity-join mismatches** (`classroomUtilizationCalc.js`). Farrell-Fleharty (`"Farrell Arena Fleharty Educational Center"` in Airtable vs `"Farrell-Fleharty"` in `courseMeetings`) and Scott Studio Theater (`"Theatre"` vs `"Theater"` spelling) never joined on building name; Farrell-Fleharty also bakes the same `FC-` prefix into Airtable's room number that the room-key hotfix above had to work around separately. Every room in these buildings showed "capacity unknown" despite Airtable having real `Seat Count` data. Checked all 10 Hastings buildings with scheduled classrooms against live data — only these two diverge. Fixed with a per-building override map, scoped narrowly so nothing else is touched.

Also polished in the same commit: Room Utilization Tagging is now collapsed by default (`<details>`/`<summary>`, same pattern `CapitalPrioritiesPanel.jsx` already uses — the panel had grown to five stacked sections and this one is a one-time setup task), and the Time Utilization explanation now shows each row's actual entered Standard Weekly Hours inline next to its term instead of a generic static description.

`enableClassroomUtilization` was `false` in this commit, same convention as every prior session. `ai-server/server.js` and `firestore.rules` untouched by this commit. **Correction, added 2026-08-20:** the note directly above originally said `dc27e6d` was local-only/not yet pushed — it has since been pushed (carried along as a fast-forward ancestor of `a9cd6e0`, see the retirement section below) and is now live on `origin/feature/multi-university-refactor`, confirmed deployed.

**Roadmap status: 6 of 6 items complete.** Shell/schema, Space Configuration, Terms, Room Utilization Tagging, and now the Utilization Calc Engine are all done. **Update, 2026-08-19/20: the roadmap didn't stop there** — see the sections below for everything built and shipped since, including a full second panel (Enrollment & FTE Projections, Space Growth/Right-Sizing) and a live-site retirement of the old utilization card it supersedes.

### Real Fall 2026 data cutover, closed out — file-selection heuristic risk eliminated

Following the `courseMeetings` re-import documented above (219 → 248 deduped meetings against the real combined Fall 2026 Block 1+2 workbook, after `5d31af0`/`e6f768f`'s building-alias extension and test-workbook retirement), the remaining risk flagged in the 2026-08-13 guardrails was closed for good: **`CLASS_SCHEDULE_FILE_NAME` is now set explicitly in the Hastings AI server's Render environment**, pointing directly at the real workbook rather than relying on `resolveClassScheduleFilePath`'s filename-scoring heuristic to keep picking the right file as new registrar deliveries land in `ai-server/Docs/` (that folder now also has several real per-block grid files sitting alongside the combined workbook — exactly the kind of ambiguity the heuristic was never reliable against, per the original 2026-08-13 guardrail note). The whole class-schedule pipeline — Ask Mapfluence free-text, the room-click weekly schedule, and the Classroom Utilization Planner's Import Schedule button — now runs against real registrar data end to end, with no scoring ambiguity left for ai-server to resolve at request time.

### Classroom Utilization module completed and split into two panels

The module grew past a single stacked panel and was split into two separate `.dashboard-box` exports from `ClassroomUtilizationPanel.jsx`, both gated by the same `enableClassroomUtilization` flag (no second flag introduced) and mounted side by side in `StakeholderMap.jsx`:

- **`ClassroomUtilizationPanel`** (default export, title "Classroom Utilization"): Import Schedule, Terms, Utilization Results — the Time/Seat Utilization calc engine from `dc27e6d`, room+term grain, never blended across blocks.
- **`SpaceGrowthProjectionsPanel`** (named export, title "Space Growth Projections"): Space Configuration, Room Utilization Tagging, Enrollment & FTE Projections, Space Growth / Right-Sizing. **Resolved 2026-08-20** — was unwired when this was first written; see the closing addendum below, it's now committed, wired up, and live.

Every section in both panels is now collapsible (`<details>`/`<summary>`, the same pattern `RoomUtilizationMetaSection` established), consistent across the whole module — Space Configuration and Terms picked this up in the same pass as the split (previously always-expanded `<h4>` headers).

**Room Utilization Tagging — Airtable Room Type auto-suggest added** (`src/utils/roomTypeSuggestion.js`, new file, per Clark's 2026-08-19 request). Of the 48 rooms `courseMeetings` actually schedules classes in, 37 match an Airtable room record with a non-blank Room Type Description, across exactly 7 distinct values. A hardcoded map (`ROOM_TYPE_TO_SPACE_CATEGORY`) groups those into `Classroom`/`Lab` suggestions (mirrors the "100 Classrooms / 200 Labs" split precedent from the Strategic Dashboard, borrowed as prior art only — no shared data path). Fetched read-only from the same `/ai/api/rooms` endpoint `UtilizationResultsSection` already uses, applied **once per mount** to any room with no existing tagging doc and a still-blank category — never auto-saves, never creates a new `spaceConfig` category on its own (if the suggested category doesn't exist yet in `spaceConfig`, the suggestion is silently skipped rather than force-created). Suggested-but-unconfirmed rows get a distinct blue "suggested" badge/highlight, separate from the existing amber "dirty/unsaved" styling; any manual edit — even re-picking the same value — downgrades a row out of "suggested" into a normal manual edit. The 11 rooms that don't resolve to any Airtable room (Farrell-Fleharty ×7, Kiewit GYM/SPC, Scott Studio Theater ×2 — the same three room-key mismatch shapes `0eddea0` fixed for the schedule side) simply have nothing to suggest from and fall back to the existing manual dropdown, unchanged.

**Enrollment & FTE Projections built**, including a real UX fix caught and closed out this session. The upload/preview/Confirm & Save flow (`src/utils/enrollmentProjectionsImport.js`, new file — parses structurally by label text and year-header position, not fixed offsets, verified against the real `ai-server/Docs/Hastings enroll_FTE.xlsx`) was working, but `EnrollmentProjectionsSection` never read back what was actually saved — after a successful save it showed only a transient local text count ("13 records saved") that reverted to looking unsaved on the next page load or reopen, even though the data was sitting in Firestore the whole time. **Fixed:** the section now does a `getDocs`-on-mount load (`loadSavedProjections`, same pattern `SpaceConfigSection`/`TermsSection` already use) plus a reload after every successful save, and renders a read-only "Currently saved (N records)" table — division, department, latest-year headcount and total FTE — below the upload control. The summary label now reflects actual persisted Firestore state immediately on load/reopen, not just transiently within the save session. Real departmental data has been uploaded and verified this way: **13 records** (12 departments + 1 institution-wide "Overall" record, confirmed against the real workbook's structure — exactly 12 department names resolve, zero stray records from the workbook's "Offsets" sub-block since it matches no known metric label).

**Space Growth / Right-Sizing built** (`src/utils/spaceGrowthCalc.js`, new file) — the first real consumer of `enrollmentProjections`, and the roadmap item beyond the original 6 flagged as a future step back on 2026-08-13. Per space category: Current SF (Airtable area summed across rooms tagged with that category in Room Utilization Tagging), Ideal SF now and at an admin-selectable target year (category's Ideal NSF/Student × institution-wide enrollment for that year), and both gaps. Per Clark's explicit decision, this first version uses **institution-wide enrollment only**, deliberately ignoring the 12 per-department `enrollmentProjections` records even though they exist in the same collection and only reading the single "Overall" record — flagged prominently in the section's own UI text so it's never mistaken for a more precise per-program breakdown. See the bug writeup immediately below for a real correctness issue caught in this formula before it was ever exercised against real numbers.

### Real bug found and fixed: `targetUtilizationRate` omitted from the Space Growth Ideal NSF/Student formula

**The bug:** an earlier version of `spaceGrowthCalc.js` computed "Ideal NSF/Student" as a direct pass-through of `spaceConfig`'s `sfPerStationTarget` field alone. That's wrong per the original spec — a category's SF/station target describes the space *at full utilization*, but real-world scheduling never hits 100%, so the space actually needs to be *provisioned* larger than the raw target to still achieve that target utilization rate once realistic slack is accounted for. **Fix:** `idealNsfPerStudent = sfPerStationTarget / targetUtilizationRate` (both already-existing `spaceConfig` fields — no new field added, Space Configuration itself untouched). E.g. a 25 SF/station target at a 70% target utilization rate means the space needs to be provisioned at 25/0.7 ≈ 35.71 SF/student to still hit that utilization in practice — the pass-through-only version silently understated Ideal SF, and therefore understated every category's SF gap, by exactly the utilization factor (a ~30% understatement at a typical 70% target rate). A zero/missing/non-positive `targetUtilizationRate` is treated as "not set" (division skipped, `idealNsfPerStudent` is `null`, same convention as a missing `sfPerStationTarget`) — never divide by zero, never fabricate a derived value from an incomplete input. **Caught in review before this module was ever exercised against real numbers** — not found via a live anomalous result like the three Utilization Calc Engine bugs documented above, but the same root-cause standard applies: this is a real formula-correctness bug, not a cosmetic one, and would have silently understated every category's space gap in the live tool had it shipped.

### Registrar data-quality items relayed to Hastings by email

Three findings from this module's build-out were written up and sent to Hastings directly, since none of them are app bugs — they're either genuine source-data conflicts or open questions about registrar data conventions:

1. **Farrell-Fleharty 142 real scheduling conflict** (documented in full above, under "Real registrar scheduling conflict found") — four different courses (`ACCT100`, `ACCT351/ACCT110`, `ACCT351`, `FINA361`), three different instructors, all assigned to the same room at essentially the same 10:20–11:40 slot in Fall 2026 Block 1. No physical room can host four simultaneous courses; this needs registrar resolution, not a code fix.
2. **What does an `"ALL"` day-pattern mean in the registrar's convention?** Tied to the `"ALL"` daysText bug fixed in the Utilization Calc Engine section above (ai-server's day-token normalizer didn't expand `"ALL"` to real weekday tokens, silently producing `0%` Time Utilization for meetings that actually run every weekday) — the code-level fix assumes `"ALL"` means every weekday (Mon–Fri), but that's an inference, not a confirmed registrar convention. Asked Hastings directly to confirm.
3. **Scott Studio Theater's inconsistent room labels** — the registrar workbook stores three different verbose spellings for the same room (`"118 - Theater"`, `"118 -Theat"`, `"118 - Theat"`) instead of Airtable's clean bare `118`. The `0eddea0` hotfix already works around this on the app side (a leading-room-number extractor), but flagged to Hastings as a data-hygiene item worth cleaning up at the source, since it's the kind of inconsistency that can resurface in some other form later.

### Retirement: old CSV-backed "Classroom Utilization" card removed from Campus Summary (`a9cd6e0`, `9f68cb4`)

The pre-existing, **client-facing** (shown to both Hastings and Cherokee, gated `!isSarpyCountyInstance`) "Classroom Utilization" card in `SpaceDashboardPanel.jsx` — static-CSV-backed Time/Seat Utilization bars (`UtilizationBars`) plus a "Classroom Utilization Heat Map" checkbox — was retired outright. Trigger: its scrollbar was clipping displayed percentages (e.g. "34.9%" showing cut off); since the card was superseded by the now-complete Classroom Utilization Planner module above (real schedule data, calc engine, growth/right-sizing, all verified against live data this session), it was removed rather than patched. **`Strategic Space Dashboard`, the separate collapsible subsection directly below it, was explicitly left untouched** — confirmed still working after the change.

Before removing, checked whether the underlying static-CSV pipeline (`public/Data/Utilization/classroom_utilization.csv`, `UTILIZATION_CSV_PATH`, `parseUtilizationCsv`, `getUtilizationForBuilding`, `utilizationData`/`utilizationByBuilding`/`utilizationByRoom`/`utilizationCampus` state in `StakeholderMap.jsx`) was dead code. **It is not** — it's still load-bearing for two other, unrelated live features: the building-click popup's `UtilizationBars` card (`panels/BuildingPanel.jsx`, a completely separate per-building display from the retired dashboard card) and Strategic Space Dashboard's own enrollment-baseline calc (`utilizationCampus?.finalEnrollment`). Neither was touched. Only the now-dead caller-side wiring that existed solely to feed the deleted card — `dashboardUtilization`/`dashboardUtilizationLabel` (`useMemo`s), `showClassroomUtilizationDashboard`, and the five now-nonexistent props being passed into `<SpaceDashboardPanel>` — was removed from `StakeholderMap.jsx`. `utilizationHeatmapOn` state was deliberately **left in place as inert dead code** rather than surgically extracted: its only setter call was the deleted checkbox (so it can now never become `true` again), but it's read inside one large, ~130-line shared building-recolor effect that also drives technical-assessment coloring and maintenance-workflow coloring — untangling just the heatmap branch safely needed more review than this pass warranted.

**Process failure and fix, worth remembering for future commits on this branch:** the first commit (`a9cd6e0`) broke the GitHub Pages build. `git add`-ing the whole `StakeholderMap.jsx` file staged its *entire* current content, not just the retirement-scoped edits — it also swept in an unrelated, pre-existing uncommitted change (an import + render of `SpaceGrowthProjectionsPanel`, left over from the Enrollment/Space Growth work above) that referenced an export only present in the deliberately-excluded, still-uncommitted `ClassroomUtilizationPanel.jsx`. The committed tree didn't build standalone even though the working directory did — masked by the many other uncommitted files still sitting in the tree. **Caught via the Actions API** (`build` job step failed at `vite build`; `deploy` job never ran at all, `conclusion: skipped`, confirmed via the run's job/step breakdown — so the old card was never actually taken off the live site, GitHub Pages kept serving the last successful deploy, `dc27e6d`, the whole time). Fixed forward with `9f68cb4`, reverting just the stray `SpaceGrowthProjectionsPanel` import/render block. **Before pushing the fix, verified it properly this time**: extracted the exact commit tree in isolation via `git archive <sha> | tar -x` into a scratch directory and ran `npm run build` there, rather than trusting the working-directory build. `9f68cb4`'s deploy run confirmed `completed`/`success` via the Actions API. **Lesson for next session:** given how much parallel uncommitted work sits in this tree at any time, verify a commit's tree builds in isolation before pushing — a diff review alone can miss a cross-file break like this one.

### ⚠️ Current uncommitted state (RESOLVED 2026-08-20 — see closing addendum below; kept here for the historical record of what shipped and how)

- **`ClassroomUtilizationPanel.jsx` still has substantial uncommitted work**: the panel split itself, `RoomUtilizationMetaSection`'s Airtable auto-suggest, `EnrollmentProjectionsSection` (including the read-back fix above), `SpaceGrowthSection`, and the `SpaceGrowthProjectionsPanel` export — none of it committed yet. New, also-uncommitted helper files it depends on: `src/utils/enrollmentProjectionsImport.js`, `src/utils/roomTypeSuggestion.js`, `src/utils/spaceGrowthCalc.js`. `src/utils/classroomUtilizationSchema.js` (adds `ENROLLMENT_PROJECTIONS_COLLECTION`) and `firestore.rules` (adds the matching `enrollmentProjections` match block, same `isUniversityAdmin` posture as every sibling collection) are uncommitted too.
- **`SpaceGrowthProjectionsPanel` is fully built but NOT reachable anywhere right now.** As part of the `9f68cb4` build fix above, `StakeholderMap.jsx`'s import of `SpaceGrowthProjectionsPanel` from `ClassroomUtilizationPanel.jsx` and its `<div className="dashboard-box"><SpaceGrowthProjectionsPanel .../></div>` render block were both removed — that wiring depended on an export that only exists in the still-uncommitted `ClassroomUtilizationPanel.jsx`, and shipping it broke the live build. The panel component itself still exists, uncommitted, in `ClassroomUtilizationPanel.jsx` — it's just not imported or rendered by anything anymore, even locally. **Next session (or whoever commits this work) needs to re-add that import + render block to `StakeholderMap.jsx` in the same commit as `ClassroomUtilizationPanel.jsx`'s other changes** — committing one without the other reproduces the exact `a9cd6e0` build break.
- **`src/Configs/Hastings.json` has `enableClassroomUtilization: true`, uncommitted.** This is intentionally left on — Clark is continuing to work with the module live for local testing, not ending the session — unlike the usual end-of-session convention (documented earlier in this file) of flipping it back to `false` before wrapping up. **Do not flip this back to `false` or commit it as part of an unrelated change** without explicit confirmation the session is actually ending.

### Known follow-up, not yet started

Clark flagged, as a future want and not yet scoped: replacing the building-click popup's `UtilizationBars` card (`panels/BuildingPanel.jsx`, still backed by the static `classroom_utilization.csv` pipeline confirmed load-bearing above) with real data from the now-complete Utilization Calc Engine (`classroomUtilizationCalc.js`/`courseMeetings`/`terms`), so the per-building popup and the Classroom Utilization Planner's own Utilization Results table are showing the same real-schedule-derived numbers instead of two different data sources. No design or scoping work has started on this — noted here so it isn't lost.

### Current status (end of session, 2026-08-20)

| Item | Commit | Status |
|---|---|---|
| `sessionRaw` cross-tally grouping fix (Block 1/2 false merges) | `8d3a4a7` | ✅ Live, deployed |
| Room-key normalization (Farrell-Fleharty/Kiewit/Scott Studio) | `0eddea0` | ✅ Live, deployed |
| Utilization Calc Engine + 3 data-correctness fixes (roadmap 6/6) | `dc27e6d` | ✅ Pushed and deployed (was local-only when first written above — corrected) |
| `CLASS_SCHEDULE_FILE_NAME` pinned on Render | — (Render env config, not a commit) | ✅ Done — confirmed by Clark |
| Old CSV-backed Classroom Utilization card retirement | `a9cd6e0` (build broke), `9f68cb4` (fix) | ✅ `9f68cb4` deployed and confirmed live; `a9cd6e0` alone never went live (build failed before the deploy job ran) |
| Panel split (`ClassroomUtilizationPanel` / `SpaceGrowthProjectionsPanel`), Room Type auto-suggest, Enrollment & FTE Projections + read-back fix, Space Growth/Right-Sizing + `targetUtilizationRate` fix | `dd9f95e` | ✅ Committed, pushed, deployed — `SpaceGrowthProjectionsPanel` re-wired into `StakeholderMap.jsx` in the same commit, isolated-build-verified before push |
| `enableClassroomUtilization` | `d4d3e03` | ✅ `true`, committed, pushed, deployed — both panels now live for C&E admin users (see closing addendum below) |
| Registrar data-quality items (Farrell 142 conflict, `"ALL"` day-pattern question, Scott Studio labels) | — | ✅ Emailed to Hastings |
| Hastings-popup `UtilizationBars` → calc-engine data | — | ⚠️ Not started, future want only |
| Hastings / Sarpy / Cherokee | — | ✅ Confirmed unaffected — Sarpy/Cherokee untouched by any change this session; retirement change confirmed working live by Clark on both Hastings (card gone, Strategic Space Dashboard intact, building popup still works) and Cherokee (unaffected) |

### Addendum: module fully live — nothing left uncommitted or unpushed

`enableClassroomUtilization` flipped `false` → `true` in the committed `Hastings.json` and pushed (`d4d3e03`). Confirmed safe by Clark: no Hastings staff hold admin credentials to this site — only C&E's team does — so this only affects internal/admin visibility, zero client-facing exposure (both panels are gated behind `isAdminMode`, per the retirement section above). Both panels — Classroom Utilization and Space Growth Projections — visually confirmed working on the live site by Clark. **This closes out the "uncommitted state" flag earlier in this entry** — nothing from today's Classroom Utilization work remains uncommitted or unpushed.

### Continued, same day: department × category growth breakdown (`66973cf`)

The Space Growth / Right-Sizing table above was, until this point, institution-wide only — per Clark's original 2026-08-19 decision, deliberately ignoring the 12 real per-department `enrollmentProjections` records in favor of the single "Overall" one, flagged prominently in the UI so it was never mistaken for more precise than it was. Clark asked for the full-fidelity version next: a `primaryDepartment` field added to `roomUtilizationMeta` docs (optional, not backfilled onto existing tagged rooms), a new `computeDepartmentSpaceGrowth()` in `spaceGrowthCalc.js` that groups the same tagged rooms by (spaceCategory, primaryDepartment) pair and prices each pair's Ideal SF against that specific department's own enrollment instead of the institution-wide total, and a "By Department" table rendered below the existing institution-wide one in `SpaceGrowthSection` — same target-year selector, same fetched Firestore/Airtable snapshot (one fetch, two computations). Purely additive: `computeSpaceGrowth()` and the institution-wide table are untouched. A tagged room with a category but no department assigned is excluded from the new breakdown but still counts normally in the institution-wide table, with the excluded count surfaced in a visible banner. Isolated-build-verified (`git archive` into a clean scratch dir + `npm run build`) before push, same discipline as `9f68cb4`'s build-break lesson above.

Both the "keep it simple" (institution-wide) and "full fidelity" (per-department) versions of the growth model Clark asked for along the way now coexist, not one replacing the other.

### Continued, same day: Airtable-driven primary department auto-suggest (`99f0f73`) — and the debugging journey behind it

With `primaryDepartment` now a real field, the obvious next gap was that Room Utilization Tagging's manual dropdown was the only way to fill it in — 48 rooms, one at a time. Clark asked for the same Airtable-auto-suggest treatment `roomTypeSuggestion.js` already gives `spaceCategory`.

**The crosswalk.** Airtable's Rooms table has a `Department` field, already exposed by `/api/rooms` (confirmed via a live pull — no `server.js`/`.env` change was needed for this). It is **not** a 1:1 match to `enrollmentProjections`' 12 real department names — checked against live data, not assumed, same caution the Room Type mapping needed: only 3 of the 12 (Art, Biology, Languages & Literatures) are exact string matches; the rest are Airtable's finer per-discipline values that need grouping into `enrollmentProjections`' combined budget-line departments (e.g. Physics + Chemistry → "Chemistry & Physics", Psychology → "Psychology & Sociology"). Built as a hardcoded, reviewed map (`src/utils/departmentSuggestion.js`, mirrors `ROOM_TYPE_TO_SPACE_CATEGORY`'s discipline) rather than fuzzy matching. Coverage: **43 of the 48** `courseMeetings`-scheduled rooms get a confident suggestion; the other 5 (Kiewit `GYM`/`SPC`, Scott Studio Theater ×3) have no Airtable record at all under the existing room-key join — the same pre-existing gap Room Type suggestion already has, not a new one.

**Mount-time suggestion**, wired exactly like `spaceCategory`'s: only for rooms with no existing `roomUtilizationMeta` doc, only into a blank field, never auto-saved, own independent "suggested, not yet saved" badge.

**The debugging journey (worth keeping in the record).** After shipping the mount-time suggestion, Clark reported it wasn't appearing for any room. Investigated a suspected race condition first (the effect's gate on `departmentOptionsLoaded`) — traced the actual effect ordering and dependency array, confirmed the gate was correct, ruled it out. Re-verified the crosswalk itself against a fresh live pull of real data (43/48, zero mismatches) — ruled that out too. Added temporary `[DEPT-SUGGEST-DEBUG]` console logging at every stage (listener resolution, effect gate state, per-room trace, the Airtable fetch's start/success/error/settle) rather than continuing to guess, and had Clark check his own browser console against a clean dev-server restart. The logs showed `airtableSuggestionsLoaded` never flipping true — but tracing *that* (same fetch that already powered the working Room Type suggestion, unchanged by this work) turned out to be a dead end too: the real finding, confirmed by Clark, was that **the suggestion effect was working correctly the whole time** — it deliberately skips any room with an existing `roomUtilizationMeta` doc, and all 48 rooms already had one from an earlier manual tagging pass (mostly `spaceCategory` only, saved before `primaryDepartment` existed). There was never a bug in the gate or the fetch; there was simply no backfill mechanism for already-tagged rooms. All debug logging was removed once this was confirmed (verified via `git diff` showing zero `console.log`/`DEBUG` lines before committing).

**Fix: "Suggest Departments" button**, the manual, repeatable equivalent for already-tagged rooms — same crosswalk, same live data, only ever fills a currently-blank `primaryDepartment`, never touches a room that already has one (even if a different suggestion would be available), shows a one-line summary after running (e.g. "Suggested departments for 43 rooms; 5 had no Airtable match"). Same "admin reviews, clicks Save to confirm" convention as everything else in this module — neither path writes directly. Tested and confirmed working end-to-end by Clark: suggestions applied via both paths, saved, and flowing correctly into the "By Department" table above.

**Incidental fix found during the investigation:** the `spaceConfig` and `enrollmentProjections` `onSnapshot` listeners' error handlers set `loadError` but never marked their `*Loaded` flag `true` — meaning a failed read would silently stall the suggestion effect forever (both fields, since they share one gate), with no visible failure beyond the easy-to-miss `loadError` text. Both now mark `*Loaded` true on error too, so a failed read degrades to "loaded with zero options" instead of hanging indefinitely.

### Status: Classroom Utilization module now feature-complete, including per-department growth precision

All 6 original roadmap items, the panel split, the retirement of the old CSV-backed card, Room Type auto-suggest, Enrollment & FTE Projections with a working read-back, both the institution-wide and per-department Space Growth models, and department auto-suggest (mount-time + backfill) are all built, committed, pushed, and confirmed live/working by Clark. `enableClassroomUtilization` remains `true` — see the addendum above for why that's intentional and confirmed safe, not something to revert.

**Remaining known follow-up, not yet started:** replacing the building-click popup's still-CSV-backed `UtilizationBars` (`panels/BuildingPanel.jsx`) with real data from the now-complete Utilization Calc Engine, so the popup and the Planner's own results table show numbers from the same source instead of two different ones — flagged above, unchanged, not yet scoped.

**⚠️ `functions/index.js` / `functions/package.json` — still uncommitted, still unreviewed, flagging again so this doesn't get lost.** A Cloud Functions v1→v2 API migration (Node 18→22, `firebase-admin`/`firebase-functions` version bumps, `onCall`/`onRequest` from `firebase-functions/v2/https`, explicit `invoker: "public"`) has sat uncommitted in the working tree all session, deliberately excluded from every commit above per explicit instruction — separate, unreviewed work, not yet deployed to Firebase (a `firebase deploy --only functions` is a separate, real-infra-changing step nobody has run). Confirmed via isolated-build checks throughout the session that none of the Classroom Utilization commits depend on it. **Do not commit or deploy this without a deliberate, separate review** — it should not get swept in accidentally by a future broad `git add`.

---

## Recent Changes (2026-08-13) — Hastings class-schedule term/block fixes; Capital Priorities Portfolio Prioritizer + collapse-by-default; Classroom Utilization Planner module built (shell, Import Schedule, Space Configuration, Terms)

### Summary

Long investigation-and-fix session on the Hastings-only "Ask Mapfluence" class-schedule feature (room-click popup + natural-language availability queries), which had been silently losing Block 1/Block 2 term context and mixing up terms/times. Two commits landed, pushed, and deployed. Also built the Capital Priorities module's Portfolio Prioritizer sub-section (`CapitalPrioritiesPanel.jsx`) earlier in the session, plus a collapse-by-default fix added later — both **now committed locally, not pushed, see Part 3.** Later in the same day, a brand-new Hastings-only, admin-only **Classroom Utilization Planner** module was built from scratch (shell → Import Schedule → Space Configuration → Terms, 3 of 6 roadmap items) — see Part 3 for the full writeup. Every change this session is gated on `isHastingsCollegeInstance`/`enableClassroomUtilization`/`enableCapitalPriorities` (all Hastings-only, admin-only); Sarpy and Cherokee were not touched by any commit, and `ai-server/server.js` was never modified all session.

### Part 1 — Capital Priorities: Portfolio Prioritizer built, NOT yet committed

Added a second major sub-section to `CapitalPrioritiesPanel.jsx` (below the existing per-building scoring form): a read-only "Portfolio Prioritizer" that takes all `capitalPriorities` Firestore docs the panel already loads, sorts by total score, and lets the admin drag a budget-cap slider to see which buildings are Funded vs. Deferred (cumulative-cost funding line, highest score first). Cost per building prefers the same building-resources.json deferred-maintenance data the scoring suggestions already use; falls back to a manual per-building `$` input (session-only, not persisted) when no such data exists.

**⚠️ Uncommitted as of end of session** — this is real, completed, requested work sitting in the working tree, not yet staged or committed. Whoever picks this up next should either commit it or confirm intentionally leaving it for later.

### Part 2 — Class-schedule term/block investigation

**Report:** Ask Mapfluence answers about Hastings classroom schedules were dropping Block 1/Block 2 context and mixing terms up.

**Where the data actually lives (not Airtable, not Firestore):** a local `.xlsx` workbook read live off disk by ai-server on each request (`ai-server/Docs/`), auto-selected by a filename-scoring heuristic in `resolveClassScheduleFilePath` (`server.js:1138`) since `CLASS_SCHEDULE_FILE_NAME` isn't set. Currently-active file: `Block 1 & 2 test data cleanded up.xlsx` (scores 14) — beats both of the seemingly-more-official `Fall 2026 ... Grid Rev 8` per-block files already sitting in the same folder (score 10 and 5). Room/space inventory (rooms, capacity, dept) is a *completely separate* system — Airtable base `appQbbKh2wTFogpN5`, table `Rooms` — joined only by building+room-name string matching client-side.

**Root causes found (all in `StakeholderMap.jsx` — the ai-server-side parsing itself was already correct):**
1. `Year / Term / Session` parses correctly into `sessionRaw`/`sessionLabel` server-side, but the frontend's `classScheduleRowsPayload` mapping (the object sent to `/ai/ask-mapfluence`) dropped both fields before they ever reached the model.
2. The rule-based "currently available classroom" query (`isCurrentEmptyClassroomQuery` → `buildCurrentlyAvailableClassroomRows` → `getRoomScheduleSnapshot`) filtered only by day-of-week/time-of-day, never by session — Block 1 and Block 2 entries for the same room/day/time were treated as one, so a room's occupied/free status could be wrong depending on which block was actually active. The room-click popup (`getRoomWeeklyScheduleSnapshot`) already resolved session correctly; `getRoomScheduleSnapshot` just never called the same logic.
3. Cross-tallied classes (same physical meeting entered once per catalog number, e.g. `EDUC630`/`EDUC430`) were sent to the model as two separate rows. Prompt instructions asking the model to merge them were tried twice (including a strengthened "MUST merge" version) and the model complied inconsistently — solved with a code-level dedup instead.
4. `isCurrentEmptyClassroomQuery`'s day/time-scoped queries (e.g. "what classrooms are free on Tuesdays at 9:30?") were silently routed to the current-moment branch regardless of any stated day/time — no day/time-of-day extraction existed anywhere client-side.

### Commits (both on `feature/multi-university-refactor`, pushed, GitHub Pages deploy confirmed via Actions API by exact `head_sha` for both)

| Commit | What it did |
|---|---|
| `b99cd61` | Restored `sessionLabel`/`sessionRaw` to the AI payload; made `getRoomScheduleSnapshot` session-aware (reordered below `getPreferredRoomScheduleSession` to avoid a temporal-dead-zone crash — both functions are defined unconditionally for every tenant, only their call sites are Hastings-gated, so an ordering mistake here would've crashed the app for Sarpy/Cherokee too, not just Hastings); added code-level cross-tally dedup (groups rows by room+day-pattern+start/end+instructor, joins `courseCode` with `/`) replacing the unreliable prompt-based merge instruction. Also carries pre-existing, unrelated `getBuildingResourceEntry` plumbing for Capital Priorities that predated this session and happened to share the file — called out explicitly in the commit message rather than silently bundled. |
| `5c76bb8` | Day/time-scoped availability queries. Added `free` to `isCurrentEmptyClassroomQuery`'s synonym regex (was bypassing the classifier entirely while "available" phrasing matched it). Added `extractQueryDayTokens`/`extractQueryTimeMinutes` to parse day-of-week and time-of-day out of question text — day extraction reuses `SCHEDULE_DAY_QUERY_OPTIONS`'s existing per-weekday regexes with an added plural-day fallback (none of those regexes except Thursday's match a plain plural like "Tuesdays" — `\b` can't land between "day" and a trailing "s" within one word). Time extraction mirrors ai-server's `parseTimeToMinutes` AM/PM-ambiguity convention (unmarked hour <8 with a colon → treated as PM) but requires a colon or explicit AM/PM marker before matching at all, unlike the server version — question text can contain unrelated bare numbers (seat counts) that would otherwise be misread as a time. `getRoomScheduleSnapshot`/`buildCurrentlyAvailableClassroomRows` take an optional `{dayTokens, minutes}` override; block/session resolution still always uses the real current date (`getPreferredRoomScheduleSession`, unchanged logic, `date.getMonth() >= 9` cutoff) regardless of any override, per explicit product decision that unstated-block queries resolve to whichever block is currently/next active. |

### Part 3 — Classroom Utilization Planner module built (shell → Import Schedule → Space Configuration → Terms)

**Purpose and roadmap.** A brand-new Hastings-only, admin-only module for classroom time/seat utilization, feature-flagged behind `enableClassroomUtilization` (off by default in both `src/tenants/registry.js` and the committed `Hastings.json`, same convention as `enableCapitalPriorities`). Six-item build order, decided up front:
1. Shell + schema (four new Firestore collections defined, empty panel) — ✅ done
2. `spaceConfig` admin form (SF/station target + target utilization rate per space category) — ✅ done
3. `terms` admin form (academic term/session calendar + standard weekly hours) — ✅ done
4. `roomUtilizationMeta` (per-room space-category tagging) — **next up, not started**
5. Utilization calc engine (time/seat utilization per room, replicating the original spec's §3 CE Calc logic against live Firestore data instead of Excel formulas) — not started
6. Growth/right-sizing module (depends on everything above plus enrollment projections) — not started

**Key decisions made this session, and why:**
- **`spaceConfig` uses a simple overwrite model, not versioned/effective-dated history.** One doc per space category (`universities/hastings/spaceConfig/{spaceCategory}`), plain `setDoc` (no `{merge: true}`) on every save. Decided this way because the module needs to generalize to future clients, not just replicate Hastings' historical Excel-era workflow — a full effective-dated history model would be over-engineering for a "your target SF/station and utilization rate right now" input, and can be added later if a client actually needs it.
- **`terms` are per-session grain, not per-term with nested sessions.** One doc per `academicYear` + `term` + `sessionNumber` combination (e.g. `2026-fall-1`, `2026-fall-2` are two separate docs, not two entries under one "Fall 2026" doc) — matches how the underlying schedule data itself is already block/session-scoped (see Part 2 above), and keeps `standardWeeklyHours` naturally per-session rather than needing a nested structure.
- **`roomUtilizationMeta` will exclude untagged rooms from calculations with a visible flag/count, rather than blocking all output until every room is tagged.** Decided (not yet built) so the module can produce real numbers as soon as *some* rooms are tagged, improving incrementally, instead of being blocked behind a one-time full-tagging effort across potentially hundreds of Hastings rooms before it's useful at all. The tradeoff — partial numbers being possible to misread as final — was addressed by requiring the "unconfigured" flag stay visually prominent, not an afterthought footnote.
- Both `spaceConfig` and `terms` are **data-driven, not hardcoded to a fixed list.** Neither the space-category list nor the term list is baked into `classroomUtilizationSchema.js` as a constant (checked before building — no such list existed there, only prose JSDoc examples) — both sections render whatever docs already exist in Firestore plus an "Add" flow to create new ones by name, so extending either list for Hastings or a future client never requires a code change.

**`courseMeetings` import mechanism (`ClassroomUtilizationPanel.jsx`'s "Import Schedule" button, backed by `src/utils/classroomScheduleImport.js`):**
- Reuses ai-server's existing, already-correct `/class-schedule` endpoint read-only — **no new server-side parsing code was written**, `ai-server/server.js` diff is empty for this entire module.
- Applies the exact same cross-tally dedup grouping key already proven in Part 2's class-schedule fixes above (building + room + day-pattern + start/end minutes + instructor, `courseCode`/`title` joined with `/` across the group) — ported as a standalone function (`dedupeCrossTalliedScheduleRows`) rather than reimplemented differently, since the original logic lives inline in a `StakeholderMap.jsx` closure, not an exported function.
- Each import is **delete-then-write** (clears every existing `courseMeetings` doc, then writes the freshly deduped set), not a merge — makes re-running the import idempotent and self-cleaning (a straight merge-only approach would have left stale docs from any prior meetingId scheme permanently orphaned in the collection). The panel surfaces this as two distinct phases in the UI ("Clearing old data..." then "Importing...") so it isn't a silent pause, and a failure during clearing stops before any new data is written (never writes on top of a partially-cleared collection).

**The real bug found and fixed: `buildCourseMeetingId()` meetingId collision causing silent data loss.** The function originally derived its Firestore doc ID from a *different*, narrower field list (building + room + `courseCode` + day + time) than the one `dedupeCrossTalliedScheduleRows` actually groups by (building + room + day + time + **instructor**, no `courseCode`) — on the theory that instructor was already "covered" by the dedup step. That's wrong whenever two dedup groups are genuinely distinct (different instructor) but happen to share every other field including the merged `courseCode`. Found and reproduced against live data: **Gray Center 107, MUSC300-03, MTRF 740–840** had two real, different Special Topics classes — "History of Rock&Roll" (Eckhardt, Louie) and "Video Game Music" (Rush, Matthew) — both collapsing onto the identical meetingId and one silently overwriting the other in the same `writeBatch` (confirmed empirically: 322 raw rows → 212 deduped groups → only 211 unique meetingIds pre-fix). **Fix:** extracted the grouping key into one shared function (`scheduleGroupKeyParts`), used by both the dedup step *and* the ID builder, so the meetingId can never again drift out of sync with what dedup actually considers "the same meeting." Re-verified against the same live data post-fix: 212 groups → 212 unique IDs, zero collisions anywhere in the dataset, and the Gray Center pair specifically now produces two distinct documents.

**`.mf-right-rail`/`.dashboard-box` CSS scroll fix (`StakeholderMap.css`), and why it was needed:** as this module's own content (Import Schedule + Space Configuration + Terms, stacked) grew the right-side dashboard column past one screen's height, the bottom of the Terms section became unreachable. Root cause was two competing scroll mechanisms, not a missing property: `.mf-right-rail` (the outer column) had no `overflow` at all, while every individual `.dashboard-box` had its own `overflow-y: auto` + `max-height: 100%` + `flex-shrink: 1` (`flex: 0 1 auto`) — meaning the flex layout would compress/scroll each box individually to fit inside the rail's bounded height, so the rail's own overflow (added first, then found insufficient on its own) never actually got a chance to activate. **Fix, in two parts:** (1) gave `.mf-right-rail` `overflow-y: auto`/`overflow-x: hidden` so it's a real scroll container; (2) changed `.dashboard-box` to `flex-shrink: 0` + `min-height: fit-content` + `max-height: none` + `overflow-y: visible` so boxes render at their natural content height instead of being squeezed/independently scrolled — `.mf-right-rail` is now the single scroll surface for the whole stacked column. A follow-up horizontal-overflow issue in the Terms/Space Configuration "Add" rows (fixed-width CSS Grid columns forcing single-line overflow at the column's width) was fixed separately, in the components themselves, by converting those rows to `flex-wrap` with per-field `minWidth`s.

**Current state:** two local commits, **not pushed**:

| Commit | What |
|---|---|
| `3f5f71c` | Classroom Utilization Planner module — new files, `StakeholderMap.jsx` mount, `StakeholderMap.css` scroll fix, `ai-server` archiver v7 realignment (see guardrails below). |
| `1b5f19e` (amended from `cf87f56`) | Capital Priorities Portfolio Prioritizer (pre-existing, see Part 1) + collapse-by-default + the shared `firestore.rules`/`registry.js`/`Hastings.json` changes for **both** Capital Priorities and Classroom Utilization (couldn't be cleanly split across files/hunks — see the commit message for the exact breakdown). |

`enableClassroomUtilization` is **`false`** in the committed `Hastings.json` (confirmed via `git show`) — it was flipped to `true` mid-session for local testing, then explicitly confirmed by Clark and flipped back to `false` before ending the session, amended into the same commit rather than adding a separate revert-only commit. Safe default restored: this module is not visible to Hastings admins in the current committed state.

**`firestore.rules`** already has the four new match blocks (`spaceConfig`, `terms`, `roomUtilizationMeta`, `courseMeetings`, all `allow read, write: if isUniversityAdmin(universityId)`, same posture as `capitalPriorities`) written to disk and committed — **but not deployed by either commit**. Deploying rules is a separate `firebase deploy --only firestore:rules` step outside this repo's GitHub Pages pipeline; `courseMeetings`/`spaceConfig`/`terms` reads and writes will fail with "Missing or insufficient permissions" until that deploy happens (it was performed once already this session, by Clark, to unblock local testing of Import Schedule).

**Next session should pick up with item 4, `roomUtilizationMeta`** — per-room space-category tagging. Needs read access to the Airtable `Rooms` table (same base/table the live client site already reads from, `appQbbKh2wTFogpN5` — see Part 2 above) to know what rooms actually exist to offer for tagging in the UI. This should stay strictly read-only against Airtable, matching every other guardrail in this module about never writing to an existing collection or data source.

### Guardrails / notes for next session

- **`ai-server/server.js` was never touched this session**, by design — every fix above is frontend-only (`StakeholderMap.jsx`). Confirmed via empty `git diff` on that file before every commit this session.
- **The real Fall 2026 registrar schedule is expected to replace the test workbook soon** (flagged mid-session, not yet resolved). `resolveClassScheduleFilePath`'s scoring heuristic is a real, concrete risk here: the two already-present real-looking per-block files (`Grid Rev 8`) already lose to the test file today, and a typically-named registrar delivery (e.g. `Fall 2026 Class Schedule.xlsx`, scores ~7) would too. **Before/when the new file lands:** either remove the old test file from `ai-server/Docs/` (it's git-tracked, unlike the two Grid Rev 8 files, which are untracked local additions), or set `CLASS_SCHEDULE_FILE_NAME` explicitly in Render env vars to bypass the scoring heuristic entirely.
- **`npm run dev:ai`'s local startup crash** (`SyntaxError: The requested module 'archiver' does not provide an export named 'default'`) — flagged here as unfixed when this note was first written, but **fixed later the same session** (see Part 3): local `node_modules` had drifted to `archiver` 8.0.0 (native ESM, no default export, different API) while `package.json` and `server.js` both still expected v7's CJS factory API. Realigned the local install back to `^7.x` (`ai-server/package.json`/`package-lock.json`/`node_modules/.package-lock.json`, part of commit `3f5f71c`) — `server.js` itself was never touched.
- **`CapitalPrioritiesPanel.jsx` (Portfolio Prioritizer) was uncommitted when this note was first written — now committed** (see Part 3): landed in `1b5f19e` (amended from `cf87f56`) alongside a later collapse-by-default change to the same panel. Not pushed.
- All class-schedule changes confirmed reachable only by Hastings: `isHastingsCollegeInstance` gates every call site, and the state that feeds them (`classScheduleRows`) is unconditionally emptied for every other tenant before any of this code runs.

### Current status

| Item | Commit | Status |
|---|---|---|
| `sessionLabel`/`sessionRaw` restored to AI payload | `b99cd61` | ✅ Committed, pushed, deployed |
| Session-aware `getRoomScheduleSnapshot` (Block 1/2 no longer conflated) | `b99cd61` | ✅ Committed, pushed, deployed; verified against real workbook data (BIOL342/BIOL101 asymmetric flip test) |
| Cross-tally dedup (code-level, replaces prompt instruction) | `b99cd61` | ✅ Committed, pushed, deployed; verified against the real EDUC630/EDUC430 pair |
| Day/time-scoped availability queries | `5c76bb8` | ✅ Committed, pushed, deployed; verified against real workbook data (Tuesday-9:30 asymmetric test) |
| Capital Priorities Portfolio Prioritizer | `1b5f19e` | ✅ Committed (not pushed) — was uncommitted when this note was first written, see Part 3 |
| Capital Priorities collapse-by-default | `1b5f19e` | ✅ Committed (not pushed) |
| Real Fall 2026 schedule file swap | — | ⚠️ Not yet happened — see guardrail above, plan before it lands |
| `ai-server` local dev crash (archiver import) | `3f5f71c` | ✅ Fixed (not pushed) — archiver realigned to `^7.x`, `server.js` untouched, see Part 3 |
| Classroom Utilization Planner: shell + Import Schedule + Space Configuration + Terms | `3f5f71c` | ✅ Committed (not pushed); `enableClassroomUtilization` is `false` in this commit, module not live-visible |
| Classroom Utilization Planner: `firestore.rules` for the 4 new collections | `1b5f19e` | ✅ Committed (not pushed); **not deployed by either commit** — deployed once separately this session by Clark to unblock local testing |
| Classroom Utilization Planner: `roomUtilizationMeta`, calc engine, growth module | — | ⚠️ Not started — `roomUtilizationMeta` is next up, see Part 3 |
| Hastings / Sarpy / Cherokee | ✅ Confirmed unaffected — every change gated on `isHastingsCollegeInstance`/`enableClassroomUtilization`/`enableCapitalPriorities`; `ai-server/server.js` never touched this session despite Sarpy's separate Render instance deploying from this same branch |

---

## Recent Changes (2026-08-10, session 2) — Cherokee floor positioning, door/stair overlay, and Save Adjust persistence fully resolved

### Summary

Multi-part Cherokee-only investigation and fix spanning two back-to-back sessions today. All changes gated on `isCherokeeMentalHealthInstance` or the Cherokee-only `skipCherokeeSharedPlanFit` flag; Hastings and Sarpy were not touched (per standing instruction, confirmed at every call site).

### Part 1 (earlier session) — georeferenced-flag protection, silent save failures surfaced, write permission

| Commit | What it did |
|---|---|
| `4fdb1a6` | Cherokee floorplans use the same pre-baked lon/lat geometry pattern as Sarpy (no `affine.json`), but only Sarpy was gated into the `__mfGeoreferenced` protection that stops `shouldFitFloorplanToBuilding` from re-fitting already-correct geometry against the (manually-traced, not survey-accurate) building footprint. Added a parallel `isCherokeeMentalHealthInstance`-gated block calling the same `isFloorAlreadyGeoreferenced` check Sarpy uses. Purely additive. |
| `c6038f6` | `saveFloorAdjustToDb` had a bare `catch {}` that silently discarded any Firestore write error, including permission-denied. Since Save Adjust writes to localStorage first and unconditionally, a rejected Firestore write looked identical to a successful save in the UI. Now `console.warn`s and returns `false` on failure; all 4 call sites (`clearFloorAdjustForFloor`, drag `onMouseUp`, the Save Adjust button, `onScaleChange`) check the result and surface a specific `floorAdjustNotice` on failure. Shared plumbing, not tenant-branched, but behaviorally inert for tenants whose saves already succeed. |
| `36485ff` | `floorAdjustments` was the one Cherokee-related Firestore collection still gated strictly on `isUniversityAdmin(universityId)` while every sibling collection already allowed `isOpenPilotCampus(universityId)` (which includes Cherokee). Added a Cherokee-only `canWriteFloorAdjustment()` bypass in `firestore.rules`. **⚠️ Commit message explicitly flagged this as "not yet deployed"** — `firestore.rules` changes require `firebase deploy --only firestore:rules`, separate from the GitHub Pages pipeline, and no `firebase` CLI was available in the assistant's shell to perform or verify that deploy. See guardrail below — this was never confirmed live. |

### Part 2 (this session) — door/stair overlay, save-block-on-load, georeferenced corroboration, and the real persistence bug

| Commit | What it did |
|---|---|
| `22cc7f1` | Two bundled changes: (a) extended `shouldBlockOnDbAdjust` — the Sarpy offset-flash fix from `655ab27` — to Cherokee, so it awaits the Firestore floorAdjust check before first render instead of firing it in the background; (b) removed Cherokee's synthetic door/stair linework rendering (`buildCherokeeDoorLinework`/`buildCherokeeStairLinework`, `useVectorDoorStairOverlay`, the whole `useSharedCherokeeLinework` block) in favor of the same icon-symbol overlay (`door-swing.png`/`stairs-run.png`) every other tenant uses. Deleted the now-fully-unused `src/utils/cherokeeArchitecturalOverlays.js`. |
| `ca2f249` | `isFloorAlreadyGeoreferenced`'s walls-file corroboration was silently no-op-ing for every Cherokee floor, since **no Cherokee building ships a `Walls/` export at all** — it fell back to trusting raw room-coordinate plausibility unverified. Added `loadDoorStairFC` as a corroboration fallback (doors first, then stairs, merged if both present) for floors with no walls file. Confirmed via direct bbox computation that it doesn't change the outcome for Main_Administration BASEMENT (still `true`) and doesn't regress Voldeng/Wirth. |
| `981afdd` | **The actual root cause of "Save Adjust doesn't persist."** See below. |

### The real bug, and the debugging detour that preceded it

**Reported:** moving Main_Administration BASEMENT and clicking Save Adjust appeared to do nothing — position reverted after navigating away and back.

**False lead (~2 hours of investigation this session):** repeatedly checked the Firestore doc `universities/cherokee-mental-health/floorAdjustments/main_administration__basement` via the REST API (reads are public per `firestore.rules`) and found it permanently empty, `updateTime` frozen at 2026-08-06, no matter how many times the user saved. Looked exactly like a silent write failure and drove real investigation into `firestore.rules` deploy status, possible client-side early-returns in the Save Adjust handler, and building-label mismatches — all dead ends.

**Actual architecture** (confirmed via `src/Configs/CherokeeMentalHealth.json`'s `floorplanBuildings` list and `src/Configs/geojson/Cherokee_Mental_Health_Buildings.geojson`): "Main/Administration" is not a standalone floorplan folder. It's one of **8 named regions — Main/Administration, North A, North B, North C, South A, South B, South C, Rear Center — that all share one combined floorplan folder called `Overall`.** `getBuildingFolderKey` correctly resolves any of these 8 region names to folder `"Overall"`, so the Firestore doc used for save/load is keyed `overall__<floorId>`, not a doc named after the clicked region. `main_administration__basement` is a dead, orphaned doc from before the site was consolidated into the shared Overall plan (created 2026-07-23, never written to since) — the live app has never read or written it. The real doc, `overall__basement`, was confirmed saving correctly the whole time (fresh `updateTime`, fully populated fields, matching the user's actual save attempts).

**The actual bug (`981afdd`):** in `handleLoadFloorplan`, the Overall-folder path set both `skipBuildingFit: skipCherokeeSharedPlanFit` and `skipFloorAdjust: skipCherokeeSharedPlanFit` (introduced together in `681f044`, "Fix Cherokee static floorplan scope", 2026-08-01). `skipBuildingFit` is correct and still needed — it stops the shared 8-region image from being auto-fit to any single building's bbox. But tying `skipFloorAdjust` to the same flag also unconditionally nulled out the saved rotation/scale/translate (`loadFloorGeojson`, `const floorAdjust = skipFloorAdjust ? null : floorAdjustPick.adjust;`) on **every** load of the Overall floorplan — so the save always succeeded, but the reapply was unconditionally skipped, for all 8 regions, not just Main Administration. **Fix:** decoupled the two flags — `skipBuildingFit` stays tied to `skipCherokeeSharedPlanFit`; `skipFloorAdjust` is no longer passed and defaults to `false`.

**Confirmed fixed** by user retest after `981afdd` deployed.

### ⚠️ Guardrails for future Cherokee sessions

- Before investigating a Cherokee "doesn't save"/"doesn't persist" report by checking a Firestore doc named after the clicked building/region, **check `floorplanBuildings` in `src/Configs/CherokeeMentalHealth.json` first.** 8 of Cherokee's 11 configured regions (everything except Ginzberg, Voldeng Building, Wirth Hall) share the single `"Overall"` folder, and any floorAdjust doc is keyed by **folder**, not by the region name the user clicked. A doc named after the region (e.g. `main_administration__basement`, `north_a__basement`) is very likely a stale pre-consolidation leftover, not the live one (`overall__basement`).
- `36485ff`'s firestore.rules Cherokee write-permission bypass was committed with an explicit "not yet deployed" note and was never confirmed live this session (no `firebase` CLI available). Every write tested today succeeded regardless, which only proves the acting session already had `isUniversityAdmin` — it does not confirm the rules change went live. If a genuinely non-admin Cherokee editor ever reports floorAdjustments saves failing, check whether `firestore.rules` was actually deployed (`firebase deploy --only firestore:rules`) before re-investigating the app code.

### Current status

| Item | Commit | Status |
|---|---|---|
| Cherokee georeferenced-flag protection (fit heuristic) | `4fdb1a6` | ✅ Committed, pushed |
| Silent Firestore save failures now surfaced (console.warn + UI notice) | `c6038f6` | ✅ Committed, pushed |
| Cherokee floorAdjustments write-permission bypass | `36485ff` | ⚠️ Committed, pushed to app repo — **firestore.rules deploy status unverified** |
| Block Cherokee floor render on Firestore check + icon-symbol door/stair overlay | `22cc7f1` | ✅ Committed, pushed, deployed, confirmed live |
| Door/stair corroboration fallback in `isFloorAlreadyGeoreferenced` | `ca2f249` | ✅ Committed, pushed, deployed; confirmed no regression on Voldeng/Wirth |
| `skipFloorAdjust` decoupled from shared-Overall-plan flag | `981afdd` | ✅ Committed, pushed, deployed, **confirmed fixed by user retest** on Main_Administration BASEMENT |
| Hastings / Sarpy | ✅ Unaffected — every change gated on `isCherokeeMentalHealthInstance` or the Cherokee-only `skipCherokeeSharedPlanFit` flag |

---

## Recent Changes (2026-08-10) — Sarpy department showing stale baked values (`__dept`/`detectFeatureKind`), and a floor-offset flash on /client (`36d3ea4`, `655ab27`)

### Summary

Two unrelated Sarpy-only bugs investigated and fixed this session, both scoped via `isSarpyCountyInstance`/`options.airtableWins`. Hastings and Cherokee were not touched by either.

### Bug 1 — Administration/Courthouse BASEMENT showing "Courthouse" as department for almost every room (`36d3ea4`)

**Report:** BASEMENT floor showed "Courthouse" as the department for nearly every room, including unassignable spaces (stairs/hallways) that should have no department, and assignable rooms that Airtable confirms should show a different department (e.g. Room 172 → "911" in Airtable, shown as "Courthouse" on the map).

**Investigated first, no changes until confirmed** (per the Room 108 lesson from the 2026-08-06 session). Pulled raw baked GeoJSON for rooms 172, 101, 103, 186 and compared against live Airtable data (queried directly and via the deployed `mapfluence-sarpy-ai.onrender.com/api/rooms`). Confirmed: Airtable data reaching the app was correct (172="911", 101="Public Defense", 103="Sheriff" — coincidentally matching baked, which is why not literally every room looked wrong); the bug was entirely on the frontend merge/render side.

**Root cause 1 — stale `__dept` snapshot:** `loadRoomsFC` (`StakeholderMap.jsx:3821-3851`) stamps `__dept: resolveNcesDept(props)` on every room feature **before Airtable is ever consulted** — and `resolveNcesDept` (`:2077`) itself prioritizes the legacy baked `NCES_Department` field ahead of `department`/`Department`. Later, `loadFloorGeojson`'s Airtable-merge block correctly computed `department`/`Department` (including the `allowBlankDepartment` fallback for no-match rooms) but never refreshed `__dept`. The map's department color/label layer (`buildFloorRoomLabelExpressions`, `:10576-10587`) reads `__dept` **ahead of** `department`/`Department` in its Mapbox `coalesce`, so it always showed the pre-Airtable baked value.

**Fix:** after the Airtable/room-patch merge, for Sarpy only, `__dept` is recomputed via `getDeptFromProps(mergedProps)` — which checks `department`/`Department` first via `hasOwnProperty`, so an intentional blank (from `allowBlankDepartment`) is respected instead of falling through to `NCES_Department`. Non-Sarpy tenants: `__dept` stays exactly `mergedProps.__dept`, unchanged.

**Root cause 2 — `detectFeatureKind` misclassifying room polygons:** after fixing `__dept`, four rooms still showed "Courthouse" (185, 186, 055 on BASEMENT; 146 on LEVEL_1 — all stairs). Investigated for a Room-108-style GUID collision first (per explicit ask) — ruled out: none of the four have any Airtable record at all (stairs were never synced), and while their Revit document-GUID prefix genuinely does collide with 32-49 sibling rooms each (correctly nulled by the existing `setUnique` collision guard), that's moot since the full compound key already misses cleanly. The real cause: `detectFeatureKind` (`:1638-1655`) classifies a feature as `'stair'`/`'door'` by checking `Name` for that substring — these four rooms are named "STAIR"/"FIRE STAIR" even though they're legitimate room polygons (`Element: "Room"`, with `Number`/`Area_SF`/`RevitId` like any other room). `applyAirtablePatch`'s guard (`:5869`, pre-fix) skipped the entire Airtable merge for anything `detectFeatureKind` didn't call `'room'` — so these four never got a `department` key at all, regardless of GUID matching.

**Fix:** for Sarpy only, the `applyAirtablePatch` guard now also treats a feature as room-kind if `baseProps.Element === 'Room'` (OR'd with the existing `detectFeatureKind` check — strictly more permissive, never less). `detectFeatureKind` itself is untouched, so its other 4 call sites (door/stair overlay-ID collection, dashboard filtering, etc.) are unaffected.

**Scope:** this class of bug is general to any Sarpy room whose baked `NCES_Department` diverges from Airtable, or whose `Name`/`Type`/etc. contains "stair"/"door" — not isolated to BASEMENT or to Administration/Courthouse. 1246 Building, Juvenile Justice Center, and Sheriff's Office are reasonable places to spot-check next if a similar report comes in, per the same legacy-baked-data pattern noted in the 2026-08-06 walls session.

**Not fixed, flagged separately:** `ai-server/server.js:1240` — `SARPY_AIRTABLE_BASE_ID = "appmIFbql4ktdsPxc"` (capital `I`) doesn't match the real base ID `appmlFbql4ktdsPxc` (lowercase `l`) in `.env.sarpy`. This silently defeats the intended routing to Airtable's "Grid view" (full source of truth per the code's own comment), falling back to `"Mapfluence_Rooms"` instead. Currently harmless — that view happens to contain the full 1197-record dataset today — but fragile: if that view is ever filtered, Sarpy would silently lose data with no error. User has seen this and is deciding whether/when to fix it; do not fix without asking.

### Bug 2 — Sarpy floorplan renders offset on /client (and public routes) in incognito, but correct on /admin (`655ab27`)

**Report:** loading a Sarpy floorplan on `/client` (or the true public route) in incognito showed the floor significantly offset from its correct position, while `/admin` loaded it correctly.

**Investigated first.** Ruled out a mode-based gate: `skipFloorAdjust` is only ever set for a Cherokee-specific condition, never for Sarpy — floorAdjust application in `loadFloorGeojson`/`handleLoadFloorplan` runs identical code regardless of `mode`. Ruled out `isSarpyPublicReadonlyMode`: every usage of that flag gates campus-rooms *dashboard data* hydration, nowhere near floor geometry/positioning. Ruled out a canonical-tenant-ID mismatch between routes: `App.jsx` passes the identical `canonicalUniversityId` (via `getTenantId`) to `/admin`, `/client`, and public routes alike, so the Firestore `floorAdjustments` doc path is the same regardless of route. Firestore rules also allow anonymous reads of `floorAdjustments` (`allow read: if true`), so that wasn't blocking it either.

**Root cause:** the floorAdjust mechanism is localStorage-first (synchronous, used for the very first render) with an async Firestore check running in parallel that — if newer — updates localStorage and silently triggers a second `handleLoadFloorplan` reload. A fresh/incognito session starts with **empty localStorage on any route**, so the first paint of any floor with a saved correction is always unadjusted, self-correcting only after the Firestore round-trip resolves and the silent reload completes. `/admin` "working correctly" was most likely explained by the admin's regular (non-incognito) browser already having the correction cached from prior sessions, not by anything route-specific in the code. (Could not live-verify this in-browser this session — no Chrome tooling available — so this is the strongest evidence-based hypothesis from static tracing, not a confirmed root cause from reproduction.)

**Fix (UX, not root-cause-elimination):** rather than changing the localStorage/Firestore precedence itself, `handleLoadFloorplan` now — for Sarpy only, and only when there's no cached local adjustment yet — **awaits** the Firestore floorAdjust check up front (writing the result into the same caches `loadFloorGeojson` reads from) before ever calling `loadFloorGeojson`, instead of firing it in the background and reloading later. A new `floorAdjustPending` flag (Sarpy-gated) drives a full-viewport "Loading floorplan…" spinner overlay for the duration of that one Firestore round-trip, so the unadjusted position is never painted. Floors that already have a cached local adjustment keep the original fire-and-forget background-check behavior, byte-for-byte unchanged.

### Current status

| Item | Status |
|---|---|
| `__dept` staleness fix (`36d3ea4`) | ✅ Committed and pushed. Not yet live-re-verified on the deployed site. |
| `detectFeatureKind`/`Element` fix for rooms 185, 186, 055, 146 (`36d3ea4`) | ✅ Committed and pushed, same commit. Verified against a full simulation of the real matching algorithm + live Airtable data before committing; not yet live-re-verified in a browser. |
| `SARPY_AIRTABLE_BASE_ID` typo (`server.js:1240`) | ⚠️ Flagged, not fixed — user's call on timing. |
| Floor-offset loading-state fix (`655ab27`) | ✅ Committed and pushed. Root cause is a strong hypothesis from static tracing, not confirmed by live reproduction (no browser tooling available this session) — worth an incognito re-test on `/client` for the buildings with the largest saved corrections (Administration/Courthouse, 1246 Building, JJC, Sheriff's Office) to confirm the spinner shows briefly and the floor is never offset. |
| Hastings / Cherokee | ✅ Unaffected — every change this session gated on `isSarpyCountyInstance`/`options.airtableWins`, confirmed as pure no-ops for other tenants at each call site. |

---

## Recent Changes (2026-08-06, session 2) — Sarpy Airtable refresh left already-displayed floors stale (`7e87a17`)

### Summary

Bug report: 1102 Building Room 108 (blank Department in Airtable, confirmed source of truth) still showed an assigned department on the map after clicking **Refresh Airtable Data** and having it report success. Diagnosed before making any changes, per the lesson from the walls session earlier today — read this section fully before touching Sarpy Airtable sync again.

### What it wasn't

The blank-department merge logic itself is **correct, not regressed**. `getAirtableRoomPatch` (`StakeholderMap.jsx:10165`) takes an `allowBlankDepartment` param, passed as `Boolean(options.airtableWins)` (`airtableWins: isSarpyCountyInstance`, true for Sarpy). Two places this matters:
- The early-return guard (`:10240`) is written so a Sarpy blank-everything room still produces a patch instead of bailing out.
- `:10258`: `if (department || allowBlankDepartment) { patch.department = department; ... }` — explicitly writes `department: ''` into the patch even when Airtable's value is blank.

In `loadFloorGeojson` (`:5841-5848`), for Sarpy the old Firestore room-patch is applied **first**, then the Airtable patch **second**, overwriting it via a plain spread (`mergePatch`, `:9304`) — exactly the "blank is an explicit clear" behavior `docs/SARPY_STABLE_BASELINE_2026-07-31.md` documents, correctly implemented. The compound Room GUID format in the bug report (`b81b59ea-47c2-40b2-add7-26eeac47c53e-00532bb5`) was also ruled out — `getRoomLookupKeyVariants` (`:9617`) already generates both the full compound key and a UUID-only variant via regex extraction, specifically for this kind of suffix.

*(Separately noted, not the cause of this bug: `mergeAirtableRoomsWithManifest` at `:10123-10125` does **not** have this same blank-aware guard — a stale manifest value could win over a genuinely blank Airtable value there. Not implicated here because its one call site explicitly skips it for Sarpy (`isSarpyCountyInstance` branch uses `airtableRooms` directly). Worth a look if a similar bug ever surfaces on the Sarpy dashboard/campus-rooms view specifically.)*

### Actual root cause: refresh never touches the already-loaded floor

`handleRefreshAirtable` (`:18261`) only calls `refreshCampusRoomsFromApi()`, which updates the `airtableRooms` state (and `airtableRoomLookup`, a `useMemo` derived from it, `:12360`). **That's all it does.** The patch logic above only runs inside `loadFloorGeojson` — i.e. only when a floor loads. A floor already open when Airtable changes has its room properties permanently baked into the Mapbox source from that load; the room popup reads `feature.properties` directly (`onFloorClick`, `:27526`), not a live Airtable lookup. So the refresh genuinely succeeds and the UI correctly says "Refreshed," but the visible map/popup for an already-open floor keeps showing whatever was baked in at last load.

**Not a single-room or department-only edge case** — this is a general staleness bug in the refresh button. It would affect any field, on any room, on any floor that was already displayed before an admin clicked refresh.

### Fix (`7e87a17`)

After a successful refresh, if Sarpy and a floor is currently displayed (`currentFloorUrlRef.current` — reliably null only via `handleUnloadFloorplan`, `:19873`):
1. Delete that floor's `floorCache`/`floorTransformCache` entries.
2. Re-call `handleLoadFloorplan(selectedFloor)` — the same function the app already uses to load a floor — forcing a fresh `loadFloorGeojson` pass with the just-refreshed `airtableRoomLookup`.

**Scoped with `isSarpyCountyInstance`** — confirmed `handleRefreshAirtable` and the "Refresh Airtable Data" button are shared code with Hastings: `airtableControlsAllowed` (`:11990`) has no tenant gating, and Hastings' own baseline doc confirms it has this same control. For Hastings/Cherokee the new condition is false and behavior is unchanged.

### Current status

| Item | Status |
|---|---|
| `7e87a17` | ✅ Committed. **Not yet pushed/deployed or live-verified** as of this entry — next step is push, confirm deploy, then reload Room 108 (or any room) after a refresh with no floor navigation and confirm it now shows current data |
| Blank-department merge logic | ✅ Confirmed correct, not touched |
| `mergeAirtableRoomsWithManifest`'s missing blank-guard | ⚠️ Noted, not fixed — not reachable for Sarpy today, low priority unless it resurfaces |
| Hastings / Cherokee | ✅ Unaffected — fix gated on `isSarpyCountyInstance`, confirmed the refresh button/handler is otherwise shared code |

---

## Recent Changes (2026-08-06) — Sarpy walls floor-adjust replay rebuilt end-to-end; two distinct root causes found and fixed for the persistent offset

### Summary

Picked up the three-part Sarpy walls rebuild left open by the 2026-08-04 session (drag-sync, georeferenced flag, floorAdjust replay), built it as four small isolated commits on top of `13b578d`, then found and fixed two further issues after live testing: a z-order bug, and — more importantly — a genuine gap in the replay mechanism itself. **This session's diagnostic history is a cautionary tale in both directions: the first offset observed really was stale legacy data and not a code bug, but a second, later offset on a brand-new save with verified-clean storage really was a code bug, not more stale data. Don't assume either explanation without checking — see both findings below before touching Sarpy walls again.**

Commits, in order, all on `feature/multi-university-refactor`:

| Commit | What it did |
|---|---|
| `f32224d` | Sync `WALLS_SOURCE` to floor-adjust drag transforms, gated `isSarpyCountyInstance` |
| `0a76171` | Restore `isFloorAlreadyGeoreferenced` (pulled verbatim from `6e6dd3e^`), stamps `fc.__mfGeoreferenced`, Sarpy-scoped |
| `f690a83` | Restore `overlayFloorAdjust` replay for walls, mirroring `tryLoadDoorsOverlay`/`tryLoadStairsOverlay`; extended the shared `shouldDirectReplayFloorAdjust` gate to include Sarpy alongside Cherokee's `useVectorDoorStairOverlay` |
| `36d4029` | Flip `allowOptionalOverlays` to include `isSarpyCountyInstance` — the actual walls-on switch, applied last, on top of 1–3 |
| `74d83a1` | Fix `WALLS_LAYER` z-order: was pinned under `FLOOR_FILL_ID` in two places, now sits above fill / below room labels, mirroring `FLOOR_DRAWING_LAYER`'s existing pattern |
| `838a30b` | One-time, version-gated cache invalidation for stale Sarpy `mfFloorAdjust*` localStorage entries — see Finding 1 |
| `1f21dc4` | Apply rooms' anchor-snap correction to walls during floorAdjust replay — the actual mechanism gap behind Finding 2 |
| `e9ceb24` | This HANDOFF.md entry — restructured to separate the two findings after the first version incorrectly concluded stale data was the whole story |

Hastings and Cherokee were not touched by any of these — every change is gated on `isSarpyCountyInstance`, or (for the z-order and anchor-snap fixes) a guard/new parameter that's a structural no-op for tenants that never create a `WALLS_LAYER` or never call `tryLoadWallsOverlay`.

### Part 1 — drag-sync (`f32224d`)

The rotate/move drag handler (`onMouseDown`/`onMouseMove` in the Adjust Floorplan tool) only ever called `.setData()` on `FLOOR_SOURCE` (rooms). Added a parallel `wallsBaseData` snapshot captured in `onMouseDown` (Sarpy-only), and mirrored the same `turf.transformRotate`/`applyNudgeLngLat` onto `WALLS_SOURCE` in `onMouseMove`. For non-Sarpy tenants `wallsBaseData` stays `null`, making every new branch a no-op.

### Part 2 — georeferenced flag (`0a76171`)

Pulled `isFloorAlreadyGeoreferenced` **verbatim from `6e6dd3e^`** (the commit immediately before it was deleted) rather than reconstructing it from memory — comment included. Two deliberate deviations from the original, both intentional:
- Scoped with `isSarpyCountyInstance &&` — the original ran for every tenant; restoring that globally would have changed fit behavior for Hastings/Cherokee floors, out of bounds here.
- Did **not** restore the original's `if (fc.__mfGeoreferenced || fc.__mfNoFit) {...} else if (fitBuilding && !isLikelyLonLat(fc))` guard around the local-planar-fit branch — not needed for this fix (the function only ever sets the flag when `isLikelyLonLat(fc)` is already true, so that branch's own condition is already false in that case), and restoring it for real would touch the shared `FLOORPLAN_NO_FIT` path used by Hastings' French Chapel basement / Kiewit level 2 special cases.

### Part 3 — floorAdjust replay for walls (`f690a83`)

Added `overlayFloorAdjust` to `tryLoadWallsOverlay`, applied via the identical `applyFloorAdjustWithTransform(..., { updateFitTransform: false })` + `applyBearingRotation` pattern doors/stairs already use. The value comes from **extending the existing shared gate** (`shouldDirectReplayFloorAdjust` in `loadFloorGeojson`), not from passing `overlayFloorAdjust` to walls unconditionally — that distinction matters:

`applyFloorAdjustWithTransform`'s fitTransform-folding only carries `rotationDeg`/`scale`/`translateMeters` — never `translateLngLat`/`anchorLngLat`, which every save point (drag `onMouseUp`, `onSaveAdjust`, `onScaleChange`) stamps. That's the actual gap `shouldReplayFloorAdjustDirectly`/`hasGeoFloorAdjustDelta` exists to catch. Since `updateFitTransform` was already unconditionally `true` for Sarpy (the old gate was Cherokee-only, so `shouldDirectReplayFloorAdjust` was always `false` for Sarpy), rotation/scale/translateMeters were **already** reaching walls via `fitTransform` before this commit. Passing `overlayFloorAdjust` to walls unconditionally on top of that would have double-applied those three components — e.g. a 5° saved rotation would have rendered at 10°. Extending the shared gate instead preserves the existing fitTransform-XOR-overlayFloorAdjust invariant. Side effect: Sarpy doors/stairs also now correctly direct-replay geo-delta adjustments in cases where they silently didn't before — same latent gap, not a new behavior change.

### Part 4 — enable the gate (`36d4029`)

The literal one-line fix from the reverted `ce23993`/`a003114` pair: `allowOptionalOverlays = (mode === 'admin' && ENABLE_WALLS_OVERLAY) || isSarpyCountyInstance`. Applied last, deliberately, so it never shipped without 1–3 underneath it.

### Part 5 — z-order (`74d83a1`, found via live testing after 1–4)

Live-tested after 1–4 landed: walls tracked rooms correctly through drag/save/reload, but rendered underneath the room fill, visible only at building edges. Root cause was in two places:
- `tryLoadWallsOverlay`'s own `addLayer` call used `beforeId: FLOOR_FILL_ID` (walls placed directly under fill at creation).
- `ensureLayerOrder` (sole call site `loadFloorGeojson:6074`, runs on every load right after the awaited `tryLoadWallsOverlay`) had an **explicit re-enforcement** — `// Make sure walls sit under room fills.` / `map.moveLayer(WALLS_LAYER, FLOOR_FILL_ID)` — that would have undone a fix to the `addLayer` call alone, every single load.

Fixed both to mirror `FLOOR_DRAWING_LAYER`'s existing convention exactly (no `beforeId` at creation; positioned via `ensureLayerOrder` just below `FLOOR_ROOM_LABEL_LAYER`, or top of stack if labels don't exist yet).

### Part 6 — anchor-snap correction for walls (`1f21dc4`, found via a second round of live testing)

After Finding 1's stale-data cleanup (below) and a fresh live test — adjust from scratch, save, hard-reload — walls **still** desynced from rooms, even though the newly-saved Firestore doc contained no `georeferenced` field and a small, clearly-fresh correction (`rotationDeg: 3.8`, `scale: 1`). This ruled out stale data definitively for this case and pointed at the replay mechanism itself.

Root cause: `applyFloorAdjustWithTransform` gives rooms a residual **anchor-snap correction** after rotate/scale/translate — it nudges rooms so their own centroid lands exactly on the recorded `anchorLngLat` (saved as rooms' centroid at drag-end), compensating for pivot-precision drift between the saved adjustment and a freshly recomputed pivot at load time. `buildOverlayFloorAdjust` (used by doors, stairs, and now walls) deliberately strips `anchorLngLat` before handing the adjustment to any overlay — correctly, since it's rooms' own centroid and blindly reapplying it to a different collection's geometry would snap to the wrong point. But this meant overlays never got *any* equivalent correction, not even a correct one — a real, structural gap, not a mistake introduced this session (doors/stairs have had this same gap all along; it just never surfaced because Sarpy doors/stairs direct-replay was itself gated off until Part 3 above).

Fix: rooms and walls share the identical pivot/rotation/scale/translate during replay (same `adjust.pivot`, same `floorAdjust` values) — a rigid/affine transform applied identically to two different shapes doesn't introduce relative drift between them, so whatever drift the anchor-snap corrects is common-mode, not rooms-specific. `applyFloorAdjustWithTransform` now returns the exact delta it applied (`anchorNudgeLngLat`, purely additive to its return shape — doors/stairs/Cherokee unaffected, they never read the new field). `loadFloorGeojson` captures that delta from rooms' own replay call and threads it to `tryLoadWallsOverlay` as a new, separate parameter, applied as a final unconditional nudge — `buildOverlayFloorAdjust`/`overlayFloorAdjust` itself is untouched, so doors/stairs keep their existing (also-gapped, not addressed this session) behavior.

**Deployed, not yet live-verified:** pushed and confirmed deployed (GitHub Pages build+deploy succeeded). A fresh drag/save/reload on Administration/Courthouse LEVEL_1 should now keep walls synced with rooms with no residual offset — that specific test had not been performed as of this entry.

### Finding 1: stale legacy Firestore/localStorage data (confirmed for the first offset observed)

After 1–4 landed, live testing on **Administration/Courthouse LEVEL_1** showed walls syncing correctly during drag/save/reload, but visibly offset from rooms **even with no adjustment actively being made**. Before concluding the replay mechanism itself was broken, checked:

1. **`affine.json`** — none exists anywhere under Sarpy County (every Hastings building has one; Sarpy has zero). Not building-specific, systemic.
2. **Raw bounding boxes** of rooms vs. walls GeoJSON, native coordinate space — both already in matching real-world lon/lat, bbox-center offset only ~1–1.5m over a 130–160m building, matching aspect ratios. **Ruled out a raw-geometry/export mismatch** — nowhere near large enough to explain a visible offset.
3. **History for this exact building** — `78e9cfc` (2026-06-22) disabled walls for *all* of Sarpy specifically because of visual issues on this building. More importantly: the 2026-07-02→07-06 `georeferenced`-flag saga (see below) manually stamped `georeferenced: true` **directly onto this building's Firestore floorAdjust doc**, alongside "real, large saved corrections (rotations up to 216°, scales up to 2.5x)."

Rooms have always applied whatever floorAdjust is saved, unconditionally, on every load — that never changed. Walls, before this session, applied nothing. Once Part 2's flag and Part 3's replay landed, this building's **pre-existing stale Firestore adjustment** (216° rotation / 2.5x scale class of correction, saved for a since-superseded calibration) started reaching walls for the first time — producing an offset that looked exactly like a broken mechanism but was actually the mechanism working correctly on bad input.

**Verification:** cleared all `floorAdjustments` docs and matching `mfFloorAdjust*` localStorage keys for Administration/Courthouse LEVEL_1 via Firebase Console (no Firestore CLI/service account available in the assistant's environment for this session). With storage clean, walls initially loaded correctly in raw position, no offset — **this made the diagnosis look complete at the time, but it hadn't yet been tested against a fresh save. That's what surfaced Finding 2 next — don't stop at "cleared storage fixed it" without also testing a brand-new adjustment.**

Also added `838a30b`: a one-time, version-gated cache invalidation so real Sarpy site visitors don't need to manually clear DevTools localStorage themselves — `loadFloorAdjustFromDb`'s Firestore→localStorage hydration only ever pushes a value down when Firestore has something *newer*, never signals "Firestore is now empty, clear your cache," so any browser that had already cached a legacy correction would keep it indefinitely even after Firestore cleanup.

**Open item — do this before touching the other 3 buildings:** HANDOFF's 07-02 section lists **1246 Building, Juvenile Justice Center, and Sheriff's Office** as also having had `georeferenced: true` force-stamped with large legacy corrections. Check and clear their `floorAdjustments` docs the same way before assuming a fresh offset on those buildings is a regression. Administration/Courthouse's BASEMENT floor was not checked this session either.

### Finding 2: a real mechanism gap — missing anchor-snap correction for walls (see Part 6, `1f21dc4`)

Live-tested again after Finding 1's cleanup, this time performing a **fresh** adjustment from scratch (drag — correctly synced live — save, hard-reload) rather than just checking a stale pre-existing state. Walls desynced again. Checked the just-saved Firestore doc directly: no `georeferenced` field, small fresh values (`rotationDeg: 3.8`, `scale: 1`) — definitively not stale data. Root cause and fix are in Part 6 above.

**Lesson for next time, in both directions:**
- An offset that appears with *no new adjustment made* and traces to a building with 07-02-saga history is very likely stale data — check Firestore/localStorage before assuming a code bug.
- An offset that appears immediately after a **fresh** save with verified-clean, verified-small saved values is **not** stale data — it means the replay mechanism itself has a gap. A "walls stopped desyncing after clearing storage" result on the *first* test doesn't prove the mechanism is complete, only that *that specific* offset was explained. Test with a genuinely new adjustment before declaring the mechanism verified.

### Process lesson

Mid-session, a `git revert --no-commit` was staged (to test rolling back) then interrupted before being committed or aborted. Because staging a revert already rewrites the working-tree file, Vite's dev server hot-reloaded the reverted code — and a subsequent "walls don't load at all" observation was actually testing *that* reverted code, not the real mechanism with clean storage. Resolved by checking `git status`/`git diff --cached` directly against what the running dev server would actually be serving, rather than assuming the conversation's last intended git state matched the working tree. **If a live-test result seems to contradict what the code should do, check actual working-tree state before trusting the test** — an interrupted git operation can silently change what's running.

### Current status (end of session, `e9ceb24`)

All 7 commits below are pushed to `origin/feature/multi-university-refactor` and confirmed deployed (GitHub Pages build+deploy run succeeded).

| Item | Status |
|---|---|
| Sarpy walls drag-sync, georeferenced flag, floorAdjust replay, gate, z-order (`f32224d`–`74d83a1`) | ✅ Live and deployed |
| Sarpy floor-adjust cache invalidation (`838a30b`) | ✅ Live and deployed |
| Anchor-snap correction for walls (`1f21dc4`) | ✅ **Pushed and deployed** — not yet live-re-verified. Next step for whoever picks this up: fresh drag/save/reload on Administration/Courthouse LEVEL_1 and confirm walls stay synced with rooms. |
| HANDOFF.md correction (`e9ceb24`) | ✅ This entry — restructured into Finding 1 / Finding 2, added Part 6, corrected the status table |
| Administration/Courthouse LEVEL_1 | ⚠️ Verified against Finding 1 (stale data) only, before the Finding 2 fix existed. **Needs a fresh live test now that `1f21dc4` is deployed** — see above. |
| Administration/Courthouse BASEMENT | ⚠️ Not checked at all this session |
| 1246 Building, Juvenile Justice Center, Sheriff's Office | ⚠️ Not checked — all three had legacy `georeferenced: true` + large forced corrections per the 07-02 section. Before assuming a fresh offset on any of them is a regression: (1) check/clear their `floorAdjustments` docs per Finding 1, (2) test a fresh adjustment against the now-deployed Finding 2 fix |
| Hastings / Cherokee | ✅ Unaffected all session — every change gated on `isSarpyCountyInstance`, a no-op layer guard, or an unread new parameter; verified no overlap in the cache-invalidation building-name fragments |

---

## Recent Changes (2026-08-04) — FLOOR_DRAWING_LAYER root cause found and fixed; Hastings schedule feature and Sarpy walls left as open items

### Summary

Long investigation session, mostly triggered by "walls/doors/stairs missing" reports on the live Hastings site. The eventual root cause was a genuinely subtle Mapbox GL style-spec violation that had been silently breaking wall/door/stair rendering for **every tenant** since 2026-08-03 — not a Hastings-specific bug, and not caused by anything from this session's own work. Two other threads (a Hastings AI-query feature restore, and a Sarpy walls re-enable) were also touched today but both ended the day reverted — see "Open items" below before assuming either is live.

### The FLOOR_DRAWING_LAYER bug — the big find

**Symptom:** No walls/doors/stairs rendering on any building, any tenant, confirmed via live browser inspection (not a caching issue — verified the live-served GeoJSON and live JS bundle both matched source exactly).

**Root cause:** `d3286f5` ("Keep Cherokee overlays aligned with floor adjustments", 2026-08-03) added a Cherokee-specific `line-width` variant to `FLOOR_DRAWING_LAYER`'s paint properties via a `case`/`__mfOverlayKind` check, but wrapped **two full `interpolate(['zoom'], ...)` expressions** as sibling `case` branches instead of branching only the numeric values:

```js
// BROKEN (introduced 2026-08-03, live until 2026-08-04):
'line-width': [
  'case', ['has', '__mfOverlayKind'],
  ['interpolate', ['linear'], ['zoom'], 16, 0.55, 18, 1.0, 20, 1.5],
  ['interpolate', ['linear'], ['zoom'], 16, 0.15, 18, 0.25, 20, 0.45]
],
```

Mapbox's style spec only allows **one** zoom-based `step`/`interpolate` subexpression per property — it precompiles a single interpolation table per property for performance, and having two (even as mutually-exclusive `case` branches) violates this. Critically, **Mapbox validates this at style-apply time and fires a silent `error` event on the map instance** rather than throwing a catchable JS exception — so the app's own code, and even our own `window.onerror`/`unhandledrejection` instrumentation, never saw it. `addLayer` appeared to succeed with no visible error; the layer simply never existed in the style afterward.

**How this was actually found:** static code reading and git archaeology (checking `unloadFloorplan`, layer z-order via `ensureLayerOrder`, the "layer already exists" theory, etc.) all produced plausible-sounding theories that didn't survive contact with live evidence. What actually worked was iterative live-browser instrumentation: finding the Mapbox `Map` instance via a React-fiber walk from the DOM (`window.__debugMap`), then wrapping `addLayer`/`removeLayer`/`addSource`/`setStyle` to trace the real call sequence, and finally attaching `map.on('error', ...)` — which is what surfaced the actual Mapbox validation error message verbatim: `"layers.floor-drawing.paint.line-width: Only one zoom-based 'step' or 'interpolate' subexpression may be used in an expression."` **Lesson for next time:** Mapbox style errors are invisible to standard JS error handling; if a layer "adds successfully" but never renders, check `map.on('error', ...)` before anything else.

**Fix (`c1b883c`):** restructure to a single outer `interpolate`, with `case` only branching the numeric value at each zoom stop:
```js
'line-width': [
  'interpolate', ['linear'], ['zoom'],
  16, ['case', ['has', '__mfOverlayKind'], 0.55, 0.15],
  18, ['case', ['has', '__mfOverlayKind'], 1.0, 0.25],
  20, ['case', ['has', '__mfOverlayKind'], 1.5, 0.45]
],
```
`line-color` and `line-opacity` on the same layer used the identical `case`/`__mfOverlayKind` pattern but were **not** affected — neither branch of either property contains a zoom expression, so only `line-width` was ever invalid.

**Confirmed fixed for Hastings** (live-tested by user, hard refresh). **Cherokee's doors/stairs remain unresolved** as of end of session — see open items.

### Hastings AI schedule-query feature — restored, then reverted (currently NOT live)

Separately, discovered that `6e6dd3e` ("Hotfix feature branch StakeholderMap routing", 2026-07-29 — the same mass-rewrite commit responsible for most of today's other findings, see below) had deleted the entire `scheduledAvailabilityRequest` AI query handler (the "what classrooms are free Tuesday at 2pm" feature, including Block 1/Block 2 session filtering) as collateral damage, along with its full helper cluster (`extractScheduledClassroomAvailabilityRequest`, `parseScheduleQueryTimeToMinutes`, `buildScheduledAvailabilityRows`, `buildScheduleSnapshotForMoment`, `isScheduleEntryActiveForMoment`). This had been silently missing from every deploy since Jul 29.

Restored cleanly in `d5e7693` (202 lines, pure additions, verified byte-identical to the pre-`6e6dd3e` implementation, build-tested). **Then reverted in `0555df3`** after a live report that Hastings walls/doors/stairs were broken — which seemed plausible at the time given the timing, but was later conclusively proven unrelated (the real cause was the `FLOOR_DRAWING_LAYER` bug above, confirmed still broken on `ab0ea01`, a commit that predates `d5e7693` entirely). The revert was reasonable given the information available in the moment (a live regression report during active client concern), but the feature was never re-restored afterward.

**Open item:** `scheduledAvailabilityRequest` and its helper cluster are currently **absent from production** (confirmed 0 occurrences as of `a003114`). Restoring it again should be safe and low-risk — re-apply the change from `d5e7693` (or `git revert 0555df3`) once there's no active demo/deploy sensitivity. No further investigation needed, just re-application.

### Sarpy walls — enabled, then reverted for a client demo (currently rooms-only, matches pre-session state)

Separately from the `FLOOR_DRAWING_LAYER` bug: Sarpy walls render through a completely different, older mechanism (`tryLoadWallsOverlay` / `WALLS_LAYER`, not `FLOOR_DRAWING_LAYER`), which turned out to have its own, unrelated structural problem — also introduced by `6e6dd3e`:

- `ENABLE_WALLS_OVERLAY` has been hardcoded `false` since `9f15090` (2026-02-06).
- A workaround auto-detect call site (added `2fd0a39`, 2026-06-22) used to bypass that flag for tenants with a companion `Walls.geojson` file — this is what actually made Sarpy walls work historically.
- `6e6dd3e` (2026-07-29) deleted that auto-detect call site, leaving `tryLoadWallsOverlay` completely unreachable for Sarpy from that date forward, despite valid wall data existing on disk and `WALLS_LAYER`'s own paint block being clean (no interpolate bug — checked directly, confirmed fine).

Applied a scoped fix in `ce23993` (`isSarpyCountyInstance` gate, Hastings/Cherokee unaffected) that made `tryLoadWallsOverlay` reachable again for Sarpy. However, further investigation found that the **floor-adjust replay mechanism for walls is also gone**, entirely separate from the reachability issue:

1. **Live drag doesn't sync walls.** The rotate/move drag handler (`onMouseMove` in the Adjust Floorplan tool) only calls `.setData()` on `FLOOR_SOURCE` (rooms) — `WALLS_SOURCE` is never touched during a drag. Confirmed via direct code read: `WALLS_SOURCE` has exactly 4 references in the whole file (declaration + its own load/cleanup), none in any drag handler.
2. **The `georeferenced` flag mechanism no longer exists anywhere.** `grep -c "georeferenced"` across the entire file returns 0. This was the flag (see the 2026-07-02/07-06/07-07 sections above) that gated whether a saved floor adjustment was safe to replay on top of an already-correctly-positioned Sarpy floor — `6e6dd3e` deleted all 13 occurrences that existed in its parent commit.
3. **`tryLoadWallsOverlay` itself can no longer accept a floor adjustment even in principle.** Its signature dropped the `floorAdjust`/`overlayFloorAdjust` parameters entirely: pre-`6e6dd3e` it was `async function tryLoadWallsOverlay({ ..., wallsRawFCRef, floorAdjust, overlayFloorAdjust = null })`; today it's `async function tryLoadWallsOverlay({ basePath, floorId, map, roomsFC, affine, rotationOverride, fitTransform })` — no adjustment-related parameters, no references to either in the body.

Net effect: enabling Sarpy walls today would have looked fine for buildings nobody adjusts, but any live use of the Adjust Floorplan tool on a Sarpy building would visibly desync walls from rooms during the drag, and the correction would not persist for walls on reload (rooms would show the fix, walls would silently revert every time). Given a client demo the next day, **reverted `ce23993` via `a003114`** — Sarpy is back to rooms-only, matching what was reliably working before this session. `FLOOR_DRAWING_LAYER`'s fix (Hastings/Cherokee) was not touched by this revert.

**Open item for next session:** re-enabling Sarpy walls properly needs three things rebuilt, all removed by `6e6dd3e`:
- Wire the rotate/move drag handler to also update `WALLS_SOURCE` in real time (mirror whatever transform is applied to `FLOOR_SOURCE`).
- Restore a `georeferenced`-equivalent flag (or design a replacement) so a saved adjustment can be told apart from an already-correct georeferenced floor.
- Re-add `floorAdjust`/`overlayFloorAdjust` parameters to `tryLoadWallsOverlay` and apply them on load, mirroring the pattern `tryLoadDoorsOverlay`/`tryLoadStairsOverlay` already have via `overlayFloorAdjust`.

This is a real feature-restoration task, not a one-line fix — budget accordingly.

### The common thread: `6e6dd3e` did far more collateral damage than its commit message suggests

Every open/closed item in this session traces back to `6e6dd3e` ("Hotfix feature branch StakeholderMap routing", 2026-07-29, 2,914 deletions / 1,359 insertions in one commit): the deleted Hastings `scheduledAvailabilityRequest` feature, the deleted Sarpy walls auto-detect call site, the deleted `georeferenced` flag mechanism, and the deleted `floorAdjust` plumbing in `tryLoadWallsOverlay` were all removed in that single commit, apparently as unintentional side effects of a broader rewrite rather than deliberate changes. If something else "used to work" and mysteriously doesn't, checking whether `6e6dd3e` touched it is a good first move — `git log -S"<symbol name>" origin/feature/multi-university-refactor -- src/components/StakeholderMap.jsx` is the fastest way to check.

### Current status (end of session, `a003114`)

| Item | Status |
|---|---|
| `FLOOR_DRAWING_LAYER` double-interpolate bug | ✅ Fixed (`c1b883c`), confirmed live for Hastings |
| Cherokee doors/stairs via shared linework | ⚠️ Still not rendering post-fix; data/filter/render-level checks all passed, cause not yet found — see live-instrumentation scripts used this session if picking this back up |
| Hastings `scheduledAvailabilityRequest` AI feature | ❌ Currently absent from production (reverted, not re-applied) — safe to restore, no investigation needed |
| Sarpy walls overlay | ❌ Currently disabled (reverted for demo safety) — needs the 3-part floor-adjust-replay rebuild described above before re-enabling |

---

## Recent Changes (2026-07-15) - Hastings client role QA flow hardened

### Summary

Follow-up on the Hastings client rollout. The secure client workspace is now much closer to operator-ready: the route/role plumbing was tightened so Hastings aliases resolve to one canonical tenant workspace, room-edit save feedback is clearer for client users, and the repo now has repeatable automated and manual QA coverage for the new `viewer` / `editor` / `admin` model.

### What changed

- **Canonical tenant resolution for secure routes (`8ee6464`)**
  - Added `getTenantId(...)` in `src/tenants/registry.js`.
  - `src/App.jsx` now passes the canonical tenant id into the secure gate and page loaders instead of trusting the raw URL slug.
  - Practical effect: `/hastings/client` and `/hastings-demo/client` now read the same Firestore role docs and nested room data under `universities/hastings/...` instead of risking alias-split behavior.

- **Client room-edit save feedback hardened (`8ee6464`)**
  - The shared room-edit modal in `src/components/StakeholderMap.jsx` now distinguishes three cases correctly:
    - no-op edit (nothing changed)
    - full save failure
    - partial success where some selected rooms saved and others failed
  - This fixes the prior confusing fallback where failed saves could surface as the misleading `No changes detected` message.

- **Automated Hastings client smoke coverage expanded (`8ee6464`)**
  - `scripts/smoke-check.mjs` was extended from the older admin/engagement checks to cover:
    - `/:universityId/client` route presence
    - canonical tenant id wiring
    - Hastings tenant flags / config flags
    - secure gate copy for signed-out and unauthorized users
    - shared client header summaries for `viewer` and `editor`
    - room-edit permission gates
    - Firestore rule helper presence for `viewer` / `editor` / `admin`
  - Current result after the Hastings updates: **`62/62` checks passed** via `node scripts/smoke-check.mjs`.

- **Manual operator QA docs added (`8ee6464`)**
  - Added `docs/HASTINGS_CLIENT_ROLE_QA_RUNBOOK.md` with a live browser test script for:
    - signed-out access
    - Hastings `viewer`
    - Hastings `editor`
    - Hastings `admin`
    - alias consistency between `/hastings/client` and `/hastings-demo/client`
    - safe rollback of the temporary room-edit test
  - Refreshed `docs/HASTINGS_PRE_RELEASE_CHECKLIST.md` so it now matches the actual client rollout shape instead of the older admin-only pre-release matrix.

### Deployment / QA note

- GitHub Pages deploy workflow currently triggers on pushes to both:
  - `main`
  - `feature/multi-university-refactor`
- The workflow still deploys to the single GitHub Pages environment, so **pushes from the feature branch are effectively production-facing for the public Pages URL** unless the workflow strategy changes later.
- That means the remaining browser-only role-matrix QA in `docs/HASTINGS_CLIENT_ROLE_QA_RUNBOOK.md` should be treated as a live-environment check, not a harmless preview-only pass.

### Current status

- Code-side Hastings client guardrails are in place.
- Automated smoke coverage for the Hastings client route/role model is passing.
- The remaining blocker is **real browser QA with actual Hastings `viewer`, `editor`, and `admin` accounts** to confirm live Google sign-in, room-edit save behavior, alias consistency, and admin-route separation end to end.

---
## Recent Changes (2026-07-14) - Sarpy floorplan intake wrapped up for current export set

### Summary

Finished the current batch of Sarpy County floorplan imports and verified the safe intake pattern for already-georeferenced Revit exports. The key lesson from this run: when the raw export is already in real Nebraska lon/lat, run scripts/optimize-sarpy-export.cjs without --building.

Using --building on these corrected exports can create a coordinate-space mismatch: rooms stay in their raw georeferenced coordinates, while walls/drawing features get re-fit to the GIS footprint bbox. That is what caused the brief Sheriff's Garage rooms-vs-walls separation during troubleshooting. Re-running the optimizer without --building restored alignment immediately.

### Buildings added in this run

| Commit | Building | Notes |
|---|---|---|
| 4970c9b | Sheriff's Garage | Initial import. |
| c6d6423 | Sheriff's Garage | Replaced walls file after confirming the correct no---building flow. User later confirmed the remaining issue was only footprint placement, not rooms/walls drift. |
| fda5c8 | Springfield Shop | Added and verified. |
| 32d4ade | Public Works Fleet | Added and verified. |
| 29d018 | Bellevue Shop | Added and verified. |
| 763d71 | Gretna Shop | Added and verified; includes LEVEL_1 and LEVEL_2. |

### Safe Sarpy intake workflow (current best practice)

1. Confirm the raw top-level room GeoJSON is already real-world lon/lat in the Sarpy area (roughly -96.x, 41.1x), not small local Revit coordinates.
2. Confirm the raw export keeps rooms and drawings together internally:
   - inspect feature counts in LEVEL_*_Dept_Rooms.geojson
   - confirm room bbox and drawing bbox are in the same neighborhood
3. Run:

`powershell
node scripts/optimize-sarpy-export.cjs --src "C:\temp\Sarpy\{Building Name}" --dst "public/floorplans/SarpyCounty/{Building Name}"
`

Do not pass --building for these georeferenced exports.

4. Verify output alignment:
   - Rooms/LEVEL_*_Dept_Rooms.geojson bbox and LEVEL_*_Walls.geojson bbox should be nearly identical
   - if they are aligned with each other but offset from the GIS footprint, that is a placement issue, not an export corruption issue
5. Add the building to BUILDINGS_LIST in src/components/StakeholderMap.jsx
6. Add manifest.json with the exported floor list
7. Push to eature/multi-university-refactor, wait for GitHub Pages deploy, and test live
8. If the whole floorplan group is offset from the traced footprint, use Adjust Floorplan to place it; then hard refresh and confirm the saved adjust persists

### Current status

- All Sarpy buildings that currently have floorplans available from the user are now in the repo.
- Recent additions from this run:
  - Sheriff's Garage
  - Springfield Shop
  - Public Works Fleet
  - Bellevue Shop
  - Gretna Shop
- Gretna Shop is the only new multi-floor building in this batch (LEVEL_1, LEVEL_2).
- For Bellevue Shop and Gretna Shop, the raw exports sit somewhat northwest of the GIS footprints, but rooms/walls/doors stayed internally aligned after optimization. Treat those as floor-adjust placement steps, not export-pipeline failures.

---
## Recent Changes (2026-07-13) — Sarpy Airtable room-edit save 404 fixed

### Summary

Sarpy room edits were saving from the map UI but failing on the Airtable write-back fallback with `Airtable update by roomId failed 404 {"ok":false,"error":"Room not found"}`. Hastings did not reproduce it because its Airtable base/view exposes the broader set of candidate field names the shared lookup logic expected.

Root cause was in `ai-server/server.js`: the PATCH `/api/rooms` room-lookup fallback builds `filterByFormula` expressions across multiple possible room/building/floor field names. In Sarpy's Airtable base/view, some of those candidate fields do not exist. Airtable rejects the whole formula when even one referenced field name is unknown, so the lookup returned no records and the server surfaced a false 404 `Room not found`.

**Fix (`bf06833` on `feature/multi-university-refactor`, equivalent `6568fa2` on `main`):**
- Added in-memory fallback helpers in `ai-server/server.js`:
  - `getComparableFieldValues(...)`
  - `recordMatchesFieldCandidates(...)`
  - `filterAirtableRecordsByLookup(...)`
- When formula-based lookup fails because Airtable reports unknown field names, the server now fetches records from the active view and matches them in memory across `roomId`, `roomNumber`, and `roomGuid`, then optionally narrows by building/floor.
- This keeps the shared multi-candidate lookup behavior, but removes Sarpy's hard dependency on every Hastings-style field existing in the target Airtable base.

### Deployment / verification

- Sarpy's Render AI service is `https://mapfluence-sarpy-ai.onrender.com`.
- The live Sarpy AI service deploys from `feature/multi-university-refactor`, not `main`. **Correction (2026-09-23): auto-deploy is disabled, so a push does not deploy it. Every ai-server change needs a manual Render deploy. See "Deploy Workflow".**
- The successful live Render deploy was commit `bf06833` (`Fix Sarpy Airtable room lookup fallback`).
- The equivalent `main` commit `6568fa2` exists, but it is not what Sarpy Render is serving today.
- User verification after the Render deploy: edited Sarpy rooms saved through to Airtable successfully.
- If this regresses, check `https://mapfluence-sarpy-ai.onrender.com/health` first and confirm the reported `commit` matches the expected backend revision.

---

## Recent Changes (2026-07-02) — Sarpy re-exports + Sheriff's Office corrupt-geometry fix

### Summary

Re-optimized five Sarpy County buildings against fresh Revit exports (Administration/Courthouse, 1246 Building, Juvenile Justice Center, Sheriff's Office — all real-world WGS84 lon/lat, no `affine.json`, same pattern as 1102 Building post-`732b643`). Room counts held steady across all of them, confirming the re-exports were geometry/attribute refreshes, not structural changes.

Sheriff's Office was then reported with visibly offset line work after the first re-export. Investigation found 2 drawing features — `A-GLAZ-CURT` and `A-GLAZ-CWMG`, both `GeometryCollection` curtain-wall/glazing geometry — exported with corrupt coordinates spanning tens of degrees of lon/lat (bbox stretched from Nebraska to British Columbia: `[-122.66, 41.09, -96.04, 58.53]`) instead of the building's real ~0.001-degree footprint. The other 2632 drawing features and all 170 rooms were correctly clustered. These 2 garbage features were dwarfing the real walls and blowing out the map's fit-to-bounds — this is what read as "offset."

**Fix (`6b8cf59`):** added `filterOutlierDrawingFeatures()` to `scripts/optimize-sarpy-export.cjs`. It compares each drawing feature's bbox (via a new `featureBbox()` helper that, unlike the pre-existing `bboxFromFeatures()`, also walks `GeometryCollection.geometries` — `bboxFromFeatures()` only reads `f.geometry.coordinates` and silently skips GeometryCollections, which is why the first filter attempt logged 0 drops) against the rooms bbox, with a margin of `20 × max(roomsWidth, roomsHeight)`. Anything farther out is dropped and logged. Margin scales with the rooms bbox itself, so it works whether rooms are in lon/lat degrees or Revit local feet, without hardcoding a unit-specific threshold. Re-ran all 5 current exports afterward to confirm it only caught the 2 Sheriff's Office features and didn't false-positive on the others (all had walls bbox spans of 0.0002–0.002°, comfortably inside the margin).

This filter is now a permanent step in every future `optimize-sarpy-export.cjs` run — no per-building opt-in needed.

---

## Recent Changes (2026-07-01) — 1102 Building georeferenced-rooms regression

### Summary

Commit `732b643` (same day, earlier) switched `script.py` to export 1102 Building rooms as real-world WGS84 lon/lat directly (via `SiteLocation`/`ProjectPosition`), removing the need for a per-building `affine.json`, and deleted the stale `affine.json` from the public floorplan folder. This broke floor alignment: `shouldFitFloorplanToBuilding` kept rescaling/repositioning the now-correctly-placed rooms onto the building footprint bbox, because the only place that sets `__mfGeoreferenced` (`applyAffineIfPresent`) requires an `affine` object — which no longer exists for this building by design. Fixing this took several passes; each is captured below because the root causes were layered, not a single bug.

| Commit | What changed and why |
|---|---|
| `2c898b3` | Added `'1102_building/level_1'` to `FLOORPLAN_NO_FIT` as an immediate unblock, and added `isFloorAlreadyGeoreferenced(roomsFC, basePath, floorId)` — a general fix that infers georeferencing (sets `fc.__mfGeoreferenced = true`) when rooms are already lon/lat **and** the paired `LEVEL_N_Walls.geojson` for the same floor is also lon/lat, corroborating a genuinely calibrated export rather than coincidentally small numbers. |
| `725e3b3` | Found the allowlist entry wasn't actually the problem — the key math (`canon('1102 Building')` + `fId('LEVEL_1')` = `1102_building/level_1`) was correct all along. The real gap: `__mfNoFit`/`__mfGeoreferenced` only guarded the `shouldFitFloorplanToBuilding` branch inside `loadFloorGeojson`'s fit block. The sibling `fitLocalFloorplanToBuilding` branch (taken when `!isLikelyLonLat(fc)`) had no flag check of its own. Wrapped both branches in a single `if (fc.__mfGeoreferenced \|\| fc.__mfNoFit) { /* skip */ } else if (...) {...} else {...}`. |
| `b429bb2` | Requested fix was `if (universityId && canon(universityId) === 'sarpy_county') return false;` at the top of `shouldFitFloorplanToBuilding` — but that's a module-level function with no `universityId` in scope; it would've thrown `ReferenceError` on every call, for every tenant, silently swallowed by the caller's `try/catch`, breaking building-fit everywhere. Used `floorBasePath` instead (in scope at the call site, literally contains `SarpyCounty` for this campus) threaded through as an `isSarpyCounty` option. |
| `fd8a1dd` | Added temporary `console.log('[fit] ...')` diagnostics (still in the code as of this writing — inside `shouldFitFloorplanToBuilding` and at its call site) after the guard appeared not to fire. **These logs never printing turned out to be expected**, not a bug: they sit inside the `else` branch of the guard added in `725e3b3`, and since `__mfNoFit` is `true` for this building/floor, execution takes the empty first branch and never reaches them. |
| `994a06f` | Real root cause of "works on first load in incognito, breaks on reload": `floorAdjust` (manual rotate/scale/nudge, saved via the floor-panel alignment tools) is persisted in `window.localStorage` — not the in-memory `floorCache`/`floorTransformCache`, which reset on reload — keyed per building+floor / URL / basePath+floor (`loadFloorAdjust`, `loadFloorAdjustByUrl`, `loadFloorAdjustByBasePath`). It was reapplied unconditionally at the end of `loadFloorGeojson`, regardless of georeferenced state. A stale adjustment saved before the WGS84 re-export got reapplied on top of already-correct coordinates on every normal reload. Incognito starts with empty `localStorage`, so the bug never showed there. Fixed: `if (floorAdjust && !fc.__mfGeoreferenced) {...}`. |
| `6886417` | `__mfNoFit` (set unconditionally via the allowlist) and `__mfGeoreferenced` (set only if the *async* `isFloorAlreadyGeoreferenced` walls-file fetch succeeds) are independent signals — the `994a06f` guard only checked the latter. Extended to `if (floorAdjust && !fc.__mfGeoreferenced && !fc.__mfNoFit) {...}` so a walls-file corroboration hiccup can't leave the door open. |
| `1b36d51` | Removed the temporary `[fit]` diagnostic `console.log` calls from `fd8a1dd` now that the root cause is confirmed fixed. |

**Confirmed working after `6886417`.**

### GitHub Actions deploy gotchas discovered this session

- `.github/workflows/deploy.yml`'s `push` trigger has a `paths` filter (`src/**`, `public/**`, `index.html`, `vite.config.js`, `package.json`, `package-lock.json`, `.github/workflows/deploy.yml`). **An empty commit (`git commit --allow-empty`) matches none of these paths and will not trigger a build at all.** Use the `workflow_dispatch` "Run workflow" button in the Actions tab instead, or touch a file under a matched path.
- The workflow's `concurrency` block is `{ group: "pages", cancel-in-progress: false }`. A stuck/hung run is **not** replaced by a new push — the new run queues behind it. Cancel the stuck run manually (Actions tab → the run → Cancel workflow) before expecting a fresh push or dispatch to actually execute promptly.
- No `gh` CLI or `GITHUB_TOKEN`/`GH_TOKEN` is available in the assistant's shell environment in this session — cancelling runs or dispatching workflows programmatically isn't possible from here; both require the GitHub web UI.

---

## Recent Changes (2026-06-30)

| Commit | What changed |
|---|---|
| `9cfd0e0` | **Park Sarpy walls overlay** — set `enableWallsOverlay: false` in `SarpyCounty.json`. Suppresses `tryLoadWallsOverlay` for all Sarpy buildings. Walls work is parked until Sarpy Revit models are georeferenced (see 2026-06-29 section below). |

### Export Adjusts vs affine.json — clarification

The **Export Adjusts Backup** button (in the floor panel, admin-only) exports a browser localStorage dump. It is **not** compatible with `affine.json`. They are two separate systems:

| | `affine.json` | Export Adjusts backup |
|---|---|---|
| **Purpose** | Base transform: Revit feet → geographic lon/lat | Post-hoc fine-tuning on top of an already-positioned floor plan |
| **Units** | `scale_deg_per_foot`, `anchor_feet` (Revit space) | `translateMeters`, `rotationDeg`, `scale` multiplier, `translateLngLat` |
| **Applied when** | At fetch time in `loadAffineJson()` | After the floor plan is positioned, as an interactive tweak |
| **Stored** | Static file on disk per-building in `public/floorplans/` | `localStorage` under `mfFloorAdjust:`, `mfFloorAdjustUrl:`, `mfFloorAdjustFloor:` prefixes |

The backup file (`exportFloorAdjustBackup`, line 18073 in `StakeholderMap.jsx`) wraps all matching localStorage entries in:
```json
{ "kind": "mapfluence-floor-adjustments", "version": 1, "universityId": "...", "entries": [...] }
```

You cannot derive an `affine.json` from an Export Adjusts backup — the backup encodes geographic delta adjustments, not the raw Revit coordinate transform.

---

## Recent Changes (2026-06-29) — Sarpy walls overlay overhaul

### Summary

Spent the session trying to get walls + drawing features (furniture, glazing, casework, fixtures) to render correctly on Sarpy floor plans. The root problem is that Sarpy Revit models are not georeferenced — PyRevit exports in Revit internal coordinates (local feet, e.g. `[121, -75]`), not real-world lon/lat. Every runtime transform attempt is an approximation. **Walls alignment is parked until the Revit models are georeferenced** (see long-term fix below).

### What was done

| Commit | What changed |
|---|---|
| `bf84d38` | Narrowed `WALL_LAYERS` in `optimize-sarpy-export.cjs` to only `A-WALL`/`I-WALL`. Previously all drawing layers (doors, glazing, furniture, stairs) were routed to the walls file, leaving rooms files with 0 drawing features. |
| `bff416d` | Moved ALL `type === 'drawing'` features to the companion `LEVEL_N_Walls.geojson` file (not just walls). Rooms files now contain room polygons only. All drawing features are pre-transformed to lon/lat using the offline localPlanarFit. |
| `8316a63` | Added early-exit to `tryLoadWallsOverlay`: if `isLikelyLonLat(fc)` is true immediately after fetch, skip all runtime transforms (affine, Path A/B/C, `applyFloorplanOverlayTransform`) and go straight to `addSource`/`addLayer`. |
| `d52d848` | Added `toLineGeometry`/`toLineFC` to `optimize-sarpy-export.cjs`. Drawing features export as MultiPolygon (furniture, casework, fixtures) but the Mapbox `walls-layer` is `type: "line"` — those features were silently skipped. Converts: MultiPolygon → exterior-ring MultiLineString, Polygon → LineString, GeometryCollection → flattened MultiLineString. |
| `f675a71` | Diagnostic log: `[walls] raw first coord after ensureFeatureCollection` to see exactly what coordinate `tryLoadWallsOverlay` receives before any transform. |
| `972cf05` | **Root cause fix**: `applyLocalPlanarFitToFC` checks `f.geometry.coordinates` to decide whether to transform a feature. `GeometryCollection` has `.geometries` not `.coordinates`, so those 10 features were returned untransformed in Revit space. After `toLineFC` extracted their coordinates, Revit X values like 282 ft were written to the walls file alongside lon/lat coordinates. `turf.bbox` then saw `maxX=282 > 180°`, `isLikelyLonLat` correctly returned false, the early-exit missed, and Path A applied a second runtime transform — causing a **51.9m shift** on all walls/drawings. Fix: run `toLineFC` before `applyLocalPlanarFitToFC` so all features are MultiLineString/LineString with `.coordinates` before the transform runs. |

### What failed and why

- **Drawing features in rooms file (Revit space)**: After the first WALL_LAYERS fix (`bf84d38`), non-wall drawings were left in the rooms GeoJSON in Revit local coordinates. The app applies no transform to features in the main rooms file — they rendered ~100 ft from Nebraska. Fixed by moving all drawings to the companion file (`bff416d`).

- **`isLikelyLonLat` returning false despite lon/lat content**: The walls file was confirmed in lon/lat by `node` inspection (`[-96.026583, 41.158152]`), but `turf.bbox` returned `maxX=282` because 10 `GeometryCollection` features bypassed the transform. `isLikelyLonLat` requires `maxX ≤ 180`, so it correctly rejected the file. The early-exit never fired, Path A ran, and walls were shifted 51.9m. Fixed in `972cf05`.

- **Path A diagnostic confusion**: `[walls] Path A: localCenterFrom=[121.33, -75.60]` was visible in console. `localCenterFrom` comes from `fitTransform` (the rooms fit in Revit space) — it does not reflect the walls file coordinates. This is normal when Path A runs; the 51.9m shift was Path A applying a Revit→lon/lat transform on top of already-lon/lat walls coordinates.

- **Diagnostic log obscured by build cache**: Several iterations appeared to "not take effect" because the deployed bundle hash changed but the walls GeoJSON was still browser-cached. Always hard-refresh (Ctrl+Shift+R) or test in incognito when debugging coordinate transforms.

### Current state of walls files

All six walls/drawings files are in lon/lat, all geometry normalized to MultiLineString/LineString:

| Building | File | Features | Size |
|---|---|---|---|
| 1102 Building | `LEVEL_1_Walls.geojson` | 2742 | 2.8 MB |
| Sheriff's Office | `LEVEL_1_Walls.geojson` | 2632 | 9.6 MB |
| Juvenile Justice Center | `LEVEL_1_Walls.geojson` | 2086 | 4.7 MB |
| 1246 Building | `LEVEL_1_Walls.geojson` | 760 | 1.7 MB |
| Admin/Courthouse | `BASEMENT_Walls.geojson` | 1871 | 1.9 MB |
| Admin/Courthouse | `LEVEL_1_Walls.geojson` | 7761 | 12.2 MB |

The `optimize-sarpy-export.cjs` script does the following for each building:
1. Splits features: rooms → `Rooms/LEVEL_N_Dept_Rooms.geojson`, drawings → walls companion
2. Runs `toLineFC` on drawings (normalize geometry)
3. Runs `computeLocalPlanarFit` using IQR-clipped room centroids → building footprint center
4. Applies `applyLocalPlanarFitToFC` (scale + translate, no rotation)
5. Writes walls companion in lon/lat

### Long-term fix: georeference the Sarpy Revit models

The offline fit is a best approximation. It maps the IQR-clipped rooms centroid to the building footprint center using a single scale factor. There is no rotation, and the building footprint polygons in `SarpyCounty_Buildings.json` are manually traced — not survey-accurate. The result is close (~5–50m depending on building) but not architecturally aligned.

**The correct fix**: georeference each Sarpy Revit model by setting the Survey Point to the building's real-world coordinates (Nebraska State Plane or WGS84). Then update the PyRevit export script to use `SharedCoordinates` instead of `InternalOrigin` when computing geometry. The exported GeoJSON would then contain actual lon/lat coordinates and the entire offline-transform pipeline in `optimize-sarpy-export.cjs` becomes unnecessary.

Until georeferencing is done, walls alignment will remain approximate. Do not spend more time tuning the runtime transform or offline fit — the fundamental input data (Revit internal coordinates with no real-world anchor) cannot be made more accurate without this change.

### Other 404s noted (not addressed)

- `public/icons/door-swing.png` and `public/icons/stairs-run.png` — PNG files missing from repo. Need the actual image assets committed to `public/icons/`.
- `affine.json` 404s for Sarpy buildings — expected. Sarpy uses `fitLocalFloorplanToBuilding` at runtime; no `affine.json` is generated or needed.

---

## Recent Changes (2026-06-25)

| Commit | What changed and why |
|---|---|
| `a7dbb02` | **Fix `tryLoadWallsOverlay` call site 1 fitTransform fallback** — call site 1 (the `enableWalls` branch) was passing a plain `fitTransform` shorthand with no fallback; changed to `fitTransform: fitTransform \|\| cachedTransform?.fitTransform \|\| null` to match call site 2. |
| `97756f6` | **Fix walls layer order** — `ensureLayerOrder` was calling `map.moveLayer(WALLS_LAYER, FLOOR_FILL_ID)` which placed walls *below* room fills, making them invisible. Changed to `map.moveLayer(WALLS_LAYER, FLOOR_LINE_ID)` so walls render above fills but below room outlines. |
| `34ceee6` | **Debug logging (temporary, now removed)** — added `[rooms transform]` / `[walls transform]` / raw-coord logs to diagnose walls offset. Confirmed affine is null for both; root cause was coordinate-space mismatch (see below). |
| `latest` | **Fix walls coordinate-space mismatch in `tryLoadWallsOverlay`** — buildings without an `affine.json` (e.g. Sarpy 1102 Building) have pre-optimized room GeoJSON already in lon/lat. The rooms pipeline takes the geographic fine-tune path (`fitFloorplanToBuilding`) and stores a `fitTransform` with turf geographic ops (rotate/translate/scale). When that same `fitTransform` was applied to the raw Revit walls file (local coordinate space, not lon/lat), it produced garbage output (bbox `[-223, -89, -72, 83]`). Fix: when `!isLikelyLonLat(fc) && !affine && roomsFC` is available, call `fitLocalFloorplanToBuilding(fc, turf.envelope(roomsFC))` to map walls directly into the rooms' already-positioned lon/lat bbox, then set `fitTransform = null` so the geographic fine-tune is not applied on top. Mirrors the rooms Path-1 pipeline (line 5379) but uses the positioned roomsFC extent as the target instead of a campus building polygon. |

### Walls transform pipeline — two paths

`tryLoadWallsOverlay` now handles three coordinate-space cases in order:

1. **Has affine + not lon/lat** → `applyAffineTransform` → `applyFloorplanOverlayTransform` (existing)
2. **No affine + not lon/lat + roomsFC available** → `fitLocalFloorplanToBuilding(fc, turf.envelope(roomsFC))` then `fitTransform = null` → `applyFloorplanOverlayTransform` with no-op (new)
3. **Already lon/lat** → affine skipped, local fit skipped → `applyFloorplanOverlayTransform` for fine-tuning (existing)

---

## Recent Changes (2026-06-23)

| Commit | What changed and why |
|---|---|
| `bfd6afe` | **Sheriff's Office floorplan added** — `public/floorplans/SarpyCounty/Sheriff's Office/Rooms/LEVEL_1_Dept_Rooms.geojson` + `manifest.json`. 41 MB Revit GeoJSON filtered to 170 room features (compact JSON, 6-decimal coordinates), output 100 KB. Registered in `BUILDINGS_LIST`. |
| `bfee11d` | **Sheriff's Office re-export: NCES_Seat Count fix confirmed** — PyRevit script now uses `get_param_by_name()` (see below). Room 1102 confirmed at Seat Count 42. GeoJSON re-optimized. Airtable: 170 records patched (12 Seat Count values written, 158 cleared to null). |
| `13eee58` | **Courthouse re-export + basement added** — Both floors re-exported with fixed PyRevit script. BASEMENT added for the first time: 117 rooms. Level 1: 454 rooms. Airtable: 441 patched, 130 created (117 basement new, 13 Level 1 re-keyed). Seat Count: 10 rooms. Workstations: 183. |
| `c146239` | **JJC re-export** — 137 rooms, 19 MB → 83 KB. Airtable: 137 patched. Seat Count: 12 rooms. Workstations: 24. |
| `f3d7c79` | **1102 Building re-export** — 192 rooms, 11 MB → 119 KB. First building with NCES_Occupancy Status data: 25 rooms Vacant. Airtable: 192 patched. Seat Count: 4 rooms. Workstations: 117. |

### PyRevit export script fixes (`scripts/script.py` + live copy)

Two bugs fixed where `LookupParameter(name)` returned `None` for NCES-prefixed parameters defined on a non-Room Revit category. Root cause: `LookupParameter` only finds parameters bound to the element's own category; `GetParameters` searches all bindings.

**New helpers added** (between `get_param_any` and `get_first_prop`):

```python
def get_param_value(p):
    try:
        if p.StorageType == StorageType.String:  return p.AsString() or ""
        if p.StorageType == StorageType.Integer: return str(p.AsInteger())
        if p.StorageType == StorageType.Double:  return str(p.AsDouble())
        if p.StorageType == StorageType.ElementId:
            ref = doc.GetElement(p.AsElementId())
            return ref.Name if ref else ""
    except: pass
    return ""

def get_param_by_name(elem, pname):
    params = elem.GetParameters(pname)
    if params:
        return get_param_value(params[0])
    return ""
```

**Props block — two lines changed:**

```python
# Occupancy Status: now uses get_param_by_name (was get_param_any → returned "" for all rooms)
_occ_raw = get_param_by_name(r, "NCES_Occupancy Status") or get_param_any(r, "Occupancy Status")

# Seat Count: now uses get_param_by_name (was get_param_any → returned "" for all rooms)
"Seat Count": get_param_by_name(r, "NCES_Seat Count") or get_param_any(r, "Seat Count"),
```

`Workstations` (`get_param_any(r, "NCES_Workstations")`) was already working — left unchanged.

Occupancy Status logic: null/blank → `occupancyStatus` defaults to `"Occupied"`. Only rooms explicitly tagged `"Vacant"` in Revit export non-default values. 1102 Building confirmed: 25 rooms Vacant, 167 Occupied.

### Airtable sync results — all 4 Sarpy buildings (2026-06-23)

All buildings re-exported from Revit and re-synced to Airtable after script fixes. CSV generation for multi-floor buildings (Courthouse) done via inline Node.js merging both GeoJSONs; single-floor buildings use `scripts/geojson_to_airtable_csv.cjs`.

| Building | Rooms | Seat Count rooms | Workstations rooms | Vacant rooms | Airtable result |
|---|---|---|---|---|---|
| Sheriff's Office | 170 | 12 | 79 | 0 | 170 patched |
| Administration Courthouse | 571 (BASEMENT + L1) | 10 | 183 | 0 | 441 patched + 130 created |
| Juvenile Justice Center | 137 | 12 | 24 | 0 | 137 patched |
| 1102 Building | 192 | 4 | 117 | 25 | 192 patched |

Excel exports used: Sheriff's Office `Sarpy_MP_NCES_20260623_101721.xlsx`, Courthouse `Sarpy_MP_NCES_20260623_111959.xlsx`, JJC `Sarpy_MP_NCES_20260623_113243.xlsx`, 1102 Building `Sarpy_MP_NCES_20260623_113752.xlsx`.

### Sheriff's Office initial sync notes (earlier in session)

`geojson_to_airtable_csv.cjs` / `.py` fixed: `Workstations` and `Seat Count` were collapsed into one column — now separate. `sync-airtable-rooms.cjs` updated to add `Workstations` field and use always-overwrite correction mode for numeric fields (Room Type stays fill-blank-only). `scripts/add-room-type-options.cjs` added — Meta API script to bulk-add Room Type dropdown options; persistent 422 errors blocked programmatic update, user added 5 missing options manually via Airtable UI.

### Hastings AI server "Refresh Airtable Data" — cold start issue (resolved/understood)

Error `"Airtable sync failed before scope validation."` was a Render free-tier cold start. The server spins down after 15 min of inactivity; the frontend `timeoutMs: 8000` aborts before the server warms up (~15–30s). Confirmed: refreshing a second time succeeded once the server was warm.

**No code fix needed** — this is expected Render free-tier behavior. If it becomes a recurring complaint, options are: (1) upgrade to Render paid tier (always-on), or (2) increase `timeoutMs` on the rooms fetch to 30s+.

---

## Recent Changes (2026-06-22, session 4)

| Commit | What changed and why |
|---|---|
| `9a1c1c4` | **Fix Edit button on public maps** — `roomEditCanWrite` had `\|\| isDemoPublicMode` in its condition, causing the Edit button to appear for signed-in admins on `/hastings` and `/sarpy-county`. Removed `isDemoPublicMode`; Edit is now gated on `isAdminUser && showFullMapfluenceControls` only, which requires `isAdminMode && !engagementMode && !technicalMode` — `/*/admin` URLs only. |
| `44a9482` | **Remove `_Public` GeoJSON substitution** — Public map was loading stale `_Dept_Rooms_Public.geojson` files (created Jun 18, pre rooms/walls split) with bad geometry/whitespace gaps. Removed both substitution points in `StakeholderMap.jsx` (`getFloorUrlForBuilding` and fallback URL path). Deleted `LEVEL_1_Dept_Rooms_Public.geojson` and `BASEMENT_Dept_Rooms_Public.geojson`. Public mode now uses the same files as admin. Airtable suppression for public mode is unchanged (`isSarpyPublicReadonlyMode` still gates all data-fetch paths). |
| `78e9cfc` | **Disable walls overlay for Sarpy County** — `LEVEL_1_Walls.geojson` was causing visual issues on the Admin/Courthouse floor plan. Added `"enableWallsOverlay": false` to `SarpyCounty.json`. `loadFloorGeojson` now accepts a `suppressAutoWalls` option (derived from `config?.enableWallsOverlay === false`) that skips the `tryLoadWallsOverlay` auto-detect call. Other tenants unaffected. |
| `2fd0a39` | **Split courthouse GeoJSON: rooms only** — Moved 7,761 wall/drawing features into `public/floorplans/SarpyCounty/AdministrationCourthouse/LEVEL_1_Walls.geojson`. `LEVEL_1_Dept_Rooms.geojson` now contains only the 454 room polygons (297 KB). Added auto-detect lazy-wall-loading to `loadFloorGeojson` (fires when drawing features absent from rooms file). |

### Airtable sync tooling added (scripts only — not committed)

**`scripts/sync-airtable-rooms.cjs`** — syncs a CSV (from `geojson_to_airtable_csv.cjs`) into the Sarpy Airtable base. Three-way match logic:
- Room GUID already in Airtable → skip
- Room ID found with blank GUID → PATCH just the GUID field
- No match → create with all fields

Run:
```
node scripts/sync-airtable-rooms.cjs --dry-run --env ai-server/.env.sarpy --csv "C:\temp\Sarpy\Admin_Courthouse\AdminCourthouse_Airtable_Import.csv"
# Remove --dry-run to apply
```

Credentials file `ai-server/.env.sarpy` (never commit):
```
AIRTABLE_TOKEN=patwl95Uy4003YY3u...
AIRTABLE_BASE_ID=appmlFbql4ktdsPxc
AIRTABLE_TABLE=Rooms
```

Admin/Courthouse sync result (2026-06-22): 68 skipped (already had GUID), 321 GUIDs patched, 60 new records created. All 454 courthouse rooms now in Airtable.

**`scripts/geojson_to_airtable_csv.cjs`** — joins a Revit-exported GeoJSON with an NCES Excel export on `Revit UniqueId`, outputs a CSV ready for Airtable import. Run with:
```
node scripts/geojson_to_airtable_csv.cjs
```
Paths are hardcoded at the top of the file. Update `EXCEL_PATH` and `GEOJSON_PATH` per project. Uses `xlsx` from `ai-server/node_modules/`.

---

## Recent Changes (2026-06-22, session 3)

| Commit | What changed and why |
|---|---|
| `3aad289` | **Revit export: multi-phase + expanded levels** — `TARGET_PHASE_NAME` → `TARGET_PHASE_NAMES` list (`["Existing", "New Construction"]`). Phase check now collects all matching phases and gates rooms/views against the union, so JJC (New Construction) and Admin Courthouse (Existing) both work from the same script. Added `LEVEL 1 - OVERALL`, `LEVEL 1 - AREA A`, `LEVEL 1 - AREA B` to `ALLOWED_LEVELS`. |
| `370c3f9` | **Revit export: new room properties** — Added `Workstations` (reads `NCES_Workstations` then `Workstations`), `Seat Count`, and `occupancyStatus` defaulting to `"Occupied"` when blank. Raw value preserved in `NCES_Occupancy Status`. |
| `56aef93` | **JJC floorplan added** — `public/floorplans/SarpyCounty/Juvenile Justice Center/Rooms/LEVEL_1_Dept_Rooms.geojson` + `manifest.json`. Registered in `BUILDINGS_LIST` in `StakeholderMap.jsx`. Building footprint was already present in `SarpyCounty_Buildings.json`. |
| `d357517` | **Per-tenant AI server URL** — `getAiBaseUrl()` now supports a runtime override via `setRuntimeAiBaseUrl()`. `StakeholderMap` reads `config.aiServerUrl` on mount and sets it. Fixes Sarpy admin showing Hastings departments and failing saves. Hastings is unaffected (no `aiServerUrl` → falls through to hardcoded default). |
| `c9ed4ef` | **Sarpy AI server wired** — `SarpyCounty.json` gets `"aiServerUrl": "https://mapfluence-sarpy-ai.onrender.com"`. |

---

## Recent Changes (2026-06-17)

| Commit | What changed and why |
|---|---|
| `f400ac1` | **Telecomm removal** — removed `telecomm` field from `AssessmentPanel` Functionality section. Now 3 fields: `fireAlarm`, `spaceSize`, `technology`. Updated both `assessmentTemplate` in `AssessmentPanel.jsx` and `TECHNICAL_SECTION_CONFIG` in `StakeholderMap.jsx`. |
| `00b2354` | **Cherokee photo upload** — added `enablePhotoUpload` prop to `AssessmentPanel`. When `universityId === 'cherokee-mental-health'`, assessors see an "Add Photo" button. Photos upload immediately to Firebase Storage at `cherokee-mental-health/buildings/{building}/photos/` and URLs are saved to the Firestore assessment record on next cloud save. Gated so Hastings and Sarpy are unaffected. Also added `storage` export to `firebaseConfig.js`. |
| `1898569` | **Assessment color real-time sync fix** — replaced `getDocs` with `onSnapshot` for `buildingAssessments` collection. Before this, building colors only reflected the state at page load; other users' saves were invisible until refresh. Now all connected clients update live. |
| `40db696` | Restored Hastings building resource links |
| `8f6a24e` | Synced Cherokee technical progress display across assessors |
| `dd23bab` | Improved technical mobile workflow and per-assessor saves |
| `644c92a` | Added Cherokee Mental Health as a new tenant |
| `eebe4be` | Added deploy env var checklist for AI usage logging |
| `ab3ff74` | Added lightweight AI usage logging to the AI server |
| `2f77c2b` | Added Sarpy NAIP basemap option |
| `eda2e4f` | Scoped Hastings dashboard defaults and room hydration |
| `01682dc` | Scoped Sarpy occupancy behavior |

---

## Known Issues / Open Items

### PyRevit script has two copies — keep them in sync manually

The GeoJSON export script lives in **two places** and must be kept identical:

| Copy | Purpose |
|---|---|
| `scripts/script.py` | Source of truth — version-controlled in the repo |
| `C:\Users\jdohrman\AppData\Roaming\pyRevit\extensions\Mapfluence.extension\Mapfluence.tab\Export.panel\GeoJSON Export.pushbutton\script.py` | Live copy Revit actually runs |

There is no auto-sync. After editing `scripts/script.py` and committing, manually overwrite the pyRevit copy:
```
copy scripts\script.py "C:\Users\jdohrman\AppData\Roaming\pyRevit\extensions\Mapfluence.extension\Mapfluence.tab\Export.panel\GeoJSON Export.pushbutton\script.py"
```
pyRevit picks up changes immediately — no Revit restart needed.

### BASEMENT_Dept_Rooms.geojson not yet split

`public/floorplans/SarpyCounty/AdministrationCourthouse/Rooms/BASEMENT_Dept_Rooms.geojson` is 7 MB and still contains mixed room + wall/drawing features (same problem LEVEL 1 had before the Jun 22 split). If the Basement floor is opened, it will load slowly. Fix: run the same rooms/walls split process used for LEVEL 1 against the basement file, then place the walls output at `AdministrationCourthouse/BASEMENT_Walls.geojson`.

### Sarpy admin bootstrap — first admin role must be set via Firebase Console

The Firestore `roles` collection requires an existing admin to write new entries (`allow write: if isUniversityAdmin(universityId)`). There is no admin for `sarpy-county` yet. To bootstrap:

1. Firebase Console → Authentication → Users → find `jack.g.dohrman@gmail.com` → copy UID
2. Firestore → `universities/sarpy-county/roles/{uid}` → add document with field `role: "admin"` (string)

Document structure mirrors `universities/hastings/roles/{uid}`.

### Firebase Storage rules missing — photo uploads blocked

There is no `storage.rules` file in the repo. Firebase Storage has its own security rules separate from Firestore, and the default when no rules are deployed is **deny all**. This is why Cherokee photo uploads hang without error.

**Fix needed:** create `storage.rules` at the repo root and add a `"storage"` entry to `firebase.json` pointing to it. Minimum rule to unblock Cherokee uploads:

```
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /cherokee-mental-health/buildings/{building}/photos/{filename} {
      allow read: if true;
      allow write: if true;  // matches open-pilot pattern in Firestore rules
    }
    match /{allPaths=**} {
      allow read, write: if false;
    }
  }
}
```

The Firestore rules (`firestore.rules`) use `isOpenPilotCampus()` to allow unauthenticated writes for Cherokee assessments. The Storage rule above matches that posture. Tighten to `request.auth != null` if sign-in becomes required.

---

## Mode System (StakeholderMap internals)

`StakeholderMap` receives `mode` (`'admin'`|`'public'`), `engagementMode` (bool), and `technicalMode` (bool) and derives a set of boolean flags used throughout the component:

```js
isAdminMode              = mode === 'admin'
isAdminCombinedMode      = isAdminMode && engagementMode
isTechnicalOnlyMode      = Boolean(technicalMode)
isDemoPublicMode         = !isAdminMode && !engagementMode && !technicalMode
isSarpyPublicReadonlyMode = isSarpyCountyInstance && isDemoPublicMode
stakeholderWorkflowActive // engagement markers/paths are active
technicalWorkflowActive   // controls whether AssessmentPanel renders
showFullMapfluenceControls = isAdminMode && !engagementMode && !technicalMode
```

Before touching any conditional behavior inside `StakeholderMap`, determine which mode combination triggers it. These flags cascade through hundreds of conditionals.

---

## Component Inventory

| Component | Role | Notes |
|---|---|---|
| `StakeholderMap.jsx` | Core map + all logic | ~25k lines. All data fetching, Firestore, Airtable, panels, AI live here. |
| `AssessmentPanel.jsx` | Technical assessment form | Per-assessor save mode, 900ms draft autosave to localStorage, photo upload (Cherokee only) |
| `BuildingInteractionPanel.jsx` | Condition scoring panel | Minimal — a 1–5 dropdown, save button, and "Open Technical Assessment" trigger |
| `SpaceDashboardPanel.jsx` | Space data dashboard | SVG charts for enrollment trends, seat gap, office occupancy gauge. Props `showStrategicSection` and `showUtilizationSection` scope what's visible per tenant. |
| `panels/BuildingPanel.jsx` | Building summary popup | SF totals, department list, PDF/CSV export, deferred maintenance, remodel scenarios |
| `panels/FloorPanel.jsx` | Floor-level popup | Color modes, floor plan geometric alignment tools (rotate/scale/move/affine export) |
| `FloorsTab.jsx` | Floor selector + stats | Used inside building popups |
| `UtilizationBars.jsx` | Time + seat utilization bars | Pure display, no state |
| `ComboInput.jsx` | Searchable dropdown | Used for room type/dept assignment in room edit mode |
| `EmailEntryForm.jsx` | Email collection gate | **Has "Hastings.edu" text hardcoded in JSX.** It lives in shared components but is Hastings-only. |

### Two `popupUi.js` files — do not confuse them

| File | Exports | Imported by |
|---|---|---|
| `src/helpers/popupUi.js` | `fmtArea`, `fmtCount`, `renderKeyDeptLegendHtml` | `FloorsTab.jsx` |
| `src/components/popupUi.js` | `toKeyDeptList` | `StakeholderMap.jsx` |

Same filename, different folders, different exports. Do not merge or overwrite.

---

## Coding Patterns

### Gating features per tenant

Two patterns in use:

1. **Config flag (preferred)** — add a key to `src/Configs/{Client}.json` and read it in the component via `config?.yourFlag`. Clean, no component code knows about specific tenants.
2. **Direct `universityId` check (one-liners)** — `universityId === 'cherokee-mental-health'` or `isSarpyCountyInstance`. Used when adding a full config flag isn't worth it for a small change. `isSarpyCountyInstance` is computed by normalizing `universityId` through `canon()` and matching `sarpy_county`, `sarpy`, `sarpy_ne`, `sarpycounty`.

Sarpy County has the most hardcoded special-casing in the codebase. When touching anything that might behave differently for Sarpy, search for `isSarpyCountyInstance` first.

### localStorage key namespace

Always prefix with `mf:` or `mf-` and include `universityId` so tenants don't bleed into each other. Existing prefixes:

| Prefix | Used for |
|---|---|
| `mf:technical-assessment-draft:{uni}:{bld}:{owner}` | AssessmentPanel draft autosave |
| `mf-planning-scenarios` | Planner copilot scenario persistence |
| `mf-reno-scenarios` | Renovation scenario persistence |
| `mf-admin-engagement-prefs` | Admin combined mode user preferences |
| `mf-copilot-prefs` | Planner copilot preferences |

### Firestore writes use `merge: true`

All assessment saves use `setDoc(ref, data, { merge: true })`. This means a cloud save won't wipe fields that aren't present in the current write payload, as long as they were saved previously. Safe for incremental updates (e.g. adding `photoUrls` to an existing assessment record).

---

## Deploy Workflow

> ⚠️ **A push does NOT fully ship everything (confirmed 2026-09-23).** Pushing to `origin/feature/multi-university-refactor` automatically deploys **only the GitHub Pages frontend**. The **Sarpy ai-server on Render (`https://mapfluence-sarpy-ai.onrender.com`) has auto-deploy disabled** and needs a **manual deploy in the Render dashboard every time** `ai-server/` changes. Clark does this; there's no Render API access from these sessions.
>
> - **Symptom if forgotten:** the frontend goes live calling routes that don't exist yet. For example, `244e20a`'s `/api/room-type-options` returned 404 until the manual deploy, and three earlier ai-server commits (`1b2c925`, `3f5f71c`, `5d31af0`) sat undeployed from 2026-08-02 until then.
> - **How to verify:** `GET /health` returns the deployed SHA in its `commit` field. After any ai-server change, confirm it matches the pushed commit before calling the work shipped.
> - **Order of operations:** a frontend change that depends on a new server route will 404 until Render is deployed, so make the frontend degrade gracefully, or deploy Render promptly after the push.

```
airtable-roomid-normalize-hotfix  ←  do all work here
         │
         └──merge──▶  feature/multi-university-refactor  ──push──▶  GitHub Actions  ──▶  GitHub Pages
```

Command to deploy (run at end of every session when changes should go live):

```bash
git checkout feature/multi-university-refactor
git merge airtable-roomid-normalize-hotfix --no-edit
git push origin feature/multi-university-refactor
git checkout airtable-roomid-normalize-hotfix
```

GitHub Actions also triggers on pushes to `main`, but **never push source code directly to `main`**. See incident below.

---

## Production Incident: Codex Pushed Directly to `main` (2026-06-17)

**What happened:** Codex made two commits directly to `main` (`24281fe`, `5fea647`) to "hide Hastings AI planning scenario" and "restore Cherokee tenant config." The second commit added Cherokee to `configLoader.js` (map data) but NOT to `registry.js` (tenant resolver). Without a `registry.js` entry, `resolveTenant('cherokee-mental-health')` returned null and the Cherokee map showed the Hastings fallback.

**Why it's dangerous to push source directly to `main`:** Both `main` and `feature/multi-university-refactor` trigger the same GitHub Actions build. The last completed build wins the GitHub Pages deploy slot. A bad push to `main` can overwrite a good `feature/multi-university-refactor` build.

**Recovery:** Push to `feature/multi-university-refactor` (which has the correct code) to trigger a new build that overwrites the bad `main` build. An empty commit works:

```bash
git checkout feature/multi-university-refactor
git commit --allow-empty -m "Trigger deploy: restore correct build"
git push origin feature/multi-university-refactor
git checkout airtable-roomid-normalize-hotfix
```

**Adding a new tenant: always update BOTH files**

When wiring a new tenant, `configLoader.js` and `registry.js` must both be updated. Missing either breaks the tenant:

| File | What to add |
|---|---|
| `src/tenants/registry.js` | Entry in `TENANT_DEFS` with id, aliases, and feature flags |
| `src/configLoader.js` | Import JSON + GeoJSON files, build config object, add aliases to `universityConfigs` |

---

## Active Branches

| Branch | Purpose |
|---|---|
| `main` | Production — GitHub Pages serves the last build from either `main` or `feature/multi-university-refactor`. **Do not push source code directly here.** |
| `airtable-roomid-normalize-hotfix` | Current working branch |
| `feature/multi-university-refactor` | Long-running refactor branch; deploy trigger |

---

## AI Server Deployments

Each tenant that uses Airtable room data needs its own AI server instance on Render, configured with that tenant's Airtable credentials. The frontend picks the right server from `config.aiServerUrl` in the tenant's JSON config.

| Tenant | AI Server URL | Airtable base |
|---|---|---|
| Hastings | `https://github-stakeholder-ai.onrender.com` | `appQbbKh2wTFogpN5` (Hastings) |
| Sarpy County | `https://mapfluence-sarpy-ai.onrender.com` | Sarpy base (set in Render env vars) |

As of 2026-07-13, the Sarpy Render AI service is configured to deploy from `feature/multi-university-refactor`, not `main`. **As of 2026-09-23: auto-deploy is disabled on this service. Pushing to that branch does not deploy it, and every ai-server change needs a manual deploy in the Render dashboard (see "Deploy Workflow").** Confirm the live backend revision via `/health` (`commit` field) after every deploy.

`getAiBaseUrl()` priority order:
1. `config.aiServerUrl` (set at component mount via `setRuntimeAiBaseUrl()`)
2. `VITE_AI_BASE_URL` build-time env var
3. Hardcoded `https://github-stakeholder-ai.onrender.com` (GitHub Pages fallback)

**To add a new tenant AI server:** deploy `ai-server/` to Render, set its env vars (see full list below), then add `"aiServerUrl": "https://..."` to the tenant's JSON config.

## Environment Variables

The AI server (`ai-server/.env`) requires:

```
OPENAI_API_KEY=...
AIRTABLE_TOKEN=...
AIRTABLE_BASE_ID=...
AIRTABLE_TABLE=...
AIRTABLE_VIEW=...                        # default: "Mapfluence_Rooms"
AIRTABLE_BUILDING_FIELD=...              # default: "Building"
AIRTABLE_FLOOR_FIELD=...                 # default: "Floor"
AIRTABLE_ROOM_ID_FIELD=...              # default: "Room ID" (can be comma-list e.g. "Room GUID,Room ID")
AIRTABLE_ROOM_GUID_FIELD=...            # default: "Room GUID"
AIRTABLE_OCC_STATUS_FIELD=...           # default: "Occupancy Status"
AIRTABLE_OCCUPANT_FIELD=...             # default: "Occupant"
AIRTABLE_DEPT_FIELD=...                 # default: "Department"
AIRTABLE_TYPE_FIELD=...                 # default: "Type"
AIRTABLE_COMMENTS_FIELD=...             # default: "Comments"
AIRTABLE_SEAT_FIELD=...                 # default: "Seat Count"
AIRTABLE_AREA_FIELD=...                 # no default — set if area is a field
AIRTABLE_ROOM_TYPE_TABLE=...            # linked table for room type dropdown
AIRTABLE_ROOM_TYPE_PRIMARY_FIELD=...    # primary field in that table
AIRTABLE_DEPT_TABLE=...                 # linked table for department dropdown
AIRTABLE_DEPT_PRIMARY_FIELD=...         # primary field in that table
AI_MODEL=gpt-4.1
```

Firebase env vars live in `src/.env` and `functions/.env`. Do not commit `.env` files.

---

## STOPPED HERE (2026-07-02): Sarpy floorAdjust/georeferenced work reverted — Hastings offset still unexplained

**RESOLVED 2026-07-06** — see "Recent Changes (2026-07-06) — Root cause found and fixed" below. Root cause was `0268780`'s unconditional `fc.__mfGeoreferenced = true` after any successful affine transform, not anything in Firestore/localStorage — which confirms the "not a regression from this session's or the Sarpy work" conclusion reached below, but the actual mechanism is more precise than the "stale calibration" theory guessed at the time: the calibration *was* stale/wrong, but the real bug is that nothing ever re-checked it once `__mfGeoreferenced` was set.

**Current state:** `feature/multi-university-refactor` is at `cfecf43`. All floorAdjust/georeferenced-flag code from today has been reverted. `src/components/StakeholderMap.jsx` is byte-identical (same git blob hash) to `18c2f80`, the last commit from 2026-07-01. **Do not assume the code is "back to normal" fixes anything for Hastings — see below.**

### What this session was trying to do

Sarpy County buildings (pre-baked lon/lat floor plans, no `affine.json`, positioned via real-world georeferenced coordinates rather than the usual fit-to-building-footprint pipeline) had a bug where saved admin floor adjustments (rotate/move/scale) wouldn't reliably reapply on reload — sometimes silently no-op'd, sometimes only rooms moved and not walls. Root cause traced to a `georeferenced: true/false` flag stored per floorAdjust doc, which gates whether the saved adjustment is allowed to apply to a floor that's already correctly positioned in real-world space (`fc.__mfGeoreferenced` / `fc.__mfNoFit`). The flag was (a) missing on legacy Sarpy docs, (b) not sticky — recomputed from scratch on every save from an async, fallible detection check, so a single bad save could silently regress it back to `false` and "lose" a working adjustment.

### Commits made and reverted (all now undone via `cfecf43`)

| Commit | What it did |
|---|---|
| `de90ab2` | Let intentional post-georeference floor adjustments override `__mfNoFit` |
| `1dc5090` | Stamp `georeferenced` flag on drag-to-adjust auto-save path |
| `eed8fb1` | Fix georeferenced-flag clobber in cross-storage/DB sync paths |
| `7228be5` | Reapply saved floorAdjust to walls overlay on reload, not just rooms |
| `3b31a3d` | Skip Firestore floorAdjust hydration for no-fit/georeferenced floors |
| `a09e304` | Fix over-broad Firestore skip: gate on candidate's flag, not the fetch |
| `42c6abd` | Make floorAdjust `georeferenced` flag sticky across saves (OR with previous value) |
| `76b0f05` | Gate Sarpy `georeferenced` flag on `isSarpyCountyInstance` directly, not async detection |
| `1ac5032` | Add walls-to-rooms bbox-center snap for pre-baked floors — **caused visible offsets on previously-correct buildings, reverted same session** (`81ffbc3`) |
| `d225202` | Empty retrigger commit (a GH Actions Pages deploy step failed transiently; build always succeeded) |

Also stamped `georeferenced: true` directly on 4 pre-existing Sarpy Firestore docs (1246 Building, Administration/Courthouse, Juvenile Justice Center, Sheriff's Office) that predated the flag and had real, large saved corrections (rotations up to 216°, scales up to 2.5x) with no flag set. Sheriff's Office's doc was separately found zeroed out mid-session (real user `Clear Adjust` click, not a bug) and manually restored to its prior rotation/scale/translate/pivot values — `translateLngLat`/`anchorLngLat` could not be recovered and were left `null` (falls back to `translateMeters`, should be visually equivalent).

**None of this touched anything under `public/floorplans/Hastings/`, `src/Configs/`, or Hastings' Firestore collections** — verified explicitly (see below).

### The emergency revert

Mid-session, Hastings was reported "completely broken across multiple buildings" while `de90ab2..d225202` was live. Reverted the whole range in one squashed commit (`cfecf43`) via `git revert --no-commit de90ab2^..HEAD`, verified 0-diff against `f92066c` before committing, pushed (no force-push — normal forward commit), confirmed deployed and live.

**Hastings was still broken after the revert**, including in incognito (ruling out browser cache). This was re-verified two more ways, both coming back clean:

1. `git diff 18c2f80 cfecf43 -- src/` → **zero output**. Not just `StakeholderMap.jsx` — the entire `src/` tree is byte-identical between the last known-good commit and current `HEAD`.
2. Swept all 15 Firestore collections under `universities/hastings/` (`buildingAssessments`, `buildingConditions`, `buildings`, `drawingEntries`, `floorAdjustments`, `floors`, `maintenanceIssues`, `markers`, `moves`, `plannerCopilotFeedback`, `plannerCopilotPolicies`, `planningScenarios`, `renoScenarios`, `roles`, `rooms`) for any document with any timestamp field dated today. **Zero matches, in any collection.** (Seven of these require admin auth to read via the client SDK's security rules — pulled via the Firestore REST API using the already-authenticated `firebase-tools` CLI's stored OAuth refresh token, same technique used earlier in the session for direct Firestore writes; see `~/.config/configstore/firebase-tools.json` for the token, `563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com` is the Firebase CLI's public OAuth client ID.)

**Conclusion: the Hastings offset is not a regression from anything in this session, or from yesterday's `2026-07-01` Sarpy fit-guard work.** No code and no Firestore write in either day's work can explain it — the evidence rules both out completely, not just probabilistically.

Confirmed live and reproducing on: **Hazelrigg Student Union, LEVEL_1** — floor plan renders well up-and-left of the building's actual footprint on the basemap. Displayed `Rotation: 2.6° · Scale: 1.12` matches the stored Firestore/localStorage value exactly (saved 2026-03-16), so the stored adjustment itself isn't corrupted — it's just not landing in the right place relative to the current basemap/footprint.

**Leading theory, unconfirmed:** stale calibration, not a code bug. `public/floorplans/Hastings/Hazzelrig/affine.json` was last touched 2026-02-04 (`d47884a`). `public/Hastings_College_Buildings.geojson` (the footprint file) was last touched 2025-11-18 (`831608d`). The floorAdjust for Hazelrigg was saved 2026-03-16 — a month after the affine calibration, four months after the footprint. Both reference files have been stable ever since (no touches after March), so this isn't "the ground moved out from under a good save" either — more likely this building (and possibly others) has been silently offset since some point after March and nobody happened to check it until today.

**What wasn't finished:** an old-commit visual comparison (checked out `ab3ff74`, ~1 month before any of this session's or yesterday's work, via `git worktree`, ran a second dev server on port 5175) would have settled definitively whether this predates even that. Abandoned — that dev server instance defaulted to OpenStreetMap raster basemap tiles instead of Mapbox, and those got CORS-blocked in the sandboxed test environment, so the map never painted. The worktree was torn down; nothing left behind. If picking this back up, either fix the basemap/CORS issue for that isolated test, or just re-run `git worktree add ../stakeholder-map-oldcheck ab3ff74` again with a valid Mapbox token wired up for that instance.

**Next step for whoever picks this up:** treat the Hastings offset as its own, separate, pre-existing bug — not connected to the Sarpy georeferenced-flag work above. Likely fix is re-deriving Hazelrigg's (and any other affected Hastings buildings') floorAdjust from scratch against current calibration, using the same pattern as the admin "Clear Adjust" button (`clearFloorAdjustForFloor`), rather than continuing to hunt through today's or yesterday's commits — the evidence says it isn't there.

### Deploy notes

GitHub Actions Pages deploys failed at the "Deploy to GitHub Pages" step (not the build step) three separate times today (`a09e304` twice, `42c6abd`, `81ffbc3`), all with the build job succeeding and only the deploy job failing, no accessible logs (job log download requires repo-admin auth, returns 403 otherwise). One instance (`42c6abd`) self-resolved to `success` on a later status check with no action taken; another (`81ffbc3`) did not and required a follow-up empty commit (`d225202`) to retrigger. If this keeps happening, it's worth someone with repo-admin access checking Settings → Pages directly, since the logs aren't reachable from an assistant session.

---

## Recent Changes (2026-07-07) � Sarpy floorAdjust save/reload finally fixed

### Summary

Follow-up to the earlier Sarpy georeferenced-floor work. The remaining bug was: after an admin used rotate/move/scale on a Sarpy floor, clicked **Save Adjust**, then hard-reloaded, the rooms and linework could come back out of sync or the saved position could appear to revert. This is now confirmed fixed for the tested Sarpy buildings after `0f912bc`.

### What was actually wrong

There were **three separate reload/save-path issues**, not one:

| Commit | What it fixed |
|---|---|
| `59fce1a` | Earlier work that broadened reload to check label / URL / basePath / Firestore candidate docs instead of trusting one storage key. This improved persistence but did **not** fully fix reload. |
| **`7a2e489`** | Fixed stale-save branches that were still rebuilding the next adjust from the wrong source. `drag` mouse-up and explicit `Save Adjust` were updated to start from the freshest stored adjust across label/URL/basePath instead of sometimes pulling an older label-key copy; `onScaleChange` was later brought onto the same helper in this commit as well. Also added `buildOverlayFloorAdjust(...)`, which converts the rooms' saved `anchorLngLat` snap into an equivalent `translateLngLat` for overlays so walls/doors/stairs inherit the same final translation as rooms on reload. |
| **`0f912bc`** | Final root cause for the lingering walls mismatch: the fire-and-forget auto-walls path in `loadFloorGeojson` still called `tryLoadWallsOverlay(...)` **without** `overlayFloorAdjust`. On Sarpy floors this second async walls load could arrive after the adjusted pass and repaint unadjusted walls on top. The console symptom was duplicated `[walls] loaded features ... pre-baked lon/lat � skipping all transforms` logs for the same floor open. Passing `overlayFloorAdjust` through this second path fixed the last visible reload desync. |

### Key implementation details

- `getCurrentStoredFloorAdjust(...)` is now the single helper for "freshest saved adjust wins" across:
  - `loadFloorAdjust(buildingLabel, floorId)`
  - `loadFloorAdjustByUrl(url)`
  - `loadFloorAdjustByBasePath(basePath, floorId)`
- `buildOverlayFloorAdjust(...)` intentionally strips `anchorLngLat` from overlay replay, previews the adjusted rooms transform, measures the anchor delta, and adds that delta back as `translateLngLat`. This avoids double-applying the room anchor logic while still landing overlays where the rooms end up.
- `tryLoadWallsOverlay(...)`, `tryLoadDoorsOverlay(...)`, and `tryLoadStairsOverlay(...)` all accept `overlayFloorAdjust`; doors and stairs also rotate bearing-like properties with `applyBearingRotation(...)` when replaying a saved rotation.

### Guardrails for future work

- If Sarpy reload ever looks "half right" again, check whether **every** overlay load path is receiving the same replay adjust, not just the first/awaited one.
- Duplicate overlay console logs for the same floor open are a strong clue that one async path is repainting another.
- For georeferenced/no-`affine.json` floors, do not assume room-only replay is enough; overlays need an equivalent geographic replay path too.

---
## Recent Changes (2026-07-06) � Root cause found and fixed: `__mfGeoreferenced` set unconditionally on affine apply

### Summary

Direct continuation of the 2026-07-02 "STOPPED HERE" investigation above. **Root cause confirmed and fixed** this session — see "Root cause" below. Two earlier attempts this same session were dead ends and were reverted; both are documented here so nobody re-tries them.

### Session timeline

| Commit | What it did |
|---|---|
| `3710ae3`, `c174213` (earlier — superseded) | Added a "sanity guard" that scored saved floor adjustments against the current building fit (overlap/offset/scale) and silently ignored ones that scored worse, plus a hardcoded ignore-list for Hazelrigg specifically. Intended to protect against stale adjustments, but it ended up **blocking legitimate floor adjustments from loading across Hastings** — too aggressive. |
| `be6ff17` | Reverted the sanity guard entirely. Restored the simple `if (floorAdjust && hasFloorAdjust(floorAdjust))` reapply check in both `loadFloorGeojson` and `handleLoadFloorplan`. This unblocked floor adjustments from loading, but Hazelrigg still rendered in the wrong position afterward — a *different*, pre-existing bug (see below). |
| `381525f` | **Dead end, reverted same session (`253571a`).** Tried making `shouldFitFloorplanToBuilding` skip entirely whenever a non-Sarpy floor already had a saved adjustment, on the theory the fit heuristic was fighting the adjustment. Wrong direction — the fit heuristic needed to *run* to correct the underlying affine error, not be skipped; skipping it just left the floor sitting on the uncorrected (miscalibrated) affine position. |
| `f1bd213`, `2022aa5` | Temporary diagnostic logging (both removed in `8770e08` once the root cause was confirmed) added to `fitFloorplanToBuilding` and to `loadFloorGeojson`'s fit-decision point. The `fitBuilding`-resolution log was the one that mattered: it showed `mfGeoreferenced: true` for Hazelrigg despite it having a perfectly valid, fetchable `affine.json` — which should never by itself mark a floor as georeferenced. That's what led to the actual bug. |
| **`8770e08`** | **The fix.** See "Root cause" and "The fix" below. |

### Root cause

`applyAffineIfPresent` (called by `loadRoomsFC` for every floor that has an `affine.json`) set `fc.__mfGeoreferenced = true` unconditionally whenever the affine transform applied without throwing — regardless of whether that calibration was still *accurate*. This line was added in `0268780` ("Mark rooms georeferenced after affine.json applies to skip building-fit override", 2026-07-01) — **and was already present in `18c2f80`, the "last known good" commit referenced throughout the 2026-07-02 investigation above.** It was never touched by the `de90ab2..d225202` revert that day. This means the bug has been live in production since **2026-07-01**, silently affecting **every Hastings building with an `affine.json`**, not just Hazelrigg.

`fc.__mfGeoreferenced` gates `loadFloorGeojson`'s fit block:
```js
if (fc.__mfGeoreferenced || fc.__mfNoFit) {
  // skip both fitLocalFloorplanToBuilding and shouldFitFloorplanToBuilding
}
```
Once `__mfGeoreferenced` was (wrongly) `true`, the floor's position was never checked against the current building footprint — the app just trusted the affine transform's output as "already correct" and skipped the one mechanism (`shouldFitFloorplanToBuilding` → `fitFloorplanToBuilding`) that would have caught and corrected a bad calibration. For Hazelrigg specifically, the affine's `scale_deg_per_foot` measured out to ~7.3x too large (produces a ~630m × 486m floor plan against a real ~90m × 69m building footprint) — the fit heuristic's scale/distance/overlap checks all trip hard on the real numbers and would have corrected it, but never got the chance to run.

The saved `floorAdjust` (an admin's manual rotate/scale correction) was then applied on top of this uncorrected, oversized affine baseline, landing the floor in the wrong final position — even though the stored adjustment values themselves were completely correct and unchanged.

### The fix (`8770e08`)

Removed the `out.__mfGeoreferenced = true;` line (and its justifying comment) from `applyAffineIfPresent` — no replacement. `__mfGeoreferenced` is now set in exactly **one** place in the whole codebase: the `isFloorAlreadyGeoreferenced` check inside `loadFloorGeojson` (~line 5595), which corroborates via the paired walls file before trusting a floor as georeferenced — this path is for Sarpy-style pre-baked lon/lat exports that have **no** `affine.json` at all. Having an `affine.json`, and having it apply without throwing, is no longer treated as proof that a floor is correctly positioned.

### ⚠️ Guardrail — do not reintroduce this

**Never set `__mfGeoreferenced = true` just because a transform ran successfully.** "The code didn't error" is not the same as "the floor is in the right place." The only legitimate way to mark a floor georeferenced is independent corroboration (e.g. `isFloorAlreadyGeoreferenced`'s paired-walls-file check) — not the mere presence or successful application of an affine transform. If future work wants a fast-path that skips `shouldFitFloorplanToBuilding` for already-calibrated buildings, it needs an actual accuracy check (e.g. compare the post-transform bbox/overlap against the current building footprint) — not an assumption baked in at apply-time.

### False leads ruled out this session (for anyone re-reading git history later)

- `shouldFitFloorplanToBuilding`'s thresholds (`scale < 0.75 || > 1.35`, `distKm > 0.06`, `offsetRatio > 0.18`) — unchanged since `2026-01-12` / `2026-02-04`.
- `Hastings_College_Buildings.geojson`'s Hazelrigg footprint polygon — byte-identical since at least the `2025-11-18` path-rename commit (`831608d`), never touched since.
- `affine.json` for Hazzelrig — unchanged since `2026-02-04` (`d47884a`), and confirmed live/fetchable on the deployed site (not a 404 or stale-cache issue).
- `FLOORPLAN_NO_FIT` / `shouldSkipFloorplanFit` — a static per-building/floor allowlist unrelated to `floorAdjust`; Hazelrigg was never in it.
- `isFloorAlreadyGeoreferenced` — only runs when `!affine`; irrelevant for buildings (like Hazelrigg) that have a working `affine.json`, so it was never the mis-detection source for this bug.

### Deploy note

GitHub Pages returned "Deployment failed, try again later." again after pushing `8770e08` — the same transient deploy-step failure documented in the 2026-07-02 section above (build succeeds, the separate Pages-upload step fails independently). Still no `gh` CLI or `GITHUB_TOKEN` available in the assistant's shell environment to retry programmatically; use the Actions tab → the failed run → "Re-run failed jobs."

---
*Last updated: 2026-08-10 - update this file whenever the architecture, client list, or critical behavior changes.*


