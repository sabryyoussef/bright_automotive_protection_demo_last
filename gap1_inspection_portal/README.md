# Gap 1 — Inspection Portal

Portal extension that exposes the visual car inspection widget on the customer portal.

- Reuses the OWL canvas widget from `gap1_inspection` (no source changes there).
- Reuses Odoo's standard `project.task.access_token` for tokenized public links.
- Adds a "Send Inspection Link" button to the backend task form.
- Persists back into `project.task.x_inspection_data` (same JSON v2 schema as the backend), so `_compute_damage_summary` stays the single source of truth.

See `INSPECTION_PORTAL_PLAN.md` for the full micro-step plan and architecture.

## Dependencies
- `portal`
- `gap1_inspection`
