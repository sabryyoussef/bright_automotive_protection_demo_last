// @odoo-module ignore

/*
 * Polyfill for the portal frontend bundle.
 *
 * The OWL widget at gap1_inspection/static/src/js/car_inspection_widget.js does:
 *
 *     import { standardFieldProps } from "@web/views/fields/standard_field_props";
 *
 * In Odoo 19, that module ships in `web.assets_backend` only — the frontend
 * bundle does not include `@web/views/...`. Loading the gap1 widget on the
 * portal therefore fails at module-resolution time.
 *
 * This polyfill registers an equivalent module under the same name, *before*
 * the widget loads, so the import resolves successfully on the portal page.
 * The exported value is byte-for-byte identical to the upstream definition
 * at /web/static/src/views/fields/standard_field_props.js.
 *
 * This file is intentionally NOT a `/** @odoo-module **\/` file (note the
 * `// @odoo-module ignore` directive at the top): Odoo's build leaves it as a
 * plain script that calls `odoo.define()` directly, registering a factory
 * with the loader.
 */
odoo.define("@web/views/fields/standard_field_props", [], function () {
    "use strict";
    return {
        standardFieldProps: {
            id: { type: String, optional: true },
            name: { type: String },
            readonly: { type: Boolean, optional: true },
            record: { type: Object },
        },
    };
});
