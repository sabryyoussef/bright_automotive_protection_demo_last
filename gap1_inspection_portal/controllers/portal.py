import json
import logging

from odoo import http
from odoo.exceptions import AccessError, MissingError
from odoo.http import request
from odoo.addons.portal.controllers.portal import (
    CustomerPortal,
    pager as portal_pager,
)

_logger = logging.getLogger(__name__)

# Allowed top-level keys / shape for the inspection JSON. The schema is owned
# by gap1_inspection. The portal accepts v2 (flat) and v3 (before/after); v0/v1
# are read-only legacy on the backend and are never POSTed from the portal.
_INSPECTION_SCHEMA_VERSIONS = frozenset({2, 3})
_VALID_VIEWS = {"top", "front", "rear", "left", "right"}

# Sort options for the /my/inspections list. Same shape as standard portal
# listings (label / order). Keys are stable identifiers used in URL params.
_INSPECTION_SORTINGS = {
    'date': {'label': 'Newest', 'order': 'create_date desc'},
    'name': {'label': 'Title', 'order': 'name'},
    'stage': {'label': 'Stage', 'order': 'stage_id, name'},
}


class InspectionPortalController(CustomerPortal):
    """Portal routes for the visual car inspection widget.

    Two entry points exist:
      - /inspection/<id>?access_token=...  → public route, token-only access (technician/customer with link).
      - /my/inspection/<id>                → portal-user route; resolves access via the user's own partner
        (token still works as fallback for parity with the public route).

    Both routes resolve the task through portal._document_check_access, which:
      - returns a sudo'd record if access is granted (login OR valid token);
      - raises MissingError if the task does not exist;
      - raises AccessError if neither path is valid.

    Save endpoint is added in P-4.
    Listing route /my/inspections is added in P-6.
    """

    # ------------------------------------------------------------------
    # Portal home counters (P-6)
    # ------------------------------------------------------------------
    #
    # Adds an `inspection_count` placeholder so the "Vehicle Inspections"
    # card on /my (registered via portal.portal_my_home inheritance) shows
    # the right number for the current portal user. We deliberately only
    # count tasks where the customer is the logged-in user, which matches
    # what the listing route exposes -- keeping counter and list consistent.

    def _prepare_home_portal_values(self, counters):
        values = super()._prepare_home_portal_values(counters)
        if 'inspection_count' in counters:
            values['inspection_count'] = self._inspection_search_count()
        return values

    # ------------------------------------------------------------------
    # Listing helpers (P-6)
    # ------------------------------------------------------------------

    def _inspection_base_domain(self):
        """Domain of project.task records visible to the current portal user.

        For P-6 we expose tasks where the logged-in user IS the customer
        (`partner_id`). This is the same scope the customer would otherwise
        see at /my/tasks, but presented through the inspection lens (with
        damage summary, direct link to the canvas page, and inspection
        readiness indicator).

        Internal (non-portal) users see all project tasks they normally have
        access to -- useful for a technician browsing their own task list
        from the portal side.
        """
        partner = request.env.user.partner_id
        if request.env.user._is_internal():
            return [('project_id', '!=', False)]
        return [
            ('project_id', '!=', False),
            ('partner_id', '=', partner.id),
        ]

    def _inspection_search_count(self):
        domain = self._inspection_base_domain()
        return request.env['project.task'].sudo().search_count(domain)

    # ------------------------------------------------------------------
    # Existing internal helpers (P-2 / P-4)
    # ------------------------------------------------------------------

    def _inspection_get_task(self, task_id, access_token=None):
        """Wrapper around `_document_check_access` for project.task.

        Returns: sudo'd project.task record.
        Raises: MissingError / AccessError per portal convention.
        """
        return self._document_check_access(
            'project.task', task_id, access_token=access_token,
        )

    def _render_inspection_page(self, task_sudo, access_token=None):
        """Render the portal page that hosts the OWL inspection widget.

        Passes initial inspection JSON (if any) so the widget can render
        existing drawings and markers immediately, without an extra round
        trip. The widget will write back via POST /inspection/<id>/save
        (P-4); for now (P-3) saves return 404 — that's the validation gate.

        readonly is currently False for any caller who can read the task;
        stage-based locking is added in P-7.
        """
        # x_inspection_data is a Json field — already a Python dict / list /
        # primitive at the model layer. json.dumps() gives us a HTML-safe
        # string for embedding into a data-* attribute. False / None means
        # "no saved data yet" → widget starts on an empty canvas.
        raw = task_sudo.x_inspection_data
        initial_data_json = json.dumps(raw) if raw else ""

        # Stage-gate the editor (P-7). Same lock helper is used server-side
        # by inspection_save() so the JS, the banner, and the write path all
        # agree on the answer.
        readonly = task_sudo._inspection_is_locked()
        lock_reason = task_sudo._inspection_lock_reason() if readonly else ''

        values = {
            'task': task_sudo,
            # Pass the token through to the template so it can be embedded as
            # a data-attribute on the mount point and the save controller
            # (P-4) can read it back. For a logged-in user without a token in
            # the URL, fall back to the task's own access_token (which the
            # backend "Send Inspection Link" button already ensures exists).
            'access_token': access_token or task_sudo.sudo().access_token or '',
            'initial_data_json': initial_data_json,
            'readonly': readonly,
            'lock_reason': lock_reason,
            'damage_summary': task_sudo.x_damage_summary or '',
            'page_name': 'inspection',
        }
        return request.render(
            'gap1_inspection_portal.inspection_page', values,
        )

    # ------------------------------------------------------------------
    # Public route — token only
    # ------------------------------------------------------------------

    @http.route(
        ['/inspection/<int:task_id>'],
        type='http',
        auth='public',
        website=True,
    )
    def inspection_public(self, task_id, access_token=None, **kw):
        try:
            task_sudo = self._inspection_get_task(
                task_id, access_token=access_token,
            )
        except (AccessError, MissingError):
            return request.not_found()
        return self._render_inspection_page(
            task_sudo, access_token=access_token,
        )

    # ------------------------------------------------------------------
    # Logged-in portal route — partner-scoped
    # ------------------------------------------------------------------

    @http.route(
        ['/my/inspection/<int:task_id>'],
        type='http',
        auth='user',
        website=True,
    )
    def inspection_logged_in(self, task_id, access_token=None, **kw):
        try:
            task_sudo = self._inspection_get_task(
                task_id, access_token=access_token,
            )
        except (AccessError, MissingError):
            return request.redirect('/my')
        return self._render_inspection_page(
            task_sudo, access_token=access_token,
        )

    # ------------------------------------------------------------------
    # Listing route /my/inspections (P-6)
    # ------------------------------------------------------------------
    #
    # Standard portal listing pattern: paginated table, sortable, links each
    # row to /my/inspection/<id>. Exposed only to logged-in users -- public
    # / token-based access still goes through the per-task page (/inspection
    # /<id>?access_token=...), since a list of someone-else's inspections is
    # not something we ever want to expose by URL guessing.

    @http.route(
        ['/my/inspections', '/my/inspections/page/<int:page>'],
        type='http',
        auth='user',
        website=True,
    )
    def portal_my_inspections(
        self, page=1, sortby=None, **kw,
    ):
        values = self._prepare_portal_layout_values()

        domain = self._inspection_base_domain()
        Task = request.env['project.task'].sudo()

        if not sortby:
            sortby = 'date'
        order = _INSPECTION_SORTINGS.get(
            sortby, _INSPECTION_SORTINGS['date'],
        )['order']

        total = Task.search_count(domain)
        pager = portal_pager(
            url='/my/inspections',
            url_args={'sortby': sortby},
            total=total,
            page=page,
            step=self._items_per_page,
        )

        tasks = Task.search(
            domain,
            order=order,
            limit=self._items_per_page,
            offset=pager['offset'],
        )
        request.session['my_inspections_history'] = tasks.ids[:100]

        values.update({
            'inspections': tasks,
            'page_name': 'inspection',
            'default_url': '/my/inspections',
            'pager': pager,
            'searchbar_sortings': _INSPECTION_SORTINGS,
            'sortby': sortby,
        })
        return request.render(
            'gap1_inspection_portal.portal_my_inspections', values,
        )

    # ------------------------------------------------------------------
    # Save endpoint (P-4)
    # ------------------------------------------------------------------
    #
    # Single endpoint covers both auth paths. `_document_check_access` is
    # called with the same token-or-login logic used by the GET routes:
    #   - logged-in user with read access → ok
    #   - anonymous with valid token       → ok
    #   - anything else                    → AccessError / MissingError
    #
    # Body shape (Odoo type='json' framework already parsed the JSON-RPC
    # envelope; `value` and `access_token` come from `params`):
    #
    #   { "jsonrpc": "2.0", "method": "call",
    #     "params": { "value": { "_v": 3, "before": {...}, "after": {...} },
    #                 "access_token": "<uuid>" } }
    #
    # CSRF: type='json' is immune from form-based CSRF (browsers cannot
    # cross-origin POST with Content-Type: application/json without preflight),
    # but we still set csrf=False for the public route — explicit > implicit.

    @http.route(
        ['/inspection/<int:task_id>/save'],
        type='json',
        auth='public',
        methods=['POST'],
        csrf=False,
    )
    def inspection_save(self, task_id, value=None, access_token=None, **kw):
        try:
            task_sudo = self._inspection_get_task(
                task_id, access_token=access_token,
            )
        except MissingError:
            return {'ok': False, 'error': 'not_found'}
        except AccessError:
            return {'ok': False, 'error': 'access_denied'}

        # Stage-gate writes (P-7). Same rule as _render_inspection_page() so
        # an attacker forging a POST after the job was finalised cannot still
        # mutate the inspection record. We return the human reason so the
        # client banner and any future log line can render it.
        if task_sudo._inspection_is_locked():
            return {
                'ok': False,
                'error': 'inspection_locked',
                'reason': task_sudo._inspection_lock_reason(),
            }

        ok, err = self._inspection_validate_payload(value)
        if not ok:
            _logger.warning(
                "[inspection_portal] Rejected save for task %s: %s",
                task_id, err,
            )
            return {'ok': False, 'error': err}

        try:
            task_sudo.write({'x_inspection_data': value})
        except Exception as exc:  # noqa: BLE001 — surface ORM/DB errors as JSON
            _logger.exception(
                "[inspection_portal] Save error for task %s", task_id,
            )
            return {'ok': False, 'error': f'write_failed: {exc}'}

        return {
            'ok': True,
            # Backend computes _compute_damage_summary on write — return it so
            # the JS could optionally surface it without a re-fetch (P-7 use).
            'damage_summary': task_sudo.x_damage_summary or '',
        }

    # ------------------------------------------------------------------
    # Payload validation
    # ------------------------------------------------------------------

    def _inspection_validate_images_dict(self, images, ctx):
        if not isinstance(images, dict):
            return False, f'images_not_object{ctx}'
        for view_key, entry in images.items():
            if view_key not in _VALID_VIEWS:
                return False, f'invalid_view_key{ctx}:{view_key}'
            if not isinstance(entry, dict):
                return False, f'image_entry_not_object{ctx}:{view_key}'
            img = entry.get('image')
            if img is not None and not isinstance(img, str):
                return False, f'image_not_string{ctx}:{view_key}'
        return True, None

    def _inspection_validate_markers_list(self, markers, ctx):
        if not isinstance(markers, list):
            return False, f'markers_not_array{ctx}'
        for idx, m in enumerate(markers):
            if not isinstance(m, dict):
                return False, f'marker_not_object{ctx}:{idx}'
            mview = m.get('view')
            if mview not in _VALID_VIEWS:
                return False, f'marker_invalid_view{ctx}:{idx}:{mview}'
            for k in ('x_pct', 'y_pct'):
                v = m.get(k)
                if not isinstance(v, (int, float)) or not (0.0 <= float(v) <= 1.0):
                    return False, f'marker_bad_{k}{ctx}:{idx}'
        return True, None

    def _inspection_validate_payload(self, value):
        """Return (ok: bool, error: str|None).

        Accepts v2 (flat images + markers) and v3 (before / after branches).
        """
        if not isinstance(value, dict):
            return False, 'value_not_object'
        ver = value.get('_v')
        if ver not in _INSPECTION_SCHEMA_VERSIONS:
            return False, f'unsupported_schema_v{ver!r}'

        if ver == 2:
            ok, err = self._inspection_validate_images_dict(
                value.get('images') or {}, '',
            )
            if not ok:
                return ok, err
            return self._inspection_validate_markers_list(
                value.get('markers') or [], '',
            )

        # v3
        for phase in ('before', 'after'):
            branch = value.get(phase)
            if not isinstance(branch, dict):
                return False, f'{phase}_not_object'
            ok, err = self._inspection_validate_images_dict(
                branch.get('images') or {}, f':{phase}',
            )
            if not ok:
                return ok, err
            ok, err = self._inspection_validate_markers_list(
                branch.get('markers') or [], f':{phase}',
            )
            if not ok:
                return ok, err

        return True, None
