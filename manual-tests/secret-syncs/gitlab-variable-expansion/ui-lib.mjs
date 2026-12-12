import fs from "node:fs";

import { chromium } from "playwright";

import { config, deleteSync, findSyncByName, setFailureHook, shotsDir } from "./lib.mjs";

fs.mkdirSync(shotsDir, { recursive: true });

export const syncUrl = (orgId, state, id, v4 = false) =>
  `${config.infisicalUrl}${v4 ? "/v4" : ""}/organizations/${orgId}/projects/secret-management/${state.projectId}/integrations/secret-syncs/gitlab/${id}`;

export const integrationsUrl = (orgId, state, v4 = false) =>
  `${config.infisicalUrl}${v4 ? "/v4" : ""}/organizations/${orgId}/projects/secret-management/${state.projectId}/integrations?selectedTab=secret-syncs`;

export const openBrowser = async ({ v4 = false } = {}) => {
  const browser = await chromium.launch({ headless: process.env.HEADED !== "1" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  // v4 is opt-in per browser through this localStorage preference.
  await context.addInitScript((on) => window.localStorage.setItem("v4-app", on ? "on" : "off"), v4);
  const page = await context.newPage();
  // The Vite dev server can take minutes to serve its first page while it bundles dependencies.
  page.setDefaultNavigationTimeout(180_000);
  page.setDefaultTimeout(30_000);
  await page.goto(`${config.infisicalUrl}/login`);
  await page.locator('input[name="email"]').fill(config.email);
  await page.locator('input[type="password"]').fill(config.password);
  await page.locator('input[type="password"]').press("Enter");
  await page.waitForURL(/organizations\/[^/]+\/projects/, { timeout: 90_000 });
  const orgId = page.url().match(/organizations\/([^/]+)/)[1];
  setFailureHook((id) => page.screenshot({ path: `${shotsDir}/FAILED-${id}.png` }));
  return { browser, page, orgId };
};

export const screenshot = (page, name) => page.screenshot({ path: `${shotsDir}/${name}.png`, fullPage: true });

// A rerun creates the UI sync again, so remove the previous run's copy (and its GitLab variables) first.
export const removeSyncIfPresent = async (state, name) => {
  const existing = await findSyncByName(state.projectId, name);
  if (existing) await deleteSync(existing.id);
};
