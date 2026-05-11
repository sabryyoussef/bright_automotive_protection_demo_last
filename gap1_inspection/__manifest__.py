{
    'name': 'Gap 1 — Visual Car Inspection',
    'author': 'Torz Trading / Bright Information Systems',
    'version': '19.0.1.0.1',
    'category': 'Custom',
    'summary': 'Interactive top-down car diagram for marking damage on job cards (Phase 3)',
    'depends': ['project'],
    'data': [
        'views/worksheet_inspection.xml',
        'report/inspection_report.xml',
        'report/inspection_report_template.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'gap1_inspection/static/src/js/car_inspection_widget.js',
            'gap1_inspection/static/src/xml/car_inspection_widget.xml',
        ],
    },
    'installable': True,
    'application': False,
    'license': 'LGPL-3',
}
