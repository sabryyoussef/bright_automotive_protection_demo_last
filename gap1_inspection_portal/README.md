# Gap 1 — Inspection Portal

Portal extension that exposes the visual car inspection widget on the customer portal.

- Reuses the OWL canvas widget from `gap1_inspection` (no source changes there).
- Reuses Odoo's standard `project.task.access_token` for tokenized public links.
- Adds a "Send Inspection Link" button to the backend task form.
- Persists back into `project.task.x_inspection_data` using the same JSON schema the backend widget writes (**v2** legacy or **v3** with `before` / `after` branches). `_compute_damage_summary` aggregates markers for both shapes.

See `INSPECTION_PORTAL_PLAN.md` for the full micro-step plan and architecture.

## Dependencies
- `portal`
- `gap1_inspection`
