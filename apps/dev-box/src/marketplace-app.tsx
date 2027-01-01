import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type {
  CreateMarketplaceConnectionRequest,
  ListMarketplaceConnectionsResponse,
  MarketplaceAuthType,
  MarketplaceConnection,
  MarketplaceEnabledApps,
  MarketplaceOAuthStartResponse,
  McpCatalogueEntry,
  McpCatalogueListResponse,
  TestMarketplaceConnectionResponse,
} from "@devspace/contracts";
import { RefreshIcon, Toggle, useToast } from "@devspace/ui";
import type { DevBoxData } from "./desktop-apps.js";
import { SkillsApp } from "./skills-app.js";
import { VendorIcon } from "./vendor-icons.js";
import "./marketplace-app.css";

type MainTab = "connectors" | "connections" | "skills";
type StatusFilter = "all" | "verified" | "unverified";

const STDIO_COMMANDS = ["npx", "uvx", "node", "python", "python3", "docker"] as const;

function authLabel(type: MarketplaceAuthType): string {
  switch (type) {
    case "oauth2":
      return "OAuth 2.0";
    case "api_key":
      return "API key";
    case "bearer":
      return "Bearer token";
    case "aws":
      return "AWS credentials";
    case "none":
      return "No auth";
  }
}

function healthLabel(conn: MarketplaceConnection): { text: string; tone: "ok" | "error" | "warn" | "neutral" } {
  if (conn.health) {
    if (conn.health.ok) {
      const count = typeof conn.health.toolCount === "number" ? ` · ${conn.health.toolCount} tools` : "";
      const ms = typeof conn.health.latencyMs === "number" ? ` (${conn.health.latencyMs}ms)` : "";
      return { text: `Healthy${count}${ms}`, tone: "ok" };
    }
    return { text: conn.health.error ? `Error: ${conn.health.error}` : "Unhealthy", tone: "error" };
  }
  if (conn.authKind === "oauth2") {
    return conn.oauthConnected
      ? { text: "OAuth connected", tone: "ok" }
      : { text: "Awaiting OAuth", tone: "warn" };
  }
  return { text: "Untested", tone: "neutral" };
}

