# Gap 1 — Inspection Portal: Enhancement Plan

**Module:** `gap1_inspection_portal`
**Current version:** `19.0.1.0.0`
**Type:** Odoo 19 portal extension + frontend OWL bootstrap (reuses `gap1_inspection` widget)
**Author:** Torz Trading / Bright Information Systems
**Last updated:** 2026-05-11
**Sibling modules:** `torz_phase1_workflow` (data baseline), `gap1_inspection` (backend widget)

---

## Decisions (locked 2026-05-11)

| # | Decision | Choice |
|---|----------|--------|
| 1 | Who fills the form | **Both** — portal-login customer AND tokenized link for technician |
| 2 | Auth model | **Reuse `project.task.access_token`** (standard Odoo portal pattern) |
| 3 | Visual | **Reuse the existing OWL canvas widget** (Phase D-tested touch + responsive) |
| 4 | When available | **Manual** — admin clicks "Send Inspection Link" on the task |
| 5 | Module location | **New module `gap1_inspection_portal`** |

---

## Execution Rules (mandatory — same discipline as Phase D)

1. **Never modify `gap1_inspection` source files.** The portal must consume the existing widget bundle from `gap1_inspection/static/src/...` via asset references only.
2. **Never modify `torz_phase1_workflow`.** That module is a data-only baseline.
3. **Work in micro-steps.** P-0 → P-7 below. Stop after each one and wait for explicit "approved to proceed".
4. **Backward compatible only.** Tasks that already have `x_inspection_data` (v0/v1/v2) must continue to load identically in the backend; the portal must read the same JSON schema.
5. **No new fields on `project.task` unless absolutely necessary.** Reuse `access_token` (standard `portal.mixin`).
6. **Public route security:** every controller route must validate either `task.partner_id == request.env.user.partner_id` OR `consteq(token, task.access_token)` before any read or write.
7. **Asset bundle discipline:** add files to `web.assets_frontend` only — do not duplicate them in `web.assets_backend` (already there in `gap1_inspection`).
8. **No emoji** in code, view labels, or commit messages.

---

## Architecture

```
                   ┌─────────────────────────────┐
                   │  project.task (backend)     │
                   │  - x_inspection_data (Json) │← single source of truth
                   │  - x_damage_summary (Char)  │
                   │  - access_token (portal)    │
                   └───────────┬─────────────────┘
                               │
        ┌──────────────────────┼──────────────────────┐
        │                      │                      │
   Backend OWL widget    Portal page          Email "Send Link"
   (gap1_inspection      (this module)        (this module)
    in assets_backend)   (assets_frontend)
        │                      │
   Field widget on form   Standalone OWL mount on
   uses props.record      /inspection/<task_id> page
                          uses fetch() → controller
                          → task.write({x_inspection_data})
```

**Key insight:** the same OWL component class is mounted in two places. Backend uses `props.record.update()`; portal mounts it with a duck-typed `record` whose `update()` method calls the new save controller via `fetch`.

---

