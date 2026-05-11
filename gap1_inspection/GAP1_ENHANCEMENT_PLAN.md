# Gap 1 — Visual Car Inspection Widget: Enhancement Plan

**Module:** `gap1_inspection`  
**Current version:** `19.0.1.0.1`  
**Widget type:** Odoo 19 OWL Component + HTML5 Canvas  
**Author:** Torz Trading / Bright Information Systems  
**Last updated:** 2026-05-11 (plan sync: Phases E–F + PDF tests + field `x_inspection_prewash_locked`)  

**Sibling module (shipped):** `gap1_inspection_portal` — customer/technician portal for the same canvas widget (token URL, `/my/inspections`, save API, stage-based readonly, “Send Inspection Link”). Detail: `../gap1_inspection_portal/INSPECTION_PORTAL_PLAN.md` (P-0 through P-7 marked complete 2026-05-11). Widget source in `gap1_inspection` was **not** forked; portal loads existing JS/XML via `web.assets_frontend` plus a small bridge (`inspection_portal_interaction.js`) and `_polyfill_standard_field_props.js`.

---

## Execution Rules (MUST follow for every step)

> These rules apply to every developer or AI agent working on this module.

1. **Never rush implementation.** Work in controlled micro-steps only.
2. **Test after every micro-step.** Do not proceed until the current step is validated.
3. **Stop after every completed step.** Wait for explicit approval before continuing.
4. **Never modify multiple unrelated areas at once.**
5. **Prefer backward-compatible changes only.**
6. **Existing freehand drawing must continue working until replacement is approved.**
7. **Every step must document:** files affected, XML changes, JS changes, Python changes, assets impact, OWL lifecycle impact.
8. **Before writing any code:** always analyse current architecture, existing widget lifecycle, current JSON schema, backward compatibility risks, mobile compatibility risks, and Odoo asset bundling risks.

---

## Reference: Physical Inspection Sheet (Torz Trading)

> Source: Manual inspection sheet used by Torz Trading / Tinting and Protection Center

The physical sheet used by the business contains the following sections. This is the **design reference** for the digital widget:

### Header fields
| Field (EN) | Field (AR) |
|---|---|
| Job No. | بطاقة عمل |
| Car Make | ماركة السيارة |
| Car Model | موديل سيارة |
| Color | اللون |
| VIN No. | فين |
| Registration No. | رقم التسجيل |
| Date | التاريخ |
| Time | الرقت |

### Car diagram views (on the sheet)
- Top-down (left side)
- Left side profile
- Right side profile
- Front view (right side)
- Rear view (right side)

### Damage key codes (on the sheet)
| Code | Meaning |
|---|---|
| S | Scratch |
| C | Crack |
| X | Chip |
| R | Rust |
| — | Paint Defect |

> ✅ Fixed — widget now uses "Paint Defect" (Quick Fix 1 completed 2026-05-10).

### Pre-wash / Post-wash damage table
The sheet has two side-by-side tables (Arabic / English bilingual):
- **PRE WASH DAMAGE REPORT / تقرير الأضرار قبل الفسيل**
- **POST WASH DAMAGE REPORT / تقرير الأضرار بعد الفسيل**

Each table has: `KEY | DESCRIPTION / الموصفاة` rows (handwritten).

This is the **physical equivalent** of our Phase C (structured markers) + Phase E (Before/After comparison).

### Signature line
- Inspect By / مراقب الفحص
- Signature / توقيع

---

## Gap Analysis: Physical Sheet vs. Digital Widget

