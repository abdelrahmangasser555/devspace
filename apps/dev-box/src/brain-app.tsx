import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type {
  BrainAppendLogResponse,
  BrainDigest,
  BrainDigestListResponse,
  BrainEventKind,
  BrainJournalResponse,
  BrainLogEntry,
  BrainLogListResponse,
  BrainMoneyDirection,
  BrainMoneyListResponse,
  BrainMoneyRecord,
  BrainMoneyResponse,
  BrainOverview,
  BrainOverviewResponse,
  BrainProject,
  BrainProjectDetail,
  BrainProjectDetailResponse,
  BrainProjectListResponse,
  BrainSearchHit,
  BrainSearchResponse,
} from "@devspace/contracts";
import {
  ActivityIcon,
  AnimatePresence,
  BrainLogo,
  CheckIcon,
  ChevronIcon,
  CloseIcon,
  IconButton,
  LayersIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  Segmented,
  SparklesIcon,
  motion,
  playHaptic,
} from "@devspace/ui";
import { brainFolderLabel } from "./brain-label.js";
import { requestOpenLauncherApp } from "./launcher-bridge.js";
import type { DevBoxData } from "./desktop-apps.js";
import "./brain-app.css";

type BrainTab = "today" | "projects" | "journal" | "money" | "search";
type ProjectSubTab = "overview" | "timeline" | "decisions" | "finance" | "daily";

const LOG_KINDS: Array<{ value: BrainEventKind; label: string }> = [
  { value: "note", label: "Note" },
  { value: "task", label: "Task" },
  { value: "commit", label: "Commit" },
  { value: "pr_opened", label: "PR opened" },
  { value: "pr_merged", label: "PR merged" },
  { value: "g3_session", label: "G3 session" },
  { value: "harness", label: "Harness" },
];

const CURRENCIES = ["EGP", "USD", "EUR", "AED"] as const;

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function fmtMoney(minor: number, currency = "EGP", compact = false): string {
  const value = minor / 100;
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: currency || "EGP",
      notation: compact ? "compact" : "standard",
      maximumFractionDigits: compact ? 1 : 2,
    }).format(value);
  } catch {
    return `${currency || "EGP"} ${value.toLocaleString("en-GB", { maximumFractionDigits: compact ? 1 : 2 })}`;
  }
}

function shortBrainPath(p: string): string {
  return p.replace(/^\/?workspaces\/\.devspace\/brain\//, "").replace(/^\.devspace\/brain\//, "");
}

function fmtShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("`")) {
      parts.push(<code key={key++}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("**")) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    }
    last = match.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function BrainMarkdown({ content }: { content: string }) {
  const blocks = useMemo(() => {
    const lines = content.replace(/\r\n/g, "\n").split("\n");
    const out: ReactNode[] = [];
    let listItems: ReactNode[] = [];
    let k = 0;

    const flushList = () => {
      if (listItems.length) {
        out.push(<ul key={`ul-${k++}`}>{listItems}</ul>);
        listItems = [];
      }
    };

    for (const raw of lines) {
      const line = raw.trimEnd();
      const trimmed = line.trim();
      if (!trimmed) {
        flushList();
        continue;
      }
      if (/^---+$/.test(trimmed)) {
        flushList();
        out.push(<hr key={`hr-${k++}`} />);
        continue;
      }
      if (trimmed.startsWith("### ")) {
        flushList();
        out.push(<h3 key={`h3-${k++}`}>{renderInline(trimmed.slice(4))}</h3>);
        continue;
      }
      if (trimmed.startsWith("## ")) {
        flushList();
        out.push(<h2 key={`h2-${k++}`}>{renderInline(trimmed.slice(3))}</h2>);
        continue;
      }
      if (trimmed.startsWith("# ")) {
        flushList();
        out.push(<h1 key={`h1-${k++}`}>{renderInline(trimmed.slice(2))}</h1>);
        continue;
      }
      if (/^[-*]\s+/.test(trimmed)) {
        const body = trimmed.replace(/^[-*]\s+/, "");
        listItems.push(<li key={`li-${k++}`}>{renderInline(body)}</li>);
        continue;
      }
      flushList();
      out.push(<p key={`p-${k++}`}>{renderInline(trimmed)}</p>);
    }
    flushList();
    return out;
  }, [content]);

  if (!content.trim()) {
    return <p className="ds-brain-row-sub">No content yet.</p>;
  }
  return <div className="ds-brain-md">{blocks}</div>;
}