## Routes (target)

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/inspection/<int:task_id>` | `public` (with `?access_token=...` validation) | Render portal page; mount widget |
| GET | `/my/inspections` | `user` (portal) | List of inspections for logged-in customer |
| GET | `/my/inspection/<int:task_id>` | `user` | Same as `/inspection/...` but partner-scoped |
| POST | `/inspection/<int:task_id>/save` | `public` (token) or `user` (partner check) | Persist JSON payload |

---

## Micro-Steps

### P-0 ✅ Bootstrap module skeleton

**Goal:** new module installable, no behaviour change.
**Files:** `__init__.py`, `__manifest__.py` (depends on `portal` + `gap1_inspection`), this plan, README.
**Validation:** `odoo-bin -d bright_dev -i gap1_inspection_portal --stop-after-init` succeeds; module appears in Apps list. Backend inspection still works unchanged.

### P-1 Portal access fields + helpers on `project.task`

**Goal:** ensure `project.task` carries `access_token` (inherits `portal.mixin` if not already), expose a method to rotate the token, and an action method `action_send_inspection_link`.
**Files:**
- `models/__init__.py`, `models/project_task.py` — `_inherit = 'project.task'`, optional `_inherit = ['project.task', 'portal.mixin']` if `project.task` doesn't already inherit it (TBD — verify in Odoo 19 source first), `action_send_inspection_link()` opens a `mail.compose.message` wizard.
- `data/mail_template_data.xml` — email template with `{{ task.get_inspection_portal_url() }}` placeholder.
- `views/project_task_views.xml` — adds the "Send Inspection Link" button to the task form (header), only visible when stage in {Vehicle Received, In Progress}.
**Validation:** click the button on a demo task → email composer opens with the templated message → send → email arrives with a `/inspection/<id>?access_token=...` URL (404 expected at this step — controller comes in P-2).

### P-2 Portal controller — GET routes

**Goal:** serve the portal page shell with auth.
**Files:**
- `controllers/__init__.py`, `controllers/portal.py`
  - `class InspectionPortalController(CustomerPortal)`
  - `_inspection_check_access(task_id, access_token)` → returns sudo task or raises `AccessError` / `MissingError`. Validates either `consteq(token, task.access_token)` or `task.partner_id` matches the request user's partner.
  - `@http.route('/inspection/<int:task_id>', auth='public', website=True)`
  - `@http.route('/my/inspection/<int:task_id>', auth='user', website=True)`
- `views/inspection_portal_templates.xml` — `t-name="gap1_inspection_portal.inspection_page"` extends `portal.portal_layout`, contains the mount-point div with `data-task-id` and `data-access-token` attributes.
**Validation:** open `/inspection/<id>?access_token=<bad>` → 404; correct token → page renders with empty mount div + portal chrome. No JS yet.

### P-3 Frontend asset bundle + OWL bootstrap

**Goal:** mount the existing `CarInspectionWidget` on the portal page.
**Files:**
- `static/src/js/inspection_portal_bootstrap.js` — finds the mount point, builds a `record`-shaped object that `update(vals)` calls a fetch to `/inspection/<id>/save`, calls `mount(CarInspectionWidget, mountEl, { props: { record: fakeRecord, readonly: false } })`.
- `__manifest__.py` `assets`:
  - `web.assets_frontend`:
    - `gap1_inspection/static/src/js/car_inspection_widget.js`
    - `gap1_inspection/static/src/xml/car_inspection_widget.xml`
    - `gap1_inspection_portal/static/src/js/inspection_portal_bootstrap.js`
- Investigate: confirm the existing widget does NOT depend on backend-only services (`@web/views/...`) — if it does, gate those imports or pass mocks via env. Worst case: extract a `CarInspectionCanvas` core component out of the field widget — but ONLY if mandatory and approved separately.
**Validation:** open the portal page → the canvas, toolbar, view tabs, pin mode, popover all render and behave like the backend widget. Touch + mouse + responsive resize work. Saving still 404s (controller in P-4).

### P-4 Save endpoint  ✅ COMPLETED (2026-05-11)

**Goal:** persist `x_inspection_data` on POST.

**What was built:**
- `controllers/portal.py` adds **a single** route `@http.route('/inspection/<int:task_id>/save', methods=['POST'], type='json', auth='public', csrf=False)` that covers both auth paths:
  - logged-in user with read access → ok (session cookie carries identity, `_document_check_access` succeeds without a token)
  - anonymous with valid token → ok
  - anything else → soft `{ok: false, error: 'access_denied'}` (HTTP 200 — Odoo `type='json'` convention)
- Reuses `_inspection_get_task()` so the GET and POST routes share **one** access-check code path. No duplicated token logic.
- `_inspection_validate_payload()` enforces v2-only writes:
  - Top level must be a dict with `_v == 2`.
  - `images` must be a dict; only the five canonical view keys (`top`, `front`, `rear`, `left`, `right`) are allowed; entry value must be a dict; if `image` is present it must be a string.
  - `markers` must be a list of dicts; each marker must have a valid `view`; `x_pct` and `y_pct` must be numbers in `[0.0, 1.0]`.
  - Other marker keys (`id`, `type`, `color`, `code`, `note`) are passed through untouched — the schema is owned by `gap1_inspection`, the portal does not policy-enforce optional fields.
- Soft-error model: validation/security failures return `{ok: false, error: <code>}` (no exceptions bubbling through JSON-RPC). Success returns `{ok: true, damage_summary: <recomputed string>}` so the JS can render a status banner without an extra round-trip.
- `task_sudo.write({'x_inspection_data': value})` triggers the existing Phase C `_compute_damage_summary` automatically — verified: writing `{markers: [{type: 'scratch', code: 'S', ...}]}` set `x_damage_summary = "S×1"`.

**Frontend updates (same module, no changes to gap1_inspection):**
- `static/src/js/inspection_portal_interaction.js`:
  - `savePayload()` now parses the JSON-RPC envelope and returns a normalised result `{ok, damage_summary}` / `{ok: false, error}` / `{ok: false, networkError, error}` — never throws, so the OWL widget's draw/marker handlers can't be derailed by an unhandled rejection.
  - A status banner (`.o_inspection_portal_status`) is inserted above the canvas mount point on every save. Three states: success (green, includes damage summary), soft error (red, includes error code), network error (yellow). The banner is created lazily and is mounted on the parent of the OWL container so widget re-renders never wipe it.

**Validation gates (all green):**
| # | Test | Expected | Result |
|---|------|----------|--------|
| 1 | POST valid v2 payload with valid token | `{ok: true, damage_summary: "S×1"}`, DB updated | ✅ |
| 2 | POST with bad token | `{ok: false, error: "access_denied"}`, DB unchanged | ✅ |
| 3 | POST to non-existent task | `{ok: false, error: "not_found"}` | ✅ |
| 4 | POST with `_v: 1` | `{ok: false, error: "unsupported_schema_v1"}`, DB unchanged | ✅ |
| 5 | POST with invalid view key (`hood`) | `{ok: false, error: "invalid_view_key:hood"}`, DB unchanged | ✅ |
| 6 | POST with `x_pct: 1.5` | `{ok: false, error: "marker_bad_x_pct:0"}`, DB unchanged | ✅ |
| 7 | `x_damage_summary` recomputes on write | `S×1` after writing one Scratch marker | ✅ (Phase C compute) |
| 8 | Asset bundle picks up `o_inspection_portal_status`, `damage_summary`, `networkError` | bundle hash rotates to `87ff7d7`, all three strings present | ✅ |

**Manual validation pending (user):** open the portal page on a real device, draw a marker, observe the green "Saved. Damage: ..." banner, then reopen the backend task and confirm the marker persists.

### P-5 "Send Inspection Link" UX polish  COMPLETED (2026-05-11)

**Goal:** finalize the backend button -> email flow.

**What was built:**
- `models/project_task.py`
  - Added `_rotate_inspection_portal_token()` to generate a fresh `project.task.access_token` with `uuid.uuid4()`.
  - Updated `action_send_inspection_link()` to rotate the token before opening the composer. This makes each manual send revoke any older external inspection URLs without adding new fields.
  - Kept the existing no-customer guard: tasks without `partner_id` still raise a clear `UserError`.
- `views/project_task_views.xml`
  - Added an Odoo confirmation prompt to the "Send Inspection Link" button:
    `"This will generate a new private inspection link and invalidate any older inspection links for this task. Continue?"`
  - Updated the helper text to say that older links stop working.
  - Kept button visibility scoped to tasks with `partner_id`; tasks without a customer show the explanatory muted text instead.
- `data/mail_template_data.xml`
  - No behavioral change needed. The existing bilingual EN/AR template already renders `object._get_inspection_portal_url()`, so after token rotation the composer/email body receives the fresh URL.

**Validation gates (all green):**
| # | Test | Expected | Result |
|---|------|----------|--------|
| 1 | Upgrade `gap1_inspection_portal` | Module loads cleanly | Pass |
| 2 | Call `action_send_inspection_link()` on task 131 | Token changes | Pass (`3b4bf...` -> `ba6eb...`) |
| 3 | Render template body after action | Body contains new token and not old token | Pass |
| 4 | Open old public URL | Old link rejected | Pass (`HTTP 404`) |
| 5 | Open new public URL | New link opens portal page | Pass (`HTTP 200`) |
| 6 | Confirm prompt loaded into inherited view | View arch contains invalidate-warning text | Pass |
| 7 | Lint check | No linter errors on touched Python/XML files | Pass |

**Manual validation pending (user):**
1. In the backend task form, open the Car Inspection tab.
2. Click "Send Inspection Link".
3. Confirm the warning dialog appears before the mail composer.
4. Confirm the composer opens with the bilingual email and a URL containing the current token.
5. After sending/canceling, any older link for the same task should no longer open.

### P-6 `/my/inspections` portal list  COMPLETED (2026-05-11)

**Goal:** logged-in customers see all their inspections in one place.

**What was built:**
- `controllers/portal.py`
  - `_prepare_home_portal_values()` override populates the new counter `inspection_count` so the portal home card shows a live count.
  - `_inspection_base_domain()` scopes the listing: portal users see only tasks where `partner_id` matches their `res.partner`; internal users (admin, technicians) see every task with a project.
  - `_inspection_search_count()` reuses the same domain so counter and listing cannot drift.
  - `portal_my_inspections(page=1, sortby=None, ...)` route at `/my/inspections` and `/my/inspections/page/<int:page>` with standard pagination via `portal_pager()` and a sortby option set (`date`, `name`, `stage`).
  - Sets `request.session['my_inspections_history']` so the canvas page could later use prev/next navigation if we extend it (consistent with `/my/tasks`).
- `views/inspection_portal_templates.xml`
  - `portal_my_home_inspection` inherits `portal.portal_my_home` to add a "Vehicle Inspections" card to `/my`. Uses `placeholder_count="inspection_count"` to plug into Odoo's standard `/my/counters` JSON-RPC pipeline.
  - `portal_inspection_breadcrumbs` inherits `portal.portal_breadcrumbs` so the listing and canvas page show "... > Vehicle Inspections" in the breadcrumb bar.
  - `portal_my_inspections` template renders an empty-state alert when there are no inspections and a portal-styled table with columns `Inspection`, `Stage`, `Damage Summary`, `Action`. Each row links to the existing `/my/inspection/<id>` canvas page (added in P-2). Tasks without inspection data render a "Not started" badge instead of the damage summary.

**Validation gates (all green):**
| # | Test | Expected | Result |
|---|------|----------|--------|
| 1 | Module upgrade | Loads cleanly | Pass |
| 2 | Anonymous `GET /my/inspections` | Redirect to `/web/login` | Pass (`HTTP 303 -> /web/login?redirect=/my/inspections`) |
| 3 | Authenticated `GET /my` (admin) | Card "Vehicle Inspections" present | Pass (2 occurrences in markup) |
| 4 | `POST /my/counters` with `inspection_count` | Returns int matching admin scope | Pass (`{"inspection_count": 105, "task_count": 105}`) |
| 5 | Authenticated `GET /my/inspections` | 200, rows visible, "Open Inspection" buttons rendered | Pass (80 row-link/button references) |
| 6 | Sort: `GET /my/inspections?sortby=name` | 200, rows still rendered | Pass |
| 7 | Pagination: `GET /my/inspections/page/2` | 200, rows rendered | Pass |
| 8 | Row link: `GET /my/inspection/131` | 200, canvas mount-point present | Pass |
| 9 | Breadcrumb shows "Vehicle Inspections" | Yes | Pass |
| 10 | Counter consistency | `_inspection_search_count()` matches the listing total | Pass (same `_inspection_base_domain()` source of truth) |
| 11 | Lints | No errors on touched files | Pass |

**Manual validation pending (user):**
1. Log in as a portal customer (or impersonate one).
2. Visit `/my` and confirm the "Vehicle Inspections" card with a count badge.
3. Click the card to land on `/my/inspections`.
4. Confirm only tasks owned by that customer appear.
5. Click "Open Inspection" on a row and confirm the canvas page renders.
6. Try `/my/inspections?sortby=name` and `/my/inspections/page/2` to verify sort + pagination URLs work.

### P-7 Stage-gating + readonly + final validation  COMPLETED (2026-05-11)

**Goal:** lock down editing once the job moves into a finalised stage, and verify the full lifecycle end-to-end in `bright_dev`.

**Lock rule (configuration-driven, no hard-coded stage names):**
The inspection becomes read-only when **either**:
- `task.is_closed` is True (state in `1_done` / `1_canceled`, Odoo standard), or
- `task.stage_id.fold` is True (the project team has marked that stage as a folded "done" column).

This lets every project decide its own "this inspection is finalised" trigger by toggling `fold` on a stage, without touching this module.

**What was built:**
- `models/project_task.py`
  - `_inspection_is_locked()` returns True when either lock rule fires.
  - `_inspection_lock_reason()` returns a localised, human-readable explanation (used in both the portal banner and the JSON save error response).
- `controllers/portal.py`
  - `_render_inspection_page()` now passes `readonly`, `lock_reason`, and `damage_summary` to the template, sourced from the locked-state helpers.
  - `inspection_save()` enforces the lock server-side **before** schema validation: a forged POST after stage closure returns `{ok: false, error: 'inspection_locked', reason: '...'}` and the DB is never touched.
- `views/inspection_portal_templates.xml`
  - Renders a Bootstrap `alert alert-warning` "Inspection locked" banner with the lock reason when `readonly`.
  - Renders the damage summary card above the canvas — visible whether locked or not, but particularly important when the canvas is read-only and the widget's own `switchView` short-circuits view navigation (a known limitation of `gap1_inspection`'s readonly mode that we deliberately do not patch, per the execution rules).
- `static/src/js/inspection_portal_interaction.js`
  - `savePayload()` propagates `result.reason` so the in-page banner can show the same text the server logged.
  - The widget's own auto-save flow now distinguishes `inspection_locked` from generic soft errors and renders the friendly reason text instead of a raw error code.

**Validation matrix (all green):**
| # | Test | Expected | Result |
|---|------|----------|--------|
| 1 | Public token URL on an open stage | GET 200, banner absent, `data-readonly="0"` | Pass |
| 2 | Public URL with bad token | GET 404 | Pass |
| 3 | Move task to a folded stage (`fold=True`) | `_inspection_is_locked()` flips to True with reason `"... finalised stage (Done)"` | Pass |
| 4 | Public token URL on locked task | GET 200 + `Inspection locked` banner + `data-readonly="1"` | Pass |
| 5 | POST save on locked task | `{ok: false, error: 'inspection_locked', reason: '...'}`, DB unchanged | Pass |
| 6 | Anonymous POST save (no token) | `{ok: false, error: 'access_denied'}` | Pass |
| 7 | Move task back to a non-folded stage | `_inspection_is_locked()` returns False | Pass |
| 8 | POST save on now-unlocked task | `{ok: true, damage_summary: '...'}`, DB updated, `_compute_damage_summary` recomputes | Pass (`S×1` after a single Scratch marker) |
| 9 | Backwards compat: load a v1 task on the portal | GET 200, `o_inspection_portal_mount` present, raw v1 JSON passed via `data-initial-data` (widget handles legacy formats per Phase B) | Pass |
| 10 | Logged-in route `/my/inspection/<id>` without URL token | GET 200, mount-point rendered | Pass |
| 11 | Asset bundle picks up new strings (`inspection_locked`, `This inspection is locked`) | Bundle hash rotated to `3fd459f`, both present | Pass |
| 12 | Lints | No errors on touched Python / XML / JS files | Pass |

**Manual validation suggested before sign-off:**
1. From a backend session, pick a task in an "open" stage. Verify `/inspection/<id>?access_token=<token>` opens, you can draw, and the green "Saved." banner appears.
2. Move the task into a stage where `fold=True` (or set its state to `1_done`). Reload the portal page: confirm the yellow "Inspection locked" banner shows, the damage summary is displayed above the canvas, and the canvas is read-only.
3. Open developer tools and POST directly to `/inspection/<id>/save` while the task is locked. Confirm the response is `{ok: false, error: 'inspection_locked', reason: '...'}`.
4. Move the task back to an open stage. Confirm the banner disappears, drawing works, and the save banner shows the recomputed damage summary.
5. Open a v1 (legacy) inspection task on the portal: confirm the saved drawing is rendered (Phase B compatibility).
6. Repeat steps 1-2 on iPad/tablet to confirm Phase D (touch + responsive) still works through the portal pipeline.

---

## Risks & Open Investigations (raise before each step)

| # | Risk | Mitigates at step |
|---|------|-------------------|
| R1 | `project.task` may not inherit `portal.mixin` in Odoo 19 stock — needs explicit inherit | P-1 |
| R2 | Existing OWL widget may import backend-only services (`@web/views/form/relational_model`, `useService('orm')`) that break in `web.assets_frontend` | P-3 (verify before coding; extract shared core if needed) |
| R3 | XML template `t-name="gap1_inspection.car_inspection_widget"` must be loaded into the frontend OWL templates registry too | P-3 |
| R4 | Portal page must NOT expose other tasks via id-guessing — token check + partner check on every route | P-2 / P-4 |
| R5 | Mail template URL helper `task.get_inspection_portal_url()` requires `web.base.url` to be set for the link to resolve from outside localhost | P-1 |
| R6 | Single-use vs rotatable token — current decision: **rotatable** by re-clicking the button (matches Odoo native behaviour). Customers and technicians who got the old link lose access. | P-5 |
| R7 | Touch-action / passive-listener config from Phase D depends on `addEventListener({passive:false})` — may need a different bind path on portal where there's no `useService('ui')` | P-3 |

---

## Out of Scope

- Customer signature capture (separate Odoo native sign feature).
- PDF report (Phase F of `gap1_inspection`).
- Before/After Pre/Post-wash mode (Phase E).
- Photo upload alongside the canvas (could be added later).
- SMS dispatch of the link (email only for now).
- Self-registration of new portal users (reuse Odoo's standard invite-to-portal flow).

---

## Files (target tree)

```
gap1_inspection_portal/
├── __init__.py
├── __manifest__.py
├── INSPECTION_PORTAL_PLAN.md           ← this file
├── README.md
├── controllers/
│   ├── __init__.py
│   └── portal.py                        ← all routes
├── models/
│   ├── __init__.py
│   └── project_task.py                  ← portal.mixin inherit + send-link button + URL helper
├── views/
│   ├── inspection_portal_templates.xml  ← QWeb portal templates (page, list, layout extension)
│   └── project_task_views.xml           ← header button on backend form
├── data/
│   └── mail_template_data.xml           ← bilingual email
├── security/
│   └── ir.model.access.csv              ← if any new model is introduced (likely not)
└── static/src/
    └── js/
        └── inspection_portal_bootstrap.js   ← OWL mount + fetch save bridge
```

---

*Stop after each P-# step and wait for explicit approval. No multi-step jumps.*