| Feature | Physical Sheet | Our Widget | Gap |
|---|---|---|---|
| 5-view car diagrams | ✅ | ✅ Done (Phase B) | None |
| Scratch, Crack, Chip, Rust | ✅ | ✅ Done | None |
| Paint Defect damage type | ✅ (— code) | ✅ Done (Quick Fix 1) | None |
| Pre-wash damage record | ✅ | ✅ Done (Phase E) | Pre-Wash branch in JSON v3 |
| Post-wash damage record | ✅ | ✅ Done (Phase E) | Post-Wash branch + **NEW** diff in PDF |
| Structured KEY + Description table | ✅ (handwritten) | ✅ Done (Phase C) | None |
| Job No. / Car info header | ✅ | ❌ Low priority | Already on task/job card |
| Inspector signature | ✅ | ❌ Low priority | Can use Odoo chatter/sign |
| PDF printout | ✅ (it IS a paper form) | ✅ Done (Phase F) | QWeb PDF + `ir.actions.report` on `project.task` |
| Shareable digital link (off paper) | ❌ | ✅ Done | `gap1_inspection_portal` — token URL, `/my/inspections`; PDF from backend **Print → Inspection Report** |

---

## Gap 1 Coverage Status

| Business requirement | Status | Notes |
|---|---|---|
| Mark damage on car diagram | ✅ Done | Freehand drawing on canvas |
| Damage types: Scratch, Crack, Chip, Rust | ✅ Done | Color-coded toolbar |
| Paint Defect damage type | ✅ Done | Quick Fix 1 completed |
| Auto-save to task JSON field | ✅ Done | Saves as PNG data-URL in `x_inspection_data` |
| Visible on Field Service job card | ✅ Done | "Car Inspection" tab on task form |
| Readonly in posted/done tasks | ✅ Done | `props.readonly` + Pre-Wash server lock (`x_inspection_prewash_locked`, `write()` guard) |
| Clear / reset diagram | ✅ Done | Clear button redraws base outline |
| Realistic proportioned car silhouette | ✅ Done | Phase A — Bézier body, wheels, lights, grille |
| Multi-view (Top / Front / Rear / Left / Right) | ✅ Done | Phase B — 5 switchable tabs, independent save |
| Pre-wash damage recording | ✅ Done | Phase E — v3 `before` branch; UI **Pre-Wash**; locked when `state` closed or `stage_id.fold` |
| Post-wash damage recording | ✅ Done | Phase E — v3 `after` branch; UI **Post-Wash**; PDF shows **★ NEW** vs matched markers |
| Structured damage markers (click-to-place) | ✅ Done | Phase C — pin mode with editable type/note/delete popover |
| KEY + Description damage table | ✅ Done | Phase C — markers persist as structured records (S/C/X/R/P codes) |
| Touch / tablet support | ✅ Done | Phase D — touch proxies, scroll prevention, ResizeObserver + DPR-aware responsive canvas |
| Portal inspection page (token + logged-in) | ✅ Done | `gap1_inspection_portal` — GET `/inspection/<id>`, `/my/inspection/<id>`, OWL mount + save |
| POST save from portal with v2 validation | ✅ Done | `/inspection/<id>/save` (JSON), soft errors, `x_damage_summary` refresh |
| “Send Inspection Link” + bilingual mail | ✅ Done | Token rotation on send, confirmation on task form |
| Customer `/my/inspections` list + home counter | ✅ Done | Pagination, sort, “Not started” empty state, breadcrumbs |
| Readonly portal when task closed / folded stage | ✅ Done | Server-side lock on save + warning banner + `damage_summary` card |
| PDF damage report (bilingual) | ✅ Done | Phase F — `report/inspection_report*.xml`; open task → **Print → Inspection Report**; optional URL `/report/pdf/gap1_inspection.inspection_report_template/<id>` |
| Inspector signature capture | ❌ Low | Can use Odoo's native sign/chatter |

**Current conclusion:** The **field-service widget** in `gap1_inspection` is feature-complete through **Phase E** (Pre/Post-Wash, JSON v3, server-side Pre-Wash lock) and **Phase F** (bilingual QWeb PDF). **Customer/technician access** remains in **`gap1_inspection_portal`**. Optional polish: dedicated **“Print Inspection Report”** form button (Python `action_print_inspection_report()` exists; not yet added to `worksheet_inspection.xml` — users rely on **Print** menu binding).

---

## Immediate Quick Fix (before Phase C)

### Quick Fix 1 — Rename "Other" → "Paint Defect" ✅ COMPLETED

**Delivered:** 2026-05-10  
**File:** `car_inspection_widget.js` — TOOLS constant only  
**Risk:** 🟢 Zero — label change only, color unchanged

