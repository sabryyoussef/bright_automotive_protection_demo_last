/**
 * PDF regression: gap1_inspection QWeb report (project.task).
 *
 * Prerequisites: Odoo running with gap1_inspection + project installed.
 *
 * Environment:
 *   ODOO_URL         default http://127.0.0.1:8021
 *   ODOO_DB          default bright_dev
 *   ODOO_LOGIN       default admin
 *   ODOO_PASSWORD    required (no default)
 *
 * Run from this directory:
 *   npm install && npx playwright install chromium && ODOO_PASSWORD=… npm test
 */
import { test, expect, request } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";

const REPORT_TECH = "gap1_inspection.inspection_report_template";

/** 1×1 transparent PNG as data URL (valid for _safe_image_src). */
const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const BASE = (process.env.ODOO_URL || "http://127.0.0.1:8021").replace(/\/$/, "");
const DB = process.env.ODOO_DB || "bright_dev";
const LOGIN = process.env.ODOO_LOGIN || "admin";
const PASSWORD = process.env.ODOO_PASSWORD || "";

test.skip(!PASSWORD, "Set ODOO_PASSWORD to run PDF regression tests.");

type TaskKey =
  | "empty"
  | "v0"
  | "v1"
  | "v2"
  | "v3_prepost"
  | "locked";

const TASK_PREFIX = "[PWTEST-inspection-pdf]";

let api: APIRequestContext;
const taskIds: Partial<Record<TaskKey, number>> = {};

async function jsonRpc<T>(
  ctx: APIRequestContext,
  path: string,
  params: Record<string, unknown>,
): Promise<T> {
  const res = await ctx.post(path, {
    headers: { "Content-Type": "application/json" },
    data: { jsonrpc: "2.0", method: "call", params, id: Date.now() },
  });
  expect(res.ok(), `HTTP ${res.status()} for ${path}`).toBeTruthy();
  const body = (await res.json()) as { result?: T; error?: { data?: unknown; message?: string } };
  if (body.error) {
    throw new Error(`JSON-RPC error: ${JSON.stringify(body.error)}`);
  }
  return body.result as T;
}

async function authenticate(ctx: APIRequestContext): Promise<void> {
  const info = await jsonRpc<Record<string, unknown>>(ctx, "/web/session/authenticate", {
    db: DB,
    login: LOGIN,
    password: PASSWORD,
  });
  expect(info?.uid, "authenticate must return uid").toBeTruthy();
}

async function callKw<T>(
  ctx: APIRequestContext,
  model: string,
  method: string,
  args: unknown[],
  kwargs: Record<string, unknown> = {},
): Promise<T> {
  return jsonRpc<T>(ctx, "/web/dataset/call_kw", { model, method, args, kwargs });
}

async function pdfText(buf: Buffer): Promise<string> {
  const mod = (await import("pdf-parse")) as unknown as {
    default?: (b: Buffer) => Promise<{ text: string }>;
  };
  const fn = mod.default;
  if (typeof fn !== "function") {
    throw new Error("pdf-parse default export missing");
  }
  const out = await fn(buf);
  return out.text || "";
}

function assertValidPdf(buf: Buffer, minBytes: number, maxBytes: number): void {
  expect(buf.length, "PDF byte length").toBeGreaterThanOrEqual(minBytes);
  expect(buf.length, "PDF byte length").toBeLessThanOrEqual(maxBytes);
  expect(buf.subarray(0, 4).toString("ascii"), "PDF magic").toBe("%PDF");
  const head = buf.subarray(0, Math.min(512, buf.length)).toString("utf8");
  expect(head.includes("<!DOCTYPE"), "must not be HTML error page").toBe(false);
  expect(head.toLowerCase().includes("traceback"), "must not be Python traceback").toBe(false);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  api = await request.newContext({ baseURL: BASE });

  await authenticate(api);

  const existing = await callKw<Array<{ id: number }>>(api, "project.task", "search_read", [
    [["name", "ilike", `${TASK_PREFIX}%`]],
    ["id"],
  ], { limit: 200 });
  if (existing?.length) {
    await callKw(api, "project.task", "unlink", [existing.map((r) => r.id)]);
  }

  const v0 = await callKw<number>(api, "project.task", "create", [
    {
      name: `${TASK_PREFIX} v0`,
      x_inspection_data: { image: TINY_PNG },
    },
  ]);
  taskIds.v0 = v0;

  const v1 = await callKw<number>(api, "project.task", "create", [
    {
      name: `${TASK_PREFIX} v1`,
      x_inspection_data: {
        _v: 1,
        top: { image: TINY_PNG },
      },
    },
  ]);
  taskIds.v1 = v1;

  const v2 = await callKw<number>(api, "project.task", "create", [
    {
      name: `${TASK_PREFIX} v2`,
      x_inspection_data: {
        _v: 2,
        images: {},
        markers: [
          {
            id: 1,
            view: "top",
            x_pct: 0.5,
            y_pct: 0.5,
            type: "scratch",
            color: "#e74c3c",
            code: "S",
            note: "v2 marker",
          },
        ],
      },
    },
  ]);
  taskIds.v2 = v2;

  const v3 = await callKw<number>(api, "project.task", "create", [
    {
      name: `${TASK_PREFIX} v3 pre/post`,
      x_inspection_data: {
        _v: 3,
        before: {
          images: {},
          markers: [
            {
              id: 1,
              view: "top",
              x_pct: 0.1,
              y_pct: 0.1,
              type: "scratch",
              color: "#e74c3c",
              code: "S",
              note: "before scratch",
            },
          ],
        },
        after: {
          images: {},
          markers: [
            {
              id: 2,
              view: "top",
              x_pct: 0.11,
              y_pct: 0.11,
              type: "scratch",
              color: "#e74c3c",
              code: "S",
              note: "matched to before",
            },
            {
              id: 3,
              view: "top",
              x_pct: 0.92,
              y_pct: 0.92,
              type: "scratch",
              color: "#e74c3c",
              code: "S",
              note: "post-only damage",
            },
          ],
        },
      },
    },
  ]);
  taskIds.v3_prepost = v3;

  const empty = await callKw<number>(api, "project.task", "create", [
    {
      name: `${TASK_PREFIX} empty`,
      x_inspection_data: false,
    },
  ]);
  taskIds.empty = empty;

  const locked = await callKw<number>(api, "project.task", "create", [
    {
      name: `${TASK_PREFIX} locked`,
      x_inspection_data: {
        _v: 3,
        before: {
          images: { top: { image: TINY_PNG } },
          markers: [],
        },
        after: { images: {}, markers: [] },
      },
    },
  ]);
  await callKw(api, "project.task", "write", [[locked], { state: "1_done" }]);
  taskIds.locked = locked;
});