export function MarketplaceApp({ data }: { data: DevBoxData }) {
  const toast = useToast();
  const [tab, setTab] = useState<MainTab>("connectors");
  const [catalogue, setCatalogue] = useState<McpCatalogueEntry[]>([]);
  const [connections, setConnections] = useState<MarketplaceConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Browse filters
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [connQuery, setConnQuery] = useState("");

  // Active drawer / modal
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [showCustomModal, setShowCustomModal] = useState(false);

  // Per-connection busy & inline rename state
  const [busyConnId, setBusyConnId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [discoveredTools, setDiscoveredTools] = useState<Record<string, string[]>>({});

  // Connect form inside detail drawer
  const [showConnectForm, setShowConnectForm] = useState(false);
  const [connectLabel, setConnectLabel] = useState("");
  const [connectSecret, setConnectSecret] = useState("");
  const [connectExtra, setConnectExtra] = useState<Record<string, string>>({});
  const [awsAccessKey, setAwsAccessKey] = useState("");
  const [awsSecretKey, setAwsSecretKey] = useState("");
  const [awsRegion, setAwsRegion] = useState("us-east-1");
  const [awsSessionToken, setAwsSessionToken] = useState("");
  const [awsRoleArn, setAwsRoleArn] = useState("");
  const [connectApps, setConnectApps] = useState<MarketplaceEnabledApps>({ "g3-code": true, openbot: true });
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectNotice, setConnectNotice] = useState<string | null>(null);
  const [connectBusy, setConnectBusy] = useState(false);

  // Custom MCP modal state
  const [customKind, setCustomKind] = useState<"remote" | "stdio">("remote");
  const [customLabel, setCustomLabel] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [customCommand, setCustomCommand] = useState<string>("npx");
  const [customArgs, setCustomArgs] = useState("");
  const [customAuth, setCustomAuth] = useState<"none" | "api_key">("none");
  const [customSecret, setCustomSecret] = useState("");
  const [customApps, setCustomApps] = useState<MarketplaceEnabledApps>({ "g3-code": true, openbot: true });
  const [customError, setCustomError] = useState<string | null>(null);
  const [customBusy, setCustomBusy] = useState(false);

  const oauthPopupRef = useRef<Window | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [catRes, connRes] = await Promise.all([
        data.api<McpCatalogueListResponse>("/v1/marketplace/catalogue?limit=100"),
        data.api<ListMarketplaceConnectionsResponse>("/v1/marketplace/connections"),
      ]);
      setCatalogue(catRes.entries ?? []);
      setConnections(connRes.connections ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load Marketplace.");
    } finally {
      setLoading(false);
    }
  }, [data]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Listen for OAuth popup callback messages
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const msg = event.data as { type?: string; ok?: boolean; connectionId?: string; error?: string } | null;
      if (!msg || msg.type !== "devspace:oauth-callback") return;
      if (msg.ok) {
        setConnectNotice("OAuth authorisation complete. Account connected.");
        setConnectError(null);
        toast.success("OAuth account connected");
      } else {
        const errText = msg.error ?? "OAuth authorisation failed.";
        setConnectError(errText);
        toast.warn(errText);
      }
      void loadAll();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [loadAll, toast]);

  // Escape closes open drawer / modal
  useEffect(() => {
    if (!selectedEntryId && !showCustomModal) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        if (showCustomModal) setShowCustomModal(false);
        else setSelectedEntryId(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [selectedEntryId, showCustomModal]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of catalogue) {
      for (const c of entry.categories) {
        counts.set(c, (counts.get(c) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 14)
      .map(([name]) => name);
  }, [catalogue]);

  const connectionsByCatalogue = useMemo(() => {
    const map = new Map<string, MarketplaceConnection[]>();
    for (const conn of connections) {
      if (!conn.catalogueId) continue;
      const list = map.get(conn.catalogueId) ?? [];
      list.push(conn);
      map.set(conn.catalogueId, list);
    }
    return map;
  }, [connections]);

  const catalogueById = useMemo(() => {
    const map = new Map<string, McpCatalogueEntry>();
    for (const entry of catalogue) map.set(entry.id, entry);
    return map;
  }, [catalogue]);

  const filteredCatalogue = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalogue.filter((entry) => {
      if (statusFilter !== "all" && entry.status !== statusFilter) return false;
      if (category !== "all" && !entry.categories.includes(category)) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.slug.toLowerCase().includes(q) ||
        entry.publisher.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q) ||
        entry.categories.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [catalogue, query, category, statusFilter]);

  const filteredConnections = useMemo(() => {
    const q = connQuery.trim().toLowerCase();
    if (!q) return connections;
    return connections.filter((c) => {
      const cat = c.catalogueId ? catalogueById.get(c.catalogueId) : null;
      return (
        c.label.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        (cat?.name.toLowerCase().includes(q) ?? false) ||
        (c.transport.url?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [connections, connQuery, catalogueById]);

  const selectedEntry = useMemo(
    () => (selectedEntryId ? catalogue.find((e) => e.id === selectedEntryId) ?? null : null),
    [catalogue, selectedEntryId],
  );

  const selectedAccounts = useMemo(
    () => (selectedEntry ? connectionsByCatalogue.get(selectedEntry.id) ?? [] : []),
    [selectedEntry, connectionsByCatalogue],
  );

  const openDetail = (entry: McpCatalogueEntry) => {
    setSelectedEntryId(entry.id);
    const existing = connectionsByCatalogue.get(entry.id) ?? [];
    setShowConnectForm(existing.length === 0);
    setConnectLabel(existing.length === 0 ? entry.name : `${entry.name} ${existing.length + 1}`);
    setConnectSecret("");
    setConnectExtra({});
    setAwsAccessKey("");
    setAwsSecretKey("");
    setAwsRegion("us-east-1");
    setAwsSessionToken("");
    setAwsRoleArn("");
    setConnectApps({ "g3-code": true, openbot: true });
    setConnectError(null);
    setConnectNotice(null);
  };

  const launchOAuthPopup = async (connectionId: string) => {
    const started = await data.api<MarketplaceOAuthStartResponse>(
      `/v1/marketplace/connections/${encodeURIComponent(connectionId)}/oauth/start`,
      "POST",
      {},
    );
    const popup = window.open(
      started.authorizeUrl,
      "devspace-mcp-oauth",
      "popup=yes,width=540,height=680,noopener=no",
    );
    oauthPopupRef.current = popup;
    if (!popup) {
      setConnectNotice("Popup blocked — allow popups or open the OAuth link directly.");
      return;
    }
    // Fallback poll in case the popup closes without postMessage
    const timer = window.setInterval(() => {
      if (popup.closed) {
        window.clearInterval(timer);
        void loadAll();
      }
    }, 500);
  };

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    const label = connectLabel.trim();
    if (!label) {
      setConnectError("Please enter an account label (for example: AWS prod).");
      return;
    }
    setConnectBusy(true);
    setConnectError(null);
    setConnectNotice(null);
    try {
      const body: CreateMarketplaceConnectionRequest = {
        catalogueId: selectedEntry.id,
        label,
        enabledApps: connectApps,
      };
      if (selectedEntry.auth.type === "api_key" || selectedEntry.auth.type === "bearer") {
        if (connectSecret.trim()) body.apiKey = connectSecret.trim();
        const extraClean = Object.fromEntries(
          Object.entries(connectExtra).filter(([, v]) => v.trim().length > 0),
        );
        if (Object.keys(extraClean).length > 0) body.extra = extraClean;
      } else if (selectedEntry.auth.type === "aws") {
        body.aws = {
          ...(awsAccessKey.trim() ? { accessKeyId: awsAccessKey.trim() } : {}),
          ...(awsSecretKey.trim() ? { secretAccessKey: awsSecretKey.trim() } : {}),
          ...(awsRegion.trim() ? { region: awsRegion.trim() } : {}),
          ...(awsSessionToken.trim() ? { sessionToken: awsSessionToken.trim() } : {}),
        };
        if (awsRoleArn.trim()) body.extra = { roleArn: awsRoleArn.trim() };
      }

      const created = await data.api<{ connection: MarketplaceConnection }>(
        "/v1/marketplace/connections",
        "POST",
        body,
      );
      await loadAll();

      if (selectedEntry.auth.type === "oauth2") {
        setConnectNotice("Opening OAuth authorisation window…");
        await launchOAuthPopup(created.connection.id);
      } else {
        setConnectNotice(`Connected "${created.connection.label}" (${created.connection.slug}__*).`);
        toast.success(`Connected ${created.connection.label}`);
        setShowConnectForm(false);
        setConnectSecret("");
        setAwsAccessKey("");
        setAwsSecretKey("");
        setAwsSessionToken("");
      }
      data.onDataChanged?.();
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : "Could not connect account.");
    } finally {
      setConnectBusy(false);
    }
  };

  const handleTest = async (conn: MarketplaceConnection) => {
    setBusyConnId(conn.id);
    try {
      const res = await data.api<TestMarketplaceConnectionResponse & { tools?: Array<{ name: string }> }>(
        `/v1/marketplace/connections/${encodeURIComponent(conn.id)}/test`,
        "POST",
        {},
      );
      if (Array.isArray(res.tools)) {
        setDiscoveredTools((prev) => ({
          ...prev,
          [conn.id]: res.tools!.map((t) => `${conn.slug}__${t.name}`),
        }));
      }
      if (res.health.ok) {
        toast.success(`${conn.label} is healthy (${res.health.toolCount ?? 0} tools)`);
      } else {
        toast.warn(res.health.error ?? `${conn.label} health check failed`);
      }
      await loadAll();
    } catch (err) {
      toast.warn(err instanceof Error ? err.message : "Health test failed.");
    } finally {
      setBusyConnId(null);
    }
  };

  const handleToggleApp = async (conn: MarketplaceConnection, appId: "g3-code" | "openbot", next: boolean) => {
    setBusyConnId(conn.id);
    try {
      const nextApps: MarketplaceEnabledApps = { ...conn.enabledApps, [appId]: next };
      const res = await data.api<{ connection: MarketplaceConnection }>(
        `/v1/marketplace/connections/${encodeURIComponent(conn.id)}/enable`,
        "POST",
        { enabledApps: nextApps },
      );
      setConnections((prev) => prev.map((c) => (c.id === conn.id ? res.connection : c)));
      toast.success(`${conn.label}: ${appId === "g3-code" ? "G3 Code" : "Devsist"} ${next ? "enabled" : "disabled"}`);
      data.onDataChanged?.();
    } catch (err) {
      toast.warn(err instanceof Error ? err.message : "Could not update app toggle.");
    } finally {
      setBusyConnId(null);
    }
  };

  const handleRenameSubmit = async (conn: MarketplaceConnection) => {
    const label = renameDraft.trim();
    if (!label || label === conn.label) {
      setRenamingId(null);
      return;
    }
    setBusyConnId(conn.id);
    try {
      const res = await data.api<{ connection: MarketplaceConnection }>(
        `/v1/marketplace/connections/${encodeURIComponent(conn.id)}`,
        "PATCH",
        { label },
      );
      setConnections((prev) => prev.map((c) => (c.id === conn.id ? res.connection : c)));
      setRenamingId(null);
      toast.success(`Renamed to "${res.connection.label}"`);
    } catch (err) {
      toast.warn(err instanceof Error ? err.message : "Could not rename account.");
    } finally {
      setBusyConnId(null);
    }
  };

  const handleDisconnect = async (conn: MarketplaceConnection) => {
    setBusyConnId(conn.id);
    try {
      await data.api(`/v1/marketplace/connections/${encodeURIComponent(conn.id)}`, "DELETE");
      setConnections((prev) => prev.filter((c) => c.id !== conn.id));
      toast.success(`Disconnected "${conn.label}"`);
      data.onDataChanged?.();
    } catch (err) {
      toast.warn(err instanceof Error ? err.message : "Could not disconnect account.");
    } finally {
      setBusyConnId(null);
    }
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = customLabel.trim();
    if (!label) {
      setCustomError("Please enter a label for this custom MCP.");
      return;
    }
    setCustomBusy(true);
    setCustomError(null);
    try {
      const body: CreateMarketplaceConnectionRequest = {
        label,
        enabledApps: customApps,
      };
      if (customKind === "remote") {
        if (!customUrl.trim()) {
          setCustomError("Please enter an MCP URL (https://...).");
          setCustomBusy(false);
          return;
        }
        body.url = customUrl.trim();
      } else {
        body.command = customCommand;
        const parsedArgs = customArgs
          .trim()
          .split(/\s+/)
          .filter(Boolean);
        body.args = parsedArgs;
      }
      if (customAuth === "api_key" && customSecret.trim()) {
        body.apiKey = customSecret.trim();
      }
      const res = await data.api<{ connection: MarketplaceConnection }>(
        "/v1/marketplace/connections",
        "POST",
        body,
      );
      setConnections((prev) => [...prev, res.connection]);
      setShowCustomModal(false);
      setCustomLabel("");
      setCustomUrl("");
      setCustomArgs("");
      setCustomSecret("");
      setTab("connections");
      toast.success(`Added custom MCP "${res.connection.label}"`);
      data.onDataChanged?.();
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : "Could not add custom MCP.");
    } finally {
      setCustomBusy(false);
    }
  };

  const renderAccountRow = (conn: MarketplaceConnection, showVendor = false) => {
    const health = healthLabel(conn);
    const busy = busyConnId === conn.id;
    const cat = conn.catalogueId ? catalogueById.get(conn.catalogueId) : null;
    const tools = discoveredTools[conn.id] ?? [];

    return (
      <div key={conn.id} className="ds-mkt-account" data-connection-id={conn.id} data-connection-slug={conn.slug}>
        <div className="ds-mkt-account-top">
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {showVendor ? <VendorIcon icon={cat?.icon} name={cat?.name ?? conn.label} size={30} /> : null}
            <div style={{ minWidth: 0 }}>
              {renamingId === conn.id ? (
                <form
                  style={{ display: "flex", alignItems: "center", gap: 6 }}
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    void handleRenameSubmit(conn);
                  }}
                >
                  <input
                    className="ds-input"
                    value={renameDraft}
                    onChange={(ev) => setRenameDraft(ev.target.value)}
                    aria-label="New account label"
                    autoFocus
                    style={{ width: 170 }}
                  />
                  <button className="ds-btn" type="submit" disabled={busy}>Save</button>
                  <button className="ds-btn" type="button" onClick={() => setRenamingId(null)}>Cancel</button>
                </form>
              ) : (
                <div className="ds-mkt-account-name">{conn.label}</div>
              )}
              <div className="ds-mkt-account-slug">
                {conn.slug}__* · {authLabel(conn.authKind)}
                {conn.custom ? " · custom" : ""}
              </div>
            </div>
          </div>
          <span
            className={`ds-mkt-pill ${
              health.tone === "ok"
                ? "is-verified"
                : health.tone === "error"
                  ? "is-error"
                  : health.tone === "warn"
                    ? "is-unverified"
                    : ""
            }`}
          >
            {health.text}
          </span>
        </div>

        <div className="ds-mkt-account-controls">
          <div className="ds-mkt-app-toggles">
            <span className="ds-mkt-app-toggle">
              <Toggle
                label={`Enable ${conn.label} for G3 Code`}
                checked={conn.enabledApps["g3-code"]}
                onChange={(v) => void handleToggleApp(conn, "g3-code", v)}
              />
              <span>G3 Code</span>
            </span>
            <span className="ds-mkt-app-toggle">
              <Toggle
                label={`Enable ${conn.label} for Devsist`}
                checked={conn.enabledApps.openbot}
                onChange={(v) => void handleToggleApp(conn, "openbot", v)}
              />
              <span>Devsist</span>
            </span>
          </div>

          <div className="ds-mkt-btn-row">
            {conn.authKind === "oauth2" ? (
              <button
                className="ds-btn"
                type="button"
                disabled={busy}
                onClick={() => void launchOAuthPopup(conn.id)}
              >
                {conn.oauthConnected ? "Re-authorise" : "Authorise OAuth"}
              </button>
            ) : null}
            <button
              className="ds-btn"
              type="button"
              disabled={busy}
              onClick={() => void handleTest(conn)}
            >
              {busy ? "Testing…" : "Test"}
            </button>
            <button
              className="ds-btn"
              type="button"
              disabled={busy}
              onClick={() => {
                setRenamingId(conn.id);
                setRenameDraft(conn.label);
              }}
            >
              Rename
            </button>
            <button
              className="ds-btn"
              type="button"
              disabled={busy}
              onClick={() => void handleDisconnect(conn)}
            >
              Disconnect
            </button>
          </div>
        </div>

        {tools.length > 0 ? (
          <div className="ds-mkt-tools" aria-label="Discovered tools">
            {tools.slice(0, 12).map((t) => (
              <span key={t} className="ds-mkt-tool-chip">{t}</span>
            ))}
            {tools.length > 12 ? (
              <span className="ds-mkt-tool-chip">+{tools.length - 12} more</span>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  const healthyCount = connections.filter((c) => c.health?.ok || c.oauthConnected).length;
  const g3Count = connections.filter((c) => c.enabledApps["g3-code"]).length;
  const openbotCount = connections.filter((c) => c.enabledApps.openbot).length;

  return (
    <div className="ds-mkt" data-marketplace-app="true">
      <div className="ds-mkt-topbar">
        <div className="ds-mkt-tabs" role="tablist" aria-label="Marketplace sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "connectors"}
            className={`ds-mkt-tab ${tab === "connectors" ? "is-active" : ""}`}
            onClick={() => setTab("connectors")}
          >
            Connectors
            <span className="ds-mkt-tab-count">{catalogue.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "connections"}
            className={`ds-mkt-tab ${tab === "connections" ? "is-active" : ""}`}
            onClick={() => setTab("connections")}
          >
            My connections
            <span className="ds-mkt-tab-count">{connections.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "skills"}
            className={`ds-mkt-tab ${tab === "skills" ? "is-active" : ""}`}
            onClick={() => setTab("skills")}
          >
            Skills
          </button>
        </div>

        <div className="ds-mkt-actions">
          {tab !== "skills" ? (
            <>
              <button
                type="button"
                className="ds-btn"
                onClick={() => {
                  setCustomError(null);
                  setShowCustomModal(true);
                }}
              >
                + Add custom MCP
              </button>
              <button
                type="button"
                className="ds-btn"
                onClick={() => void loadAll()}
                aria-label="Refresh marketplace"
                disabled={loading}
              >
                <RefreshIcon size={14} active={loading} />
              </button>
            </>
          ) : null}
        </div>
      </div>

      {error && tab !== "skills" ? <div className="ds-mkt-error" role="alert">{error}</div> : null}

      {tab === "connectors" ? (
        <>
          <div className="ds-mkt-toolbar">
            <div className="ds-mkt-search-row">
              <div className="ds-mkt-search-wrap">
                <input
                  className="ds-input ds-mkt-search"
                  placeholder="Search connectors (Canva, AWS, GitHub, Slack…)"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search MCP connectors"
                />
                {query ? (
                  <button
                    type="button"
                    className="ds-mkt-clear"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                  >
                    ✕
                  </button>
                ) : null}
              </div>

              <div className="ds-mkt-btn-row" role="group" aria-label="Verification status filter">
                {(["all", "verified", "unverified"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`ds-mkt-cat ${statusFilter === st ? "is-active" : ""}`}
                    onClick={() => setStatusFilter(st)}
                  >
                    {st === "all" ? "All status" : st}
                  </button>
                ))}
              </div>
            </div>

            <div className="ds-mkt-cats" role="group" aria-label="Connector categories">
              <button
                type="button"
                className={`ds-mkt-cat ${category === "all" ? "is-active" : ""}`}
                onClick={() => setCategory("all")}
              >
                All ({catalogue.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`ds-mkt-cat ${category === cat ? "is-active" : ""}`}
                  onClick={() => setCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {loading && catalogue.length === 0 ? (
            <div className="ds-mkt-empty">Loading connectors…</div>
          ) : filteredCatalogue.length === 0 ? (
            <div className="ds-mkt-empty">No connectors match your search. Try adding a custom MCP.</div>
          ) : (
            <div className="ds-mkt-grid">
              {filteredCatalogue.map((entry) => {
                const accs = connectionsByCatalogue.get(entry.id) ?? [];
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={`ds-mkt-card ${accs.length > 0 ? "is-connected" : ""}`}
                    data-catalogue-slug={entry.slug}
                    onClick={() => openDetail(entry)}
                  >
                    <div className="ds-mkt-card-head">
                      <VendorIcon icon={entry.icon} name={entry.name} size={38} />
                      <div className="ds-mkt-card-title-wrap">
                        <div className="ds-mkt-card-title-row">
                          <span className="ds-mkt-card-name">{entry.name}</span>
                          <span
                            className={`ds-mkt-pill ${
                              entry.status === "verified" ? "is-verified" : "is-unverified"
                            }`}
                          >
                            {entry.status === "verified" ? "Verified" : "Unverified"}
                          </span>
                        </div>
                        <div className="ds-mkt-card-pub">{entry.publisher}</div>
                      </div>
                    </div>

                    <p className="ds-mkt-card-desc">{entry.description}</p>

                    <div className="ds-mkt-card-foot">
                      <div className="ds-mkt-pills">
                        <span className="ds-mkt-pill">{authLabel(entry.auth.type)}</span>
                        <span className="ds-mkt-pill">{entry.transport.kind}</span>
                      </div>
                      {accs.length > 0 ? (
                        <span className="ds-mkt-pill is-connected">
                          {accs.length} {accs.length === 1 ? "account" : "accounts"}
                        </span>
                      ) : (
                        <span className="ds-mkt-pill">Connect</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : null}

      {tab === "connections" ? (
        <>
          <div className="ds-mkt-summary-bar">
            <div className="ds-mkt-stat">
              <div className="ds-mkt-stat-num">{connections.length}</div>
              <div className="ds-mkt-stat-label">Connected accounts</div>
            </div>
            <div className="ds-mkt-stat">
              <div className="ds-mkt-stat-num">{healthyCount}</div>
              <div className="ds-mkt-stat-label">Healthy / authorised</div>
            </div>
            <div className="ds-mkt-stat">
              <div className="ds-mkt-stat-num">{g3Count}</div>
              <div className="ds-mkt-stat-label">Enabled in G3 Code</div>
            </div>
            <div className="ds-mkt-stat">
              <div className="ds-mkt-stat-num">{openbotCount}</div>
              <div className="ds-mkt-stat-label">Enabled in Devsist</div>
            </div>
          </div>

          <div className="ds-mkt-search-wrap">
            <input
              className="ds-input ds-mkt-search"
              placeholder="Filter your connections by label, slug, or URL…"
              value={connQuery}
              onChange={(e) => setConnQuery(e.target.value)}
              aria-label="Filter my connections"
            />
          </div>

          {filteredConnections.length === 0 ? (
            <div className="ds-mkt-empty">
              No active connections yet. Open the Connectors tab or click "+ Add custom MCP" to connect your first server.
            </div>
          ) : (
            <div className="ds-mkt-account-list">
              {filteredConnections.map((conn) => renderAccountRow(conn, true))}
            </div>
          )}
        </>
      ) : null}

      {tab === "skills" ? <SkillsApp data={data} /> : null}

      {/* Connector detail slide-over sheet */}
      {selectedEntry ? createPortal(
        <div
          className="ds-mkt-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedEntry.name} connector details`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedEntryId(null);
          }}
        >
          <div className="ds-mkt-drawer">
            <div className="ds-mkt-drawer-head">
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <VendorIcon icon={selectedEntry.icon} name={selectedEntry.name} size={42} />
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <h2 style={{ margin: 0, fontSize: 17 }}>{selectedEntry.name}</h2>
                    <span
                      className={`ds-mkt-pill ${
                        selectedEntry.status === "verified" ? "is-verified" : "is-unverified"
                      }`}
                    >
                      {selectedEntry.status === "verified" ? "Verified" : "Unverified"}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--ds-text-3)", marginTop: 2 }}>
                    {selectedEntry.publisher} · v{selectedEntry.version}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="ds-btn"
                onClick={() => setSelectedEntryId(null)}
                aria-label="Close connector details"
              >
                Close
              </button>
            </div>

            <div className="ds-mkt-drawer-body">
              <div className="ds-mkt-section">
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "var(--ds-text-2)" }}>
                  {selectedEntry.description}
                </p>
                {selectedEntry.verification.note ? (
                  <div className="ds-mkt-pill is-unverified" style={{ alignSelf: "flex-start" }}>
                    {selectedEntry.verification.note}
                  </div>
                ) : null}
                {selectedEntry.docsUrl ? (
                  <a
                    className="ds-mkt-link"
                    href={selectedEntry.docsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Read vendor documentation ↗
                  </a>
                ) : null}
              </div>

              <div className="ds-mkt-meta-box">
                <div>
                  <span className="ds-mkt-meta-label">Auth type</span>
                  <span className="ds-mkt-meta-val">{authLabel(selectedEntry.auth.type)}</span>
                </div>
                <div>
                  <span className="ds-mkt-meta-label">Transport</span>
                  <span className="ds-mkt-meta-val">{selectedEntry.transport.kind}</span>
                </div>
                <div style={{ gridColumn: "1 / -1" }}>
                  <span className="ds-mkt-meta-label">Endpoint / package</span>
                  <span className="ds-mkt-meta-val">
                    {selectedEntry.transport.url ??
                      [selectedEntry.transport.command, ...(selectedEntry.transport.args ?? [])]
                        .filter(Boolean)
                        .join(" ")}
                  </span>
                </div>
              </div>

              <div className="ds-mkt-section">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <h3 className="ds-mkt-section-title">
                    Connected accounts ({selectedAccounts.length})
                  </h3>
                  <button
                    type="button"
                    className="ds-btn"
                    onClick={() => {
                      setShowConnectForm((v) => !v);
                      setConnectLabel(
                        selectedAccounts.length === 0
                          ? selectedEntry.name
                          : `${selectedEntry.name} ${selectedAccounts.length + 1}`,
                      );
                      setConnectError(null);
                      setConnectNotice(null);
                    }}
                  >
                    {showConnectForm
                      ? "Hide form"
                      : selectedAccounts.length > 0
                        ? "+ Add another account"
                        : "Connect"}
                  </button>
                </div>

                {selectedAccounts.length > 0 ? (
                  <div className="ds-mkt-account-list">
                    {selectedAccounts.map((acc) => renderAccountRow(acc, false))}
                  </div>
                ) : (
                  <div style={{ fontSize: 12.5, color: "var(--ds-text-3)" }}>
                    Not connected yet. You can add multiple accounts (for example, work and personal) with separate tool namespaces.
                  </div>
                )}
              </div>

              {showConnectForm ? (
                <form className="ds-mkt-form" onSubmit={(e) => void handleConnectSubmit(e)}>
                  <h3 className="ds-mkt-section-title">
                    {selectedAccounts.length > 0 ? "Add another account" : `Connect ${selectedEntry.name}`}
                  </h3>

                  {connectError ? <div className="ds-mkt-error" role="alert">{connectError}</div> : null}
                  {connectNotice ? <div className="ds-mkt-notice" role="status">{connectNotice}</div> : null}

                  <div className="ds-mkt-field">
                    <label htmlFor="mkt-conn-label">Account label</label>
                    <input
                      id="mkt-conn-label"
                      className="ds-input"
                      placeholder={`e.g. ${selectedEntry.name} prod or ${selectedEntry.name} personal`}
                      value={connectLabel}
                      onChange={(e) => setConnectLabel(e.target.value)}
                      required
                    />
                  </div>

                  {selectedEntry.auth.type === "api_key" || selectedEntry.auth.type === "bearer" ? (
                    <>
                      <div className="ds-mkt-field">
                        <label htmlFor="mkt-conn-secret">
                          {selectedEntry.auth.type === "bearer" ? "Bearer token" : "API key"}
                        </label>
                        <input
                          id="mkt-conn-secret"
                          className="ds-input"
                          type="password"
                          autoComplete="off"
                          placeholder="Paste secret key (stored envelope-encrypted)"
                          value={connectSecret}
                          onChange={(e) => setConnectSecret(e.target.value)}
                        />
                      </div>
                      {(selectedEntry.auth.fields ?? []).map((f) => (
                        <div key={f.name} className="ds-mkt-field">
                          <label htmlFor={`mkt-field-${f.name}`}>
                            {f.name} {f.optional ? "(optional)" : ""}
                          </label>
                          <input
                            id={`mkt-field-${f.name}`}
                            className="ds-input"
                            type={f.secret ? "password" : "text"}
                            autoComplete="off"
                            value={connectExtra[f.name] ?? ""}
                            onChange={(e) =>
                              setConnectExtra((prev) => ({ ...prev, [f.name]: e.target.value }))
                            }
                          />
                        </div>
                      ))}
                    </>
                  ) : null}

                  {selectedEntry.auth.type === "aws" ? (
                    <>
                      <div className="ds-mkt-field">
                        <label htmlFor="mkt-aws-ak">AWS Access Key ID</label>
                        <input
                          id="mkt-aws-ak"
                          className="ds-input"
                          autoComplete="off"
                          placeholder="AKIA…"
                          value={awsAccessKey}
                          onChange={(e) => setAwsAccessKey(e.target.value)}
                        />
                      </div>
                      <div className="ds-mkt-field">
                        <label htmlFor="mkt-aws-sk">AWS Secret Access Key</label>
                        <input
                          id="mkt-aws-sk"
                          className="ds-input"
                          type="password"
                          autoComplete="off"
                          value={awsSecretKey}
                          onChange={(e) => setAwsSecretKey(e.target.value)}
                        />
                      </div>
                      <div className="ds-mkt-field">
                        <label htmlFor="mkt-aws-region">AWS Region</label>
                        <input
                          id="mkt-aws-region"
                          className="ds-input"
                          value={awsRegion}
                          onChange={(e) => setAwsRegion(e.target.value)}
                        />
                      </div>
                      <div className="ds-mkt-field">
                        <label htmlFor="mkt-aws-role">IAM Role ARN (optional)</label>
                        <input
                          id="mkt-aws-role"
                          className="ds-input"
                          placeholder="arn:aws:iam::123456789012:role/..."
                          value={awsRoleArn}
                          onChange={(e) => setAwsRoleArn(e.target.value)}
                        />
                      </div>
                      <div className="ds-mkt-field">
                        <label htmlFor="mkt-aws-st">Session Token (optional)</label>
                        <input
                          id="mkt-aws-st"
                          className="ds-input"
                          type="password"
                          autoComplete="off"
                          value={awsSessionToken}
                          onChange={(e) => setAwsSessionToken(e.target.value)}
                        />
                      </div>
                    </>
                  ) : null}

                  {selectedEntry.auth.type === "oauth2" ? (
                    <div style={{ fontSize: 12, color: "var(--ds-text-3)" }}>
                      Uses OAuth 2.0 PKCE. Clicking below opens the vendor sign-in popup and returns here automatically.
                    </div>
                  ) : null}

                  <div className="ds-mkt-app-toggles">
                    <span className="ds-mkt-app-toggle">
                      <Toggle
                        label="Enable new account for G3 Code"
                        checked={connectApps["g3-code"]}
                        onChange={(v) => setConnectApps((prev) => ({ ...prev, "g3-code": v }))}
                      />
                      <span>G3 Code</span>
                    </span>
                    <span className="ds-mkt-app-toggle">
                      <Toggle
                        label="Enable new account for Devsist"
                        checked={connectApps.openbot}
                        onChange={(v) => setConnectApps((prev) => ({ ...prev, openbot: v }))}
                      />
                      <span>Devsist</span>
                    </span>
                  </div>

                  <div className="ds-mkt-btn-row">
                    <button className="ds-btn" type="submit" disabled={connectBusy}>
                      {connectBusy
                        ? "Connecting…"
                        : selectedEntry.auth.type === "oauth2"
                          ? "Continue with OAuth"
                          : "Save & connect"}
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      {/* Add Custom MCP drawer */}
      {showCustomModal ? createPortal(
        <div
          className="ds-mkt-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Add custom MCP server"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCustomModal(false);
          }}
        >
          <div className="ds-mkt-drawer">
            <div className="ds-mkt-drawer-head">
              <div>
                <h2 style={{ margin: 0, fontSize: 17 }}>Add custom MCP</h2>
                <div style={{ fontSize: 12, color: "var(--ds-text-3)", marginTop: 2 }}>
                  Connect any remote Streamable HTTP MCP URL or an allow-listed local stdio command.
                </div>
              </div>
              <button
                type="button"
                className="ds-btn"
                onClick={() => setShowCustomModal(false)}
                aria-label="Close custom MCP dialog"
              >
                Close
              </button>
            </div>

            <div className="ds-mkt-drawer-body">
              <form className="ds-mkt-form" onSubmit={(e) => void handleCustomSubmit(e)}>
                {customError ? <div className="ds-mkt-error" role="alert">{customError}</div> : null}

                <div className="ds-mkt-field">
                  <label htmlFor="custom-mcp-label">Connection label</label>
                  <input
                    id="custom-mcp-label"
                    className="ds-input"
                    placeholder="e.g. Internal Billing MCP"
                    value={customLabel}
                    onChange={(e) => setCustomLabel(e.target.value)}
                    required
                  />
                </div>

                <div className="ds-mkt-btn-row" role="group" aria-label="Transport type">
                  <button
                    type="button"
                    className={`ds-mkt-cat ${customKind === "remote" ? "is-active" : ""}`}
                    onClick={() => setCustomKind("remote")}
                  >
                    Remote URL
                  </button>
                  <button
                    type="button"
                    className={`ds-mkt-cat ${customKind === "stdio" ? "is-active" : ""}`}
                    onClick={() => setCustomKind("stdio")}
                  >
                    Stdio command
                  </button>
                </div>

                {customKind === "remote" ? (
                  <div className="ds-mkt-field">
                    <label htmlFor="custom-mcp-url">MCP endpoint URL</label>
                    <input
                      id="custom-mcp-url"
                      className="ds-input"
                      placeholder="https://mcp.example.com/mcp"
                      value={customUrl}
                      onChange={(e) => setCustomUrl(e.target.value)}
                    />
                  </div>
                ) : (
                  <>
                    <div className="ds-mkt-field">
                      <label htmlFor="custom-mcp-cmd">Allow-listed command</label>
                      <select
                        id="custom-mcp-cmd"
                        className="ds-input"
                        value={customCommand}
                        onChange={(e) => setCustomCommand(e.target.value)}
                      >
                        {STDIO_COMMANDS.map((cmd) => (
                          <option key={cmd} value={cmd}>{cmd}</option>
                        ))}
                      </select>
                    </div>
                    <div className="ds-mkt-field">
                      <label htmlFor="custom-mcp-args">Arguments (space-separated)</label>
                      <input
                        id="custom-mcp-args"
                        className="ds-input"
                        placeholder="-y @modelcontextprotocol/server-everything"
                        value={customArgs}
                        onChange={(e) => setCustomArgs(e.target.value)}
                      />
                    </div>
                  </>
                )}

                <div className="ds-mkt-btn-row" role="group" aria-label="Custom authentication">
                  <button
                    type="button"
                    className={`ds-mkt-cat ${customAuth === "none" ? "is-active" : ""}`}
                    onClick={() => setCustomAuth("none")}
                  >
                    No auth
                  </button>
                  <button
                    type="button"
                    className={`ds-mkt-cat ${customAuth === "api_key" ? "is-active" : ""}`}
                    onClick={() => setCustomAuth("api_key")}
                  >
                    API key / Bearer
                  </button>
                </div>

                {customAuth === "api_key" ? (
                  <div className="ds-mkt-field">
                    <label htmlFor="custom-mcp-secret">Secret token</label>
                    <input
                      id="custom-mcp-secret"
                      className="ds-input"
                      type="password"
                      autoComplete="off"
                      value={customSecret}
                      onChange={(e) => setCustomSecret(e.target.value)}
                    />
                  </div>
                ) : null}

                <div className="ds-mkt-app-toggles">
                  <span className="ds-mkt-app-toggle">
                    <Toggle
                      label="Enable custom MCP for G3 Code"
                      checked={customApps["g3-code"]}
                      onChange={(v) => setCustomApps((prev) => ({ ...prev, "g3-code": v }))}
                    />
                    <span>G3 Code</span>
                  </span>
                  <span className="ds-mkt-app-toggle">
                    <Toggle
                      label="Enable custom MCP for Devsist"
                      checked={customApps.openbot}
                      onChange={(v) => setCustomApps((prev) => ({ ...prev, openbot: v }))}
                    />
                    <span>Devsist</span>
                  </span>
                </div>

                <div className="ds-mkt-btn-row">
                  <button className="ds-btn" type="submit" disabled={customBusy}>
                    {customBusy ? "Adding…" : "Add custom MCP"}
                  </button>
                  <button
                    className="ds-btn"
                    type="button"
                    onClick={() => setShowCustomModal(false)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