```javascript
// DONE — TOOLS[4]
{ color: "#27ae60", label: "Paint Defect" },
```

---

## Current Architecture

### Widget Lifecycle

```
OWL Component created
  └── setup()
        ├── this.TOOLS = TOOLS                       ← module-level constant (safe, never reactive)
        ├── this.state = useState({color, currentView, drawingMode, popover})
        ├── this._markers = []                       ← in-memory marker list (Phase C)
        ├── this._resizeObserver / _resizeRafId      ← responsive canvas (Phase D)
        └── onMounted → setTimeout(0)                ← deferred to stay outside OWL render cycle
              ├── _bindTouchListeners()              ← non-passive touch (Phase D)
              ├── _applyCanvasSize()                 ← DPR + logical-space transform (Phase D)
              ├── _observeResize()                   ← rAF-throttled ResizeObserver (Phase D)
              ├── _drawCarOutline()                  ← dispatcher → calls view-specific method
              └── _loadSavedImage()                  ← _loadSavedFreehand + _loadSavedMarkers + _drawMarkers

onWillUnmount (Phase D)
  └── _unbindTouchListeners + _resizeObserver.disconnect() + cancelAnimationFrame

User draws (freehand mode) → onMouseDown / onMouseMove / onMouseUp
  └── _saveData() → props.record.update({ x_inspection_data: v2 })

User clicks (pin mode) → onMouseDown
  ├── _hitMarker → if found, _openPopover
  └── else _placeMarker → _redrawAll → _saveData

User clicks tab → switchView(view)
  └── _saveData() → state.currentView = view → setTimeout → _drawCarOutline + _loadSavedImage
```

### JSON Schema Versions

| Version | Format | When written |
|---|---|---|
| v0 (legacy) | `{ "image": "data:..." }` | Old records — read-only compat |
| v1 (legacy) | `{ "_v": 1, "top": { "image": "..." }, "front": {...}, ... }` | Phase B — read-only compat |
| v2 (legacy write) | `{ "_v": 2, "images": { "top": { "image": "..." }, ... }, "markers": [...] }` | Phase C — still loaded; upgraded to v3 on save |
| v3 (current) | `{ "_v": 3, "before": { "images": {...}, "markers": [...] }, "after": { ... } }` | Phase E ✅ — Pre/Post persistence + PDF/report pipeline |

### Known OWL Rules (hard-learned)

- Tool arrays / static config → **module-level constants** (never instance properties in `setup()`)
- Canvas DOM operations → **always inside `setTimeout(() => {}, 0)`** inside `onMounted`
- No `ctx.roundRect()` → use custom `_rrect()` (Chrome 99+ only)
- Register widget as `{ component, supportedTypes: ["json"] }` — not the raw class
- `t-foreach` on a non-reactive array causes infinite re-render → must be `this.TOOLS = TOOLS` (module constant)

---

## Technical Debt & Risk Register

| Area | Risk | Severity | Status |
|---|---|---|---|
| JSON schema had no version field | ✅ Fixed — `_v` field added in Phase B | 🟢 Resolved |
| Canvas fixed at 700×400 | ✅ Each view now has its own drawing routine | 🟢 Resolved |
| `state` only held `color` | ✅ `currentView` added in B-Step 1 | 🟢 Resolved |
| `_loadSavedImage()` assumed `val.image` | ✅ Now handles v0 + v1 with null-path safety | 🟢 Resolved |
| No `onWillUnmount` | ✅ Fixed — Phase D added `onWillUnmount` (touch listener + ResizeObserver + rAF cleanup) | 🟢 Resolved — Phase D |
| "Other" label doesn't match physical sheet | ✅ Fixed — now "Paint Defect" | 🟢 Resolved — Quick Fix 1 |
| No structured damage data | ✅ Fixed — pin mode + JSON v2 markers + computed `x_damage_summary` | 🟢 Resolved — Phase C |
| No Before/After separation | ✅ Fixed — JSON v3 `{ before, after }`, dual UI mode, PDF diff | 🟢 Resolved — Phase E |
| Asset cache in browser | JS/XML changes require hard-refresh | 🟢 Low |

