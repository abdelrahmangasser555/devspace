import { createConnectionsClient } from "./connections.js";
import { createDevboxClient } from "./devbox.js";
import { createIdentityClient } from "./identity.js";
import { createServersClient } from "./servers.js";
import { createBrainClient } from "./brain.js";
import { createSkillsClient } from "./skills.js";
import { createStudioClient } from "./studio.js";
import { createLauncherClient } from "./launcher.js";
import { createReleaseClient } from "./release.js";
import { createWorkspaceClient } from "./workspace.js";
import { createMarketplaceClient } from "./marketplace.js";
import type { ApiTransport } from "./http.js";

export type { ApiTransport } from "./http.js";
export { ApiError, cookieTransport } from "./http.js";
export { createIdentityClient } from "./identity.js";
export { createDevboxClient } from "./devbox.js";
export { createServersClient } from "./servers.js";
export { createConnectionsClient } from "./connections.js";
export { createSkillsClient } from "./skills.js";
export { createBrainClient } from "./brain.js";
export { createStudioClient } from "./studio.js";
export { createLauncherClient } from "./launcher.js";
export { createReleaseClient } from "./release.js";
export { createWorkspaceClient } from "./workspace.js";
export { createMarketplaceClient } from "./marketplace.js";

export function createApiClient(transport: ApiTransport) {
  return {
    ...createIdentityClient(transport),
    ...createDevboxClient(transport),
    ...createServersClient(transport),
    ...createConnectionsClient(transport),
    ...createSkillsClient(transport),
    ...createBrainClient(transport),
    ...createStudioClient(transport),
    ...createLauncherClient(transport),
    ...createReleaseClient(transport),
    ...createWorkspaceClient(transport),
    ...createMarketplaceClient(transport),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
