import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CloseIcon, SearchIcon, SparklesIcon } from "../icons/animated/index.js";

export type CommandCategory = "all" | "apps" | "actions" | "files" | "marketplace" | "skills" | "brain" | "studio";

export type CommandSearchItem = {
  id: string;
  category: Exclude<CommandCategory, "all">;
  title: string;
  subtitle?: string;
  badge?: string;
  keywords?: string;
  icon?: ReactNode;
  onSelect: () => void;
};

export type CommandSearchProvider = {
  id: string;
  category: Exclude<CommandCategory, "all">;
  label: string;
  search: (query: string, signal: AbortSignal) => Promise<CommandSearchItem[]>;
};

export type CommandPaletteProps = {
  open: boolean;
  onClose: () => void;
  staticItems: CommandSearchItem[];
  providers?: CommandSearchProvider[];
};

const CATEGORY_LABELS: Array<{ id: CommandCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "apps", label: "Apps" },
  { id: "actions", label: "Actions" },
  { id: "files", label: "Files" },
  { id: "marketplace", label: "Marketplace" },
  { id: "skills", label: "Skills" },
  { id: "brain", label: "Brain" },
  { id: "studio", label: "Studio" },
];

function scoreItem(item: CommandSearchItem, q: string): number {
  if (!q) return 1;
  const hay = `${item.title} ${item.subtitle ?? ""} ${item.badge ?? ""} ${item.keywords ?? ""}`.toLowerCase();
  const title = item.title.toLowerCase();
  if (title === q) return 100;
  if (title.startsWith(q)) return 80;
  if (title.includes(q)) return 60;
  if (hay.includes(q)) return 40;
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => hay.includes(w))) return 30;
  return 0;
}

export function CommandPalette(props: CommandPaletteProps) {
  const { open, onClose, staticItems, providers } = props;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CommandCategory>("all");
  const [remoteItems, setRemoteItems] = useState<CommandSearchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCategory("all");
    setActiveIndex(0);
    const id = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  // Fetch remote providers only when palette is open (debounced, abortable, zero idle traffic)
  useEffect(() => {
    if (!open || !providers?.length) {
      setRemoteItems([]);
      setLoading(false);
      return;
    }
    const q = query.trim();
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const activeProviders =
          category === "all" ? providers : providers.filter((p) => p.category === category);
        const settled = await Promise.allSettled(
          activeProviders.map((p) => p.search(q, controller.signal)),
        );
        if (controller.signal.aborted) return;
        const collected: CommandSearchItem[] = [];
        for (const res of settled) {
          if (res.status === "fulfilled" && Array.isArray(res.value)) {
            collected.push(...res.value);
          }
        }
        setRemoteItems(collected);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, q ? 160 : 60);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, category, providers]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const combined = [...staticItems, ...remoteItems];
    const filtered =
      category === "all" ? combined : combined.filter((item) => item.category === category);
    if (!q) return filtered.slice(0, 40);
    return filtered
      .map((item) => ({ item, score: scoreItem(item, q) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.item)
      .slice(0, 40);
  }, [staticItems, remoteItems, query, category]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, category, items.length]);

  const runItem = useCallback(
    (item: CommandSearchItem | undefined) => {
      if (!item) return;
      onClose();
      item.onSelect();
    },
    [onClose],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((cur) => (items.length ? (cur + 1) % items.length : 0));
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((cur) => (items.length ? (cur - 1 + items.length) % items.length : 0));
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        runItem(items[activeIndex]);
      }
    },
    [items, activeIndex, onClose, runItem],
  );

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-cmdk-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  if (!open) return null;

  const availableCategories = CATEGORY_LABELS.filter((c) => {
    if (c.id === "all" || c.id === "apps" || c.id === "actions") return true;
    return Boolean(providers?.some((p) => p.category === c.id));
  });

  return (
    <div
      className="ds-cmdk-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="ds-cmdk"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={onKeyDown}
      >
        <div className="ds-cmdk-head">
          <span className="ds-cmdk-search-icon" aria-hidden="true">
            <SearchIcon size={16} />
          </span>
          <input
            ref={inputRef}
            type="text"
            className="ds-cmdk-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search apps, files, skills, Brain, Studio, or actions…"
            aria-label="Search commands and workspace"
            aria-controls="ds-cmdk-listbox"
            aria-activedescendant={items[activeIndex] ? `ds-cmdk-opt-${activeIndex}` : undefined}
          />
          {loading ? <span className="ds-cmdk-status" aria-live="polite">Searching…</span> : null}
          <button type="button" className="ds-cmdk-close" aria-label="Close command palette" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="ds-cmdk-tabs" role="tablist" aria-label="Search scope">
          {availableCategories.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={category === c.id}
              className={`ds-cmdk-tab${category === c.id ? " is-active" : ""}`}
              onClick={() => setCategory(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div id="ds-cmdk-listbox" ref={listRef} className="ds-cmdk-list" role="listbox" aria-label="Search results">
          {items.length === 0 ? (
            <div className="ds-cmdk-empty">
              <SparklesIcon size={16} />
              <span>{loading ? "Searching your workspace…" : `No matches for "${query.trim()}"`}</span>
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                id={`ds-cmdk-opt-${idx}`}
                data-cmdk-index={idx}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`ds-cmdk-item${idx === activeIndex ? " is-active" : ""}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => runItem(item)}
              >
                <span className="ds-cmdk-item-icon" aria-hidden="true">
                  {item.icon ?? <SparklesIcon size={16} />}
                </span>
                <span className="ds-cmdk-item-text">
                  <strong>{item.title}</strong>
                  {item.subtitle ? <small>{item.subtitle}</small> : null}
                </span>
                <span className="ds-cmdk-item-badge">{item.badge ?? item.category}</span>
              </button>
            ))
          )}
        </div>

        <footer className="ds-cmdk-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
          <span><kbd>Enter</kbd> Open</span>
          <span><kbd>Esc</kbd> Close</span>
        </footer>
      </div>
    </div>
  );
}