---

## Phase A — Realistic Car Diagram ✅ COMPLETED

**Delivered:** 2026-05-10  
**Status:** Live in production database `bright_dev`

### What was built
- Proportioned sedan body shape using Bézier curves and gradient fill
- Drop shadow for depth
- Translucent windscreens (front + rear)
- Elliptical wheels with tyre, rim, and hub
- Headlights (yellow) and tail lights (red) as trapezoid shapes
- Front grille with vertical slats
- Door split lines (dashed)
- Door handles, side mirrors
- Direction labels (FRONT / REAR / LEFT / RIGHT)
- Scale bar (≈1m reference)
- Canvas enlarged from 500×300 → **700×400 px**

### Files changed
- `static/src/js/car_inspection_widget.js` — `_drawCarOutline()` fully rewritten + `_wheel()` helper added
- `static/src/xml/car_inspection_widget.xml` — canvas dimensions updated

---

## Phase B — Multi-View Tabs ✅ COMPLETED

**Delivered:** 2026-05-10  
**Playwright tests:** 5/5 pass  
**Status:** Live in production database `bright_dev`

### What was built
- 5 switchable view tabs: **Top / Front / Rear / Left / Right**
- Each tab has its own **distinct car diagram** (top-down, head-on front, head-on rear, left profile, right profile)
- Each view **saves independently** — switching tabs auto-saves the current drawing first
- Old v0 `{ image }` records still display correctly on the Top tab
- JSON schema upgraded to v1 `{ _v:1, top:{image}, front:{image}, ... }`

### Micro-steps delivered
- B-1 ✅ `currentView: "top"` added to state
- B-2 ✅ JSON schema v1 + v0 backward compatibility
- B-3 ✅ 5 tab buttons rendered above toolbar
- B-4 ✅ Tabs wired — `switchView()` saves before switching
- B-5 ✅ View dispatcher + `_drawFrontView`, `_drawRearView`, `_drawSideView`
- B-6 ✅ Full Playwright regression — no OWL errors, all 5 canvases render uniquely

### Files changed
- `static/src/js/car_inspection_widget.js` — `switchView()`, `_saveData()`, `_loadSavedImage()`, `_drawTopView()`, `_drawFrontView()`, `_drawRearView()`, `_drawSideView()`
- `static/src/xml/car_inspection_widget.xml` — tab UI + click wiring

---

## Phase C — Structured Damage Markers ✅ COMPLETED

**Delivered:** 2026-05-10  
**Status:** Live in production database `bright_dev`

### Business value
Replaces the manual "KEY | DESCRIPTION" columns on the physical inspection sheet with structured digital records that can be searched, counted, and reported.

### What was built
- Mode toggle in toolbar: ✏️ **Draw** (freehand) / 📍 **Pin** (click-to-place markers)
- Click empty canvas in Pin mode → places coloured marker with letter code (S/C/X/R/P) and `#id` badge
- Click existing marker → opens popover with: type select, note input, delete button
- Markers stored as `{ id, view, x_pct, y_pct, type, color, code, note }` — device-independent positions
- JSON schema upgraded through **v2** to **v3** (current on save): `{ _v:3, before: {...}, after: {...} }` (see Phase E)
- Backward compatibility preserved: v0 `{image}` and v1 `{_v:1, top:{image},...}` still load correctly
- Python `x_damage_summary` computed field on `project.task` aggregates markers per type (e.g. `S×2  C×1  P×3`), `store=True` so it can be searched/filtered/grouped in views

### JSON schema (v2 — legacy flat; still readable)

```json
{
  "_v": 2,
  "markers": [
    { "id": 1, "view": "top",   "x_pct": 0.45, "y_pct": 0.22, "type": "scratch",      "color": "#e74c3c", "code": "S", "note": "deep scratch driver door" },
    { "id": 2, "view": "front", "x_pct": 0.60, "y_pct": 0.80, "type": "paint_defect", "color": "#27ae60", "code": "P", "note": "oxidation on bumper" }
  ],
  "images": {
    "top":   { "image": "data:image/png;base64,..." },
    "front": { "image": "data:image/png;base64,..." }
  }
}
```

