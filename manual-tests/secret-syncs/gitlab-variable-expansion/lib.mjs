import fs from "node:fs";
import path from "node:path";

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

export const config = {
  infisicalUrl: (process.env.INFISICAL_URL ?? "http://localhost:8080").replace(/\/$/, ""),
  infisicalToken: process.env.INFISICAL_TOKEN,
  email: process.env.INFISICAL_EMAIL ?? "admin@infisical.local",
  password: process.env.INFISICAL_PASSWORD,
  gitlabUrl: (process.env.GITLAB_URL ?? "https://gitlab.com").replace(/\/$/, ""),
  gitlabToken: process.env.GITLAB_TOKEN,
  gitlabProjectId: process.env.GITLAB_PROJECT_ID
};

export const requireConfig = (...keys) => {
  const missing = keys.filter((k) => !config[k]);
  if (missing.length) {
    const names = { infisicalToken: "INFISICAL_TOKEN", password: "INFISICAL_PASSWORD", gitlabToken: "GITLAB_TOKEN", gitlabProjectId: "GITLAB_PROJECT_ID" };
    console.error(`Missing environment variables: ${missing.map((k) => names[k] ?? k).join(", ")}. See README.md.`);
    process.exit(2);
  }
};

export const statePath = path.join(here, ".state.json");
export const shotsDir = path.join(here, "screenshots");

export const readState = () => {
  if (!fs.existsSync(statePath)) {
    console.error("No .state.json found. Run `npm run setup` first.");
    process.exit(2);
  }
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
};

export const writeState = (state) => fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);

const request = async (base, pathname, headers, { method = "GET", body } = {}) => {
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers: { ...headers, ...(body !== undefined && { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new Error(`${method} ${pathname} -> ${res.status}: ${text}`);
  return data;
};

export const infisical = (pathname, opts) =>
  request(config.infisicalUrl, pathname, { Authorization: `Bearer ${config.infisicalToken}` }, opts);

export const gitlab = (pathname, opts) =>
  request(`${config.gitlabUrl}/api/v4`, pathname, { "PRIVATE-TOKEN": config.gitlabToken }, opts);

export const gitlabText = async (pathname) => {
  const res = await fetch(`${config.gitlabUrl}/api/v4${pathname}`, { headers: { "PRIVATE-TOKEN": config.gitlabToken } });
  if (!res.ok) throw new Error(`GET ${pathname} -> ${res.status}`);
  return res.text();
};

export const gitlabVariables = async (scope) => {
  const all = await gitlab(`/projects/${config.gitlabProjectId}/variables?per_page=100`);
  return Object.fromEntries(all.filter((v) => v.environment_scope === scope).map((v) => [v.key, v]));
};

export const getSync = async (id) => (await infisical(`/api/v1/secret-syncs/gitlab/${id}`)).secretSync;

export const storedExpand = async (id) => (await getSync(id)).destinationConfig.shouldExpandVariableReferences;

export const setExpand = async (id, value) => {
  const { destinationConfig } = await getSync(id);
  const next = { ...destinationConfig };
  if (value === undefined) delete next.shouldExpandVariableReferences;
  else next.shouldExpandVariableReferences = value;
  return infisical(`/api/v1/secret-syncs/gitlab/${id}`, { method: "PATCH", body: { destinationConfig: next } });
};

export const findSyncByName = async (projectId, name) =>
  (await infisical(`/api/v1/secret-syncs?projectId=${projectId}`)).secretSyncs.find((s) => s.name === name);

export const deleteSync = (id) => infisical(`/api/v1/secret-syncs/gitlab/${id}?removeSecrets=true`, { method: "DELETE" });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const pollUntil = async (fn, { timeoutMs = 90_000, intervalMs = 2_000, label = "condition" } = {}) => {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await sleep(intervalMs);
  }
  throw new Error(`Timed out waiting for ${label}`);
};

export const waitForRaw = (scope, expected, keys = ["API_URL", "DB_PASSWORD", "HOST"]) =>
  pollUntil(
    async () => {
      const vars = await gitlabVariables(scope);
      return Object.entries(expected).every(([k, raw]) => vars[k]?.raw === raw) && keys.every((k) => vars[k]) ? vars : false;
    },
    { label: `GitLab variables in scope "${scope}" to have raw ${JSON.stringify(expected)}` }
  );

export const allRaw = (raw) => ({ API_URL: raw, DB_PASSWORD: raw, HOST: raw });

const results = [];
let onFailure = async () => { };

export const setFailureHook = (fn) => {
  onFailure = fn;
};

export const check = async (id, description, fn) => {
  try {
    const detail = await fn();
    results.push({ id, ok: true });
    console.log(`PASS ${id}  ${description}${detail ? `  (${detail})` : ""}`);
  } catch (error) {
    results.push({ id, ok: false });
    console.log(`FAIL ${id}  ${description}\n     ${error.message.split("\n")[0]}`);
    await onFailure(id).catch(() => { });
  }
};

export const expectEqual = (actual, expected, what) => {
  if (actual !== expected) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  return `${what} = ${JSON.stringify(actual)}`;
};

export const finish = () => {
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `, failed: ${failed.map((r) => r.id).join(", ")}` : ""}`);
  process.exitCode = failed.length ? 1 : 0;
};
