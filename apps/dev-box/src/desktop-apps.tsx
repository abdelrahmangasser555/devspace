import { Suspense, lazy } from "react";
import { brainFolderLabel } from "./brain-label.js";
export type { ConnectionsResponse, UsageHistory, UsageProvider, UsageSummary, Workspace } from "./builtin-apps.js";
import {
  BrainLogo,
  VideoLogo,
  PresentationsLogo,
  FinanceLogo,
  DocumentsLogo,
  DiagramsLogo,
  DataLogo,
  ImagesLogo,
  AudioLogo,
  ConnectionsLogo,
  ExplorerLogo,
  G3CodeLogo,
  DevsistLogo,
  SettingsLogo,
  SkillsLogo,
  UsageLogo,
  type AdminDesktopPolicy,
  type DesktopShellApp,
} from "@devspace/ui";

export type UsageSubscription = {
  provider: string;
  label: string;
  remainingPercent: number;
  meters: Array<{ meterId: string; label: string; usedPercent: number; remainingPercent: number; resetsAt: string | null }>;
};
export type TokenRow = {
  id: string;
  name: string;
  token_prefix: string;
  created_at: string | null;
  revoked_at: string | null;
};

export type DevBoxData = {
  userName: string;
  userEmail: string;
  region: string | null;
  subscriptions: UsageSubscription[];
  tokens: TokenRow[];
  issuedSecret: string | null;
  busy: boolean;
  error: string | null;
  onRefresh: () => void;
  onCreateToken: (name: string) => Promise<void>;
  onRevokeToken: (id: string) => Promise<void>;
  api: <T>(path: string, method?: string, body?: unknown) => Promise<T>;
  twoFactorEnabled?: boolean;
  onSignOut?: () => void;
  onDataChanged?: () => void;
  launcherLogsFor?: "g3-code" | "openbot" | null;
};



const LazyExplorerApp = lazy(() => import("./explorer.js").then((m) => ({ default: m.ExplorerApp })));
const LazyUsageApp = lazy(() => import("./builtin-apps.js").then((m) => ({ default: m.UsageApp })));
const LazyConnectionsApp = lazy(() => import("./builtin-apps.js").then((m) => ({ default: m.ConnectionsApp })));
const LazyMarketplaceApp = lazy(() => import("./marketplace-app.js").then((m) => ({ default: m.MarketplaceApp })));
const LazySkillsApp = lazy(() => import("./skills-app.js").then((m) => ({ default: m.SkillsApp })));
const LazyBrainApp = lazy(() => import("./brain-app.js").then((m) => ({ default: m.BrainApp })));
const LazyVideoApp = lazy(() => import("./video-app.js").then((m) => ({ default: m.VideoApp })));
const LazyPresentationsApp = lazy(() => import("./presentations-app.js").then((m) => ({ default: m.PresentationsApp })));
const LazyFinanceApp = lazy(() => import("./finance-app.js").then((m) => ({ default: m.FinanceApp })));
const LazyDocumentsApp = lazy(() => import("./documents-app.js").then((m) => ({ default: m.DocumentsApp })));
const LazyDiagramsApp = lazy(() => import("./diagrams-app.js").then((m) => ({ default: m.DiagramsApp })));
const LazyDataApp = lazy(() => import("./data-app.js").then((m) => ({ default: m.DataApp })));
const LazyImagesApp = lazy(() => import("./images-app.js").then((m) => ({ default: m.ImagesApp })));
const LazyAudioApp = lazy(() => import("./audio-app.js").then((m) => ({ default: m.AudioApp })));
const LazySettingsApp = lazy(() => import("./builtin-apps.js").then((m) => ({ default: m.SettingsApp })));
const LazyLauncherAppWindow = lazy(() => import("./launcher-app.js").then((m) => ({ default: m.LauncherAppWindow })));

function AppFallback() {
  return <div className="ds-app-loading" style={{ padding: 24, opacity: 0.6 }}>Loading…</div>;
}