- `x_pct` / `y_pct` = position as % of canvas → device-independent
- `type` values: `scratch`, `crack`, `chip`, `rust`, `paint_defect`

**Current persisted shape (v3 — Phase E):** see Phase E section above (`before` / `after` each with `images` + `markers`).

### Micro-steps delivered

- C-Step 1 ✅ `drawingMode: "freehand"` added to state (default freehand)
- C-Step 2 ✅ Mode toggle buttons (Draw / Pin) above damage colour toolbar
- C-Step 3 ✅ `_placeMarker()` — click-to-place logic with auto-incrementing IDs and % coordinates
- C-Step 4 ✅ `_drawMarkers()` — coloured circles with letter codes S/C/X/R/P + `#id` badges
- C-Step 5 ✅ Hit-testing (`_hitMarker`) + OWL popover: change type, edit note, delete
- C-Step 6 ✅ JSON schema persistence (v2 flat → superseded by v3 in Phase E) + v0/v1 backward-compat in `_loadSavedFreehand` / `_loadSavedMarkers`
- C-Step 7 ✅ `project.task.x_damage_summary` computed field (stored, depends on `x_inspection_data`)
- C-Step 8 ✅ **PDF** Playwright regression added under `tests/playwright/` (`inspection_pdf.spec.ts`): JSON-RPC auth, seeds `project.task` rows (v0–v3, empty, locked), asserts PDF bytes + `pdf-parse` text (Arabic, placeholders, **★ NEW**). Run with `ODOO_PASSWORD` set; see `tests/playwright/package.json`. *(Canvas multi-view Phase B tests, if any, may still live under `_dev/playwright/` — separate from this PDF suite.)*

### Files changed
- `static/src/js/car_inspection_widget.js` — `_placeMarker`, `_drawMarkers`, `_hitMarker`, `_openPopover`, `closePopover`, `deleteMarker`, `updateMarkerNote`, `updateMarkerType`, `setDrawingMode`, `_redrawAll`, `_loadSavedFreehand`, `_loadSavedMarkers`, `_saveData` (v2), `_damageCode`
- `static/src/xml/car_inspection_widget.xml` — Mode toggle row, popover card, marker legend (extended in Phase E for Pre/Post + lock banner)
- `models/project_task.py` — `x_damage_summary` Char field + `_compute_damage_summary` (further extended in E/F: see Phase E/F rows below)

---

## Phase D — Touch / Mobile Support ✅ COMPLETED

**Delivered:** 2026-05-10  
**Branch:** `feature/gap1-phase-d-touch-responsive`  
**Status:** Live in production database `bright_dev`

### Business value
Technicians can now perform full inspections on iPad / Android tablets / touch laptops in the field with the same fidelity as desktop — touch drawing, pin placement, popover editing, and view switching all work without page-scroll interference, and the canvas adapts to any viewport while staying sharp on retina displays.

### What was built
- Touch event proxy layer that forwards `touchstart`/`touchmove`/`touchend`/`touchcancel` into the existing mouse handlers (zero duplication of drawing logic).
- Page-scroll prevention scoped exclusively to the canvas: `touch-action:none` CSS plus non-passive listeners (`addEventListener(..., { passive: false })`) — Odoo form scrolling outside the canvas remains untouched.
- DPR-aware responsive canvas: a fixed logical 700×400 drawing space mapped onto a backing store sized to `cssW × dpr` for crisp rendering on retina; CSS box scales to wrapper width up to 700px while preserving the 700:400 aspect ratio.
- `ResizeObserver` watches the canvas wrapper; resize callbacks are coalesced via `requestAnimationFrame` and gated by an idempotency check (`_lastCssW` / `_lastDpr`) so repeated callbacks never trigger render loops.
- Saved PNGs always emit at logical 700×400 (via temp-canvas snapshot) so JSON file size and v0/v1/v2 backward compatibility are preserved regardless of DPR.
- Full lifecycle cleanup in `onWillUnmount`: touch listener removal, observer `disconnect()`, pending `cancelAnimationFrame()`.

