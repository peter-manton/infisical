// V4-*: the v4 UI shows, edits and creates the "Expand variable references" switch.
import {
  allRaw,
  check,
  expectEqual,
  finish,
  findSyncByName,
  gitlabVariables,
  readState,
  requireConfig,
  storedExpand,
  waitForRaw,
  writeState
} from "./lib.mjs";
import { integrationsUrl, openBrowser, removeSyncIfPresent, screenshot, syncUrl } from "./ui-lib.mjs";

requireConfig("infisicalToken", "password", "gitlabToken", "gitlabProjectId");
const state = readState();
const CREATE_NAME = "gitlab-v4-created";
const CREATE_SCOPE = "v4-created";

const { browser, page, orgId } = await openBrowser({ v4: true });
const sheet = page.getByRole("dialog");
const expandSwitch = () => sheet.getByRole("switch", { name: /Expand variable references/ });

const detailsValue = async (scope) => {
  await page.goto(syncUrl(orgId, state, state.syncs[scope], true));
  const dt = page.locator("dt", { hasText: /^Expand variable references$/ });
  await dt.waitFor({ timeout: 90_000 });
  await screenshot(page, `v4-details-${scope}`);
  return dt.locator("xpath=following-sibling::dd[1]").innerText();
};

const openEditDestination = async (scope) => {
  await page.goto(syncUrl(orgId, state, state.syncs[scope], true));
  await page.getByRole("button", { name: "Edit destination" }).click();
  await expandSwitch().waitFor();
  return expandSwitch();
};

const save = async () => {
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await sheet.waitFor({ state: "hidden", timeout: 30_000 }).catch(() => {});
};

const expectedDetails = { "expand-on": "Yes", "expand-off": "No", "legacy-unset": "Yes", "ui-created": "No" };
let n = 1;
for (const [scope, expected] of Object.entries(expectedDetails)) {
  if (!state.syncs[scope]) continue;
  await check(`V4-D${n++}`, `Details page shows "${expected}" for ${scope}`, async () =>
    expectEqual(await detailsValue(scope), expected, "Expand variable references")
  );
}

await check("V4-E1", "Saving the sync without the field untouched keeps it unset and keeps a hand-set raw", async () => {
  const before = (await gitlabVariables("legacy-unset")).API_URL?.raw;
  const sw = await openEditDestination("legacy-unset");
  expectEqual(await sw.getAttribute("aria-checked"), "true", "switch");
  await save();
  await page.waitForTimeout(8000);
  expectEqual(await storedExpand(state.syncs["legacy-unset"]), undefined, "stored value");
  expectEqual((await gitlabVariables("legacy-unset")).API_URL?.raw, before, "API_URL raw unchanged");
});

await check("V4-E2", "Turning the switch on saves true and GitLab switches to raw=false", async () => {
  const sw = await openEditDestination("expand-off");
  expectEqual(await sw.getAttribute("aria-checked"), "false", "switch before");
  await sw.click();
  await screenshot(page, "v4-edit-expand-off-turned-on");
  await save();
  expectEqual(await storedExpand(state.syncs["expand-off"]), true, "stored value");
  await waitForRaw("expand-off", allRaw(false));
});

await check("V4-E3", "Reopening shows on, turning it off saves false and GitLab switches to raw=true", async () => {
  const sw = await openEditDestination("expand-off");
  expectEqual(await sw.getAttribute("aria-checked"), "true", "switch on reopen");
  await sw.click();
  await save();
  expectEqual(await storedExpand(state.syncs["expand-off"]), false, "stored value");
  await waitForRaw("expand-off", allRaw(true));
});

await removeSyncIfPresent(state, CREATE_NAME);
await page.goto(integrationsUrl(orgId, state, true));
await page.getByRole("button", { name: "Add sync" }).click();
await sheet.waitFor();
const search = sheet.getByPlaceholder(/search/i).first();
if (await search.isVisible().catch(() => false)) await search.fill("GitLab");
await sheet.getByRole("button", { name: /GitLab/ }).first().click();
await sheet.getByRole("button", { name: "Continue" }).click();

await check("V4-C1", "Create sheet defaults the switch to on", async () => {
  await sheet.getByRole("combobox", { name: "GitLab connection" }).click();
  await page.getByRole("option", { name: state.connectionName }).click();
  await sheet.getByRole("combobox", { name: "GitLab project" }).click({ timeout: 60_000 });
  await page.getByRole("option", { name: new RegExp(state.gitlabProjectName) }).click({ timeout: 60_000 });
  await sheet.locator('input[name="destinationConfig.targetEnvironment"]').fill(CREATE_SCOPE);
  expectEqual(await expandSwitch().getAttribute("aria-checked"), "true", "default");
  await expandSwitch().click();
  await screenshot(page, "v4-create-destination");
  return expectEqual(await expandSwitch().getAttribute("aria-checked"), "false", "after turning off");
});

await check("V4-C2", 'Review step shows "No" after turning the switch off', async () => {
  const reviewDt = sheet.locator("dt", { hasText: /^Expand variable references$/ });
  for (let i = 0; i < 8 && !(await reviewDt.isVisible().catch(() => false)); i++) {
    const nameInput = sheet.getByRole("textbox", { name: /^Name/ });
    if (await nameInput.isVisible().catch(() => false)) await nameInput.fill(CREATE_NAME);
    await sheet.getByRole("button", { name: /^(Continue|Next|Review)$/ }).click();
    await page.waitForTimeout(1000);
  }
  await screenshot(page, "v4-create-review");
  return expectEqual(await reviewDt.locator("xpath=following-sibling::dd[1]").innerText(), "No", "review value");
});

await check("V4-C3", "Creating the sync saves false and GitLab gets raw=true", async () => {
  await sheet.getByRole("button", { name: /^Create sync$/i }).click();
  const confirm = page.getByRole("button", { name: /I understand/i });
  if (await confirm.isVisible({ timeout: 3000 }).catch(() => false)) await confirm.click();
  let created;
  for (let i = 0; i < 30 && !created; i++) {
    created = await findSyncByName(state.projectId, CREATE_NAME);
    if (!created) await page.waitForTimeout(1000);
  }
  if (!created) throw new Error(`Sync ${CREATE_NAME} was not created`);
  state.syncs[CREATE_SCOPE] = created.id;
  writeState(state);
  expectEqual(created.destinationConfig.shouldExpandVariableReferences, false, "stored value");
  await waitForRaw(CREATE_SCOPE, allRaw(true));
});

await browser.close();
finish();
