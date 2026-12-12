// V3-*: the classic UI shows, edits and creates the "Expand variable references" toggle.
import {
  allRaw,
  check,
  expectEqual,
  finish,
  findSyncByName,
  readState,
  requireConfig,
  storedExpand,
  waitForRaw,
  writeState
} from "./lib.mjs";
import { integrationsUrl, openBrowser, removeSyncIfPresent, screenshot, syncUrl } from "./ui-lib.mjs";

requireConfig("infisicalToken", "password", "gitlabToken", "gitlabProjectId");
const state = readState();
const CREATE_NAME = "gitlab-ui-created";
const CREATE_SCOPE = "ui-created";

const { browser, page, orgId } = await openBrowser();
const dialog = page.getByRole("dialog");

const detailsValue = async (scope) => {
  await page.goto(syncUrl(orgId, state, state.syncs[scope]));
  const label = page.getByText("Expand Variable References", { exact: true });
  await label.waitFor({ timeout: 90_000 });
  await screenshot(page, `v3-details-${scope}`);
  return label.locator("xpath=following-sibling::*[1]").innerText();
};

const openEditDestination = async (scope) => {
  await page.goto(syncUrl(orgId, state, state.syncs[scope]));
  await page.getByRole("button", { name: "Sync options", exact: true }).click();
  await page.getByRole("menuitem", { name: /Edit Sync/ }).click();
  await page.getByRole("button", { name: "Go to step: Destination" }).click();
  const toggle = page.locator("#should-expand-variable-references");
  await toggle.waitFor();
  return toggle;
};

const save = async () => {
  const btn = page.getByRole("button", { name: "Save", exact: true });
  if (await btn.isDisabled()) return false;
  await btn.click();
  await dialog.waitFor({ state: "hidden", timeout: 30_000 }).catch(() => {});
  return true;
};

for (const [id, scope, expected] of [
  ["V3-D1", "expand-on", "Yes"],
  ["V3-D2", "expand-off", "No"],
  ["V3-D3", "legacy-unset", "Yes"]
]) {
  await check(id, `Details page shows "${expected}" for ${scope}`, async () =>
    expectEqual(await detailsValue(scope), expected, "Expand Variable References")
  );
}

await check("V3-E1", "Edit form for the sync without the field shows on and keeps the field unset", async () => {
  const toggle = await openEditDestination("legacy-unset");
  expectEqual(await toggle.getAttribute("aria-checked"), "true", "toggle");
  const saved = await save();
  expectEqual(await storedExpand(state.syncs["legacy-unset"]), undefined, "stored value");
  return saved ? "saved, still unset" : "Save disabled with no changes, still unset";
});

await check("V3-E2", "Turning the toggle off saves false and GitLab switches to raw=true", async () => {
  const toggle = await openEditDestination("expand-on");
  await toggle.click();
  await screenshot(page, "v3-edit-expand-on-turned-off");
  if (!(await save())) throw new Error("Save stayed disabled after changing the toggle");
  expectEqual(await storedExpand(state.syncs["expand-on"]), false, "stored value");
  await waitForRaw("expand-on", allRaw(true));
});

await check("V3-E3", "Reopening shows off, turning it back on saves true and GitLab switches to raw=false", async () => {
  const toggle = await openEditDestination("expand-on");
  expectEqual(await toggle.getAttribute("aria-checked"), "false", "toggle on reopen");
  await toggle.click();
  await save();
  expectEqual(await storedExpand(state.syncs["expand-on"]), true, "stored value");
  await waitForRaw("expand-on", allRaw(false));
});

await check("V3-E4", "Edit form for the expansion-off sync shows off", async () => {
  const toggle = await openEditDestination("expand-off");
  await screenshot(page, "v3-edit-expand-off");
  return expectEqual(await toggle.getAttribute("aria-checked"), "false", "toggle");
});

await removeSyncIfPresent(state, CREATE_NAME);
await page.goto(integrationsUrl(orgId, state));
await page.getByRole("button", { name: "Add Sync" }).click();
await dialog.getByRole("button", { name: /GitLab/ }).first().click();

const env = dialog.getByPlaceholder("Select environment...");
await env.waitFor();
if (!(await env.inputValue())) {
  await env.click();
  await page.getByRole("option", { name: /Development/ }).click();
}
await dialog.getByRole("button", { name: "Continue" }).click();

await check("V3-C1", "Create wizard defaults the toggle to on", async () => {
  await dialog.getByPlaceholder("Select connection...").click();
  await page.getByRole("option", { name: state.connectionName }).click();
  await dialog.getByPlaceholder("Search for a project...").click();
  await page.getByRole("option", { name: new RegExp(state.gitlabProjectName) }).click({ timeout: 60_000 });
  await dialog.locator('input[name="destinationConfig.targetEnvironment"]').fill(CREATE_SCOPE);
  const toggle = page.locator("#should-expand-variable-references");
  expectEqual(await toggle.getAttribute("aria-checked"), "true", "default");
  await toggle.click();
  await screenshot(page, "v3-create-destination");
  return expectEqual(await toggle.getAttribute("aria-checked"), "false", "after turning off");
});

await check("V3-C2", 'Review step shows "No" after turning the toggle off', async () => {
  await dialog.getByRole("button", { name: "Continue" }).click();
  // The destination toggle has the same title as the review label, so wait for it to unmount first.
  await page.locator("#should-expand-variable-references").waitFor({ state: "detached" });
  const reviewLabel = dialog.getByText("Expand Variable References", { exact: true });
  for (let i = 0; i < 6 && !(await reviewLabel.isVisible().catch(() => false)); i++) {
    if (await dialog.getByText("Give this sync a name").isVisible().catch(() => false)) {
      await dialog.getByRole("textbox").first().fill(CREATE_NAME);
    }
    await dialog.getByRole("button", { name: /^(Continue|Next)$/ }).click();
    await page.waitForTimeout(1000);
  }
  await screenshot(page, "v3-create-review");
  return expectEqual(await reviewLabel.locator("xpath=following-sibling::*[1]").innerText(), "No", "review value");
});

await check("V3-C3", "Creating the sync saves false and GitLab gets raw=true", async () => {
  await dialog.getByRole("button", { name: "Create Sync" }).click();
  await page.getByRole("button", { name: "I Understand" }).click();
  const created = await waitForCreated();
  state.syncs[CREATE_SCOPE] = created.id;
  writeState(state);
  expectEqual(created.destinationConfig.shouldExpandVariableReferences, false, "stored value");
  await waitForRaw(CREATE_SCOPE, allRaw(true));
});

async function waitForCreated() {
  for (let i = 0; i < 30; i++) {
    const s = await findSyncByName(state.projectId, CREATE_NAME);
    if (s) return s;
    await page.waitForTimeout(1000);
  }
  throw new Error(`Sync ${CREATE_NAME} was not created`);
}

await browser.close();
finish();
