import uuid

from odoo import _, models
from odoo.exceptions import UserError


class ProjectTask(models.Model):
    _inherit = 'project.task'

    def _get_inspection_portal_url(self):
        """Build the public URL for the inspection page, with access_token query string.

        The path /inspection/<id> is served by gap1_inspection_portal's controller (P-2).
        We deliberately do NOT use the standard /my/tasks/<id>?access_token=... path because
        the inspection page has its own dedicated route and template (it mounts the OWL widget,
        which is not the standard task portal view).
        """
        self.ensure_one()
        base_url = self.get_base_url()
        token = self._portal_ensure_token()
        return f"{base_url}/inspection/{self.id}?access_token={token}"

    def _inspection_is_locked(self):
        """Whether the visual inspection is locked (read-only) on the portal.

        The inspection becomes read-only when:
          * the task is in a closed `state` (Odoo's standard `1_done` /
            `1_canceled` -- `is_closed` is True), OR
          * the task's `stage_id` is folded (i.e. the team has marked that
            stage as a "done" column in Kanban).

        Both rules are intentionally configuration-driven (no hard-coded
        stage names) so each project can pick its own "this inspection is
        finalised" trigger without changing this module. Customers and
        technicians can still open the portal page to view the inspection
        record; only writes are rejected.
        """
        self.ensure_one()
        if self.is_closed:
            return True
        if self.stage_id and self.stage_id.fold:
            return True
        return False

    def _inspection_lock_reason(self):
        """Human-readable explanation of why the inspection is locked.

        Used in the portal banner and the JSON save error response so the
        person looking at it understands what changed in the lifecycle and
        what action (if any) they should take.
        """
        self.ensure_one()
        if self.is_closed:
            return _(
                "This inspection is read-only because the job has been "
                "closed (state: %(state)s).",
                state=dict(self._fields['state'].selection).get(
                    self.state, self.state,
                ),
            )
        if self.stage_id and self.stage_id.fold:
            return _(
                "This inspection is read-only because the job is in a "
                "finalised stage (%(stage)s).",
                stage=self.stage_id.name,
            )
        return ""

    def _rotate_inspection_portal_token(self):
        """Generate a fresh token for the inspection portal link.

        `_portal_ensure_token()` only creates a token when it is missing. For
        the inspection email flow, each manual send intentionally invalidates
        older external links, so the admin has a predictable way to revoke a
        previously shared inspection URL without adding a new field.
        """
        for task in self:
            task.sudo().write({'access_token': str(uuid.uuid4())})

    def action_send_inspection_link(self):
        """Open the mail composer pre-filled with the inspection-link template.

        Rotates the access_token so each manual send invalidates older links.
        """
        self.ensure_one()
        if not self.partner_id:
            raise UserError(_(
                "This task has no customer linked. Set a Customer on the task before "
                "sending the inspection link."
            ))
        self._rotate_inspection_portal_token()
        template = self.env.ref(
            'gap1_inspection_portal.mail_template_inspection_link',
            raise_if_not_found=False,
        )
        compose_ctx = {
            'default_model': 'project.task',
            'default_res_ids': self.ids,
            'default_composition_mode': 'comment',
            'default_use_template': bool(template),
            'default_template_id': template.id if template else False,
            'force_email': True,
        }
        return {
            'name': _("Send Inspection Link"),
            'type': 'ir.actions.act_window',
            'view_mode': 'form',
            'res_model': 'mail.compose.message',
            'views': [(False, 'form')],
            'view_id': False,
            'target': 'new',
            'context': compose_ctx,
        }