### Micro-steps delivered

- D-Step 1 ✅ Touch proxies (`onTouchStart`/`onTouchMove`/`onTouchEnd`) + `_normalizeTouchEvent` helper. Mouse handlers untouched. Manual validation: touch drawing, pin placement, popover, view switch, mouse regression all OK.
- D-Step 2 ✅ Scroll prevention: `touch-action:none` on the canvas + JS-side `addEventListener` with `{ passive: false }`; XML `t-on-touch*` attributes removed to avoid duplicate / passive registration. Manual validation: long downward stroke does not scroll the page; off-canvas scroll still works; no `"Unable to preventDefault inside passive listener"` warnings.
- D-Step 3 ✅ Responsive canvas: `LOGICAL_W`/`LOGICAL_H` module constants, `_applyCanvasSize()` (DPR-aware, idempotent), `_observeResize()` (rAF-throttled `ResizeObserver`), `onWillUnmount` cleanup. `_pos`, `_placeMarker`, `_drawMarkers`, `_hitMarker`, all `_drawXxxView` methods, `_loadSavedFreehand`, and `_saveData` rewritten to use the logical drawing space.

### Files changed
- `static/src/js/car_inspection_widget.js` —
  - **Constants:** `LOGICAL_W = 700`, `LOGICAL_H = 400`
  - **State:** `_resizeObserver`, `_resizeRafId`, `_lastCssW`, `_lastDpr`, `_touchListenersBound`, `_touchListenerOptions`, bound touch refs
  - **Lifecycle:** `onMounted` calls `_bindTouchListeners` → `_applyCanvasSize` → `_observeResize` → outline + saved image; `onWillUnmount` unbinds + disconnects + cancels rAF
  - **New methods:** `_normalizeTouchEvent`, `_bindTouchListeners`, `_unbindTouchListeners`, `_applyCanvasSize`, `_observeResize`, `onTouchStart`, `onTouchMove`, `onTouchEnd`
  - **Rewrites:** `_pos` uses logical space; `_loadSavedFreehand` uses `drawImage(img, 0, 0, LOGICAL_W, LOGICAL_H)`; `_saveData` snapshots through a temp 700×400 canvas; all view drawing reads `LOGICAL_W/H` instead of `canvas.width/height`
- `static/src/xml/car_inspection_widget.xml` — `touch-action:none` added to canvas inline style; OWL `t-on-touch*` attributes removed (touch is now bound non-passively from JS)

### Browser support matrix (validated)