test.afterAll(async () => {
  if (!api || !PASSWORD) return;
  const ids = Object.values(taskIds).filter((x): x is number => typeof x === "number");
  if (ids.length) {
    await callKw(api, "project.task", "unlink", [ids]);
  }
  await api.dispose();
});

async function fetchInspectionPdf(taskId: number): Promise<{ buf: Buffer; ctype: string }> {
  const path = `/report/pdf/${encodeURIComponent(REPORT_TECH)}/${taskId}`;
  const res = await api.get(path);
  expect(res.ok(), `GET ${path} → ${res.status()}`).toBeTruthy();
  const ctype = (res.headers()["content-type"] || "").split(";")[0].trim();
  const buf = Buffer.from(await res.body());
  return { buf, ctype };
}

test("empty inspection: PDF, size, Arabic, placeholders", async () => {
  const id = taskIds.empty!;
  const { buf, ctype } = await fetchInspectionPdf(id);
  expect(ctype).toBe("application/pdf");
  assertValidPdf(buf, 2_000, 4_000_000);
  const text = await pdfText(buf);
  expect(text).toContain("تقرير الفحص");
  expect(text).toContain("لا توجد صورة");
  expect(text).toContain("No image");
  expect(text).toContain("لا توجد أضرار قبل الغسيل");
  expect(text).toContain("No pre-wash damage recorded");
});

test("v0: PDF, size, Arabic header", async () => {
  const { buf, ctype } = await fetchInspectionPdf(taskIds.v0!);
  expect(ctype).toBe("application/pdf");
  assertValidPdf(buf, 2_000, 4_000_000);
  const text = await pdfText(buf);
  expect(text).toContain("تقرير الفحص");
  expect(text).toContain("لا توجد صورة");
});

test("v1: PDF, size, Arabic", async () => {
  const { buf, ctype } = await fetchInspectionPdf(taskIds.v1!);
  expect(ctype).toBe("application/pdf");
  assertValidPdf(buf, 2_000, 4_000_000);
  const text = await pdfText(buf);
  expect(text).toContain("ماركة السيارة");
});

test("v2: PDF, pre-wash damage row (no post table rows)", async () => {
  const { buf, ctype } = await fetchInspectionPdf(taskIds.v2!);
  expect(ctype).toBe("application/pdf");
  assertValidPdf(buf, 2_000, 4_000_000);
  const text = await pdfText(buf);
  expect(text).toContain("v2 marker");
  expect(text).toContain("لا توجد أضرار بعد الغسيل");
});

test("v3 pre/post markers: ★ NEW on unmatched after marker", async () => {
  const { buf, ctype } = await fetchInspectionPdf(taskIds.v3_prepost!);
  expect(ctype).toBe("application/pdf");
  assertValidPdf(buf, 2_500, 4_000_000);
  const text = await pdfText(buf);
  expect(text).toMatch(/NEW/);
  expect(text).toMatch(/★\s*NEW|★NEW/);
  expect(text).toContain("جديد");
  expect(text).toContain("post-only damage");
});

test("locked task (done state): PDF still renders", async () => {
  const { buf, ctype } = await fetchInspectionPdf(taskIds.locked!);
  expect(ctype).toBe("application/pdf");
  assertValidPdf(buf, 2_000, 4_000_000);
  const text = await pdfText(buf);
  expect(text).toContain("تقرير الفحص");
});
