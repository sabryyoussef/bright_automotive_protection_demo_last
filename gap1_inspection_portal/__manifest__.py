{
    'name': 'Gap 1 — Visual Car Inspection Portal',
    'author': 'Torz Trading / Bright Information Systems',
    'version': '19.0.1.0.0',
    'category': 'Custom',
    'summary': 'Customer/technician portal page for the visual car inspection widget '
               '(token + portal-login access, writes back into project.task)',
    'depends': [
        'portal',
        'mail',
        'gap1_inspection',
    ],
    'data': [
        'data/mail_template_data.xml',
        'views/inspection_portal_templates.xml',
        'views/project_task_views.xml',
    ],
    'assets': {
        # Frontend portal bundle — used by the public/portal layouts.
        # Order matters: the polyfill must run BEFORE car_inspection_widget.js
        # so its `import { standardFieldProps } from "@web/views/..."` resolves.
        'web.assets_frontend': [
            'gap1_inspection_portal/static/src/js/_polyfill_standard_field_props.js',
            'gap1_inspection/static/src/js/car_inspection_widget.js',
            'gap1_inspection/static/src/xml/car_inspection_widget.xml',
            'gap1_inspection_portal/static/src/js/inspection_portal_interaction.js',
        ],
    },
    'installable': True,
    'application': False,
    'license': 'LGPL-3',
}
