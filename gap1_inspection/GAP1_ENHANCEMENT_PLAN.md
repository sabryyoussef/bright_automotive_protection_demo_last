# Gap 1 — Visual Car Inspection Widget: Enhancement Plan

**Module:** `gap1_inspection`  
**Current version:** `19.0.1.0.0`  
**Widget type:** Odoo 19 OWL Component + HTML5 Canvas  
**Author:** Torz Trading / Bright Information Systems  
**Last updated:** 2026-05-10  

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
| Pre-wash damage record | ✅ | ❌ Phase E | Before mode |
| Post-wash damage record | ✅ | ❌ Phase E | After mode |
| Structured KEY + Description table | ✅ (handwritten) | ✅ Done (Phase C) | None |
| Job No. / Car info header | ✅ | ❌ Low priority | Already on task/job card |
| Inspector signature | ✅ | ❌ Low priority | Can use Odoo chatter/sign |
| PDF printout | ✅ (it IS a paper form) | ❌ Phase F | QWeb report |

---

## Gap 1 Coverage Status

| Business requirement | Status | Notes |
|---|---|---|
| Mark damage on car diagram | ✅ Done | Freehand drawing on canvas |
| Damage types: Scratch, Crack, Chip, Rust | ✅ Done | Color-coded toolbar |
| Paint Defect damage type | ✅ Done | Quick Fix 1 completed |
| Auto-save to task JSON field | ✅ Done | Saves as PNG data-URL in `x_inspection_data` |
| Visible on Field Service job card | ✅ Done | "Car Inspection" tab on task form |
| Readonly in posted/done tasks | ✅ Done | `props.readonly` respected |
| Clear / reset diagram | ✅ Done | Clear button redraws base outline |
| Realistic proportioned car silhouette | ✅ Done | Phase A — Bézier body, wheels, lights, grille |
| Multi-view (Top / Front / Rear / Left / Right) | ✅ Done | Phase B — 5 switchable tabs, independent save |
| Pre-wash damage recording | ❌ Phase E | "Before" mode |
| Post-wash damage recording | ❌ Phase E | "After" mode |
| Structured damage markers (click-to-place) | ✅ Done | Phase C — pin mode with editable type/note/delete popover |
| KEY + Description damage table | ✅ Done | Phase C — markers persist as structured records (S/C/X/R/P codes) |
| Touch / tablet support | ❌ Phase D | Mouse events only |
| PDF damage report (bilingual) | ❌ Phase F | Not yet built |
| Inspector signature capture | ❌ Low | Can use Odoo's native sign/chatter |

**Current conclusion:** Gap 1 is feature-complete for the digital inspection workflow (Phases A + B + C delivered). Remaining work for full parity with the physical sheet → Phase D (touch), Phase E (Pre/Post-Wash), and Phase F (bilingual PDF).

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
        └── onMounted → setTimeout(0)                ← deferred to stay outside OWL render cycle
              ├── _drawCarOutline()                  ← dispatcher → calls view-specific method
              └── _loadSavedImage()                  ← _loadSavedFreehand + _loadSavedMarkers + _drawMarkers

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
| v2 (current) | `{ "_v": 2, "images": { "top": { "image": "..." }, ... }, "markers": [...] }` | Phase C ✅ — current write format |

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
| No `onWillUnmount` | Canvas not cleaned up on tab change | 🟡 Medium |
| "Other" label doesn't match physical sheet | ✅ Fixed — now "Paint Defect" | 🟢 Resolved — Quick Fix 1 |
| No structured damage data | ✅ Fixed — pin mode + JSON v2 markers + computed `x_damage_summary` | 🟢 Resolved — Phase C |
| No Before/After separation | Pre/Post wash not distinguishable | 🔴 High — Phase E |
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
- JSON schema upgraded to **v2** (current): `{ _v:2, images: {top:{image},...}, markers: [...] }`
- Backward compatibility preserved: v0 `{image}` and v1 `{_v:1, top:{image},...}` still load correctly
- Python `x_damage_summary` computed field on `project.task` aggregates markers per type (e.g. `S×2  C×1  P×3`), `store=True` so it can be searched/filtered/grouped in views

### JSON schema (v2 — current)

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

### Micro-steps delivered

- C-Step 1 ✅ `drawingMode: "freehand"` added to state (default freehand)
- C-Step 2 ✅ Mode toggle buttons (Draw / Pin) above damage colour toolbar
- C-Step 3 ✅ `_placeMarker()` — click-to-place logic with auto-incrementing IDs and % coordinates
- C-Step 4 ✅ `_drawMarkers()` — coloured circles with letter codes S/C/X/R/P + `#id` badges
- C-Step 5 ✅ Hit-testing (`_hitMarker`) + OWL popover: change type, edit note, delete
- C-Step 6 ✅ JSON v2 schema persistence + v0/v1 backward-compat in `_loadSavedFreehand` / `_loadSavedMarkers`
- C-Step 7 ✅ `project.task.x_damage_summary` computed field (stored, depends on `x_inspection_data`)
- C-Step 8 ⏳ Full Playwright regression — pending re-run in `bright_dev`

### Files changed
- `static/src/js/car_inspection_widget.js` — `_placeMarker`, `_drawMarkers`, `_hitMarker`, `_openPopover`, `closePopover`, `deleteMarker`, `updateMarkerNote`, `updateMarkerType`, `setDrawingMode`, `_redrawAll`, `_loadSavedFreehand`, `_loadSavedMarkers`, `_saveData` (v2), `_damageCode`
- `static/src/xml/car_inspection_widget.xml` — Mode toggle row, popover card, marker legend
- `models/project_task.py` — `x_damage_summary` Char field + `_compute_damage_summary`