function MoneyCashflowChart({ records, currency }: { records: BrainMoneyRecord[]; currency: string }) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const series = useMemo(() => {
    const map = new Map<string, { day: string; inMinor: number; outMinor: number }>();
    for (const r of records) {
      if ((r.currency || "EGP").toUpperCase() !== currency.toUpperCase()) continue;
      const cur = map.get(r.day) ?? { day: r.day, inMinor: 0, outMinor: 0 };
      if (r.direction === "in") cur.inMinor += r.amountMinor;
      else cur.outMinor += r.amountMinor;
      map.set(r.day, cur);
    }
    return [...map.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-10);
  }, [records, currency]);

  if (!series.length) {
    return <div className="ds-brain-empty"><strong>No {currency} cashflow yet</strong>Record income or costs to populate the daily cashflow chart.</div>;
  }

  const maxMinor = Math.max(100, ...series.flatMap((d) => [d.inMinor, d.outMinor]));
  const width = 460;
  const height = 192;
  const padL = 68;
  const padR = 14;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const step = plotW / Math.max(1, series.length);
  const barW = Math.max(8, Math.min(20, (step - 10) / 2));
  const ticks = [0, 0.5, 1];
  const active = activeIdx !== null ? series[activeIdx] ?? null : null;

  return (
    <div>
      <div className="ds-chart-readout" aria-live="polite">
        {active ? (
          <>
            <strong>{active.day}</strong>
            <span className="is-ok">In {fmtMoney(active.inMinor, currency)}</span>
            <span className="is-danger">Out {fmtMoney(active.outMinor, currency)}</span>
            <span>Net {fmtMoney(active.inMinor - active.outMinor, currency)}</span>
          </>
        ) : (
          <span className="ds-chart-readout-hint">Hover or focus a day for exact {currency} totals</span>
        )}
      </div>
      <svg
        className="ds-brain-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label={`Daily cashflow chart in ${currency}`}
        onMouseLeave={() => setActiveIdx(null)}
      >
        {ticks.map((t) => {
          const y = padT + plotH * (1 - t);
          const val = Math.round(maxMinor * t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="var(--ds-line)" strokeDasharray={t === 0 ? undefined : "3 3"} />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fill="var(--ds-text-3)"
                fontSize="11"
                fontFamily="var(--ds-font-mono)"
              >
                {fmtMoney(val, currency, true)}
              </text>
            </g>
          );
        })}
        {series.map((d, i) => {
          const cx = padL + step * i + step / 2;
          const inH = Math.max(d.inMinor > 0 ? 3 : 0, (d.inMinor / maxMinor) * plotH);
          const outH = Math.max(d.outMinor > 0 ? 3 : 0, (d.outMinor / maxMinor) * plotH);
          const label = d.day.slice(5);
          const isHot = activeIdx === i;
          return (
            <g
              key={d.day}
              tabIndex={0}
              role="button"
              aria-label={`${d.day}: In ${fmtMoney(d.inMinor, currency)}, Out ${fmtMoney(d.outMinor, currency)}`}
              onMouseEnter={() => setActiveIdx(i)}
              onFocus={() => setActiveIdx(i)}
              onBlur={() => setActiveIdx((cur) => (cur === i ? null : cur))}
              style={{ cursor: "pointer", outline: "none" }}
            >
              <rect
                x={padL + step * i + 2}
                y={padT}
                width={Math.max(4, step - 4)}
                height={plotH}
                rx={4}
                fill={isHot ? "var(--ds-surface-hover)" : "transparent"}
              />
              <rect
                x={cx - barW - 2}
                y={padT + plotH - inH}
                width={barW}
                height={inH}
                rx={3}
                fill="var(--ds-ok)"
                opacity={activeIdx === null || isHot ? 1 : 0.6}
              >
                <title>{`${d.day} · In: ${fmtMoney(d.inMinor, currency)}`}</title>
              </rect>
              <rect
                x={cx + 2}
                y={padT + plotH - outH}
                width={barW}
                height={outH}
                rx={3}
                fill="var(--ds-danger)"
                opacity={activeIdx === null || isHot ? 1 : 0.6}
              >
                <title>{`${d.day} · Out: ${fmtMoney(d.outMinor, currency)}`}</title>
              </rect>
              <text
                x={cx}
                y={height - 10}
                textAnchor="middle"
                fill={isHot ? "var(--ds-text)" : "var(--ds-text-3)"}
                fontWeight={isHot ? 600 : 400}
                fontSize="11"
                fontFamily="var(--ds-font-mono)"
              >
                {label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function BrainApp({ data }: { data: DevBoxData }) {
  const folderName = useMemo(() => brainFolderLabel(data.userName, data.userEmail), [data.userName, data.userEmail]);
  const today = useMemo(() => todayIso(), []);
  const apiRef = useRef(data.api);
  apiRef.current = data.api;
  const onChangedRef = useRef(data.onDataChanged);
  onChangedRef.current = data.onDataChanged;

  const [tab, setTab] = useState<BrainTab>("today");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [brain, setBrain] = useState<BrainOverview | null>(null);
  const [projects, setProjects] = useState<BrainProject[]>([]);
  const [digests, setDigests] = useState<BrainDigest[]>([]);
  const [todayJournal, setTodayJournal] = useState<BrainJournalResponse | null>(null);
  const [todayLogs, setTodayLogs] = useState<BrainLogEntry[]>([]);
  const [moneyRecords, setMoneyRecords] = useState<BrainMoneyRecord[]>([]);

  // Today quick composers
  const [logProject, setLogProject] = useState("");
  const [logKind, setLogKind] = useState<BrainEventKind>("note");
  const [logBody, setLogBody] = useState("");
  const [logBusy, setLogBusy] = useState(false);

  const [showMoneyQuick, setShowMoneyQuick] = useState(false);
  const [moneyDir, setMoneyDir] = useState<BrainMoneyDirection>("in");
  const [moneyAmount, setMoneyAmount] = useState("");
  const [moneyCurrency, setMoneyCurrency] = useState("EGP");
  const [moneyCategory, setMoneyCategory] = useState("client");
  const [moneyProject, setMoneyProject] = useState("");
  const [moneyNote, setMoneyNote] = useState("");
  const [moneyBusy, setMoneyBusy] = useState(false);

  // Projects tab + detail
  const [newProjName, setNewProjName] = useState("");
  const [creatingProj, setCreatingProj] = useState(false);
  const [openProject, setOpenProject] = useState<BrainProjectDetail | null>(null);
  const [projectSubTab, setProjectSubTab] = useState<ProjectSubTab>("overview");
  const [projectLogs, setProjectLogs] = useState<BrainLogEntry[]>([]);
  const [projectMoney, setProjectMoney] = useState<BrainMoneyRecord[]>([]);
  const [editingDoc, setEditingDoc] = useState(false);
  const [docDraft, setDocDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState("");
  const [savingDoc, setSavingDoc] = useState(false);
  const [projLogBody, setProjLogBody] = useState("");
  const [projLogKind, setProjLogKind] = useState<BrainEventKind>("note");
  const [projLogBusy, setProjLogBusy] = useState(false);

  // Journal tab
  const [selectedDay, setSelectedDay] = useState(today);
  const [dayJournal, setDayJournal] = useState<BrainJournalResponse | null>(null);
  const [dayLogs, setDayLogs] = useState<BrainLogEntry[]>([]);
  const [dayDigest, setDayDigest] = useState<BrainDigest | null>(null);
  const [journalLoading, setJournalLoading] = useState(false);

  // Money tab filters
  const [moneyFilterDir, setMoneyFilterDir] = useState<"all" | "in" | "out">("all");
  const [moneyFilterProj, setMoneyFilterProj] = useState("");
  const [chartCurrency, setChartCurrency] = useState("EGP");

  // Search tab
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<BrainSearchHit[]>([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [searchRan, setSearchRan] = useState(false);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!openProject) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !editingDoc) setOpenProject(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openProject, editingDoc]);

  const loadCore = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const ensured = await apiRef.current<BrainOverviewResponse>("/v1/brain/ensure", "POST", {});
      setBrain(ensured.brain);
      const [projRes, digestRes, journalRes, logsRes, moneyRes] = await Promise.all([
        apiRef.current<BrainProjectListResponse>("/v1/brain/projects?limit=100"),
        apiRef.current<BrainDigestListResponse>("/v1/brain/digests?limit=14"),
        apiRef.current<BrainJournalResponse>(`/v1/brain/journal/${encodeURIComponent(today)}`).catch(() => ({ day: today, markdown: "", path: `journal/${today}.md` })),
        apiRef.current<BrainLogListResponse>(`/v1/brain/logs?day=${encodeURIComponent(today)}&limit=50`),
        apiRef.current<BrainMoneyListResponse>("/v1/brain/money?limit=200"),
      ]);
      setProjects(projRes.projects);
      setDigests(digestRes.digests);
      setTodayJournal(journalRes);
      setTodayLogs(logsRes.entries);
      setMoneyRecords(moneyRes.records);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your personal brain.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [today]);

  useEffect(() => {
    void loadCore(false);
  }, [loadCore]);

  const loadJournalDay = useCallback(async (day: string) => {
    setJournalLoading(true);
    try {
      const [jRes, lRes, dRes] = await Promise.all([
        apiRef.current<BrainJournalResponse>(`/v1/brain/journal/${encodeURIComponent(day)}`).catch(() => ({ day, markdown: "", path: `journal/${day}.md` })),
        apiRef.current<BrainLogListResponse>(`/v1/brain/logs?day=${encodeURIComponent(day)}&limit=100`),
        apiRef.current<{ digest: BrainDigest }>(`/v1/brain/digests/${encodeURIComponent(day)}`).then((r) => r.digest).catch(() => null),
      ]);
      setDayJournal(jRes);
      setDayLogs(lRes.entries);
      setDayDigest(dRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load journal day.");
    } finally {
      setJournalLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "journal") {
      void loadJournalDay(selectedDay);
    }
  }, [tab, selectedDay, loadJournalDay]);

  const openProjectDetail = useCallback(async (slug: string, initialSubTab: ProjectSubTab = "overview") => {
    try {
      const [detailRes, logsRes, moneyRes] = await Promise.all([
        apiRef.current<BrainProjectDetailResponse>(`/v1/brain/projects/${encodeURIComponent(slug)}`),
        apiRef.current<BrainLogListResponse>(`/v1/brain/logs?project=${encodeURIComponent(slug)}&limit=100`),
        apiRef.current<BrainMoneyListResponse>(`/v1/brain/money?project=${encodeURIComponent(slug)}&limit=100`),
      ]);
      setOpenProject(detailRes.project);
      setStatusDraft(detailRes.project.status);
      setProjectSubTab(initialSubTab);
      setEditingDoc(false);
      setProjectLogs(logsRes.entries);
      setProjectMoney(moneyRes.records);
      playHaptic("windowOpen");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open project.");
    }
  }, []);

  async function handleAppendLog(e: FormEvent) {
    e.preventDefault();
    const body = logBody.trim();
    if (!body) return;
    setLogBusy(true);
    setError(null);
    try {
      await apiRef.current<BrainAppendLogResponse>("/v1/brain/logs", "POST", {
        project: logProject || null,
        day: today,
        kind: logKind,
        body,
      });
      playHaptic("success");
      setLogBody("");
      setNotice("Appended to today's daily log.");
      await loadCore(true);
      onChangedRef.current?.();
    } catch (err) {
      playHaptic("error");
      setError(err instanceof Error ? err.message : "Could not append log entry.");
    } finally {
      setLogBusy(false);
    }
  }

  async function handleRecordMoney(e: FormEvent) {
    e.preventDefault();
    const parsed = Number(moneyAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("Enter a positive amount.");
      return;
    }
    setMoneyBusy(true);
    setError(null);
    try {
      await apiRef.current<BrainMoneyResponse>("/v1/brain/money", "POST", {
        project: moneyProject || null,
        day: today,
        direction: moneyDir,
        amountMinor: Math.round(parsed * 100),
        currency: moneyCurrency,
        category: moneyCategory.trim() || "general",
        note: moneyNote.trim(),
      });
      playHaptic("success");
      setMoneyAmount("");
      setMoneyNote("");
      setNotice(`Recorded ${moneyDir === "in" ? "income" : "cost"} in ${moneyCurrency}.`);
      await loadCore(true);
      onChangedRef.current?.();
      if (openProject && moneyProject === openProject.slug) {
        await openProjectDetail(openProject.slug, projectSubTab);
      }
    } catch (err) {
      playHaptic("error");
      setError(err instanceof Error ? err.message : "Could not record money entry.");
    } finally {
      setMoneyBusy(false);
    }
  }

  async function handleCreateProject(e: FormEvent) {
    e.preventDefault();
    const name = newProjName.trim();
    if (!name) return;
    setCreatingProj(true);
    setError(null);
    try {
      const res = await apiRef.current<BrainProjectDetailResponse>("/v1/brain/projects", "POST", {
        name,
        origin: "manual",
      });
      playHaptic("success");
      setNewProjName("");
      setNotice(`Created project "${res.project.name}".`);
      await loadCore(true);
      onChangedRef.current?.();
      await openProjectDetail(res.project.slug, "overview");
    } catch (err) {
      playHaptic("error");
      setError(err instanceof Error ? err.message : "Could not create project.");
    } finally {
      setCreatingProj(false);
    }
  }

  function startEditDoc() {
    if (!openProject) return;
    if (projectSubTab === "overview") setDocDraft(openProject.overview);
    else if (projectSubTab === "timeline") setDocDraft(openProject.timeline);
    else if (projectSubTab === "decisions") setDocDraft(openProject.decisions);
    setEditingDoc(true);
  }

  async function saveLivingDoc() {
    if (!openProject) return;
    setSavingDoc(true);
    setError(null);
    try {
      const patch: Record<string, string> = {};
      if (projectSubTab === "overview") patch.overview = docDraft;
      else if (projectSubTab === "timeline") patch.timeline = docDraft;
      else if (projectSubTab === "decisions") patch.decisions = docDraft;
      if (statusDraft.trim() && statusDraft.trim() !== openProject.status) {
        patch.status = statusDraft.trim();
      }
      const res = await apiRef.current<BrainProjectDetailResponse>(
        `/v1/brain/projects/${encodeURIComponent(openProject.slug)}`,
        "PATCH",
        patch,
      );
      setOpenProject(res.project);
      setStatusDraft(res.project.status);
      setEditingDoc(false);
      playHaptic("success");
      setNotice(`Saved ${projectSubTab}.md.`);
      await loadCore(true);
    } catch (err) {
      playHaptic("error");
      setError(err instanceof Error ? err.message : "Could not save document.");
    } finally {
      setSavingDoc(false);
    }
  }

  async function saveStatusOnly() {
    if (!openProject || !statusDraft.trim() || statusDraft.trim() === openProject.status) return;
    setSavingDoc(true);
    setError(null);
    try {
      const res = await apiRef.current<BrainProjectDetailResponse>(
        `/v1/brain/projects/${encodeURIComponent(openProject.slug)}`,
        "PATCH",
        { status: statusDraft.trim() },
      );
      setOpenProject(res.project);
      playHaptic("success");
      setNotice("Project status updated.");
      await loadCore(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update status.");
    } finally {
      setSavingDoc(false);
    }
  }

  async function handleProjectAppendLog(e: FormEvent) {
    e.preventDefault();
    if (!openProject || !projLogBody.trim()) return;
    setProjLogBusy(true);
    setError(null);
    try {
      await apiRef.current<BrainAppendLogResponse>("/v1/brain/logs", "POST", {
        project: openProject.slug,
        day: today,
        kind: projLogKind,
        body: projLogBody.trim(),
      });
      playHaptic("success");
      setProjLogBody("");
      setNotice(`Appended to ${openProject.slug}/daily/${today}.md.`);
      await Promise.all([loadCore(true), openProjectDetail(openProject.slug, "daily")]);
    } catch (err) {
      playHaptic("error");
      setError(err instanceof Error ? err.message : "Could not append project log.");
    } finally {
      setProjLogBusy(false);
    }
  }

  async function runSearch(e?: FormEvent) {
    e?.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits([]);
      setSearchTotal(0);
      setSearchRan(false);
      return;
    }
    setSearching(true);
    setError(null);
    try {
      const res = await apiRef.current<BrainSearchResponse>(`/v1/brain/search?q=${encodeURIComponent(q)}&limit=50`);
      setSearchHits(res.hits);
      setSearchTotal(res.total);
      setSearchRan(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed.");
    } finally {
      setSearching(false);
    }
  }

  const latestDigest = digests[0] ?? null;

  const recentDays = useMemo(() => {
    const set = new Set<string>([today]);
    for (const d of digests) set.add(d.day);
    for (const l of todayLogs) set.add(l.day);
    for (const m of moneyRecords.slice(0, 20)) set.add(m.day);
    return [...set].sort((a, b) => b.localeCompare(a)).slice(0, 12);
  }, [today, digests, todayLogs, moneyRecords]);

  const availableCurrencies = useMemo(() => {
    const set = new Set<string>(["EGP"]);
    for (const r of moneyRecords) if (r.currency) set.add(r.currency.toUpperCase());
    return [...set];
  }, [moneyRecords]);

  const filteredMoney = useMemo(() => {
    return moneyRecords.filter((r) => {
      if (moneyFilterDir !== "all" && r.direction !== moneyFilterDir) return false;
      if (moneyFilterProj && (r.projectSlug ?? "") !== moneyFilterProj) return false;
      return true;
    });
  }, [moneyRecords, moneyFilterDir, moneyFilterProj]);

  const moneyTotals = useMemo(() => {
    let inMinor = 0;
    let outMinor = 0;
    for (const r of filteredMoney) {
      if ((r.currency || "EGP").toUpperCase() !== chartCurrency.toUpperCase()) continue;
      if (r.direction === "in") inMinor += r.amountMinor;
      else outMinor += r.amountMinor;
    }
    return { inMinor, outMinor, netMinor: inMinor - outMinor };
  }, [filteredMoney, chartCurrency]);

  const moneyByProject = useMemo(() => {
    const map = new Map<string, { slug: string; inMinor: number; outMinor: number }>();
    for (const r of moneyRecords) {
      if ((r.currency || "EGP").toUpperCase() !== chartCurrency.toUpperCase()) continue;
      const slug = r.projectSlug ?? "general";
      const cur = map.get(slug) ?? { slug, inMinor: 0, outMinor: 0 };
      if (r.direction === "in") cur.inMinor += r.amountMinor;
      else cur.outMinor += r.amountMinor;
      map.set(slug, cur);
    }
    const list = [...map.values()].sort((a, b) => (b.inMinor + b.outMinor) - (a.inMinor + a.outMinor));
    const maxTotal = Math.max(100, ...list.map((x) => x.inMinor + x.outMinor));
    return { list, maxTotal };
  }, [moneyRecords, chartCurrency]);

  const adapterCount = brain?.adapters?.length ?? 0;

  return (
    <div className="ds-brain" data-testid="brain-app">
      {/* Header shelf */}
      <header className="ds-brain-topbar">
        <div className="ds-brain-identity">
          <span className="ds-brain-path-pill" title="Canonical on-disk location">
            <BrainLogo size={16} />
            <span>{folderName}/ · .devspace/brain</span>
          </span>
          <span className="ds-brain-band-meta">
            {projects.length} {projects.length === 1 ? "project" : "projects"} · {today}
          </span>
        </div>
        <div className="ds-brain-topbar-right">
          <div className="ds-brain-agents" aria-label="AI agents connected to your personal brain">
            <span className="ds-brain-agent-dot" aria-hidden="true" />
            <span>G3 Code · Devsist · Cursor</span>
            {adapterCount > 0 ? <CheckIcon size={12} /> : null}
          </div>
          <IconButton label="Refresh personal brain" onClick={() => void loadCore(true)}>
            <RefreshIcon size={16} active={refreshing} />
          </IconButton>
        </div>
      </header>

      {/* Primary navigation */}
      <div className="ds-brain-nav">
        <Segmented
          label="Personal brain sections"
          value={tab}
          onChange={(next) => {
            playHaptic("click");
            setTab(next as BrainTab);
            if (next !== "projects") setOpenProject(null);
          }}
          options={[
            { value: "today", label: "Today" },
            { value: "projects", label: `Projects (${projects.length})` },
            { value: "journal", label: "Journal" },
            { value: "money", label: "Money" },
            { value: "search", label: "Search" },
          ]}
        />
        <span className="ds-brain-band-meta">
          {today} · {projects.length} {projects.length === 1 ? "project" : "projects"}
        </span>
      </div>

      {error ? (
        <div className="ds-brain-banner is-error" role="alert">
          <span>{error}</span>
          <button type="button" className="ds-btn" onClick={() => void loadCore(true)}>Retry</button>
        </div>
      ) : null}

      {notice ? (
        <div className="ds-brain-banner is-ok" role="status">
          <span>{notice}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="ds-brain-empty" role="status">
          <strong>Opening {folderName}/…</strong>
          <span>Syncing your projects, daily journal, money ledger, and morning briefing.</span>
        </div>
      ) : (
        <AnimatePresence mode="wait">
          {/* TODAY VIEW */}
          {tab === "today" ? (
            <motion.div
              key="today"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              style={{ display: "flex", flexDirection: "column", gap: "var(--ds-space-4)" }}
            >
              {/* Morning Briefing */}
              <section className="ds-brain-band" aria-label="Morning briefing">
                <div className="ds-brain-band-head">
                  <h3 className="ds-brain-band-title">
                    <SparklesIcon size={16} />
                    Morning briefing
                  </h3>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span className="ds-brain-band-meta">
                      {latestDigest ? `digests/${latestDigest.day}.md` : "Runs daily at 02:00 UTC+2"}
                    </span>
                    <button
                      type="button"
                      className="ds-btn"
                      data-testid="brain-open-devsist"
                      onClick={() => requestOpenLauncherApp({ appId: "openbot", open: { kind: "chat", chatId: "brain-today" } })}
                    >
                      Open Devsist chat
                    </button>
                  </div>
                </div>
                {latestDigest ? (
                  <>
                    <div className="ds-brain-kpis">
                      <div className="ds-brain-kpi">
                        <span className="ds-brain-kpi-label">PRs</span>
                        <span className="ds-brain-kpi-value">{latestDigest.summary.prs.toLocaleString("en-GB")}</span>
                      </div>
                      <div className="ds-brain-kpi">
                        <span className="ds-brain-kpi-label">Work items</span>
                        <span className="ds-brain-kpi-value">{latestDigest.summary.workItems.toLocaleString("en-GB")}</span>
                      </div>
                      <div className="ds-brain-kpi">
                        <span className="ds-brain-kpi-label">Money in</span>
                        <span className="ds-brain-kpi-value is-in">{fmtMoney(latestDigest.summary.moneyInMinor, "EGP")}</span>
                      </div>
                      <div className="ds-brain-kpi">
                        <span className="ds-brain-kpi-label">Money out</span>
                        <span className="ds-brain-kpi-value is-out">{fmtMoney(latestDigest.summary.moneyOutMinor, "EGP")}</span>
                      </div>
                    </div>
                    <BrainMarkdown content={latestDigest.markdown} />
                  </>
                ) : (
                  <div className="ds-brain-empty">
                    <strong>No morning briefing generated yet</strong>
                    <span>
                      Your assistant writes a daily summary to <code>digests/YYYY-MM-DD.md</code> every morning at 02:00 UTC+2 (00:05 UTC), linking your PRs, work done, and finances. Log work below to populate tomorrow&apos;s briefing.
                    </span>
                  </div>
                )}
              </section>

              {/* Quick capture: Log what I did + Record money */}
              <section className="ds-brain-band" aria-label="Quick capture">
                <div className="ds-brain-band-head">
                  <h3 className="ds-brain-band-title">
                    <PlusIcon size={16} />
                    Log what I did
                  </h3>
                  <div style={{ display: "flex", alignItems: "center", gap: "var(--ds-space-2)", flexWrap: "wrap" }}>
                    <span className="ds-brain-append-note">Append-only · writes to daily/{today}.md</span>
                    <button
                      type="button"
                      className="ds-btn"
                      onClick={() => setShowMoneyQuick((v) => !v)}
                    >
                      {showMoneyQuick ? "Hide money form" : "+ Record money"}
                    </button>
                  </div>
                </div>

                <form className="ds-brain-form" onSubmit={(e) => void handleAppendLog(e)}>
                  <div className="ds-brain-form-row">
                    <div className="ds-brain-field is-compact">
                      <label htmlFor="brain-log-project">Project</label>
                      <select
                        id="brain-log-project"
                        className="ds-brain-select"
                        value={logProject}
                        onChange={(e) => setLogProject(e.target.value)}
                      >
                        <option value="">General journal</option>
                        {projects.map((p) => (
                          <option key={p.slug} value={p.slug}>{p.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="ds-brain-field is-compact">
                      <label htmlFor="brain-log-kind">Kind</label>
                      <select
                        id="brain-log-kind"
                        className="ds-brain-select"
                        value={logKind}
                        onChange={(e) => setLogKind(e.target.value as BrainEventKind)}
                      >
                        {LOG_KINDS.map((k) => (
                          <option key={k.value} value={k.value}>{k.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="ds-brain-field is-wide">
                      <label htmlFor="brain-log-body">What did you finish?</label>
                      <input
                        id="brain-log-body"
                        className="ds-input"
                        placeholder="Shipped auth fix, opened PR #42, invoiced client…"
                        value={logBody}
                        onChange={(e) => setLogBody(e.target.value)}
                      />
                    </div>
                    <button type="submit" className="ds-btn is-primary" disabled={logBusy || !logBody.trim()}>
                      {logBusy ? "Appending…" : "Append log"}
                    </button>
                  </div>
                </form>

                {showMoneyQuick ? (
                  <form className="ds-brain-form" onSubmit={(e) => void handleRecordMoney(e)} style={{ paddingTop: "var(--ds-space-3)", borderTop: "1px solid var(--ds-line)" }}>
                    <div className="ds-brain-form-row">
                      <div className="ds-brain-field is-compact">
                        <label htmlFor="brain-qm-dir">Direction</label>
                        <select
                          id="brain-qm-dir"
                          className="ds-brain-select"
                          value={moneyDir}
                          onChange={(e) => setMoneyDir(e.target.value as BrainMoneyDirection)}
                        >
                          <option value="in">Income (in)</option>
                          <option value="out">Cost (out)</option>
                        </select>
                      </div>
                      <div className="ds-brain-field is-compact">
                        <label htmlFor="brain-qm-amt">Amount</label>
                        <input
                          id="brain-qm-amt"
                          className="ds-input"
                          type="number"
                          step="0.01"
                          min="0.01"
                          placeholder="1500"
                          value={moneyAmount}
                          onChange={(e) => setMoneyAmount(e.target.value)}
                        />
                      </div>
                      <div className="ds-brain-field is-compact">
                        <label htmlFor="brain-qm-cur">Currency</label>
                        <select
                          id="brain-qm-cur"
                          className="ds-brain-select"
                          value={moneyCurrency}
                          onChange={(e) => setMoneyCurrency(e.target.value)}
                        >
                          {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                      <div className="ds-brain-field is-compact">
                        <label htmlFor="brain-qm-cat">Category</label>
                        <input
                          id="brain-qm-cat"
                          className="ds-input"
                          placeholder="client, hosting…"
                          value={moneyCategory}
                          onChange={(e) => setMoneyCategory(e.target.value)}
                        />
                      </div>
                      <div className="ds-brain-field is-compact">
                        <label htmlFor="brain-qm-proj">Project</label>
                        <select
                          id="brain-qm-proj"
                          className="ds-brain-select"
                          value={moneyProject}
                          onChange={(e) => setMoneyProject(e.target.value)}
                        >
                          <option value="">General</option>
                          {projects.map((p) => (
                            <option key={p.slug} value={p.slug}>{p.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="ds-brain-field">
                        <label htmlFor="brain-qm-note">Note</label>
                        <input
                          id="brain-qm-note"
                          className="ds-input"
                          placeholder="Optional note"
                          value={moneyNote}
                          onChange={(e) => setMoneyNote(e.target.value)}
                        />
                      </div>
                      <button type="submit" className="ds-btn is-primary" disabled={moneyBusy || !moneyAmount}>
                        {moneyBusy ? "Saving…" : "Save money"}
                      </button>
                    </div>
                  </form>
                ) : null}
              </section>

              {/* Today's Journal */}
              <section className="ds-brain-band" aria-label="Today's journal">
                <div className="ds-brain-band-head">
                  <h3 className="ds-brain-band-title">
                    <ActivityIcon size={16} />
                    Today&apos;s journal ({today})
                  </h3>
                  <span className="ds-brain-band-meta">
                    {shortBrainPath(todayJournal?.path ?? `journal/${today}.md`)} · {todayLogs.length} {todayLogs.length === 1 ? "entry" : "entries"}
                  </span>
                </div>
                {todayLogs.length ? (
                  <div className="ds-brain-list" data-testid="today-log-list">
                    {todayLogs.map((entry) => (
                      <div className="ds-brain-row" key={entry.id}>
                        <div className="ds-brain-row-main">
                          <div className="ds-brain-row-title">
                            <span className="ds-brain-pill is-accent">{entry.kind}</span>
                            {entry.projectSlug ? <span className="ds-brain-pill">{entry.projectSlug}</span> : null}
                            <span className="ds-brain-pill">{entry.source}</span>
                          </div>
                          <div className="ds-brain-row-sub">{entry.body}</div>
                        </div>
                        <div className="ds-brain-row-right">
                          <span title="Append-only log file">{shortBrainPath(entry.path)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="ds-brain-empty">
                    <strong>Nothing logged today yet</strong>
                    <span>Entries you append above — or that G3 Code and Devsist log — appear here and in your daily markdown file.</span>
                  </div>
                )}
                {todayJournal?.markdown?.trim() ? (
                  <details style={{ marginTop: "var(--ds-space-2)" }}>
                    <summary style={{ cursor: "pointer", fontSize: 12, color: "var(--ds-text-2)", fontFamily: "var(--ds-font-mono)" }}>
                      View rendered {shortBrainPath(todayJournal.path)}
                    </summary>
                    <div style={{ marginTop: "var(--ds-space-3)" }}>
                      <BrainMarkdown content={todayJournal.markdown} />
                    </div>
                  </details>
                ) : null}
              </section>
            </motion.div>
          ) : null}

          {/* PROJECTS VIEW */}
          {tab === "projects" && !openProject ? (
            <motion.div
              key="projects-list"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              style={{ display: "flex", flexDirection: "column", gap: "var(--ds-space-4)" }}
            >
              <section className="ds-brain-band" aria-label="Create project">
                <form className="ds-brain-form-row" onSubmit={(e) => void handleCreateProject(e)}>
                  <div className="ds-brain-field is-wide">
                    <label htmlFor="brain-new-project">New project in {folderName}/</label>
                    <input
                      id="brain-new-project"
                      className="ds-input"
                      placeholder="e.g. TailoredTech, DevSpace, Alrehla…"
                      value={newProjName}
                      onChange={(e) => setNewProjName(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="ds-btn is-primary" disabled={creatingProj || !newProjName.trim()}>
                    <PlusIcon size={16} />
                    {creatingProj ? "Creating…" : "New project"}
                  </button>
                </form>
              </section>

              {projects.length ? (
                <div className="ds-brain-list" data-testid="brain-projects-list">
                  {projects.map((p) => (
                    <button
                      type="button"
                      key={p.slug}
                      className="ds-brain-row"
                      onClick={() => void openProjectDetail(p.slug, "overview")}
                    >
                      <div className="ds-brain-row-main">
                        <div className="ds-brain-row-title">
                          <LayersIcon size={16} />
                          <span>{p.name}</span>
                          <span className="ds-brain-pill is-accent">{p.status}</span>
                          <span className="ds-brain-pill">{p.origin}</span>
                        </div>
                        <div className="ds-brain-row-sub">
                          {folderName}/{p.slug}/ · updated {fmtShortDate(p.updatedAt)}
                        </div>
                      </div>
                      <div className="ds-brain-row-right">
                        <ChevronIcon size={16} direction="right" />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="ds-brain-empty">
                  <strong>No projects in {folderName}/ yet</strong>
                  <span>Create a project above to scaffold overview, status, timeline, decisions, finance, and append-only daily logs.</span>
                </div>
              )}
            </motion.div>
          ) : null}

          {/* PROJECT DETAIL VIEW */}
          {tab === "projects" && openProject ? (
            <motion.div
              key={`project-${openProject.slug}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              style={{ display: "flex", flexDirection: "column", gap: "var(--ds-space-4)" }}
              data-testid="brain-project-detail"
            >
              <div className="ds-brain-band">
                <div className="ds-brain-detail-head">
                  <div className="ds-brain-detail-title">
                    <button type="button" className="ds-btn" onClick={() => setOpenProject(null)}>
                      <ChevronIcon size={16} direction="left" />
                      Projects
                    </button>
                    <h3 className="ds-brain-folder-name">{openProject.name}</h3>
                    <span className="ds-brain-path-pill">{folderName}/{openProject.slug}/</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "var(--ds-space-2)" }}>
                    <label htmlFor="brain-proj-status" style={{ fontSize: 11, color: "var(--ds-text-2)" }}>Status</label>
                    <input
                      id="brain-proj-status"
                      className="ds-input"
                      style={{ width: 130 }}
                      value={statusDraft}
                      onChange={(e) => setStatusDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="ds-btn"
                      disabled={savingDoc || statusDraft.trim() === openProject.status}
                      onClick={() => void saveStatusOnly()}
                    >
                      Save status
                    </button>
                  </div>
                </div>

                <div className="ds-brain-subtabs" role="tablist" aria-label="Project documents">
                  {(["overview", "timeline", "decisions", "finance", "daily"] as ProjectSubTab[]).map((st) => (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={projectSubTab === st}
                      key={st}
                      className={`ds-brain-subtab ${projectSubTab === st ? "is-active" : ""}`}
                      onClick={() => {
                        setProjectSubTab(st);
                        setEditingDoc(false);
                      }}
                    >
                      {st === "daily" ? `Daily logs (${projectLogs.length})` : st === "finance" ? `Finance (${projectMoney.length})` : st.charAt(0).toUpperCase() + st.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              {projectSubTab === "overview" || projectSubTab === "timeline" || projectSubTab === "decisions" ? (
                <section className="ds-brain-band">
                  <div className="ds-brain-band-head">
                    <h4 className="ds-brain-band-title">{projectSubTab}.md</h4>
                    {!editingDoc ? (
                      <button type="button" className="ds-btn" onClick={startEditDoc}>Edit {projectSubTab}.md</button>
                    ) : (
                      <div style={{ display: "flex", gap: "var(--ds-space-2)" }}>
                        <button type="button" className="ds-btn" onClick={() => setEditingDoc(false)}>
                          <CloseIcon size={12} /> Cancel
                        </button>
                        <button type="button" className="ds-btn is-primary" disabled={savingDoc} onClick={() => void saveLivingDoc()}>
                          <CheckIcon size={12} /> {savingDoc ? "Saving…" : "Save changes"}
                        </button>
                      </div>
                    )}
                  </div>
                  {editingDoc ? (
                    <textarea
                      className="ds-brain-textarea"
                      aria-label={`Edit ${projectSubTab} markdown`}
                      value={docDraft}
                      onChange={(e) => setDocDraft(e.target.value)}
                    />
                  ) : (
                    <BrainMarkdown
                      content={
                        projectSubTab === "overview"
                          ? openProject.overview
                          : projectSubTab === "timeline"
                            ? openProject.timeline
                            : openProject.decisions
                      }
                    />
                  )}
                </section>
              ) : null}

              {projectSubTab === "finance" ? (
                <section className="ds-brain-band">
                  <div className="ds-brain-band-head">
                    <h4 className="ds-brain-band-title">Project finance</h4>
                    <span className="ds-brain-band-meta">{openProject.slug}/finance/</span>
                  </div>
                  {projectMoney.length ? (
                    <div className="ds-brain-list">
                      {projectMoney.map((r) => (
                        <div className="ds-brain-row" key={r.id}>
                          <div className="ds-brain-row-main">
                            <div className="ds-brain-row-title">
                              <span className={`ds-brain-pill ${r.direction === "in" ? "is-in" : "is-out"}`}>{r.direction === "in" ? "IN" : "OUT"}</span>
                              <span>{r.category}</span>
                            </div>
                            {r.note ? <div className="ds-brain-row-sub">{r.note}</div> : null}
                          </div>
                          <div className="ds-brain-row-right">
                            <span>{r.day}</span>
                            <strong>{fmtMoney(r.amountMinor, r.currency)}</strong>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="ds-brain-empty">
                      <strong>No financial entries for {openProject.name}</strong>
                      <span>Record income or costs for this project from the Money tab or Today&apos;s quick capture.</span>
                    </div>
                  )}
                </section>
              ) : null}

              {projectSubTab === "daily" ? (
                <section className="ds-brain-band">
                  <div className="ds-brain-band-head">
                    <h4 className="ds-brain-band-title">Daily logs</h4>
                    <span className="ds-brain-append-note">Append-only — past entries cannot be rewritten</span>
                  </div>
                  <form className="ds-brain-form-row" onSubmit={(e) => void handleProjectAppendLog(e)}>
                    <div className="ds-brain-field is-compact">
                      <label htmlFor="brain-plog-kind">Kind</label>
                      <select
                        id="brain-plog-kind"
                        className="ds-brain-select"
                        value={projLogKind}
                        onChange={(e) => setProjLogKind(e.target.value as BrainEventKind)}
                      >
                        {LOG_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                      </select>
                    </div>
                    <div className="ds-brain-field is-wide">
                      <label htmlFor="brain-plog-body">Append entry for {openProject.name}</label>
                      <input
                        id="brain-plog-body"
                        className="ds-input"
                        placeholder="Document progress, shipped PRs, or blockers…"
                        value={projLogBody}
                        onChange={(e) => setProjLogBody(e.target.value)}
                      />
                    </div>
                    <button type="submit" className="ds-btn is-primary" disabled={projLogBusy || !projLogBody.trim()}>
                      {projLogBusy ? "Appending…" : "Append"}
                    </button>
                  </form>
                  {projectLogs.length ? (
                    <div className="ds-brain-list" data-testid="project-daily-logs">
                      {projectLogs.map((entry) => (
                        <div className="ds-brain-row" key={entry.id}>
                          <div className="ds-brain-row-main">
                            <div className="ds-brain-row-title">
                              <span className="ds-brain-pill is-accent">{entry.kind}</span>
                              <span className="ds-brain-pill">{entry.day}</span>
                              <span className="ds-brain-pill">{entry.source}</span>
                            </div>
                            <div className="ds-brain-row-sub">{entry.body}</div>
                          </div>
                          <div className="ds-brain-row-right">
                            <span>{shortBrainPath(entry.path)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="ds-brain-empty">
                      <strong>No daily logs yet for {openProject.name}</strong>
                      <span>Append your first entry above to create <code>{openProject.slug}/daily/{today}.md</code>.</span>
                    </div>
                  )}
                </section>
              ) : null}
            </motion.div>
          ) : null}

          {/* JOURNAL TIMELINE VIEW */}
          {tab === "journal" ? (
            <motion.div
              key="journal"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              style={{ display: "flex", flexDirection: "column", gap: "var(--ds-space-4)" }}
            >
              <section className="ds-brain-band" aria-label="Choose journal day">
                <div className="ds-brain-band-head">
                  <h3 className="ds-brain-band-title">Journal timeline</h3>
                  <div style={{ display: "flex", alignItems: "center", gap: "var(--ds-space-2)" }}>
                    <label htmlFor="brain-journal-date" style={{ fontSize: 11, color: "var(--ds-text-2)" }}>Jump to date</label>
                    <input
                      id="brain-journal-date"
                      type="date"
                      className="ds-input"
                      style={{ width: 150 }}
                      value={selectedDay}
                      onChange={(e) => {
                        if (e.target.value) setSelectedDay(e.target.value);
                      }}
                    />
                  </div>
                </div>
                <div className="ds-brain-days" role="group" aria-label="Recent journal days">
                  {recentDays.map((d) => (
                    <button
                      type="button"
                      key={d}
                      className={`ds-brain-day-btn ${selectedDay === d ? "is-active" : ""}`}
                      onClick={() => setSelectedDay(d)}
                    >
                      {d === today ? `${d} (today)` : d}
                    </button>
                  ))}
                </div>
              </section>

              {journalLoading ? (
                <div className="ds-brain-empty"><strong>Loading {selectedDay}…</strong></div>
              ) : (
                <>
                  {dayDigest ? (
                    <section className="ds-brain-band">
                      <div className="ds-brain-band-head">
                        <h4 className="ds-brain-band-title">Briefing for {selectedDay}</h4>
                        <span className="ds-brain-band-meta">{shortBrainPath(dayDigest.path)}</span>
                      </div>
                      <BrainMarkdown content={dayDigest.markdown} />
                    </section>
                  ) : null}

                  <section className="ds-brain-band">
                    <div className="ds-brain-band-head">
                      <h4 className="ds-brain-band-title">journal/{selectedDay}.md</h4>
                      <span className="ds-brain-append-note">Append-only · {dayLogs.length} {dayLogs.length === 1 ? "entry" : "entries"}</span>
                    </div>
                    {dayJournal?.markdown?.trim() ? (
                      <BrainMarkdown content={dayJournal.markdown} />
                    ) : dayLogs.length === 0 ? (
                      <div className="ds-brain-empty">
                        <strong>No journal entries on {selectedDay}</strong>
                        <span>Pick another day above or log work from the Today tab.</span>
                      </div>
                    ) : null}
                    {dayLogs.length ? (
                      <div className="ds-brain-list">
                        {dayLogs.map((entry) => (
                          <div className="ds-brain-row" key={entry.id}>
                            <div className="ds-brain-row-main">
                              <div className="ds-brain-row-title">
                                <span className="ds-brain-pill is-accent">{entry.kind}</span>
                                {entry.projectSlug ? <span className="ds-brain-pill">{entry.projectSlug}</span> : null}
                              </div>
                              <div className="ds-brain-row-sub">{entry.body}</div>
                            </div>
                            <div className="ds-brain-row-right">
                              <span>{shortBrainPath(entry.path)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </section>
                </>
              )}
            </motion.div>
          ) : null}

          {/* MONEY VIEW */}
          {tab === "money" ? (
            <motion.div
              key="money"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              style={{ display: "flex", flexDirection: "column", gap: "var(--ds-space-4)" }}
            >
              <div className="ds-brain-kpis" data-testid="money-kpis">
                <div className="ds-brain-kpi">
                  <span className="ds-brain-kpi-label">Total in ({chartCurrency})</span>
                  <span className="ds-brain-kpi-value is-in">{fmtMoney(moneyTotals.inMinor, chartCurrency)}</span>
                </div>
                <div className="ds-brain-kpi">
                  <span className="ds-brain-kpi-label">Total out ({chartCurrency})</span>
                  <span className="ds-brain-kpi-value is-out">{fmtMoney(moneyTotals.outMinor, chartCurrency)}</span>
                </div>
                <div className="ds-brain-kpi">
                  <span className="ds-brain-kpi-label">Net ({chartCurrency})</span>
                  <span className={`ds-brain-kpi-value ${moneyTotals.netMinor >= 0 ? "is-in" : "is-out"}`}>
                    {fmtMoney(moneyTotals.netMinor, chartCurrency)}
                  </span>
                </div>
                <div className="ds-brain-kpi">
                  <span className="ds-brain-kpi-label">Records</span>
                  <span className="ds-brain-kpi-value">{filteredMoney.length.toLocaleString("en-GB")}</span>
                </div>
              </div>

              <div className="ds-brain-charts-grid">
                <section className="ds-brain-band" aria-label="Daily cashflow chart">
                  <div className="ds-brain-band-head">
                    <h3 className="ds-brain-band-title">Cashflow by day ({chartCurrency})</h3>
                    <div style={{ display: "flex", alignItems: "center", gap: "var(--ds-space-2)" }}>
                      {availableCurrencies.length > 1 ? (
                        <select
                          aria-label="Chart currency"
                          className="ds-brain-select"
                          style={{ width: 92, padding: "4px 8px" }}
                          value={chartCurrency}
                          onChange={(e) => setChartCurrency(e.target.value)}
                        >
                          {availableCurrencies.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      ) : null}
                      <span className="ds-brain-legend">
                        <span><i className="ds-brain-legend-dot is-in" aria-hidden="true" />In</span>
                        <span><i className="ds-brain-legend-dot is-out" aria-hidden="true" />Out</span>
                      </span>
                    </div>
                  </div>
                  <MoneyCashflowChart records={filteredMoney} currency={chartCurrency} />
                </section>

                <section className="ds-brain-band" aria-label="Cashflow by project">
                  <div className="ds-brain-band-head">
                    <h3 className="ds-brain-band-title">By project ({chartCurrency})</h3>
                    <span className="ds-brain-band-meta">Income & costs</span>
                  </div>
                  {moneyByProject.list.length ? (
                    <div className="ds-brain-prop-list">
                      {moneyByProject.list.map((item) => {
                        const inPct = Math.round((item.inMinor / moneyByProject.maxTotal) * 100);
                        const outPct = Math.round((item.outMinor / moneyByProject.maxTotal) * 100);
                        const net = item.inMinor - item.outMinor;
                        return (
                          <div className="ds-brain-prop-item" key={item.slug}>
                            <div className="ds-brain-prop-head">
                              <strong>{item.slug}</strong>
                              <span style={{ fontFamily: "var(--ds-font-mono)", color: "var(--ds-text-2)" }}>
                                {fmtMoney(net, chartCurrency)}
                              </span>
                            </div>
                            <div className="ds-brain-prop-track" aria-hidden="true">
                              {inPct > 0 ? <div className="ds-brain-prop-fill-in" style={{ width: `${inPct}%` }} /> : null}
                              {outPct > 0 ? <div className="ds-brain-prop-fill-out" style={{ width: `${outPct}%` }} /> : null}
                            </div>
                            <div className="ds-brain-prop-sub">
                              <span>In {fmtMoney(item.inMinor, chartCurrency, true)}</span>
                              <span>Out {fmtMoney(item.outMinor, chartCurrency, true)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="ds-brain-empty">
                      <strong>No project breakdown yet</strong>
                      <span>Assign money records to a project to compare income and costs per project.</span>
                    </div>
                  )}
                </section>
              </div>

              {/* Record money form */}
              <section className="ds-brain-band" aria-label="Record money entry">
                <div className="ds-brain-band-head">
                  <h3 className="ds-brain-band-title">
                    <PlusIcon size={16} />
                    Record income or cost
                  </h3>
                  <span className="ds-brain-band-meta">Appends to finance.md &amp; project finance/</span>
                </div>
                <form className="ds-brain-form-row" onSubmit={(e) => void handleRecordMoney(e)}>
                  <div className="ds-brain-field is-compact">
                    <label htmlFor="brain-m-dir">Direction</label>
                    <select id="brain-m-dir" className="ds-brain-select" value={moneyDir} onChange={(e) => setMoneyDir(e.target.value as BrainMoneyDirection)}>
                      <option value="in">Income (in)</option>
                      <option value="out">Cost (out)</option>
                    </select>
                  </div>
                  <div className="ds-brain-field is-compact">
                    <label htmlFor="brain-m-amt">Amount</label>
                    <input id="brain-m-amt" className="ds-input" type="number" step="0.01" min="0.01" placeholder="3000" value={moneyAmount} onChange={(e) => setMoneyAmount(e.target.value)} />
                  </div>
                  <div className="ds-brain-field is-compact">
                    <label htmlFor="brain-m-cur">Currency</label>
                    <select id="brain-m-cur" className="ds-brain-select" value={moneyCurrency} onChange={(e) => setMoneyCurrency(e.target.value)}>
                      {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="ds-brain-field is-compact">
                    <label htmlFor="brain-m-cat">Category</label>
                    <input id="brain-m-cat" className="ds-input" placeholder="client, hosting…" value={moneyCategory} onChange={(e) => setMoneyCategory(e.target.value)} />
                  </div>
                  <div className="ds-brain-field is-compact">
                    <label htmlFor="brain-m-proj">Project</label>
                    <select id="brain-m-proj" className="ds-brain-select" value={moneyProject} onChange={(e) => setMoneyProject(e.target.value)}>
                      <option value="">General</option>
                      {projects.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
                    </select>
                  </div>
                  <div className="ds-brain-field">
                    <label htmlFor="brain-m-note">Note</label>
                    <input id="brain-m-note" className="ds-input" placeholder="Invoice or receipt note" value={moneyNote} onChange={(e) => setMoneyNote(e.target.value)} />
                  </div>
                  <button type="submit" className="ds-btn is-primary" disabled={moneyBusy || !moneyAmount}>
                    {moneyBusy ? "Recording…" : "Record"}
                  </button>
                </form>
              </section>

              {/* Ledger */}
              <section className="ds-brain-band" aria-label="Money ledger">
                <div className="ds-brain-band-head">
                  <h3 className="ds-brain-band-title">Ledger</h3>
                  <div style={{ display: "flex", gap: "var(--ds-space-2)", flexWrap: "wrap" }}>
                    <select
                      aria-label="Filter direction"
                      className="ds-brain-select"
                      style={{ width: 120, padding: "4px 8px" }}
                      value={moneyFilterDir}
                      onChange={(e) => setMoneyFilterDir(e.target.value as "all" | "in" | "out")}
                    >
                      <option value="all">All directions</option>
                      <option value="in">Income only</option>
                      <option value="out">Costs only</option>
                    </select>
                    <select
                      aria-label="Filter project"
                      className="ds-brain-select"
                      style={{ width: 150, padding: "4px 8px" }}
                      value={moneyFilterProj}
                      onChange={(e) => setMoneyFilterProj(e.target.value)}
                    >
                      <option value="">All projects</option>
                      {projects.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
                    </select>
                  </div>
                </div>
                {filteredMoney.length ? (
                  <div className="ds-brain-list" data-testid="money-ledger">
                    {filteredMoney.map((r) => (
                      <div className="ds-brain-row" key={r.id}>
                        <div className="ds-brain-row-main">
                          <div className="ds-brain-row-title">
                            <span className={`ds-brain-pill ${r.direction === "in" ? "is-in" : "is-out"}`}>
                              {r.direction === "in" ? "IN" : "OUT"}
                            </span>
                            <span>{r.category}</span>
                            {r.projectSlug ? <span className="ds-brain-pill">{r.projectSlug}</span> : null}
                          </div>
                          {r.note ? <div className="ds-brain-row-sub">{r.note}</div> : null}
                        </div>
                        <div className="ds-brain-row-right">
                          <span>{r.day}</span>
                          <strong>{fmtMoney(r.amountMinor, r.currency)}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="ds-brain-empty">
                    <strong>No money records match these filters</strong>
                    <span>Record your first income or cost entry above.</span>
                  </div>
                )}
              </section>
            </motion.div>
          ) : null}

          {/* SEARCH VIEW */}
          {tab === "search" ? (
            <motion.div
              key="search"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              style={{ display: "flex", flexDirection: "column", gap: "var(--ds-space-4)" }}
            >
              <section className="ds-brain-band" aria-label="Search personal brain">
                <form className="ds-brain-form-row" onSubmit={(e) => void runSearch(e)}>
                  <div className="ds-brain-field is-wide">
                    <label htmlFor="brain-search-input">Search projects, daily logs, and notes in {folderName}/</label>
                    <input
                      id="brain-search-input"
                      className="ds-input"
                      placeholder="Search by keyword, PR number, decision, or project…"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="ds-btn is-primary" disabled={searching || !searchQuery.trim()}>
                    <SearchIcon size={16} />
                    {searching ? "Searching…" : "Search"}
                  </button>
                </form>
              </section>

              {searchRan ? (
                searchHits.length ? (
                  <section className="ds-brain-band">
                    <div className="ds-brain-band-head">
                      <h3 className="ds-brain-band-title">Results</h3>
                      <span className="ds-brain-band-meta">{searchTotal.toLocaleString("en-GB")} {searchTotal === 1 ? "match" : "matches"}</span>
                    </div>
                    <div className="ds-brain-list" data-testid="brain-search-results">
                      {searchHits.map((hit) => (
                        <button
                          type="button"
                          key={`${hit.kind}-${hit.id}`}
                          className="ds-brain-row"
                          onClick={() => {
                            if (hit.kind === "project" && hit.projectSlug) {
                              setTab("projects");
                              void openProjectDetail(hit.projectSlug, "overview");
                            } else if (hit.day) {
                              setSelectedDay(hit.day);
                              setTab("journal");
                            } else if (hit.projectSlug) {
                              setTab("projects");
                              void openProjectDetail(hit.projectSlug, "daily");
                            }
                          }}
                        >
                          <div className="ds-brain-row-main">
                            <div className="ds-brain-row-title">
                              <span className="ds-brain-pill is-accent">{hit.kind}</span>
                              <span>{hit.title}</span>
                              {hit.day ? <span className="ds-brain-pill">{hit.day}</span> : null}
                            </div>
                            <div className="ds-brain-row-sub">{hit.snippet}</div>
                          </div>
                          <div className="ds-brain-row-right">
                            <span>{shortBrainPath(hit.path)}</span>
                            <ChevronIcon size={16} direction="right" />
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                ) : (
                  <div className="ds-brain-empty">
                    <strong>No matches for &ldquo;{searchQuery}&rdquo;</strong>
                    <span>Try a broader keyword or project name.</span>
                  </div>
                )
              ) : (
                <div className="ds-brain-empty">
                  <strong>Search across {folderName}/</strong>
                  <span>Queries your Postgres-indexed projects and append-only daily logs in milliseconds.</span>
                </div>
              )}
            </motion.div>
          ) : null}
        </AnimatePresence>
      )}
    </div>
  );
}
