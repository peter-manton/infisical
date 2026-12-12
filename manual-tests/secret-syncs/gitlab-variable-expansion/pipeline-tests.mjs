// G1–G3: run a real GitLab CI pipeline and check whether each environment scope's values were expanded.
import { Buffer } from "node:buffer";

import { check, config, expectEqual, finish, gitlab, gitlabText, gitlabVariables, pollUntil, readState, requireConfig } from "./lib.mjs";

requireConfig("gitlabToken", "gitlabProjectId");
const state = readState();
const scopes = Object.keys(state.syncs);
const project = `/projects/${config.gitlabProjectId}`;

const ciFile = [
  ".print: &print",
  "  image: alpine:latest",
  "  script:",
  '    - echo "API_URL=$API_URL"',
  '    - echo "DB_PASSWORD=$DB_PASSWORD"',
  ...scopes.flatMap((s) => ["", `${s}:`, "  <<: *print", `  environment: { name: ${s} }`]),
  ""
].join("\n");

const existing = await gitlab(`${project}/repository/files/.gitlab-ci.yml?ref=main`).catch(() => null);
const existingContent = existing ? Buffer.from(existing.content, "base64").toString("utf8") : null;
if (existingContent !== ciFile) {
  await gitlab(`${project}/repository/files/.gitlab-ci.yml`, {
    method: existing ? "PUT" : "POST",
    body: { branch: "main", commit_message: "Print synced variables for each environment scope", content: ciFile }
  });
  console.log("Committed .gitlab-ci.yml");
}

const pipeline = await gitlab(`${project}/pipeline`, { method: "POST", body: { ref: "main" } });
console.log(`Pipeline ${pipeline.web_url}`);

const jobs = await pollUntil(
  async () => {
    const list = await gitlab(`${project}/pipelines/${pipeline.id}/jobs`);
    return list.length && list.every((j) => ["success", "failed", "canceled"].includes(j.status)) ? list : false;
  },
  { timeoutMs: 600_000, intervalMs: 5_000, label: "the pipeline jobs to finish" }
);

const printed = {};
for (const job of jobs) {
  const trace = (await gitlabText(`${project}/jobs/${job.id}/trace`)).replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
  const read = (key) => trace.split("\n").map((l) => l.replace(/^.*? 01O /, "").trim()).find((l) => l.startsWith(`${key}=`))?.slice(key.length + 1);
  printed[job.name] = { status: job.status, API_URL: read("API_URL"), DB_PASSWORD: read("DB_PASSWORD") };
}

const literal = async (scope) => {
  const vars = await gitlabVariables(scope);
  const out = printed[scope];
  expectEqual(out?.status, "success", `${scope} job status`);
  expectEqual(out.API_URL, vars.API_URL.value, `${scope} API_URL`);
  expectEqual(out.DB_PASSWORD, vars.DB_PASSWORD.value, `${scope} DB_PASSWORD`);
  return `API_URL=${out.API_URL} DB_PASSWORD=${out.DB_PASSWORD}`;
};

await check("G1", "Expansion on: GitLab expands $ references", async () => {
  const vars = await gitlabVariables("expand-on");
  const out = printed["expand-on"];
  expectEqual(out?.status, "success", "job status");
  expectEqual(out.API_URL, vars.API_URL.value.replace("$HOST", vars.HOST.value), "API_URL");
  if (out.DB_PASSWORD === vars.DB_PASSWORD.value) throw new Error("DB_PASSWORD was printed unexpanded");
  return `API_URL=${out.API_URL} DB_PASSWORD=${out.DB_PASSWORD}`;
});

for (const scope of scopes.filter((s) => !["expand-on", "legacy-unset"].includes(s))) {
  await check(`G2:${scope}`, `Expansion off (${scope}): values print exactly as stored`, () => literal(scope));
}

await check("G3", "Sync without the field: hand-set raw API_URL is literal, DB_PASSWORD still expands", async () => {
  const vars = await gitlabVariables("legacy-unset");
  const out = printed["legacy-unset"];
  expectEqual(out?.status, "success", "job status");
  expectEqual(out.API_URL, vars.API_URL.value, "API_URL");
  if (out.DB_PASSWORD === vars.DB_PASSWORD.value) throw new Error("DB_PASSWORD was printed unexpanded");
  return `API_URL=${out.API_URL} DB_PASSWORD=${out.DB_PASSWORD}`;
});

finish();