---

## Phase D — Touch / Mobile Support

**Goal:** Full tablet/phone usability for technicians in the field.  
**Estimated effort:** 2 days  
**Prerequisite:** none — can be picked up at any time (Phase C ✅ already delivered)

### Changes required
- `car_inspection_widget.xml` — add `t-on-touchstart`, `t-on-touchmove`, `t-on-touchend`
- `car_inspection_widget.js` — touch coordinate extraction via `ev.touches[0]`; `ev.preventDefault()` to block scroll during drawing; `ResizeObserver` for canvas resize

### Micro-steps
- D-Step 1: Add touch event handlers (pass-through to mouse equivalents)
- D-Step 2: Prevent default scroll on touch during drawing
- D-Step 3: ResizeObserver for canvas width on mobile viewport

---

## Phase E — Before / After Comparison (Pre/Post Wash)

**Goal:** Digital equivalent of the physical sheet's two-column damage table — record damage state **before the wash/service** (Pre-Wash) and **after** (Post-Wash), and show a side-by-side comparison.  
**Estimated effort:** 3 days  
**Prerequisite:** Phase B ✅ and Phase C ✅

### Business context
The physical sheet note states:
> *"Note: Initial vehicle inspection check will be superseded by the full cosmetic condition report after the vehicle have been wash"*

This means:
- **Before mode** = Pre-wash inspection → locked once service starts
- **After mode** = Post-wash report → technician marks new or changed damage

### JSON schema (v2 extended)

```json
{
  "_v": 2,
  "before": {
    "top":   { "image": "...", "markers": [...] },
    "front": { "image": "...", "markers": [...] }
  },
  "after": {
    "top":   { "image": "...", "markers": [...] },
    "front": { "image": "...", "markers": [...] }
  }
}
```

### Changes required
- Toolbar gains **"Mode: Pre-Wash / Post-Wash"** toggle
- Pre-wash mode **locked** (readonly) once task moves to "In Progress" stage
- Readonly form shows both states side-by-side
- Colour overlay highlights **new damage** added in post-wash view

---

## Phase F — PDF Export (Bilingual Inspection Report)

**Goal:** Print a digital version of the physical inspection sheet — car diagrams + structured damage table — in both Arabic and English.  
**Estimated effort:** 2–3 days  
**Prerequisite:** Phase C ✅ (structured markers for damage table — already delivered)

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
│  KEY │ DESCRIPTION│  KEY │ DESCRIPTION              │
│  ... │ ...        │  ... │ ...                      │
├─────────────────────────────────────────────────────┤
│  Inspect By: ________    Signature: ________        │
└─────────────────────────────────────────────────────┘
```

### Files to create
```
gap1_inspection/
  report/
    inspection_report.xml              ← ir.actions.report definition
    inspection_report_template.xml     ← QWeb bilingual template
```

- "Print Inspection Report" button added to task form
- Renders all 5 canvas PNG images inline
- Bilingual headers (AR / EN)
- Tabular marker list: view, type code (S/C/X/R/P), description, pre/post wash column

---

## Implementation Order

```
Phase A  ✅  →  Phase B  ✅  →  Quick Fix 1 ✅  →  Phase C  ✅  →  Phase D  →  Phase E  →  Phase F
Realistic       Multi-          Rename             Structured     Touch       Pre/Post    PDF
  car           view            "Paint             markers +      support     Wash        report
  DONE          DONE            Defect"            table          (mobile)    mode        (bilingual)
                                DONE               DONE           (2 days)    (3 days)    (2–3 days)
```

---

## Files Changed per Phase

| Phase | Files |
|---|---|
| A ✅ | `js` (`_drawCarOutline` rewritten + `_wheel`), `xml` (canvas size) |
| B ✅ | `js` (`switchView`, `_saveData`, `_loadSavedImage`, `_drawTopView`, `_drawFrontView`, `_drawRearView`, `_drawSideView`), `xml` (tab UI + click wiring) |
| Quick Fix 1 ✅ | `js` (TOOLS constant — 1 word change) |
| C ✅ | `js` (marker mode, click-to-place, popover, v2 schema), `xml` (mode toggle, popover card), `models/project_task.py` (`x_damage_summary` computed field) |
| D | `xml` (touch events), `js` (touch handlers, ResizeObserver) |
| E | `js` + `xml` (before/after toggle, diff overlay, stage lock) |
| F | `report/inspection_report.xml`, `report/inspection_report_template.xml`, `__manifest__.py` |

---

## Technical Notes

### No external SVG/image files needed
All car drawings use Canvas 2D paths only (lines, Bézier curves, arcs). Zero external dependencies. Works fully offline.

### Backward compatibility guarantee
- v0 `{ image }` → always treated as `top` view drawing (legacy, read-only compat)
- v1 `{ _v:1, top: { image }, ... }` → Phase B format (legacy, read-only compat)
- v2 `{ _v:2, images: { top: { image }, ... }, markers: [...] }` → **Phase C format (current write target)**
- Each version detected by `val._v` field; missing `_v` = v0 legacy
- On any save, the widget upgrades the record to v2 while preserving any previously saved view images

### Canvas size per view
- Top-down (current): 700 × 400 px
- Front / Rear views: 700 × 400 px (same canvas, different drawing)
- Left / Right views: 700 × 400 px (right view is mirrored left)

### Damage type codes (matching physical sheet)
| Code | Label | Color |
|---|---|---|
| S | Scratch | 🔴 `#e74c3c` |
| C | Crack | 🟠 `#e67e22` |
| X | Chip | 🔵 `#3498db` |
| R | Rust | 🟣 `#8e44ad` |
| P | Paint Defect | 🟢 `#27ae60` |