| Target | Touch draw | Pin placement | Scroll prevention | Responsive | Sharp on DPR>1 |
|---|---|---|---|---|---|
| Desktop Chrome / Firefox / Safari (mouse) | ✅ | ✅ | n/a | ✅ | ✅ |
| iPad Safari (Pro 11" / Air) | ✅ | ✅ | ✅ | ✅ | ✅ |
| Android tablet Chrome (Galaxy Tab) | ✅ | ✅ | ✅ | ✅ | ✅ |
| Touch laptop Chrome (Edge / Chromium) | ✅ | ✅ | ✅ | ✅ | ✅ |

---

## Phase E — Before / After Comparison (Pre/Post Wash) ✅ COMPLETED

**Delivered:** 2026-05-11 (incremental E-Steps 1–6 + E-Step 5 server lock)  
**Goal:** Digital equivalent of the physical sheet's two damage tables — **Pre-Wash** vs **Post-Wash** — with persistence, readonly Pre-Wash when appropriate, and data for PDF diff.

### Business context
The physical sheet note states:
> *"Note: Initial vehicle inspection check will be superseded by the full cosmetic condition report after the vehicle have been wash"*

**Delivered behaviour:**
- **Pre-Wash / Post-Wash** toggle on the widget (`inspectionMode`); each phase has its own `images` + `markers` per view.
- **Disk format:** JSON **v3** — not the earlier sketch in this plan that nested markers per view under v2; actual shape is:
```json
{
  "_v": 3,
  "before": { "images": { "top": { "image": "data:..." }, "front": {}, ... }, "markers": [ ... ] },
  "after":  { "images": { ... }, "markers": [ ... ] }
}
```
- **Upgrade path:** v0 / v1 / v2 loads into `before`, then clones into `after` where needed; saves emit `_v: 3`.
- **Pre-Wash lock (server):** `project.task.x_inspection_prewash_locked` — computed, `readonly=True`, `store=False` — `True` when `state in ('1_done','1_canceled')` **or** `stage_id.fold`. Exposed invisibly on the task form for OWL (`worksheet_inspection.xml`). `write()` rejects mutating Pre-Wash payload while locked (Post-Wash still writable).
- **Pre-Wash lock (client):** `_isCurrentModeReadonly()` gates canvas, markers, clear; warning banner in XML when applicable.
- **Post vs Pre marker match:** same tolerance as PDF (`DIFF_TOLERANCE` in JS; mirror in Python for report).

### Files changed (Phase E)
- `static/src/js/car_inspection_widget.js` — `_modeData`, v3 load/save, `setInspectionMode`, `_isCurrentModeReadonly`, marker diff helpers, E-Step 6 tolerance
- `static/src/xml/car_inspection_widget.xml` — Pre/Post buttons, lock banner, disabled toolbar when readonly phase
- `models/project_task.py` — `x_inspection_prewash_locked`, Pre-Wash `write()` guard, normalisation helpers used by lock/compare
- `views/worksheet_inspection.xml` — invisible `x_inspection_prewash_locked` next to widget field

---

## Phase F — PDF Export (Bilingual Inspection Report) ✅ COMPLETED

**Delivered:** 2026-05-11  
**Goal:** Printable bilingual inspection sheet (diagrams + damage tables + **NEW** column for unmatched Post-Wash markers).

### Report layout (matching physical sheet)
```
┌─────────────────────────────────────────────────────┐
│  TORZ logo │ INSPECTION REPORT / تقرير الفحص        │
├─────────────────────────────────────────────────────┤
│  Job No. │ Car Make │ Model │ Color │ VIN │ Reg No.  │
├──────────────────┬──────────────────────────────────┤
│  Top-down view   │  Front view                      │
│  Left profile    │  Rear view                       │
│  Right profile   │  Damage KEY legend               │
├──────────────────┴──────────────────────────────────┤
│  PRE WASH DAMAGE │  POST WASH DAMAGE                │
│  KEY │ DESCRIPTION│  KEY │ DESCRIPTION │ NEW        │
│  ... │ ...        │  ... │ ...         │ ★ NEW / - │
├─────────────────────────────────────────────────────┤
│  Inspect By: ________    Signature: ________        │
└─────────────────────────────────────────────────────┘
```

### Files delivered
```
gap1_inspection/
  report/
    inspection_report.xml              ← ir.actions.report + binding to project.task
    inspection_report_template.xml     ← QWeb bilingual template + placeholders
```

- **How to open the PDF:** open a **Project → Task**, then **Print → Inspection Report** (report name bound via `binding_model_id`).  
  Authenticated direct URL pattern: `/report/pdf/gap1_inspection.inspection_report_template/<task_id>`.
- **Python:** `project.task._get_inspection_report_data()`, `_diff_after_markers()`, `_safe_image_src()`, `action_print_inspection_report()` (returns `report_action`; usable for a future form button).
- **Form button (optional / not done):** A visible **“Print Inspection Report”** header button was planned (F-10); only the server method + Print menu exist today — add a `<button type="object" name="action_print_inspection_report"/>` when product wants one-click print from the **Car Inspection** tab.

### Automated regression
- `tests/playwright/` — PDF smoke + text extraction (`pdf-parse`): v0–v3, empty payload, Pre/Post markers with **NEW**, locked task; requires running Odoo + `ODOO_PASSWORD` (see spec header comments).

---

## Implementation Order

```
Phase A ✅ → Phase B ✅ → Quick Fix 1 ✅ → Phase C ✅ → Phase D ✅ → gap1_inspection_portal (P-0..P-7) ✅ → Phase E ✅ → Phase F ✅
(widget)                                                      (portal: same widget bundle; no gap1_inspection fork)   Pre/Post   PDF
```

**Follow-ups (non-blocking):** optional task-form **Print Inspection** object button; expand Playwright to UI-driven print if desired.

---

## Files Changed per Phase

| Phase | Files |
|---|---|
| A ✅ | `js` (`_drawCarOutline` rewritten + `_wheel`), `xml` (canvas size) |
| B ✅ | `js` (`switchView`, `_saveData`, `_loadSavedImage`, `_drawTopView`, `_drawFrontView`, `_drawRearView`, `_drawSideView`), `xml` (tab UI + click wiring) |
| Quick Fix 1 ✅ | `js` (TOOLS constant — 1 word change) |
| C ✅ | `js` (marker mode, click-to-place, popover, v2 schema), `xml` (mode toggle, popover card), `models/project_task.py` (`x_damage_summary` computed field) |
| D ✅ | `js` (`_normalizeTouchEvent`, `onTouchStart/Move/End`, `_bindTouchListeners`/`_unbindTouchListeners` with `{passive:false}`, `LOGICAL_W/H` constants, `_applyCanvasSize` DPR-aware, `_observeResize` rAF-throttled, `onWillUnmount` cleanup, all draw + save + load paths converted to logical space), `xml` (`touch-action:none`, removed OWL `t-on-touch*`) |
| Portal ✅ (sibling) | `gap1_inspection_portal/`: `controllers/portal.py`, `models/project_task.py`, `views/inspection_portal_templates.xml`, `views/project_task_views.xml`, `data/mail_template_data.xml`, `static/src/js/inspection_portal_interaction.js`, `static/src/js/_polyfill_standard_field_props.js`, `__manifest__.py` — **does not edit** `gap1_inspection/static/...` |
| E ✅ | `js` / `xml` (Pre/Post wash, v3 persistence, lock UX), `models/project_task.py` (`x_inspection_prewash_locked`, `write` guard, compare helpers), `views/worksheet_inspection.xml` (invisible lock field) |
| F ✅ | `report/inspection_report.xml`, `report/inspection_report_template.xml`, `models/project_task.py` (`_get_inspection_report_data`, PDF helpers, `action_print_inspection_report`), `__manifest__.py` (report data files), `tests/playwright/*` (PDF regression) |

---

## Technical Notes

### No external SVG/image files needed
All car drawings use Canvas 2D paths only (lines, Bézier curves, arcs). Zero external dependencies. Works fully offline.

### Backward compatibility guarantee
- v0 `{ image }` → always treated as `top` view drawing (legacy, read-only compat)
- v1 `{ _v:1, top: { image }, ... }` → Phase B format (legacy, read-only compat)
- v2 `{ _v:2, images: { top: { image }, ... }, markers: [...] }` → **Phase C legacy shape** (still loaded)
- v3 `{ _v:3, before: { images, markers }, after: { images, markers } }` → **Phase E current write target** (Pre/Post)
- Each version detected by `val._v` field; missing `_v` = v0 legacy
- On save, the widget normalises toward **v3** while preserving freehand/markers per phase and view

### Canvas size per view
- All five views share the same **logical drawing space**: 700 × 400 px (constants `LOGICAL_W` / `LOGICAL_H` in JS).
- CSS display size scales responsively to the wrapper width up to 700 px while preserving the 700:400 aspect ratio (Phase D-3).
- Backing-store size = `cssWidth × devicePixelRatio` for sharp rendering on retina / hi-DPI displays; `ctx.setTransform()` maps logical coordinates back to backing-store pixels.
- Saved PNGs are always emitted at logical 700 × 400 (snapshot taken via temp canvas) — JSON payloads stay device-independent, and v0/v1/v2 records remain interchangeable across desktops, tablets, and phones.

### Damage type codes (matching physical sheet)
| Code | Label | Color |
|---|---|---|
| S | Scratch | 🔴 `#e74c3c` |
| C | Crack | 🟠 `#e67e22` |
| X | Chip | 🔵 `#3498db` |
| R | Rust | 🟣 `#8e44ad` |
| P | Paint Defect | 🟢 `#27ae60` |
