from odoo import models, fields, api


class ProjectTask(models.Model):
    _inherit = 'project.task'

    x_inspection_data = fields.Json(string='Inspection Diagram Data')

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
        for task in self:
            data = task.x_inspection_data
            if not data or data.get('_v') != 2 or not isinstance(data.get('markers'), list):
                task.x_damage_summary = ''
                continue
            counts = {}
            for marker in data['markers']:
                code = TYPE_LABELS.get(marker.get('type', ''), '?')
                counts[code] = counts.get(code, 0) + 1
            if counts:
                task.x_damage_summary = '  '.join(f'{code}×{n}' for code, n in sorted(counts.items()))
            else:
                task.x_damage_summary = ''
