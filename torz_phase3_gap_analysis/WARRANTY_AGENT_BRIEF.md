# Warranty Modules — Agent Handoff Brief

**Scope:** Gap 2 (Warranty Follow-up Engine) + Gap 3 (Warranty Status Tracking)  
**Modules to deliver:** `gap2_warranty_engine`, `gap3_warranty_status`  
**Source docs (read first):**
- `torz_phase3_gap_analysis/PHASE3_GAP_ANALYSIS.md` — option matrix per track
- `torz_phase3_gap_analysis/CLIENT_QUESTIONS.md` — open client decisions
- `gap1_inspection/GAP1_ENHANCEMENT_PLAN.md` — reference for plan format / micro-step discipline / OWL gotchas (pattern to follow)

**Status going in:** Gap 1 (`gap1_inspection`) is feature-complete (Phases A + B + C + D delivered). Gap 2 + Gap 3 folders do not exist yet — **start from a clean slate**. The skeleton parent module `torz_phase3_gap_analysis` exists with `installable=False`; flip to `True` only after the first warranty gap is ready to ship.

---

## 0. Execution Rules (mandatory)

Mirror the discipline used for `gap1_inspection`. The agent **must**:

1. **Stop and ask** before coding until every "Decision required" item below has an explicit answer.
2. **Work in micro-steps.** No step changes more than one concern (model / view / cron / data / test).
3. **Stop after every micro-step** and report: files changed, model impact, data migration risk, test plan, then wait for explicit "approved to proceed" before continuing.
4. **Never modify Gap 1 (`gap1_inspection`) code.** It is in production. Do not touch its JS, XML, Python, or JSON schema.
5. **Never modify the parent `torz_phase3_gap_analysis` module beyond its `__manifest__.py`** (only to flip `installable` and add data files).
6. **Backward-compatible only.** Any change to `project.task`, `sale.order`, `product.template`, or `res.partner` must add fields, never rename or drop them.
7. **Document every step** in a `WARRANTY_DELIVERY_LOG.md` next to this brief: what was built, files touched, validation status, open questions.
8. **Pre-flight every code change** with: existing field check (don't collide with Studio-created `x_*` fields), permission check (which groups need access), translation check (Arabic labels exist), demo-data check (must work in `bright_dev`).
9. **No JS / OWL widgets.** This brief is backend-only (Python + XML + cron + activities/tickets). If the client picks a track that needs JS, raise it as a blocker — don't silently expand scope.
10. **No emoji** in code, docstrings, view labels, or commit messages. Markdown documentation may use the existing `✅ / 🟢 / 🔴` convention only when matching the format of the gap1 plan.

---

## 1. Context Recap (what already exists)

| Artefact | Where | What the warranty modules can rely on |
|---|---|---|
| `torz_phase1_workflow` | `projects/bright_info/bright_automotive_protection_demo/torz_phase1_workflow` | Custom Field Service stages + base task customisations. Adds the *Delivered* stage. |
| `torz_demo_standard_workflow` | same parent | Demo data: customers, products (PPF / Ceramic / Windshield / etc.), sample SOs, sample tasks. |
| `gap1_inspection` | same parent | `project.task.x_inspection_data` (Json), `project.task.x_damage_summary` (Char). **Do not collide with these field names.** |
| `bright_dev` Odoo database | running on `http://localhost:8021` | Test environment — has demo customers and products already loaded. |

**Stage names to rely on** (from `torz_phase1_workflow`): the warranty engine fires on `project.task.stage_id` reaching the *Delivered* stage. Do **not** hardcode the stage by name string — match by `stage_id.name` after a lookup, or read the stage `xml_id` from `torz_phase1_workflow` data files. Decide which approach in micro-step 0.

---

## 2. Decisions Required From Client BEFORE Coding

These map 1:1 to questions in `CLIENT_QUESTIONS.md`. The agent cannot start until every row has a value:

### Gap 2 — Warranty Follow-up Engine

| # | Question | Options | Drives |
|---|----------|---------|--------|
| Q2-A | Output channel for follow-ups | A1 Activities / A2 Helpdesk tickets / A3 SO activities / A4 Customer emails / A5 All | Module dependency (`mail`, `helpdesk`, `mail_template`) and model design |
| Q2-B | Schedule configurability | B1 Hardcoded / B2 Studio-style fields on product / B3 Custom `warranty.policy` model | Whether `warranty.policy` model is needed |
| Q2-C | Trigger | C1 Stage = Delivered / C2 Invoice confirmed / C3 Manual button | Where the engine hook lives (`project.task.write` vs `account.move.action_post` vs button) |
| Q2-D | Multi-service SO behaviour | D1 Per-line / D2 Longest only / D3 Per-line opt-in checkbox | Loop logic over `sale.order.line` |
| Q2-E | Overdue handling | E1 Nothing / E2 Manager escalation / E3 Reminder email | Optional escalation cron |

### Gap 3 — Warranty Status Tracking

| # | Question | Options | Drives |
|---|----------|---------|--------|
| Q3-A | Where badge appears | A1 Task / A2 Contact / A3 SO / A4 Warranty Register list / A5 All | Number of view files + whether new model is needed |
| Q3-B | Status precision | B1 Valid/Expired / B2 + Expiring Soon / B3 + real-time | Computed-field vs cron implementation |
| Q3-C | "Expiring soon" threshold | 30 / 60 / 90 days / configurable | Threshold storage (constant, ir.config_parameter, or settings field) |
| Q3-D | Reporting | D1 None / D2 Filtered list / D3 Dashboard widget / D4 Scheduled email / D5 PDF certificate | Extra views, cron, or QWeb report |
| Q3-E | Warranty start date source | E1 Task delivery / E2 Invoice / E3 Manual | Where `warranty_start` is read from |

### Pre-resolved technical decisions (do **not** re-ask)

- **Module split:** Two separate modules — `gap2_warranty_engine` and `gap3_warranty_status` — each independently installable. Gap 3 can install standalone (just status badge over manually entered dates). Gap 2 can install standalone (creates follow-ups; no badge). Installing both yields the full register.
- **Field naming convention:** `x_warranty_*` for Studio-compatible ad-hoc fields, `warranty_*` for module-owned proper fields. Use proper fields (no `x_` prefix) since this is a code module, not Studio.
- **Translation:** EN + AR labels mandatory. Use `_()` everywhere. Add `i18n/ar.po` stub seeded with Arabic strings for: `Valid`, `Expiring Soon`, `Expired`, `Warranty Policy`, `Follow-up`, status colours, follow-up activity subjects.
- **Security:** Each new model needs `ir.model.access.csv` rows for `base.group_user` (read), `base.group_user` write only if business need exists, and a manager group for full CRUD. Reuse `torz_phase1_workflow.group_torz_manager` if already defined; otherwise create `gap2_warranty_engine.group_warranty_manager`.
- **Demo data:** Each module ships demo seed records that match `bright_dev` customers — gated behind `if not self.env.ref('base.module_<this>').demo: return` so production installs don't get demo follow-ups.

---

## 3. Reference Data (authoritative)

Hardcode as Python constant in `gap2_warranty_engine/models/warranty_schedules.py` if Q2-B = B1 or B2; turn into seed records in `data/warranty_policy_data.xml` if Q2-B = B3.

```python
WARRANTY_SCHEDULES = {
    "ppf": {
        "label_en": "Paint Protection Film",
        "label_ar": "فيلم حماية الطلاء",
        "duration_months": 60,
        "followup_days": [5, 7, 365, 730, 1095, 1460, 1825],
    },
    "ceramic": {
        "label_en": "Nano Ceramic Coating",
        "label_ar": "طلاء نانو سيراميك",
        "duration_months": 24,
        "followup_days": [365, 730],
    },
    "screen_protection": {
        "label_en": "Screen Protection",
        "label_ar": "حماية الشاشة",
        "duration_months": 24,
        "followup_days": [365, 730],
    },
    "windshield": {
        "label_en": "Windshield Protection",
        "label_ar": "حماية الزجاج الأمامي",
        "duration_months": 12,
        "followup_days": [90, 180, 270, 365],
    },
    "panoramic": {
        "label_en": "Panoramic Protection",
        "label_ar": "حماية البانوراما",
        "duration_months": 12,
        "followup_days": [90, 180, 270, 365],
    },
    "leather": {
        "label_en": "Leather Protection",
        "label_ar": "حماية الجلد",
        "duration_months": 12,
        "followup_days": [90, 180, 270, 365],
    },
    "plastic": {
        "label_en": "Plastic Protection",
        "label_ar": "حماية البلاستيك",
        "duration_months": 12,
        "followup_days": [90, 180, 270, 365],
    },
    "interior": {
        "label_en": "Interior Protection",
        "label_ar": "حماية الداخلية",
        "duration_months": 12,
        "followup_days": [90, 180, 270, 365],
    },
}
```

**Source of truth:** product profiles in `torz_demo_standard_workflow/data/`. If a discrepancy is found, raise it as a blocker — do not silently change.

---

## 4. Data Model Spec (target — depends on client answers)

### `gap2_warranty_engine`

#### product.template (extension)
- `warranty_schedule_id` (Many2one → `warranty.policy`, optional) — only if Q2-B = B3
- `warranty_schedule_code` (Selection of `WARRANTY_SCHEDULES.keys()`) — if Q2-B = B2
- `warranty_duration_months` (Integer, computed from selection or policy) — always available read-only

#### warranty.policy (new model — only if Q2-B = B3)
- `name` (Char, translate=True, required)
- `code` (Char, required, unique)
- `duration_months` (Integer, required)
- `followup_day_ids` (One2many → `warranty.policy.followup`)
- `active` (Boolean, default True)

#### warranty.policy.followup (new — only if Q2-B = B3)
- `policy_id` (Many2one → `warranty.policy`, required, ondelete=cascade)
- `offset_days` (Integer, required) — days after delivery
- `subject` (Char, translate=True) — used for activity / ticket subject
- `note` (Text, translate=True) — body / description
- `sequence` (Integer)

#### customer.warranty (new — only if Gap 2 Track E or Gap 3 A4)
Created when the trigger fires. One per (sale order line, product, customer).
- `name` (Char, computed: `f"{customer} — {product} ({start})"`)
- `partner_id` (Many2one → `res.partner`, required)
- `task_id` (Many2one → `project.task`, ondelete=set null)
- `sale_order_id` (Many2one → `sale.order`)
- `sale_order_line_id` (Many2one → `sale.order.line`)
- `product_id` (Many2one → `product.product`, required)
- `policy_id` / `schedule_code` — links to schedule
- `start_date` (Date, required) — from Q2-E (task delivery / invoice / manual)
- `end_date` (Date, computed, stored, depends `start_date` + duration)
- `status` (Selection: valid / expiring_soon / expired) — owned by Gap 3
- `followup_ids` (One2many → `customer.warranty.followup`)
- `active` (Boolean)

#### customer.warranty.followup (new)
- `warranty_id` (Many2one → `customer.warranty`, required, ondelete=cascade)
- `due_date` (Date, required)
- `state` (Selection: scheduled / done / skipped / overdue, default scheduled)
- `activity_id` (Many2one → `mail.activity`, ondelete=set null) — populated if Q2-A includes A1/A3
- `helpdesk_ticket_id` (Many2one → `helpdesk.ticket`, ondelete=set null) — if Q2-A includes A2 (`helpdesk` enterprise dependency only added when needed)
- `email_sent` (Boolean) — if Q2-A includes A4
- `note` (Text)

#### project.task (extension)
- `warranty_id` (One2many → `customer.warranty`, inverse `task_id`) — for the form view smart button
- `warranty_count` (Integer, computed) — smart-button label

### `gap3_warranty_status`

If Gap 2 already provides `customer.warranty`, **inherit and extend** — do not duplicate:
- `status` (Selection: valid / expiring_soon / expired) — computed if Q3-B = B3, stored Char written by cron if B1/B2
- `days_until_expiry` (Integer, computed)
- `status_color` (Integer, computed) — for kanban / badge widget colour index

If Gap 2 is **not** installed, ship a lightweight standalone version:
- Add `x_warranty_end` (Date) and `warranty_status` (Selection) directly on `project.task`.
- Cron computes `warranty_status` from `x_warranty_end` daily.

**Threshold storage** (from Q3-C):
- 30/60/90 fixed → constant in `models/__init__.py`
- Configurable → `ir.config_parameter` key `gap3_warranty_status.expiring_soon_days` with default 30, exposed via `res.config.settings` extension

---

## 5. File Structure (target)

### `gap2_warranty_engine/`
```
gap2_warranty_engine/
├── __init__.py
├── __manifest__.py                      ← depends on torz_phase1_workflow + project + sale_management;
│                                          conditionally on helpdesk if Q2-A includes A2
├── README.md                            ← short, mirror gap1 README style
├── DELIVERY_LOG.md                      ← agent maintains this
├── models/
│   ├── __init__.py
│   ├── warranty_schedules.py            ← constants (always)
│   ├── warranty_policy.py               ← if Q2-B = B3
│   ├── customer_warranty.py             ← if scope includes register
│   ├── product_template.py              ← always
│   ├── project_task.py                  ← always (trigger + smart button)
│   └── sale_order.py                    ← only if Q2-C = C2 (invoice trigger)
├── data/
│   ├── warranty_policy_data.xml         ← if Q2-B = B3 (seed PPF / Ceramic / Windshield)
│   ├── mail_template_data.xml           ← if Q2-A includes A4
│   ├── helpdesk_team_data.xml           ← if Q2-A includes A2
│   └── ir_cron_data.xml                 ← optional escalation cron (Q2-E)
├── security/
│   ├── ir.model.access.csv
│   └── warranty_security.xml            ← record rules + groups
├── views/
│   ├── warranty_policy_views.xml        ← if B3
│   ├── customer_warranty_views.xml      ← list, form, search, kanban
│   ├── product_template_views.xml       ← inherit, add warranty fields tab
│   ├── project_task_views.xml           ← inherit, add smart button
│   └── menus.xml                        ← Sales > Warranties or Field Service > Warranties
├── i18n/
│   └── ar.po
└── tests/
    ├── __init__.py
    ├── test_warranty_engine.py          ← TransactionCase, covers trigger + multi-line
    └── test_warranty_overdue.py         ← only if E2/E3
```

### `gap3_warranty_status/`
```
gap3_warranty_status/
├── __init__.py
├── __manifest__.py                      ← depends on project; soft-depends on gap2_warranty_engine
├── README.md
├── DELIVERY_LOG.md
├── models/
│   ├── __init__.py
│   ├── customer_warranty.py             ← extends gap2 model if installed
│   ├── project_task.py                  ← standalone fallback
│   └── res_config_settings.py           ← if Q3-C = configurable
├── data/
│   └── ir_cron_data.xml                 ← daily status refresh (B1/B2)
├── security/
│   └── ir.model.access.csv
├── views/
│   ├── customer_warranty_views.xml      ← if A4 (filtered list)
│   ├── project_task_views.xml           ← if A1
│   ├── res_partner_views.xml            ← if A2
│   ├── sale_order_views.xml             ← if A3
│   ├── res_config_settings_views.xml    ← if Q3-C = configurable
│   └── menus.xml
├── report/
│   ├── warranty_certificate_report.xml  ← only if D5
│   └── warranty_certificate_template.xml
├── i18n/
│   └── ar.po
└── tests/
    ├── __init__.py
    └── test_warranty_status.py
```

---

## 6. Micro-Step Plan (skeleton — agent fills in details after decisions land)

### Phase W2 — Warranty Engine (`gap2_warranty_engine`)

| Step | Concern | Output | Stop & validate |
|------|---------|--------|------------------|
| W2-0 | Bootstrap | `__manifest__.py`, `__init__.py`, empty security CSV, README skeleton, installs cleanly | `-i gap2_warranty_engine`; module shows in Apps; no errors |
| W2-1 | Schedule constants | `warranty_schedules.py` with `WARRANTY_SCHEDULES` dict | Importable in shell; matches reference table |
| W2-2 | Product fields | `product.template` extension + view inherit + access | Open a product → see Warranty tab; assign schedule code |
| W2-3 | (Optional) policy model | `warranty.policy` + form/list/seed data + menu | If Q2-B = B3 only |
| W2-4 | `customer.warranty` model | model + access + minimal list/form views | Manual create works; computed `end_date` correct |
| W2-5 | Trigger hook | `project.task.write` override on stage change → create warranty + followups | Move task to Delivered → warranties created with correct due_dates |
| W2-6 | Output channel: Activities | `mail.activity` records on partner per followup | Activities visible in user activity inbox |
| W2-7 | Output channel: Helpdesk / Email | conditional on Q2-A | Tickets / emails generated |
| W2-8 | Multi-line behaviour | per Q2-D | Test SO with PPF + Ceramic — correct count of follow-ups |
| W2-9 | (Optional) overdue escalation | Q2-E cron | Manually advance dates → escalation fires |
| W2-10 | Tests | `test_warranty_engine.py` covers W2-5 to W2-9 | `odoo-bin --test-tags gap2_warranty_engine` green |
| W2-11 | i18n + README + flip parent `installable=True` | translations complete; manifest updated | UAT-ready |

### Phase W3 — Warranty Status (`gap3_warranty_status`)

| Step | Concern | Output | Stop & validate |
|------|---------|--------|------------------|
| W3-0 | Bootstrap | manifest + `__init__.py` + access CSV | Installs; soft-detects gap2 |
| W3-1 | Status computation logic | `_compute_warranty_status` (B3) or cron-based write (B1/B2) | Manual date trip → correct status |
| W3-2 | Threshold setting | constant or `res.config.settings` per Q3-C | Settings page renders if configurable |
| W3-3 | Badge view extensions | per Q3-A — task / partner / SO / register | Visual check in `bright_dev` |
| W3-4 | Filtered list + search | per Q3-D D2 | "Expiring in 30 days" filter returns expected rows |
| W3-5 | Dashboard / scheduled email / PDF | conditional D3 / D4 / D5 | Each output validated |
| W3-6 | Tests | `test_warranty_status.py` covers status state machine + threshold | Green |
| W3-7 | i18n + README | translations + docs | UAT-ready |

---

## 7. Acceptance Criteria

### Gap 2
1. Moving any task with at least one warranty-eligible product line into the Delivered stage in `bright_dev` produces the configured follow-ups within ≤ 2 seconds (no scheduled-action delay required for creation).
2. Re-entering Delivered stage does **not** duplicate follow-ups (idempotency guard on `task_id` + `product_id` + `start_date`).
3. Cancelling a task / SO marks linked warranties `active=False` and cancels future follow-ups (state → `skipped`).
4. PPF SO line generates 7 follow-ups; Ceramic line generates 2; Windshield line generates 4. No off-by-one on day offsets.
5. All views render in Arabic when user lang = `ar_001`.
6. Unit tests pass on Odoo 19; no warnings about deprecated APIs.

### Gap 3
1. Status of `valid → expiring_soon` flips on the configured threshold day, `expiring_soon → expired` on the day after `end_date`.
2. Real-time mode (B3) reflects status correctly when the system date is mocked forward in tests.
3. Filtered list saved searches return correct counts vs raw SQL count.
4. Daily cron (B1/B2) runs without errors on an empty database.
5. Badge colour indices match the standard Odoo convention (1=red/expired, 2=orange/expiring_soon, 10=green/valid).

### Cross-cutting
- No regression in Gap 1: open a `bright_dev` task that already has `x_inspection_data` filled — drawing + markers still work.
- No collision with Studio fields starting with `x_` already on the database.
- Both modules `installable=True`; both can be installed and uninstalled cleanly (no orphan records / broken views after uninstall).
- A clean install on an empty Odoo 19 database succeeds with `--init gap2_warranty_engine,gap3_warranty_status`.

---

## 8. Validation Plan (manual + automated)

**Automated (per module):**
```bash
odoo-bin -c <conf> -d test_warranty -i gap2_warranty_engine,gap3_warranty_status \
         --test-enable --test-tags gap2_warranty_engine,gap3_warranty_status --stop-after-init
```

**Manual smoke (in `bright_dev`):**
1. Hard-refresh asset bundle.
2. Install both modules from Apps menu.
3. Create SO with one PPF line + one Ceramic line for an existing demo customer.
4. Confirm SO → schedule task → move task to Delivered.
5. Verify activities / tickets / emails per Q2-A.
6. Verify `customer.warranty` records created (count = 2; one per line per Q2-D=D1).
7. Open task → see warranty smart button → click → list shows both warranties with status badge.
8. Move system date forward (`UPDATE ir_cron SET nextcall=...`) and run cron → verify status transitions.
9. Open in Arabic locale → all labels translated.
10. Uninstall both modules → no orphan menus / broken views; demo data cleaned.

---

## 9. Out of Scope (do NOT build)

- Any change to `gap1_inspection`.
- Any OWL / JS widget — backend only.
- WhatsApp or SMS channels (Odoo SMS gateway out of scope unless explicitly added in a future ticket).
- Automatic claim / RMA workflow on warranty expiry.
- Customer self-service portal warranty page.
- Integration with external CRM (HubSpot, Salesforce).
- Multi-company isolation tests (single-company assumed; flag if multi-company bites you).

---

## 10. Open Risks for the Agent to Flag

| Risk | Why it matters | Suggested mitigation |
|------|---------------|----------------------|
| Studio fields named `x_warranty_*` may already exist on `project.task` in `bright_dev` | Field name collision on install | Pre-flight check: query `ir.model.fields` before adding fields; rename to module-namespaced if collision |
| `helpdesk` is Enterprise — may not be installed | Manifest cannot hard-depend if A2 isn't chosen | Make helpdesk a soft optional module loaded behind a feature flag |
| `mail.activity` requires a `res_id` and `res_model` — partner activities are visible to assigned user only | Staff might miss them | Default `user_id` to a dedicated `customer_service` user / group; surface in a list view |
| Date arithmetic crosses DST / locale boundaries | Off-by-one in day offsets | Use `relativedelta(days=N)` not `timedelta`; store dates not datetimes |
| Cron runs on day ~1 of a long-frozen DB | Status mass-flips | Throttle with batching; emit `_logger.info` summary line |
| Demo data assumes Gap 1 partners | Install on empty DB blows up | Wrap demo data in `noupdate="1"` and use `<function>` blocks that no-op if refs missing |

---

## 11. Deliverable Checklist (definition of done)

- [ ] Both modules installable on a clean Odoo 19 + on `bright_dev`.
- [ ] All "Decision required" items in §2 answered and recorded in `DELIVERY_LOG.md`.
- [ ] All micro-steps W2-0 → W2-11 and W3-0 → W3-7 ticked.
- [ ] `tests/` directory exists in both modules; `--test-tags` runs are green.
- [ ] Manual smoke walkthrough §8 executed and screenshots/notes added to `DELIVERY_LOG.md`.
- [ ] `i18n/ar.po` populated; locale flip works.
- [ ] `torz_phase3_gap_analysis/__manifest__.py` flipped to `installable=True` once both gaps are in.
- [ ] Git commits scoped per micro-step (e.g. `feat(gap2): W2-5 task delivery trigger`); no monster commits.
- [ ] Final PR description summarises decisions taken, what was built, what was deferred.

---

*Hand this brief to the agent verbatim. The agent must respond with: (a) confirmation of decisions per §2, or (b) a list of items it needs the client to answer before it begins. No code is written until §2 is fully resolved.*