export function devBoxApps(data: DevBoxData): DesktopShellApp[] {
  const folderName = brainFolderLabel(data.userName, data.userEmail);
  return [
    {
      id: "g3-code",
      name: "G3 Code",
      kind: "external",
      dockPlacement: "main",
      description: "Coding tool",
      icon: <G3CodeLogo size={46} />,
      externalCommand: "g3-code",
      launchExternally: true,
      adminControllable: true,
      userPinnable: true,
      render: (ctx) => (
        <Suspense fallback={<AppFallback />}>
          <LazyLauncherAppWindow appId="g3-code" initialShowLogs={data.launcherLogsFor === "g3-code"} onClose={ctx.close} />
        </Suspense>
      ),
      info: "Per-user G3 Code runtime. Starts on demand, stops when idle, and opens folders directly from Explorer.",
    },
    {
      id: "explorer",
      name: "Explorer",
      kind: "builtin",
      dockPlacement: "main",
      description: "Files",
      icon: <ExplorerLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: (ctx) => <Suspense fallback={<AppFallback />}><LazyExplorerApp data={data} openApp={ctx.openApp} /></Suspense>,
    },
    {
      id: "usage",
      name: "Usage",
      kind: "builtin",
      dockPlacement: "main",
      description: "Allowance and consumption",
      icon: <UsageLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyUsageApp data={data} /></Suspense>,
      info: "Each provider is one locked default subscription. Values are percentages remaining.",
    },
    {
      id: "marketplace",
      name: "Marketplace",
      kind: "builtin",
      dockPlacement: "main",
      description: "MCP connectors & skills",
      icon: <ConnectionsLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyMarketplaceApp data={data} /></Suspense>,
      info: "Shared MCP connector and skills marketplace for G3 Code and Devsist. Supports multiple accounts per connector and custom MCP servers.",
    },
    {
      id: "skills",
      name: "Skills",
      kind: "builtin",
      dockPlacement: "main",
      description: "Skills & marketplace",
      icon: <SkillsLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazySkillsApp data={data} /></Suspense>,
      info: "One shared skills folder read by G3 Code, Devsist, and Cursor.",
    },
    {
      id: "brain",
      name: `${folderName}/`,
      kind: "builtin",
      dockPlacement: "main",
      description: "Personal brain, logs & money",
      icon: <BrainLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyBrainApp data={data} /></Suspense>,
      info: "Your personal markdown folder (.devspace/brain) with projects, daily logs, money, and briefings. Shared with G3 Code, Devsist, and Cursor.",
    },
    {
      id: "video",
      name: "Video",
      kind: "builtin",
      dockPlacement: "main",
      description: "Video player & studio",
      icon: <VideoLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyVideoApp data={data} /></Suspense>,
      info: "Play any workspace video with Range seeking, inspect timelines, and render MP4/WebM/GIF.",
    },
    {
      id: "presentations",
      name: "Slides",
      kind: "builtin",
      dockPlacement: "main",
      description: "Presentations & PDFs",
      icon: <PresentationsLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyPresentationsApp data={data} /></Suspense>,
      info: "Present slide decks with keyboard navigation and fullscreen mode, export HTML/PDF/PPTX, or open any PDF.",
    },
    {
      id: "finance",
      name: "Finance",
      kind: "builtin",
      dockPlacement: "main",
      description: "Models, sheets & reports",
      icon: <FinanceLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyFinanceApp data={data} /></Suspense>,
      info: "Run cash-basis EGP projections, compare scenarios, read Brain actuals, and open XLSX/CSV sheets or HTML reports.",
    },
    {
      id: "documents",
      name: "Docs",
      kind: "builtin",
      dockPlacement: "main",
      description: "Documents & PDF tools",
      icon: <DocumentsLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyDocumentsApp data={data} /></Suspense>,
      info: "Author Markdown documents, export HTML/PDF/DOCX, inspect workspace PDFs, generate page thumbnails, merge, split, and extract text.",
    },
    {
      id: "diagrams",
      name: "Diagrams",
      kind: "builtin",
      dockPlacement: "main",
      description: "Mermaid & D2 diagrams",
      icon: <DiagramsLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyDiagramsApp data={data} /></Suspense>,
      info: "Edit Mermaid or D2 diagrams with live syntax validation, SVG/PNG rendering, and Brain/Project generators.",
    },
    {
      id: "data",
      name: "Data",
      kind: "builtin",
      dockPlacement: "main",
      description: "DuckDB SQL & charts",
      icon: <DataLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyDataApp data={data} /></Suspense>,
      info: "Query CSV, XLSX, and Parquet files with DuckDB SQL, inspect schemas, and render interactive Vega-Lite charts.",
    },
    {
      id: "images",
      name: "Images",
      kind: "builtin",
      dockPlacement: "main",
      description: "Inspect & transform images",
      icon: <ImagesLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyImagesApp data={data} /></Suspense>,
      info: "Inspect image metadata, resize, convert formats, strip EXIF, watermark, and compare before and after.",
    },
    {
      id: "audio",
      name: "Audio",
      kind: "builtin",
      dockPlacement: "main",
      description: "Waveform, trim & convert",
      icon: <AudioLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyAudioApp data={data} /></Suspense>,
      info: "Probe audio files, stream via Range tickets, visualise waveforms, trim, normalise loudness, and convert formats.",
    },
    {
      id: "connections",
      name: "Connections",
      kind: "builtin",
      dockPlacement: "main",
      description: "MCP connections",
      icon: <ConnectionsLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <Suspense fallback={<AppFallback />}><LazyConnectionsApp data={data} /></Suspense>,
    },
    {
      id: "settings",
      name: "Settings",
      kind: "builtin",
      dockPlacement: "main",
      description: "Desktop preferences",
      icon: <SettingsLogo size={46} />,
      adminControllable: false,
      userPinnable: false,
      render: (ctx) => <Suspense fallback={<AppFallback />}><LazySettingsApp ctx={ctx} data={data} /></Suspense>,
    },
    {
      id: "openbot",
      name: "Devsist",
      kind: "external",
      dockPlacement: "companion",
      description: "Assistant",
      icon: <DevsistLogo size={48} />,
      externalCommand: "openbot",
      launchExternally: true,
      adminControllable: true,
      userPinnable: false,
      render: (ctx) => (
        <Suspense fallback={<AppFallback />}>
          <LazyLauncherAppWindow appId="openbot" initialShowLogs={data.launcherLogsFor === "openbot"} onClose={ctx.close} />
        </Suspense>
      ),
      info: "Per-user Devsist assistant runtime. Starts on demand and stops cleanly when idle.",
    },
  ];
}

export function devBoxPolicy(region: string | null): AdminDesktopPolicy {
  return {
    enabledAppIds: null,
    lockedAppIds: ["g3-code", "settings"],
    appVersions: { "g3-code": "dev" },
    featureFlags: {},
    allowedThemeIds: null,
    enforceThemeId: null,
    regionLabel: (region ?? "roushdy").toUpperCase(),
    quotaSummary: null,
  };
}

