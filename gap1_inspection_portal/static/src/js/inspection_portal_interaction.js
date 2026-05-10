/** @odoo-module **/

import { registry } from "@web/core/registry";
import { Interaction } from "@web/public/interaction";
import { CarInspectionWidget } from "@gap1_inspection/js/car_inspection_widget";

/**
 * Frontend (portal) entry point for the visual car inspection widget.
 *
 * The OWL component itself lives in gap1_inspection. Here we only:
 *   - locate the mount point rendered by the portal QWeb template,
 *   - read task id / access token / initial data / readonly flag from
 *     data-* attributes (no URL parsing — the controller already validated
 *     the token before rendering, so trust the page-supplied attributes),
 *   - build a duck-typed `record` object compatible with the OWL widget's
 *     prop contract: `record.data[fieldName]` for reads, `record.update(vals)`
 *     for writes,
 *   - mount the widget via the standard public.interactions/Colibri pipeline
 *     (which also handles cleanup on navigation / reload).
 *
 * The save endpoint (POST /inspection/<id>/save) is implemented in P-4 and
 * uses Odoo's `type='json'` JSON-RPC convention: HTTP is always 200, and the
 * application-level success/failure is in `body.result.ok` / `body.result.error`.
 * Network failures and soft errors are surfaced via a tiny status banner that
 * the interaction inserts above the canvas (idempotent — same banner element
 * is reused / cleared on every save).
 */

const FIELD_NAME = "x_inspection_data";

class InspectionPortalInteraction extends Interaction {
    static selector = ".o_inspection_portal_mount";

    setup() {
        const el = this.el;

        const taskId = parseInt(el.dataset.taskId, 10) || 0;
        const accessToken = el.dataset.accessToken || "";
        const readonly = el.dataset.readonly === "1";

        let initialData = false;
        const rawInitial = el.dataset.initialData;
        if (rawInitial) {
            try {
                initialData = JSON.parse(rawInitial);
            } catch (err) {
                console.error(
                    "[Inspection portal] Failed to parse data-initial-data:",
                    err,
                );
                initialData = false;
            }
        }

        // Status banner: visible feedback for save success / failure. Inserted
        // *outside* the OWL mount target so the widget's own re-renders never
        // wipe it. Created lazily by setStatus() to keep the DOM clean when no
        // save has been attempted yet.
        const setStatus = (kind, text) => {
            let banner = el.parentElement.querySelector(
                ".o_inspection_portal_status",
            );
            if (!banner) {
                banner = document.createElement("div");
                banner.className =
                    "o_inspection_portal_status alert mt-2 mb-0 py-2 small";
                banner.setAttribute("role", "status");
                el.parentElement.insertBefore(banner, el);
            }
            banner.classList.remove(
                "alert-success", "alert-danger", "alert-warning",
            );
            const cls =
                kind === "ok"
                    ? "alert-success"
                    : kind === "warn"
                    ? "alert-warning"
                    : "alert-danger";
            banner.classList.add(cls);
            banner.textContent = text;
        };

        const record = {
            data: { [FIELD_NAME]: initialData },
            async update(vals) {
                const newValue = vals[FIELD_NAME];
                this.data[FIELD_NAME] = newValue;
                const result = await savePayload(taskId, accessToken, newValue);
                if (result.ok) {
                    const summary = result.damage_summary || "";
                    setStatus(
                        "ok",
                        summary
                            ? `Saved. Damage: ${summary}`
                            : "Saved.",
                    );
                } else if (result.networkError) {
                    setStatus(
                        "warn",
                        "Network error — your changes are kept locally but were not saved. Try again.",
                    );
                } else if (result.error === "inspection_locked") {
                    setStatus(
                        "err",
                        result.reason ||
                            "This inspection is locked and cannot be modified.",
                    );
                } else {
                    setStatus(
                        "err",
                        `Save rejected: ${result.error || "unknown_error"}`,
                    );
                }
                return result;
            },
        };

        // Remove the SSR placeholder so the OWL widget mounts into a clean container.
        el.replaceChildren();

        this.mountComponent(el, CarInspectionWidget, {
            record,
            name: FIELD_NAME,
            readonly,
        });
    }
}

/**
 * POST the inspection JSON to the save endpoint and return a normalised result:
 *   { ok: true,  damage_summary: <string> }                      -- success
 *   { ok: false, error: <string> }                               -- soft error
 *   { ok: false, networkError: true, error: <string> }           -- transport error
 *
 * Why we never throw: the OWL widget treats `record.update()` as an
 * idempotent persistence call. Throwing would surface as an unhandled promise
 * rejection inside the widget's draw/marker handlers and break the next
 * paint. Returning a normalised dict lets the caller render a status banner
 * without entangling drawing logic with HTTP error handling.
 */
async function savePayload(taskId, accessToken, value) {
    let resp;
    try {
        resp = await fetch(
            `/inspection/${taskId}/save?access_token=${encodeURIComponent(accessToken)}`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    jsonrpc: "2.0",
                    method: "call",
                    params: { value, access_token: accessToken },
                }),
                credentials: "same-origin",
            },
        );
    } catch (err) {
        console.error("[Inspection portal] Save network error:", err);
        return { ok: false, networkError: true, error: String(err) };
    }
    // Odoo's type='json' framework: HTTP 200 always, app result is in body.result.
    // Some failure modes (e.g. an exception bubbling through the JSON-RPC layer)
    // can produce HTTP != 200 or a body with `error` instead of `result`.
    if (!resp.ok) {
        return {
            ok: false,
            networkError: true,
            error: `HTTP ${resp.status}`,
        };
    }
    let body;
    try {
        body = await resp.json();
    } catch (err) {
        return { ok: false, networkError: true, error: "invalid_json_response" };
    }
    if (body.error) {
        return {
            ok: false,
            error: body.error.data?.message || body.error.message || "rpc_error",
        };
    }
    const result = body.result || {};
    if (result.ok) {
        return { ok: true, damage_summary: result.damage_summary || "" };
    }
    return {
        ok: false,
        error: result.error || "unknown_error",
        reason: result.reason || "",
    };
}

registry
    .category("public.interactions")
    .add("gap1_inspection_portal.inspection", InspectionPortalInteraction);
