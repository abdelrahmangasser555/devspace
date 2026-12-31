import { quoteYaml } from "./sanitise.js";

type YamlValue = string | boolean | string[] | Record<string, string>;

export type SkillYamlDoc = {
  name?: string;
  description?: string;
  body?: string;
  version?: string;
  slug?: string;
  sourceFormat?: string;
  category?: string;
  whenToUse?: string;
  alwaysApply?: boolean;
  globs?: string[];
  tags?: string[];
  files?: Record<string, string>;
};

function parseLineValue(raw: string): string | boolean {
  const value = raw.trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  const lower = value.toLowerCase();
  if (["true", "yes", "on"].includes(lower)) return true;
  if (["false", "no", "off"].includes(lower)) return false;
  return value;
}

function readBlock(lines: string[], start: number, indent: number): { value: string; next: number } {
  const collected: string[] = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "" && collected.length > 0) {
      collected.push("");
      i++;
      continue;
    }
    const match = /^(\s*)(.*)$/.exec(line);
    const spaces = match ? match[1].length : 0;
    if (spaces < indent && line.trim() !== "") break;
    collected.push(line.slice(indent));
    i++;
  }
  while (collected.length && collected[collected.length - 1] === "") collected.pop();
  return { value: collected.join("\n"), next: i };
}

/** Codec for the YAML we emit. Not a general YAML parser. */
export function parseSkillYaml(text: string): SkillYamlDoc {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const doc: SkillYamlDoc = {};
  let i = 0;
  let files: Record<string, string> | null = null;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) {
      i++;
      continue;
    }
    const keyMatch = /^([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(line);
    if (!keyMatch) {
      i++;
      continue;
    }
    const key = keyMatch[1];
    const rest = keyMatch[2];
    if (key === "files") {
      files = {};
      i++;
      while (i < lines.length) {
        const nested = /^  (\S[^:]*):\s*(.*)$/.exec(lines[i]);
        if (!nested) break;
        const fileKey = nested[1];
        const fileRest = nested[2];
        if (fileRest === "|" || fileRest === ">" || fileRest === "") {
          const block = readBlock(lines, i + 1, 4);
          files[fileKey] = block.value;
          i = block.next;
        } else {
          files[fileKey] = String(parseLineValue(fileRest));
          i++;
        }
      }
      continue;
    }
    if (rest === "|" || rest === ">") {
      const block = readBlock(lines, i + 1, 2);
      (doc as Record<string, YamlValue>)[key] = block.value;
      i = block.next;
      continue;
    }
    if (rest === "") {
      const list: string[] = [];
      i++;
      while (i < lines.length && /^\s+-\s+/.test(lines[i])) {
        list.push(String(parseLineValue(lines[i].replace(/^\s+-\s+/, ""))));
        i++;
      }
      (doc as Record<string, YamlValue>)[key] = list;
      continue;
    }
    (doc as Record<string, YamlValue>)[key] = parseLineValue(rest);
    i++;
  }
  if (files) doc.files = files;
  return doc;
}

export function emitSkillYaml(doc: SkillYamlDoc): string {
  const lines: string[] = [];
  const scalar = (key: string, value: string | boolean | undefined) => {
    if (value === undefined || value === "") return;
    if (typeof value === "boolean") lines.push(`${key}: ${value ? "true" : "false"}`);
    else if (value.includes("\n")) {
      lines.push(`${key}: |`);
      for (const row of value.split("\n")) lines.push(`  ${row}`);
    } else lines.push(`${key}: ${quoteYaml(value)}`);
  };
  scalar("name", doc.name);
  scalar("slug", doc.slug);
  scalar("description", doc.description);
  scalar("version", doc.version);
  scalar("sourceFormat", doc.sourceFormat);
  scalar("category", doc.category);
  scalar("whenToUse", doc.whenToUse);
  if (doc.alwaysApply) scalar("alwaysApply", true);
  if (doc.globs?.length) {
    lines.push("globs:");
    for (const glob of doc.globs) lines.push(`  - ${quoteYaml(glob)}`);
  }
  if (doc.tags?.length) {
    lines.push("tags:");
    for (const tag of doc.tags) lines.push(`  - ${quoteYaml(tag)}`);
  }
  if (doc.body !== undefined) {
    lines.push("body: |");
    for (const row of doc.body.split("\n")) lines.push(`  ${row}`);
  }
  if (doc.files && Object.keys(doc.files).length) {
    lines.push("files:");
    for (const [file, contents] of Object.entries(doc.files)) {
      lines.push(`  ${file}: |`);
      for (const row of contents.split("\n")) lines.push(`    ${row}`);
    }
  }
  return lines.join("\n") + "\n";
}
