import { StudioError } from "./errors.js";

export const OFFLINE_EMOJI = { unicode: false, shortcode: false } as const;

/**
 * Marp plugin used by both HTML and PDF exports.
 * Keep this function self-contained: the PDF renderer also loads it into Marp CLI.
 */
export function restrictDeckResources(md: any): void {
  const fail = (): never => {
    throw new Error("Deck resources must be embedded images or workspace paths; remote resources are not allowed.");
  };
  const checkResource = (value: unknown): void => {
    const url = String(value ?? "").trim();
    if (/^data:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml)[,;]/i.test(url)) return;
    if (/[\u0000-\u0020\u007f\\]/.test(url) || /^[\\/]{2}/.test(url) || /^[a-z][a-z\d+.-]*:/i.test(url)) fail();
  };
  const checkCss = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) checkCss(item);
      return;
    }
    if (value === null || value === undefined) return;
    const css = String(value);
    if (css.includes("\\") || /@import|(?:-webkit-)?image-set\s*\(|(?:^|[^\w-])(?:image|src)\s*\(/i.test(css)) fail();
    let count = 0;
    const parsed = /url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]*))\s*\)/gi;
    for (const match of css.matchAll(parsed)) {
      count++;
      checkResource(match[1] ?? match[2] ?? match[3] ?? "");
    }
    if (count !== (css.match(/url\s*\(/gi) ?? []).length) fail();
  };

  const directives = md.marpit.customDirectives;
  for (const group of [directives.global, directives.local]) {
    for (const name of Object.keys(group)) {
      if (name === "header" || name === "footer") continue;
      const original = group[name];
      group[name] = function (value: unknown, ...args: unknown[]) {
        checkCss(value);
        return original.call(this, value, ...args);
      };
    }
  }

  md.core.ruler.push("devspace_deck_resources", (state: any) => {
    const walk = (tokens: any[] | null | undefined): void => {
      for (const token of tokens ?? []) {
        for (const [rawName, value] of token.attrs ?? []) {
          const name = String(rawName).toLowerCase();
          if (name === "src" || name === "poster" || name === "background") checkResource(value);
          if (name === "srcset") fail();
          if (name === "style") checkCss(value);
          if ((name === "href" || name === "xlink:href") && token.type !== "link_open") checkResource(value);
        }
        walk(token.children);
      }
    };
    walk(state.tokens);
  });
}

export function asDeckResourceError(error: unknown): unknown {
  if (error instanceof Error && error.message.startsWith("Deck resources must be")) {
    return new StudioError("remote_forbidden", error.message);
  }
  return error;
}
