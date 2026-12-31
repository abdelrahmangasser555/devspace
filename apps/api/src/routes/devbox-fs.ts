import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { requireUser } from "../session.js";
import type { AppContext } from "../context.js";

/**
 * DevBox file system for the Explorer.
 *
 * Each user gets a sandboxed workspace root on the API host:
 *   $DEVSPACE_WORKSPACE_ROOT/<userId>/workspaces/...
 * (defaults to <os tmp>/devspace-workspaces). Every path is resolved inside
 * that root; traversal (..), absolute escapes, NUL bytes and symlink escapes
 * are rejected. Projects are the top-level folders and are seeded with
 * realistic trees for bbs, fitness-coach and devspace.
 */

const MAX_FILE_BYTES = 512 * 1024;
const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
const MAX_NAME = 120;

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico"]);
const VIDEO_EXT = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);
const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  ico: "image/x-icon",
  mp4: "video/mp4",
  webm: "video/webm",
  ogg: "video/ogg",
  mov: "video/quicktime",
  m4v: "video/mp4",
};

function previewKindFor(name: string): "image" | "video" | "text" | "binary" {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (IMAGE_EXT.has(ext)) return "image";
  if (VIDEO_EXT.has(ext)) return "video";
  return "text";
}

function mimeFor(name: string): string {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return MIME[ext] ?? "application/octet-stream";
}

type Kind = "project" | "folder" | "file";

export type FsEntry = {
  name: string;
  path: string;
  kind: Kind;
  size: number;
  updatedAt: string;
  extension: string | null;
  language: string | null;
  childCount?: number;
  branch?: string | null;
  dirtyFiles?: number;
  containerState?: string;
  repoUrl?: string | null;
};

const LANG: Record<string, string> = {
  ts: "typescript", tsx: "tsx", js: "javascript", jsx: "jsx", mjs: "javascript", cjs: "javascript",
  json: "json", md: "markdown", css: "css", scss: "scss", html: "html", yml: "yaml", yaml: "yaml",
  toml: "toml", rs: "rust", go: "go", py: "python", sh: "shell", sql: "sql", svg: "svg", txt: "text",
  env: "dotenv", example: "dotenv", lock: "lock",
};

function languageFor(name: string): { extension: string | null; language: string | null } {
  if (name.startsWith(".env")) return { extension: "env", language: "dotenv" };
  if (name === ".gitignore" || name === ".npmrc") return { extension: null, language: "text" };
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : null;
  return { extension: ext, language: ext ? (LANG[ext] ?? "text") : null };
}

function baseRoot(): string {
  return process.env.DEVSPACE_WORKSPACE_ROOT ?? path.join(os.tmpdir(), "devspace-workspaces");
}

function userRoot(userId: string): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(baseRoot(), safe, "workspaces");
}

class FsError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Normalise a virtual path like "/devspace/apps" into segments. */
function segmentsOf(input: unknown): string[] {
  const raw = typeof input === "string" ? input : "";
  if (raw.includes("\0")) throw new FsError(400, "Invalid path.");
  const parts = raw.split("/").filter((p) => p.length > 0 && p !== ".");
  for (const part of parts) {
    if (part === ".." || part.includes("\\") || part.length > MAX_NAME) throw new FsError(400, "Path escapes the workspace root.");
  }
  return parts;
}

function virtualPath(parts: string[]): string {
  return "/" + parts.join("/");
}

