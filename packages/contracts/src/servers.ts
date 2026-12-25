/** Area (b) servers and observability. Add request and response types here. */

export type ServersArea = "servers";

export type ServerRecord = {
  id: string;
  regionId: string;
  hostname: string;
  address: string;
  sshPort: number;
  status: string;
  nodeTokenPrefix: string;
  lastHeartbeatAt: string | null;
  lastHeartbeatOk: boolean | null;
  lastHeartbeatMessage: string | null;
  createdAt: string;
};

export type ServerListResponse = { servers: ServerRecord[] };

export type ServerCreateRequest = {
  hostname: string;
  address: string;
  regionId: string;
  sshPort?: number;
};

export type ServerCreateResponse = {
  server: ServerRecord;
  nodeToken: string;
};

export type ServerHealth = {
  online: boolean;
  ok: boolean;
  lastHeartbeatAt: string | null;
  message: string;
};

export type DeviceMetricsSnapshot = {
  collectedAt: string;
  cpuPercent: number;
  cpuCores: number;
  memoryTotalBytes: number;
  memoryUsedBytes: number;
  memoryAvailableBytes: number;
  disks: unknown;
  gpus: unknown;
  network: unknown;
};

export type ServerLogLine = {
  id: string;
  seq: number;
  source: string;
  level: string;
  message: string;
  loggedAt: string;
};

export type ServerPin = {
  userId: string;
  serverId: string;
  regionId: string;
  pinnedAt?: string;
};

export type AnalyticsTotals = {
  units: number;
  costUnits: number;
  inputTokens: number;
  outputTokens: number;
  records: number;
  users?: number;
  averageUnitsPerUser?: number;
  averageUnitsPerRecord?: number;
  averageUnits?: number;
};

export type AnalyticsUsageResponse = {
  totals: AnalyticsTotals;
  groupBy: string;
  groups: Array<AnalyticsTotals & { key: string }>;
  users: Array<{
    userId: string;
    email: string;
    regionId: string | null;
    units: number;
    costUnits: number;
    inputTokens: number;
    outputTokens: number;
    records: number;
    averageUnits: number;
  }>;
};
