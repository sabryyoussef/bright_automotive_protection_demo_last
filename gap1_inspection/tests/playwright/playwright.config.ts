import { defineConfig } from "@playwright/test";

/**
 * PDF regression tests for gap1_inspection.
 *
 * Env (defaults match bright_dev local stack):
 *   ODOO_URL       — e.g. http://127.0.0.1:8021
 *   ODOO_DB        — e.g. bright_dev
 *   ODOO_LOGIN     — default admin
 *   ODOO_PASSWORD  — required for CI
 */
export default defineConfig({
  testDir: ".",
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
});