async function resolveInside(root: string, parts: string[]): Promise<string> {
  const target = path.resolve(root, ...parts);
  const rel = path.relative(root, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new FsError(400, "Path escapes the workspace root.");
  // Reject symlinks anywhere along the path so links cannot escape the sandbox.
  let cursor = root;
  for (const part of parts) {
    cursor = path.join(cursor, part);
    try {
      const st = await fs.lstat(cursor);
      if (st.isSymbolicLink()) throw new FsError(400, "Symbolic links are not allowed.");
    } catch (err) {
      if (err instanceof FsError) throw err;
      break; // does not exist yet
    }
  }
  return target;
}

function validName(name: unknown): string {
  if (typeof name !== "string") throw new FsError(400, "Name is required.");
  const trimmed = name.trim();
  if (!trimmed || trimmed === "." || trimmed === ".." || /[\/\\]/.test(trimmed) || trimmed.includes("\0") || trimmed.length > MAX_NAME) {
    throw new FsError(400, "Use a simple file or folder name without slashes.");
  }
  return trimmed;
}

interface Seed {
  [name: string]: string | Seed;
}

const PKG = (name: string, deps: Record<string, string> = {}) =>
  JSON.stringify({ name, private: true, version: "0.1.0", scripts: { dev: "vite", build: "tsc -b && vite build", test: "vitest run" }, dependencies: deps }, null, 2) + "\n";

const PROJECT_SEEDS: Record<string, Seed> = {
  bbs: {
    apps: {
      web: {
        src: {
          "main.tsx": 'import { createRoot } from "react-dom/client";\nimport { App } from "./App";\n\ncreateRoot(document.getElementById("root")!).render(<App />);\n',
          "App.tsx": 'import { BoardList } from "./components/BoardList";\n\nexport function App() {\n  return (\n    <main className="bbs">\n      <h1>BBS</h1>\n      <BoardList />\n    </main>\n  );\n}\n',
          components: {
            "BoardList.tsx": 'export function BoardList() {\n  const boards = ["/dev/", "/art/", "/meta/"];\n  return (\n    <ul>\n      {boards.map((b) => (\n        <li key={b}>{b}</li>\n      ))}\n    </ul>\n  );\n}\n',
          },
          "styles.css": ":root {\n  --bg: #0b0d12;\n  --fg: #e8ecf4;\n}\n\nbody {\n  background: var(--bg);\n  color: var(--fg);\n}\n",
        },
        "index.html": '<!doctype html>\n<html>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>\n',
        "package.json": PKG("@bbs/web", { react: "^19.1.0", "react-dom": "^19.1.0" }),
      },
      api: {
        src: {
          "server.ts": 'import Fastify from "fastify";\n\nconst app = Fastify();\napp.get("/health", async () => ({ ok: true }));\nawait app.listen({ port: 4000 });\n',
          routes: { "threads.ts": "export function threadRoutes() {\n  // list, create and reply to threads\n}\n" },
        },
        "package.json": PKG("@bbs/api", { fastify: "^5.0.0" }),
      },
    },
    docs: { "architecture.md": "# BBS architecture\n\nWeb client, API and Postgres.\n" },
    "README.md": "# BBS\n\nA bulletin board app.\n\n## Getting started\n\n```bash\npnpm install\npnpm dev\n```\n",
    "package.json": PKG("bbs"),
    ".env.example": "DATABASE_URL=postgres://localhost:5432/bbs\nSESSION_SECRET=change-me\n",
    ".gitignore": "node_modules\ndist\n.env\n",
  },
  "fitness-coach": {
    apps: {
      mobile: {
        src: {
          "App.tsx": 'import { WorkoutPlan } from "./screens/WorkoutPlan";\n\nexport default function App() {\n  return <WorkoutPlan />;\n}\n',
          screens: {
            "WorkoutPlan.tsx": "export function WorkoutPlan() {\n  return null; // weekly plan view\n}\n",
            "Progress.tsx": "export function Progress() {\n  return null; // charts and streaks\n}\n",
          },
        },
        "package.json": PKG("@fitness/mobile", { react: "^19.1.0" }),
      },
    },
    packages: {
      plans: { src: { "generate.ts": "export function generatePlan(goal: string, days: number) {\n  return { goal, days, sessions: [] };\n}\n" } },
    },
    docs: { "roadmap.md": "# Roadmap\n\n- Coach chat\n- Shared plans with Jojo\n" },
    "README.md": "# fitness-coach\n\nPersonal training plans and progress tracking.\n",
    "package.json": PKG("fitness-coach"),
    ".env.example": "EXPO_PUBLIC_API_URL=http://localhost:4000\n",
  },
  devspace: {
    apps: {
      api: {
        src: {
          "app.ts": "// Fastify app: sign-in, users, roles, servers, analytics.\nexport {};\n",
          routes: {
            "desktop.ts": "// Desktop routes for the dev-box and admin desktop.\nexport {};\n",
            "users.ts": "// User management routes.\nexport {};\n",
          },
        },
        "package.json": PKG("@devspace/api", { fastify: "^5.0.0" }),
      },
      "dev-box": {
        src: {
          "App.tsx": "// DevSpace dev-box desktop shell.\nexport {};\n",
          "desktop-apps.tsx": "// Explorer, Usage, Connections and Settings.\nexport {};\n",
        },
        "package.json": PKG("@devspace/dev-box"),
      },
      "admin-desktop": { src: { "App.tsx": "// DevSpace admin desktop shell.\nexport {};\n" }, "package.json": PKG("@devspace/admin-desktop") },
    },
    packages: {
      ui: { src: { "index.ts": "// Shared desktop shell UI.\nexport {};\n", theme: { "sketchbook.ts": "// Sketchbook theme tokens.\nexport {};\n" } } },
      contracts: { src: { "index.ts": "export const PLATFORM_VERSION = \"0.1.0\";\n" } },
    },
    docs: {
      "roadmap.md": "# Roadmap\n\n1. Desktop shell\n2. RBAC\n3. Cluster installer\n",
      "architecture.md": "# Architecture\n\nAPI, AI proxy, MCP gateway, desktop apps.\n",
    },
    "README.md": "# DevSpace\n\nA self-hosted devbox. Each user gets a remote box on our Linux PCs.\n",
    "package.json": PKG("devspace"),
    ".env.example": "DATABASE_URL=postgres://devspace:devspace@127.0.0.1:5432/devspace\nAPI_PORT=3001\n",
    ".gitignore": "node_modules\ndist\n.env\n",
  },
};

async function writeSeed(dir: string, seed: Seed) {
  await fs.mkdir(dir, { recursive: true });
  for (const [name, value] of Object.entries(seed)) {
    const target = path.join(dir, name);
    if (typeof value === "string") await fs.writeFile(target, value, "utf8");
    else await writeSeed(target, value);
  }
}

async function ensureUserRoot(pool: AppContext["pool"], userId: string) {
  const root = userRoot(userId);
  await fs.mkdir(root, { recursive: true });
  let names = ["devspace", "fitness-coach", "bbs"];
  try {
    const rows = await pool.query(`SELECT name FROM devbox_workspaces WHERE user_id = $1`, [userId]);
    const fromDb = rows.rows.map((r: { name: string }) => String(r.name)).filter((n) => n && !/[\/\\]/.test(n) && n !== "..");
    if (fromDb.length) names = Array.from(new Set([...fromDb, ...names]));
  } catch {
    /* table may not exist in partial setups */
  }
  for (const name of names) {
    const dir = path.join(root, name);
    try {
      await fs.stat(dir);
    } catch {
      const seed = PROJECT_SEEDS[name] ?? {
        src: { "index.ts": `// ${name}\nexport {};\n` },
        "README.md": `# ${name}\n\nNew workspace.\n`,
        "package.json": PKG(name),
        ".env.example": "",
      };
      await writeSeed(dir, seed);
    }
  }
  await ensurePreviewMedia(root);
  return root;
}

async function ensurePreviewMedia(root: string) {
  const mediaDir = path.join(root, "bbs", "media");
  await fs.mkdir(mediaDir, { recursive: true });
  const assetDir = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..", "preview-media");
  for (const name of ["poster.png", "clip.mp4"]) {
    const target = path.join(mediaDir, name);
    try {
      await fs.stat(target);
    } catch {
      const source = path.join(assetDir, name);
      try {
        await fs.copyFile(source, target);
      } catch {
        /* preview assets are optional in partial checkouts */
      }
    }
  }
}

async function projectMeta(pool: AppContext["pool"], userId: string) {
  const map = new Map<string, { branch: string | null; dirtyFiles: number; containerState: string; repoUrl: string | null }>();
  try {
    const rows = await pool.query(`SELECT name, repo_url, branch, dirty_files, container_state FROM devbox_workspaces WHERE user_id = $1`, [userId]);
    for (const r of rows.rows) {
      map.set(String(r.name), {
        branch: r.branch ?? null,
        dirtyFiles: Number(r.dirty_files ?? 0),
        containerState: String(r.container_state ?? "stopped"),
        repoUrl: r.repo_url ?? null,
      });
    }
  } catch {
    /* ignore */
  }
  return map;
}

async function listDir(root: string, parts: string[], meta: Awaited<ReturnType<typeof projectMeta>>): Promise<FsEntry[]> {
  const dir = await resolveInside(root, parts);
  let st;
  try {
    st = await fs.stat(dir);
  } catch {
    throw new FsError(404, "Folder not found.");
  }
  if (!st.isDirectory()) throw new FsError(400, "That path is a file.");
  const dirents = await fs.readdir(dir, { withFileTypes: true });
  const entries: FsEntry[] = [];
  for (const d of dirents) {
    if (d.isSymbolicLink()) continue;
    const full = path.join(dir, d.name);
    const s = await fs.stat(full);
    const childParts = [...parts, d.name];
    const isDir = s.isDirectory();
    const kind: Kind = isDir ? (parts.length === 0 ? "project" : "folder") : "file";
    const lang = isDir ? { extension: null, language: null } : languageFor(d.name);
    const entry: FsEntry = {
      name: d.name,
      path: virtualPath(childParts),
      kind,
      size: isDir ? 0 : s.size,
      updatedAt: s.mtime.toISOString(),
      extension: lang.extension,
      language: lang.language,
    };
    if (isDir) entry.childCount = (await fs.readdir(full)).length;
    if (kind === "project") {
      const m = meta.get(d.name);
      entry.branch = m?.branch ?? "main";
      entry.dirtyFiles = m?.dirtyFiles ?? 0;
      entry.containerState = m?.containerState ?? "stopped";
      entry.repoUrl = m?.repoUrl ?? null;
    }
    entries.push(entry);
  }
  const order: Record<Kind, number> = { project: 0, folder: 0, file: 1 };
  entries.sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return entries;
}

async function treeOf(root: string, parts: string[], depth: number): Promise<Array<{ name: string; path: string; kind: Kind; children?: unknown[] }>> {
  if (depth <= 0) return [];
  const dir = await resolveInside(root, parts);
  const dirents = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const out: Array<{ name: string; path: string; kind: Kind; children?: unknown[] }> = [];
  for (const d of dirents) {
    if (!d.isDirectory() || d.isSymbolicLink()) continue;
    const childParts = [...parts, d.name];
    out.push({
      name: d.name,
      path: virtualPath(childParts),
      kind: parts.length === 0 ? "project" : "folder",
      children: await treeOf(root, childParts, depth - 1),
    });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

export function registerDevboxFsRoutes({ app, pool, auth }: AppContext) {
  const prefixes = ["/v1/devbox/fs", "/api/devbox/fs"];

  async function context(request: Parameters<typeof requireUser>[2], reply: Parameters<typeof requireUser>[3]) {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return null;
    const root = await ensureUserRoot(pool, user.id);
    return { user, root };
  }

  function fail(reply: { code: (n: number) => { send: (b: unknown) => unknown } }, err: unknown) {
    if (err instanceof FsError) return reply.code(err.status).send({ error: err.message });
    throw err;
  }

  for (const prefix of prefixes) {
    const list = async (request: any, reply: any) => {
      const ctx = await context(request, reply);
      if (!ctx) return;
      try {
        const parts = segmentsOf((request.query as { path?: string }).path ?? "/");
        const meta = await projectMeta(pool, ctx.user.id);
        const entries = await listDir(ctx.root, parts, meta);
        const projects = (await listDir(ctx.root, [], meta)).filter((e) => e.kind === "project");
        return { path: virtualPath(parts), entries, projects, root: "/workspaces" };
      } catch (err) {
        return fail(reply, err);
      }
    };
    app.get(prefix, list);
    app.get(`${prefix}/list`, list);

    app.get(`${prefix}/tree`, async (request: any, reply: any) => {
      const ctx = await context(request, reply);
      if (!ctx) return;
      try {
        const q = request.query as { path?: string; depth?: string };
        const parts = segmentsOf(q.path ?? "/");
        const depth = Math.max(1, Math.min(6, Number(q.depth ?? 3) || 3));
        return { path: virtualPath(parts), tree: await treeOf(ctx.root, parts, depth) };
      } catch (err) {
        return fail(reply, err);
      }
    });

    app.get(`${prefix}/file`, async (request: any, reply: any) => {
      const ctx = await context(request, reply);
      if (!ctx) return;
      try {
        const parts = segmentsOf((request.query as { path?: string }).path ?? "");
        if (!parts.length) throw new FsError(400, "File path is required.");
        const target = await resolveInside(ctx.root, parts);
        const st = await fs.stat(target).catch(() => null);
        if (!st) throw new FsError(404, "File not found.");
        if (!st.isFile()) throw new FsError(400, "That path is a folder.");
        const name = parts[parts.length - 1]!;
        const kind = previewKindFor(name);
        const media = kind === "image" || kind === "video";
        if (st.size > (media ? MAX_MEDIA_BYTES : MAX_FILE_BYTES)) throw new FsError(413, "File is too large to preview.");
        const buf = await fs.readFile(target);
        const binary = media || buf.subarray(0, 8000).includes(0);
        const lang = languageFor(name);
        return {
          path: virtualPath(parts),
          name,
          size: st.size,
          updatedAt: st.mtime.toISOString(),
          binary,
          previewKind: media ? kind : binary ? "binary" : "text",
          mime: media ? mimeFor(name) : binary ? "application/octet-stream" : "text/plain",
          content: binary && !media ? "" : media ? "" : buf.toString("utf8"),
          contentBase64: media ? buf.toString("base64") : undefined,
          ...lang,
        };
      } catch (err) {
        return fail(reply, err);
      }
    });

    app.post(`${prefix}/mkdir`, async (request: any, reply: any) => {
      const ctx = await context(request, reply);
      if (!ctx) return;
      try {
        const body = (request.body ?? {}) as { path?: string; name?: string };
        const parent = segmentsOf(body.path ?? "/");
        const parts = body.name !== undefined ? [...parent, validName(body.name)] : parent;
        if (!parts.length) throw new FsError(400, "Folder path is required.");
        const parentDir = await resolveInside(ctx.root, parts.slice(0, -1));
        if (!(await fs.stat(parentDir).catch(() => null))?.isDirectory()) throw new FsError(404, "Parent folder not found.");
        const target = await resolveInside(ctx.root, parts);
        if (await fs.stat(target).catch(() => null)) throw new FsError(409, "Something with that name already exists.");
        await fs.mkdir(target);
        if (parts.length === 1 && !parts[0].startsWith(".")) {
          try {
            const { autoCreateProjectFromWorkspace } = await import("../brain/workspace.js");
            await autoCreateProjectFromWorkspace(pool, ctx.user, parts[0]);
          } catch {
            // brain scaffold is best-effort; Explorer mkdir still succeeds
          }
        }
        return reply.code(201).send({ entry: { name: parts[parts.length - 1], path: virtualPath(parts), kind: parts.length === 1 ? "project" : "folder" } });
      } catch (err) {
        return fail(reply, err);
      }
    });

    app.post(`${prefix}/file`, async (request: any, reply: any) => {
      const ctx = await context(request, reply);
      if (!ctx) return;
      try {
        const body = (request.body ?? {}) as { path?: string; name?: string; content?: string; createOnly?: boolean };
        const base = segmentsOf(body.path ?? "");
        const parts = body.name !== undefined ? [...base, validName(body.name)] : base;
        if (!parts.length) throw new FsError(400, "File path is required.");
        const content = typeof body.content === "string" ? body.content : "";
        if (Buffer.byteLength(content, "utf8") > MAX_FILE_BYTES) throw new FsError(413, "File is too large.");
        const parentDir = await resolveInside(ctx.root, parts.slice(0, -1));
        if (!(await fs.stat(parentDir).catch(() => null))?.isDirectory()) throw new FsError(404, "Parent folder not found.");
        const target = await resolveInside(ctx.root, parts);
        const existing = await fs.stat(target).catch(() => null);
        if (existing?.isDirectory()) throw new FsError(409, "A folder with that name already exists.");
        if (existing && body.createOnly) throw new FsError(409, "A file with that name already exists.");
        await fs.writeFile(target, content, "utf8");
        return reply.code(existing ? 200 : 201).send({
          file: { name: parts[parts.length - 1], path: virtualPath(parts), size: Buffer.byteLength(content, "utf8"), created: !existing },
        });
      } catch (err) {
        return fail(reply, err);
      }
    });

    app.delete(prefix, async (request: any, reply: any) => {
      const ctx = await context(request, reply);
      if (!ctx) return;
      try {
        const parts = segmentsOf((request.query as { path?: string }).path ?? "");
        if (!parts.length) throw new FsError(400, "Cannot delete the workspace root.");
        const target = await resolveInside(ctx.root, parts);
        const st = await fs.stat(target).catch(() => null);
        if (!st) throw new FsError(404, "Not found.");
        await fs.rm(target, { recursive: st.isDirectory() });
        return { deleted: virtualPath(parts) };
      } catch (err) {
        return fail(reply, err);
      }
    });
  }
}
