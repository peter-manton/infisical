// A1–A6: the sync writes GitLab's raw flag according to shouldExpandVariableReferences.
import {
  allRaw,
  check,
  expectEqual,
  finish,
  gitlab,
  infisical,
  readState,
  requireConfig,
  setExpand,
  config,
  storedExpand,
  waitForRaw,
  pollUntil,
  gitlabVariables
} from "./lib.mjs";

requireConfig("infisicalToken", "gitlabToken", "gitlabProjectId");
const state = readState();
const { syncs } = state;

// Earlier runs may have left expand-off switched, so put the starting state back first.
await setExpand(syncs["expand-off"], false);
await setExpand(syncs["expand-on"], true);

await check("A1", "Sync with shouldExpandVariableReferences=false writes raw=true", async () => {
  expectEqual(await storedExpand(syncs["expand-off"]), false, "stored value");
  await waitForRaw("expand-off", allRaw(true));
  return "expand-off vars raw=true";
});

await check("A2", "Sync with shouldExpandVariableReferences=true writes raw=false", async () => {
  expectEqual(await storedExpand(syncs["expand-on"]), true, "stored value");
  await waitForRaw("expand-on", allRaw(false));
  return "expand-on vars raw=false";
});

await check("A3", "Sync without the field leaves it unset and uses GitLab's default", async () => {
  expectEqual(await storedExpand(syncs["legacy-unset"]), undefined, "stored value");
  const vars = await gitlabVariables("legacy-unset");
  expectEqual(vars.HOST?.raw, false, "HOST raw");
  return "field unset, HOST raw=false";
});

await check("A4", "Changing false -> true updates existing variables to raw=false", async () => {
  await setExpand(syncs["expand-off"], true);
  await waitForRaw("expand-off", allRaw(false));
});

await check("A5", "Changing true -> false updates existing variables to raw=true", async () => {
  await setExpand(syncs["expand-off"], false);
  await waitForRaw("expand-off", allRaw(true));
});

await check("A6", "Sync without the field keeps a hand-set raw=true when the value changes", async () => {
  await gitlab(
    `/projects/${config.gitlabProjectId}/variables/API_URL?filter[environment_scope]=legacy-unset`,
    { method: "PUT", body: { raw: true } }
  );
  const value = `https://$HOST/run-${Date.now().toString(36)}`;
  await infisical("/api/v4/secrets/API_URL", {
    method: "PATCH",
    body: { projectId: state.projectId, environment: "dev", secretPath: "/", secretValue: value }
  });
  const vars = await pollUntil(
    async () => {
      const v = await gitlabVariables("legacy-unset");
      return v.API_URL?.value === value ? v : false;
    },
    { label: "the new API_URL value to reach GitLab" }
  );
  expectEqual(vars.API_URL.raw, true, "API_URL raw after value change");
  return `value ${value} synced, raw kept true`;
});

finish();
