// Creates the Infisical project, secrets, GitLab connection and the three API-made syncs the tests use.
// Safe to rerun: anything recorded in .state.json is reused.
import fs from "node:fs";

import { config, findSyncByName, infisical, requireConfig, statePath, writeState } from "./lib.mjs";

requireConfig("infisicalToken", "gitlabToken", "gitlabProjectId");

const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : { syncs: {} };

const gitlabProject = await fetch(`${config.gitlabUrl}/api/v4/projects/${config.gitlabProjectId}`, {
  headers: { "PRIVATE-TOKEN": config.gitlabToken }
}).then((r) => r.json());
state.gitlabProjectName = gitlabProject.name;

if (!state.projectId) {
  const { project } = await infisical("/api/v1/projects", {
    method: "POST",
    body: { projectName: "GitLab Sync Test", slug: `gitlab-sync-test-${Date.now().toString(36)}`, type: "secret-manager" }
  });
  state.projectId = project.id;
  await infisical(`/api/v1/projects/${project.id}/memberships`, {
    method: "POST",
    body: { emails: [config.email], roleSlugs: ["admin"] }
  });
  await infisical("/api/v4/secrets/batch", {
    method: "POST",
    body: {
      projectId: project.id,
      environment: "dev",
      secretPath: "/",
      secrets: [
        { secretKey: "HOST", secretValue: "example.com" },
        { secretKey: "API_URL", secretValue: "https://$HOST/api" },
        { secretKey: "DB_PASSWORD", secretValue: "p@ss$word$123" }
      ]
    }
  });
  console.log(`Created Infisical project ${project.id} with secrets HOST, API_URL, DB_PASSWORD`);
}

if (!state.connectionId) {
  const { appConnection } = await infisical("/api/v1/app-connections/gitlab", {
    method: "POST",
    body: {
      name: `gitlab-test-${Date.now().toString(36)}`,
      method: "access-token",
      credentials: { accessToken: config.gitlabToken, accessTokenType: "project", instanceUrl: config.gitlabUrl }
    }
  });
  state.connectionId = appConnection.id;
  state.connectionName = appConnection.name;
  console.log(`Created GitLab connection ${appConnection.id}`);
}

const cases = [
  { scope: "expand-off", value: false },
  { scope: "expand-on", value: true },
  { scope: "legacy-unset", value: undefined }
];

for (const { scope, value } of cases) {
  const name = `gitlab-${scope}`;
  const existing = state.syncs[scope] ? null : await findSyncByName(state.projectId, name);
  if (state.syncs[scope]) continue;
  if (existing) {
    state.syncs[scope] = existing.id;
    continue;
  }
  const destinationConfig = {
    scope: "project",
    projectId: String(config.gitlabProjectId),
    projectName: state.gitlabProjectName,
    targetEnvironment: scope,
    shouldProtectSecrets: false,
    shouldMaskSecrets: false,
    shouldHideSecrets: false,
    ...(value !== undefined && { shouldExpandVariableReferences: value })
  };
  const { secretSync } = await infisical("/api/v1/secret-syncs/gitlab", {
    method: "POST",
    body: {
      name,
      projectId: state.projectId,
      connectionId: state.connectionId,
      environment: "dev",
      secretPath: "/",
      isAutoSyncEnabled: true,
      syncOptions: { initialSyncBehavior: "overwrite-destination" },
      destinationConfig
    }
  });
  state.syncs[scope] = secretSync.id;
  console.log(`Created sync ${name} (${secretSync.id})`);
}

writeState(state);
console.log(`State written to ${statePath}`);
