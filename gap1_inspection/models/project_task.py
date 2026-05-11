import json as _json

from odoo import _, api, fields, models
from odoo.exceptions import UserError


class ProjectTask(models.Model):
    _inherit = 'project.task'

    x_inspection_data = fields.Json(string='Inspection Diagram Data')

    # E-Step 5: server signal for OWL — Pre-Wash read-only when task is closed or stage is folded.
    x_inspection_prewash_locked = fields.Boolean(
        string='Pre-Wash Inspection Locked',
        compute='_compute_inspection_prewash_locked',
        readonly=True,
        store=False,
        help='True when the Pre-Wash inspection phase is locked (task closed or stage folded).',
    )

    @api.depends('state', 'stage_id', 'stage_id.fold')
    def _compute_inspection_prewash_locked(self):
        for task in self:
            locked = task.state in ('1_done', '1_canceled') or bool(task.stage_id.fold)
            task.x_inspection_prewash_locked = locked

    x_damage_summary = fields.Char(
        string='Damage Summary',
        compute='_compute_damage_summary',
        store=True,
        help='Auto-generated count of damage markers per type (e.g. S×2, C×1)',
    )

    @api.depends('x_inspection_data')
    def _compute_damage_summary(self):
        TYPE_LABELS = {
            'scratch':      'S',
            'crack':        'C',
            'chip':         'X',
            'rust':         'R',
            'paint_defect': 'P',
        }

        def _markers_from_payload(data):
            """Flatten markers for v2 (single list) or v3 (before + after, dedupe by id)."""
            if not data or not isinstance(data, dict):
                return []
            ver = data.get('_v')
            if ver == 2 and isinstance(data.get('markers'), list):
                return [m for m in data['markers'] if isinstance(m, dict)]
            if ver == 3:
                seen = set()
                out = []
                for phase in ('before', 'after'):
                    branch = data.get(phase) or {}
                    if not isinstance(branch, dict):
                        continue
                    mlist = branch.get('markers')
                    if not isinstance(mlist, list):
                        continue
                    for idx, marker in enumerate(mlist):
                        if not isinstance(marker, dict):
                            continue
                        mid = marker.get('id')
                        key = mid if mid is not None else f'{phase}:{idx}'
                        if key in seen:
                            continue
                        seen.add(key)
                        out.append(marker)
                return out
            return []

        for task in self:
            data = task.x_inspection_data
            markers = _markers_from_payload(data)
            if not markers:
                task.x_damage_summary = ''
                continue
            counts = {}
            for marker in markers:
                code = TYPE_LABELS.get(marker.get('type', ''), '?')
                counts[code] = counts.get(code, 0) + 1
            if counts:
                task.x_damage_summary = '  '.join(f'{code}×{n}' for code, n in sorted(counts.items()))
            else:
                task.x_damage_summary = ''

    # ── E-Step 5 (server-side): Pre-Wash write protection ─────────────────

    # Fields serialised by _serializeMarkers() in the OWL widget (E-Step 3).
    # Raw pixel coords (x, y) present in v2 markers are intentionally excluded
    # so that a v2→v3 schema upgrade does not look like a Before branch mutation.
    _PREWASH_MARKER_COMPARE_KEYS = ('id', 'view', 'x_pct', 'y_pct', 'type', 'color', 'code', 'note')

    @staticmethod
    def _normalize_before_for_compare(data):
        """Return a schema-agnostic, sortable representation of the Before branch.

        Handles:
          - v3  → uses ``data['before']`` directly.
          - v2  → reconstructs a Before-like dict from the flat root-level keys
                  (``images`` + ``markers``) that the v2 format uses.
          - v0/v1/None → returns ``None`` so the caller treats it as "no before
                  data yet" and allows the write unconditionally.

        Markers are normalised to a fixed field set (strips raw pixel coords that
        exist in v2 but are removed by ``_serializeMarkers`` in v3) and sorted by
        ``id`` so reordering never looks like a mutation.
        Images are normalised to ``{view: {image: <data-url>}}`` — identical for
        both v2 and v3 since the widget always stored images in that shape.
        """
        if not isinstance(data, dict):
            return None

        ver = data.get('_v')
        if ver == 3:
            branch = data.get('before') or {}
        elif ver == 2:
            branch = {
                'images':  data.get('images') or {},
                'markers': data.get('markers') or [],
            }
        else:
            return None  # v0/v1 — not enough info; allow write

        # Normalise markers: fixed field set + sort by id
        keys = ProjectTask._PREWASH_MARKER_COMPARE_KEYS
        raw_markers = branch.get('markers') or []
        norm_markers = []
        for m in raw_markers:
            if not isinstance(m, dict):
                continue
            norm_markers.append({k: m.get(k) for k in keys})
        norm_markers.sort(key=lambda m: (m.get('id') is None, m.get('id')))

        # Normalise images: keep only the base64 data-URL per view
        raw_images = branch.get('images') or {}
        norm_images = {}
        for view, img_cell in raw_images.items():
            if isinstance(img_cell, dict) and img_cell.get('image'):
                norm_images[view] = {'image': img_cell['image']}

        return {'images': norm_images, 'markers': norm_markers}

    @staticmethod
    def _prewash_before_changed(old_data, new_data):
        """Return True if the Before branch genuinely changed between two payloads.

        Returns False (write allowed) when:
          - Either payload has no extractable Before branch (v0/v1 or first write).
          - Normalised Before content is identical — includes the v2→v3 upgrade
            path where raw pixel coords are stripped but content is unchanged.
          - JSON comparison itself raises (fail-open: unknown formats are allowed).
        """
        old_before = ProjectTask._normalize_before_for_compare(old_data)
        new_before = ProjectTask._normalize_before_for_compare(new_data)
        if old_before is None or new_before is None:
            return False  # Not enough information — allow the write
        try:
            return (
                _json.dumps(old_before, sort_keys=True)
                != _json.dumps(new_before, sort_keys=True)
            )
        except (TypeError, ValueError):
            return False  # Comparison failed — fail-open

    def write(self, vals):
        """Block writes that mutate the Before (Pre-Wash) branch of a locked task.

        A task is locked when ``x_inspection_prewash_locked`` is True (closed state
        or folded stage).  Only the *Before* branch is protected; the *After*
        (Post-Wash) branch may still be updated freely so technicians can continue
        recording new damage found during/after the wash.

        The check is schema-aware:
          - v3 → v3  : compares ``old['before']`` vs ``new['before']``.
          - v2 → v3  : normalises the v2 flat payload to a Before-equivalent and
                       compares with ``new['before']`` — a pure schema upgrade
                       with unchanged data is not considered a mutation.
          - v0/v1    : no Before branch extractable; write is always allowed.
          - No existing data: first write is always allowed.

        Raises :class:`~odoo.exceptions.UserError` with a human-readable message
        that identifies the task and the lock reason.
        """
        if 'x_inspection_data' not in vals:
            return super().write(vals)

        new_payload = vals['x_inspection_data']
        for task in self:
            if not task.x_inspection_prewash_locked:
                continue
            if not self._prewash_before_changed(task.x_inspection_data, new_payload):
                continue

            # Build a human-readable lock reason (mirrors portal's _inspection_lock_reason)
            if task.stage_id and task.stage_id.fold:
                lock_label = task.stage_id.name
            else:
                lock_label = dict(
                    task._fields['state'].selection
                ).get(task.state, task.state)

            raise UserError(_(
                'Cannot modify the Pre-Wash inspection for "%(task)s": '
                'it is locked because the task is in stage/state "%(lock)s". '
                'Post-Wash data can still be updated freely.',
                task=task.name,
                lock=lock_label,
            ))

        return super().write(vals)

    # ── Phase F: PDF report data helpers ──────────────────────────────────

    # Mirrors DIFF_TOLERANCE in car_inspection_widget.js (E-Step 6).
    # MUST be kept in sync manually if the JS constant changes.
    # 0.04 ≈ 28 px on a 700 px canvas — two marker radii.
    _REPORT_DIFF_TOLERANCE = 0.04

    # Ordered by display position (matches TOOLS array in the widget).
    _REPORT_DAMAGE_TYPES = (
        {'code': 'S', 'type': 'scratch',      'label_en': 'Scratch',      'label_ar': 'خدش',      'color': '#e74c3c'},
        {'code': 'C', 'type': 'crack',         'label_en': 'Crack',         'label_ar': 'تشقق',     'color': '#e67e22'},
        {'code': 'X', 'type': 'chip',          'label_en': 'Chip',          'label_ar': 'رقائق',    'color': '#3498db'},
        {'code': 'R', 'type': 'rust',          'label_en': 'Rust',          'label_ar': 'صدأ',      'color': '#8e44ad'},
        {'code': 'P', 'type': 'paint_defect',  'label_en': 'Paint Defect',  'label_ar': 'عيب طلاء', 'color': '#27ae60'},
    )

    # Ordered list used to sort markers and drive the image grid in the report.
    _REPORT_VIEWS = ('top', 'front', 'rear', 'left', 'right')

    _REPORT_VIEW_LABELS = {
        'top':   {'en': 'Top',   'ar': 'علوي'},
        'front': {'en': 'Front', 'ar': 'أمامي'},
        'rear':  {'en': 'Rear',  'ar': 'خلفي'},
        'left':  {'en': 'Left',  'ar': 'يساري'},
        'right': {'en': 'Right', 'ar': 'يميني'},
    }

    @staticmethod
    def _safe_image_src(cell):
        """Return a safe data-URL string from an image cell dict, or ``''``.

        Accepts ``{'image': 'data:image/png;base64,…'}`` and returns the string.
        Returns ``''`` for ``None``, ``False``, empty strings, malformed dicts,
        or any value that does not start with ``'data:'``.

        The ``data:`` prefix guard prevents wkhtmltopdf from issuing unexpected
        HTTP requests when a corrupted or externally-hosted URL slips in.
        """
        if not cell or not isinstance(cell, dict):
            return ''
        src = cell.get('image')
        if not src or not isinstance(src, str):
            return ''
        # Reject non-data-URLs to prevent external HTTP fetches by the PDF renderer.
        if not src.startswith('data:'):
            return ''
        return src

    def _get_vehicle_info(self):
        """Return vehicle header fields as a plain dict.

        Reads from ``fleet_vehicle_id`` (added to ``project.task`` by
        ``industry_fsm``).  When that module is not installed the attribute
        does not exist; ``getattr`` returns ``False`` so the method falls back
        to the all-empty dict and the report renders blank vehicle cells.

        Does **not** raise under any circumstance.
        """
        self.ensure_one()
        empty = {'make': '', 'model': '', 'color': '', 'vin': '', 'plate': ''}
        vehicle = getattr(self, 'fleet_vehicle_id', False)
        if not vehicle:
            return empty
        try:
            return {
                'make': (vehicle.model_id.brand_id.name
                         if vehicle.model_id and vehicle.model_id.brand_id else ''),
                'model': vehicle.model_id.name if vehicle.model_id else '',
                'color': vehicle.color or '',
                'vin':   vehicle.vin_sn or '',
                'plate': vehicle.license_plate or '',
            }
        except Exception:
            return empty

    @staticmethod
    def _diff_after_markers(before_markers, after_markers):
        """Return ``after_markers`` augmented with an ``is_new`` boolean on each item.

        Matches the JavaScript ``_hasMatchingBeforeMarker`` / ``_isNewAfterMarker``
        logic from E-Step 6 exactly:

        - Same ``view``
        - Same ``type``
        - ``|x_pct delta| ≤ _REPORT_DIFF_TOLERANCE``
        - ``|y_pct delta| ≤ _REPORT_DIFF_TOLERANCE``

        An after-marker is ``is_new = True`` when *no* before-marker satisfies all
        four conditions.  The original dict is never mutated; a shallow copy with
        the extra key is returned in a new list.
        """
        tol = ProjectTask._REPORT_DIFF_TOLERANCE
        result = []
        for am in after_markers:
            a_view = am.get('view', '')
            a_type = am.get('type', '')
            a_x = am.get('x_pct') or 0.0
            a_y = am.get('y_pct') or 0.0
            matched = any(
                bm.get('view', '') == a_view
                and bm.get('type', '') == a_type
                and abs((bm.get('x_pct') or 0.0) - a_x) <= tol
                and abs((bm.get('y_pct') or 0.0) - a_y) <= tol
                for bm in before_markers
            )
            result.append({**am, 'is_new': not matched})
        return result

    def _get_inspection_report_data(self):
        """Return a fully-formatted, presentation-ready dict for the PDF report.

        Schema version handling
        -----------------------
        v3  (``_v: 3``)  → native ``before`` / ``after`` branches.
        v2  (``_v: 2``)  → flat ``images`` + ``markers`` treated as Before;
                            After is empty.
        v1  (``_v: 1``)  → per-view root keys (``top``, ``front``, …) as Before
                            images; no markers; After is empty.
        v0  (no ``_v``)  → single ``image`` key mapped to ``before.top``; no
                            markers; After is empty.
        None / corrupt   → all sections empty; report renders without error.

        Returned keys
        -------------
        task            : project.task browse record (for additional template access)
        job_ref         : str
        date            : str  'DD/MM/YYYY'
        customer        : str
        stage           : str
        assigned_to     : str  comma-separated assignee names
        vehicle         : dict  make/model/color/vin/plate  (blank when fleet absent)
        schema_version  : int|None
        before_images   : dict  {view_key: data-URL-str-or-''}  — always all 5 keys
        after_images    : dict  {view_key: data-URL-str-or-''}  — always all 5 keys
        before_rows     : list of dicts  code/note/view_key/view_label_en/view_label_ar
        after_rows      : list of dicts  same + is_new bool
        has_after_data  : bool  (at least one non-empty after image or after marker)
        damage_types    : tuple of dicts  code/type/label_en/label_ar/color
        view_labels     : dict  {view_key: {en, ar}}
        prewash_locked  : bool
        """
        self.ensure_one()

        raw = self.x_inspection_data
        data = raw if isinstance(raw, dict) else {}
        ver = data.get('_v') if data else None

        views = self._REPORT_VIEWS  # ('top', 'front', 'rear', 'left', 'right')

        # ── 1. Extract before / after branches ────────────────────────────
        if ver == 3:
            before_branch = data.get('before') or {}
            after_branch  = data.get('after')  or {}
        elif ver == 2:
            before_branch = {
                'images':  data.get('images')  or {},
                'markers': data.get('markers') or [],
            }
            after_branch = {}
        elif ver == 1:
            # v1 stores per-view image dicts at the root: {top: {image:…}, front: {image:…}, …}
            before_branch = {
                'images': {
                    v: data[v] for v in views
                    if v in data and isinstance(data[v], dict)
                },
                'markers': [],
            }
            after_branch = {}
        else:
            # v0 (no _v key) or completely unknown / empty
            top_src = data.get('image', '') if data else ''
            before_branch = {
                'images':  {'top': {'image': top_src}} if top_src else {},
                'markers': [],
            }
            after_branch = {}

        # ── 2. Image maps — always expose all 5 view keys ─────────────────
        def _img_map(branch):
            raw_imgs = branch.get('images') or {}
            return {v: self._safe_image_src(raw_imgs.get(v)) for v in views}

        before_images = _img_map(before_branch)
        after_images  = _img_map(after_branch)

        # ── 3. Marker lists ────────────────────────────────────────────────
        raw_before = [m for m in (before_branch.get('markers') or []) if isinstance(m, dict)]
        raw_after  = [m for m in (after_branch.get('markers')  or []) if isinstance(m, dict)]

        view_order = {v: i for i, v in enumerate(views)}

        def _sort_key(m):
            return (view_order.get(m.get('view', ''), 99), m.get('id') or 0)

        raw_before.sort(key=_sort_key)
        raw_after.sort(key=_sort_key)

        # Augment each after-marker with is_new before building rows.
        raw_after_diffed = self._diff_after_markers(raw_before, raw_after)

        def _make_rows(markers, include_is_new=False):
            rows = []
            for m in markers:
                vk = m.get('view', '')
                vl = self._REPORT_VIEW_LABELS.get(vk, {'en': vk.capitalize(), 'ar': ''})
                row = {
                    'code':          m.get('code', '?'),
                    'note':          m.get('note', '') or '',
                    'view_key':      vk,
                    'view_label_en': vl['en'],
                    'view_label_ar': vl['ar'],
                }
                if include_is_new:
                    row['is_new'] = bool(m.get('is_new', False))
                rows.append(row)
            return rows

        before_rows = _make_rows(raw_before)
        after_rows  = _make_rows(raw_after_diffed, include_is_new=True)

        # ── 4. Header fields ───────────────────────────────────────────────
        today = fields.Date.context_today(self)
        date_str = today.strftime('%d/%m/%Y') if today else ''

        return {
            'task':           self,
            'job_ref':        self.name or '',
            'date':           date_str,
            'customer':       self.partner_id.name if self.partner_id else '',
            'stage':          self.stage_id.name if self.stage_id else '',
            'assigned_to':    ', '.join(self.user_ids.mapped('name')),
            'vehicle':        self._get_vehicle_info(),
            'schema_version': ver,
            'before_images':  before_images,
            'after_images':   after_images,
            'before_rows':    before_rows,
            'after_rows':     after_rows,
            'has_after_data': bool(
                any(after_images.values()) or after_rows
            ),
            'damage_types':   self._REPORT_DAMAGE_TYPES,
            'view_labels':    self._REPORT_VIEW_LABELS,
            'prewash_locked': bool(self.x_inspection_prewash_locked),
        }

    def action_print_inspection_report(self):
        """Return the QWeb PDF report action for this task.

        Bound to the 'Print Inspection Report' button added in F-10.
        The ``ir.actions.report`` record is created in F-2;
        this method is implemented now so the form button can be wired
        even before the report template exists (it will fail with a
        meaningful 'report not found' error rather than a Python error).
        """
        self.ensure_one()
        return self.env.ref(
            'gap1_inspection.action_inspection_report',
            raise_if_not_found=True,
        ).report_action(self)
