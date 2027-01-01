/** Area (c) connections, gateway, and cloud app. Add request and response types here. */

export type ConnectionsArea = "connections";

export type ConnectionKind = "http-mcp" | "google-drive";
export type ConnectionAuthKind = "none" | "bearer";

export type McpConnection = {
  id: string;
  name: string;
  kind: ConnectionKind;
  url: string;
  authKind: ConnectionAuthKind;
  createdAt: string;
};

export type ListConnectionsResponse = {
  connections: McpConnection[];
};

export type CreateConnectionRequest = {
  name: string;
  kind: ConnectionKind;
  url: string;
  secret?: string;
};

export type CreateConnectionResponse = {
  connection: McpConnection;
};

export type HarnessTokenResponse = {
  userId: string;
  tokenId: string;
};

export type GatewayConnectionSecret = {
  id: string;
  name: string;
  kind: ConnectionKind;
  url: string;
  authorization: string | null;
  slug?: string;
  extraHeaders?: Record<string, string>;
  transport?: {
    kind: "remote" | "stdio";
    url?: string;
    command?: string;
    args?: string[];
    packageKind?: "npm" | "pypi" | "docker";
    package?: string;
  };
  extraEnv?: Record<string, string>;
  workspaceRoot?: string | null;
};

export type GatewayBridge = {
  id: "g3-code" | "openbot";
  url: string;
  authorization: string | null;
};

export type GatewaySessionResponse = {
  userId: string;
  tokenId: string;
  connections: GatewayConnectionSecret[];
  appId?: "g3-code" | "openbot" | null;
  bridges?: GatewayBridge[];
};
