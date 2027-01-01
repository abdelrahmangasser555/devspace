import path from "node:path";
import { writeFile } from "node:fs/promises";
import {
  DESTINATION_SPLASH_SCRIPT,
  SPLASH_COLOR_KEYS,
  SPLASH_COOKIE,
  destinationSplashHtml,
} from "@devspace/contracts";

const template = `(function () {
"use strict";
var http = require("node:http");
var zlib = require("node:zlib");
var crypto = require("node:crypto");
var moduleApi = require("node:module");
var appId = process.env.DEVSPACE_APP_ID;
if (appId !== "g3-code" && appId !== "openbot") return;
if (globalThis.__devspaceSplashPreload) return;
globalThis.__devspaceSplashPreload = true;

// Do not pass the Devsist hook on to tools started by the app.
if (process.versions && process.versions.electron && process.env.DEVSPACE_SPLASH_PRELOAD) {
  var self = process.env.DEVSPACE_SPLASH_PRELOAD;
  var opts = process.env.NODE_OPTIONS || "";
  var rest = opts.replace('--require="' + self.replace(/\\\\/g, "/") + '"', "").trim();
  if (rest) process.env.NODE_OPTIONS = rest; else delete process.env.NODE_OPTIONS;
}

var data = __DATA__;
var hash = "'sha256-" + crypto.createHash("sha256").update(data.script).digest("base64") + "'";
var proto = http.ServerResponse.prototype;
var originalWriteHead = proto.writeHead;
var originalWrite = proto.write;
var originalEnd = proto.end;
var states = new WeakMap();
var cache = new Map();

function headerText(value) {
  return Array.isArray(value) ? value.map(String).join("\\n") : value == null ? "" : String(value);
}

function candidate(res) {
  var req = res.req;
  if (!req || req.method !== "GET") return false;
  var dest = req.headers["sec-fetch-dest"];
  if (dest) return dest === "document";
  return String(req.headers.accept || "").indexOf("text/html") >= 0;
}

function isHtml(res) {
  if (!candidate(res)) return false;
  if (res.statusCode !== 200 && res.statusCode !== 401) return false;
  var type = headerText(res.getHeader("content-type")).toLowerCase();
  if (type.indexOf("text/html") !== 0) return false;
  var csp = headerText(res.getHeader("content-security-policy"));
  if (/(^|;)\\s*sandbox/i.test(csp)) return false;
  var encoding = headerText(res.getHeader("content-encoding")).toLowerCase().trim();
  return !encoding || encoding === "identity" || encoding === "br" || encoding === "gzip" || encoding === "deflate" || (encoding === "zstd" && typeof zlib.zstdDecompressSync === "function");
}

function prefsOf(req) {
  var cookie = req && req.headers.cookie || "";
  var parts = cookie.split(";");
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i].trim();
    var ix = p.indexOf("=");
    if (ix > 0 && p.slice(0, ix) === data.cookie) {
      try {
        var v = JSON.parse(decodeURIComponent(p.slice(ix + 1)));
        if (!v || typeof v !== "object") return null;
        var colors = {};
        data.colorKeys.forEach(function (k) {
          var c = v.colors && v.colors[k];
          if (typeof c === "string" && c.length > 0 && c.length < 160 && /^[#\\w\\s.,%'"()\\-/]+$/.test(c) && !/url\\s*\\(/i.test(c)) colors[k] = c;
        });
        return {
          theme: typeof v.theme === "string" && /^[a-z0-9-]{1,32}$/.test(v.theme) ? v.theme : "gaming",
          reduced: v.reducedMotion === true,
          contrast: v.highContrast === true,
          large: v.largeText === true,
          colors: colors
        };
      } catch (e) { return null; }
    }
  }
  return null;
}

function esc(v) {
  return String(v).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function overlay(res) {
  var p = prefsOf(res.req);
  var key = JSON.stringify(p);
  if (cache.has(key)) return cache.get(key);
  var attrs = 'data-launch-app="' + appId + '" data-stage="loading" data-theme="' + esc(p ? p.theme : "gaming") +
    '" data-reduced="' + Boolean(p && p.reduced) + '" data-contrast="' + Boolean(p && p.contrast) +
    '" data-large="' + Boolean(p && p.large) + '"';
  if (p) {
    var style = Object.keys(p.colors).map(function (k) { return k + ":" + p.colors[k]; }).join(";");
    if (style) attrs += ' style="' + esc(style) + '"';
  }
  var html = data.before + attrs + data.after;
  if (cache.size >= 8) cache.clear();
  cache.set(key, html);
  return html;
}

function allowScript(policy) {
  return policy.split("\\n").map(function (one) {
    var directives = one.split(";").map(function (s) { return s.trim(); }).filter(Boolean);
    var idx = directives.findIndex(function (s) { return /^script-src-elem(\\s|$)/i.test(s); });
    if (idx < 0) idx = directives.findIndex(function (s) { return /^script-src(\\s|$)/i.test(s); });
    var source;
    if (idx >= 0) source = directives[idx];
    else {
      source = directives.find(function (s) { return /^default-src(\\s|$)/i.test(s); });
      if (!source) return one;
    }
    if (/'unsafe-inline'/i.test(source) && !/'(?:nonce-|sha256-|sha384-|sha512-|strict-dynamic)/i.test(source)) return one;
    var name = idx >= 0 ? source.split(/\\s+/)[0] : "script-src";
    var values = source.split(/\\s+/).slice(1).filter(function (v) { return v !== "'none'"; });
    values.push(hash);
    var next = name + " " + values.join(" ");
    if (idx >= 0) directives[idx] = next; else directives.push(next);
    return directives.join("; ");
  }).join("\\n");
}

function begin(res) {
  if (states.has(res)) return states.get(res);
  var st = null;
  if (!res.headersSent && isHtml(res)) {
    st = { chunks: [], size: 0, headers: null };
  }
  states.set(res, st);
  return st;
}

proto.writeHead = function (statusCode, reason, headers) {
  if (!candidate(this) || this.headersSent) return originalWriteHead.apply(this, arguments);
  // Node accepts an undefined status message before the headers object.
  var hasMessage = typeof reason === "string" || (arguments.length > 2 && reason == null);
  var supplied = hasMessage ? headers : reason;
  var type = this.getHeader("content-type");
  var pairs = [];
  if (Array.isArray(supplied)) {
    for (var i = 0; i + 1 < supplied.length; i += 2) pairs.push([supplied[i], supplied[i + 1]]);
  } else if (supplied && typeof supplied === "object") {
    Object.keys(supplied).forEach(function (k) { pairs.push([k, supplied[k]]); });
  }
  pairs.forEach(function (p) {
    if (String(p[0]).toLowerCase() === "content-type") type = p[1];
  });
  var status = Number(statusCode);
  if ((status !== 200 && status !== 401) || headerText(type).toLowerCase().indexOf("text/html") !== 0) {
    return originalWriteHead.apply(this, arguments);
  }
  var seen = new Set();
  pairs.forEach(function (p) {
    var k = String(p[0]).toLowerCase();
    if (!k) return;
    if (!seen.has(k)) { this.removeHeader(k); seen.add(k); }
    if (Array.isArray(p[1])) this.appendHeader(k, p[1]);
    else if (p[1] !== undefined) this.appendHeader(k, p[1]);
  }, this);
  this.statusCode = status;
  if (typeof reason === "string") this.statusMessage = reason;
  var st = begin(this);
  if (!st) {
    if (typeof reason === "string") return originalWriteHead.call(this, statusCode, reason);
    return originalWriteHead.call(this, statusCode);
  }
  st.headers = typeof reason === "string" ? [statusCode, reason] : [statusCode];
  return this;
};

function toBuffer(chunk, encoding) {
  if (chunk == null) return Buffer.alloc(0);
  if (typeof chunk === "string") return Buffer.from(chunk, typeof encoding === "string" ? encoding : "utf8");
  if (ArrayBuffer.isView(chunk)) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  return Buffer.from(chunk);
}

function flushHeaders(res, st) {
  if (st.headers && !res.headersSent) originalWriteHead.apply(res, st.headers);
}

function passthrough(res, st) {
  states.set(res, null);
  flushHeaders(res, st);
  st.chunks.forEach(function (c) { originalWrite.call(res, c); });
}

proto.write = function (chunk, encoding, callback) {
  var st = begin(this);
  if (!st) return originalWrite.apply(this, arguments);
  var buf = toBuffer(chunk, encoding);
  st.chunks.push(buf);
  st.size += buf.length;
  if (st.size > 4 * 1024 * 1024) passthrough(this, st);
  var cb = typeof encoding === "function" ? encoding : callback;
  if (typeof cb === "function") process.nextTick(cb);
  return true;
};

proto.end = function (chunk, encoding, callback) {
  var st = begin(this);
  if (!st) return originalEnd.apply(this, arguments);
  var cb = typeof chunk === "function" ? chunk : typeof encoding === "function" ? encoding : callback;
  if (typeof chunk === "function" || chunk == null) chunk = null;
  var body = Buffer.concat(st.chunks.concat([toBuffer(chunk, encoding)]));
  var enc = headerText(this.getHeader("content-encoding")).toLowerCase().trim();
  try {
    var decoded = body;
    if (enc === "br") decoded = zlib.brotliDecompressSync(body);
    else if (enc === "gzip") decoded = zlib.gunzipSync(body);
    else if (enc === "deflate") decoded = zlib.inflateSync(body);
    else if (enc === "zstd") decoded = zlib.zstdDecompressSync(body);
    var html = decoded.toString("utf8");
    if (/<body(?:\\s[^>]*)?>/i.test(html) && html.indexOf('id="devspace-launch-destination"') < 0) {
      var insertion = overlay(this);
      html = html.replace(/<body(?:\\s[^>]*)?>/i, function (m) { return m + insertion; });
      var out = Buffer.from(html, "utf8");
      // The transformed HTML is a small document. Send it without re-compressing,
      // which avoids extra work and cache memory in the app server.
      if (enc && enc !== "identity") this.removeHeader("content-encoding");
      this.setHeader("content-length", String(out.length));
      this.removeHeader("etag");
      this.setHeader("cache-control", "no-store");
      var csp = this.getHeader("content-security-policy");
      if (csp) this.setHeader("content-security-policy", Array.isArray(csp) ? csp.map(allowScript) : allowScript(String(csp)));
      body = out;
    }
  } catch (e) {
    // Preserve the original response if transformation is not possible.
    body = Buffer.concat(st.chunks.concat([toBuffer(chunk, encoding)]));
  }
  states.set(this, null);
  flushHeaders(this, st);
  return originalEnd.call(this, body, cb);
};

if (typeof moduleApi.syncBuiltinESMExports === "function") moduleApi.syncBuiltinESMExports();
})();
`;

