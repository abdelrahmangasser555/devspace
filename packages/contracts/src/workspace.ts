export type UsageDetailResponse = {
  provider: string | null;
  units: number;
  inputTokens: number;
  outputTokens: number;
  requests: number;
  byClient: Array<{ client: string; units: number; requests: number }>;
};

export type WorkspaceDoctorResponse = {
  ok: boolean;
  repaired: string[];
  issues: string[];
  projects?: string[];
};

export type WorkspaceStatusResponse = {
  sleepState: "awake" | "sleeping";
  lastWakeMs: number | null;
  quotaBytes: number | null;
  layout: {
    ok: boolean;
    repaired: string[];
    projects: string[];
  };
};