export function applyHeadlessG3(appId: string, env: NodeJS.ProcessEnv): void {
  if (appId !== "g3-code") return;
  // The server runs G3 Code's server only. The web client runs on the user's device.
  env.DEVSPACE_LAUNCH_WINDOW = "none";
  env.T3CODE_NO_BROWSER = "1";
}

export async function installLaunchSplash(input: {
  appId: "g3-code" | "openbot";
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  dir: string;
}): Promise<string[]> {
  applyHeadlessG3(input.appId, input.env);
  const isNode = input.command === process.execPath;
  const isDevsistWrapper =
    input.appId === "openbot" && /^(bun|pnpm)(\.exe|\.cmd)?$/i.test(path.basename(input.command));
  if (!isNode && !isDevsistWrapper) return input.args;

  const sample = destinationSplashHtml(input.appId, null, "script");
  const hostStart = '<div class="ds-ls-host" ';
  const host = sample.lastIndexOf(hostStart);
  const inner = sample.indexOf('><div class="ds-ls-screen">', host);
  if (host < 0 || inner < 0) return input.args;

  const file = path.join(input.dir, "launch-splash.cjs");
  const data = {
    before: sample.slice(0, host + hostStart.length),
    after: sample.slice(inner),
    script: DESTINATION_SPLASH_SCRIPT,
    cookie: SPLASH_COOKIE,
    colorKeys: SPLASH_COLOR_KEYS,
  };
  await writeFile(file, template.replace("__DATA__", () => JSON.stringify(data)), { mode: 0o600 });
  if (isNode) return ["--require", file, ...input.args];
  const option = '--require="' + file.split(path.sep).join("/") + '"';
  input.env.DEVSPACE_SPLASH_PRELOAD = file;
  input.env.NODE_OPTIONS = [input.env.NODE_OPTIONS, option].filter(Boolean).join(" ");
  if (/^bun(?:[.]exe)?$/i.test(path.basename(input.command)) && input.args[0] === "run" && input.args[1]) {
    // A project's bunfig.toml can override command-line preloads, so load the hook through a wrapper.
    const entry = input.args[1];
    const wrapper = path.join(input.dir, "launch-splash-entry.mjs");
    await writeFile(
      wrapper,
      [
        'import { createRequire } from "node:module";',
        'import { pathToFileURL } from "node:url";',
        "const require = createRequire(import.meta.url);",
        "process.argv.splice(1, 2, " + JSON.stringify(entry) + ");",
        "require(" + JSON.stringify(file) + ");",
        "await import(pathToFileURL(" + JSON.stringify(entry) + ").href);",
        "",
      ].join(String.fromCharCode(10)),
      { mode: 0o600 },
    );
    return ["run", wrapper, entry, ...input.args.slice(2)];
  }
  return input.args;
}
