import type { DigestInput, DigestSummary } from "./types.js";

export function buildDigestSummary(input: DigestInput): DigestSummary {
  let prs = 0;
  let workItems = 0;
  let moneyInMinor = 0;
  let moneyOutMinor = 0;
  const next: string[] = [];
  for (const project of input.projects) {
    for (const log of project.logs) {
      if (log.kind === "pr_opened" || log.kind === "pr_merged") prs += 1;
      else workItems += 1;
    }
    for (const row of project.money) {
      if (row.direction === "in") moneyInMinor += row.amountMinor;
      else moneyOutMinor += row.amountMinor;
    }
    for (const item of project.next) {
      if (item.trim()) next.push(`${project.name}: ${item.trim()}`);
    }
  }
  return { prs, workItems, moneyInMinor, moneyOutMinor, next: next.slice(0, 12) };
}

function moneyLine(minor: number, currency: string): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const major = (abs / 100).toFixed(2);
  return `${sign}${currency} ${major}`;
}

export function renderDigestMarkdown(input: DigestInput, summary = buildDigestSummary(input)): string {
  const journalRel = `../journal/${input.day}.md`;
  const lines: string[] = [
    `# Daily digest — ${input.day} (${input.weekday})`,
    "",
    `For **${input.ownerName}**. Full day: [journal](${journalRel}).`,
    "",
    "## Pull requests",
    "",
  ];
  const prs = input.projects.flatMap((p) =>
    p.logs.filter((l) => l.kind === "pr_opened" || l.kind === "pr_merged").map((l) => `- **${p.name}:** ${l.body}`),
  );
  lines.push(prs.length ? prs.join("\n") : "None.", "", "## Work done", "");
  const work = input.projects.flatMap((p) =>
    p.logs
      .filter((l) => l.kind !== "pr_opened" && l.kind !== "pr_merged" && l.kind !== "money")
      .map((l) => `- **${p.name}** (${l.kind}): ${l.body}`),
  );
  lines.push(work.length ? work.join("\n") : "No recorded activity.", "", "## Finance", "");
  const money = input.projects.flatMap((p) =>
    p.money.map(
      (m) =>
        `- **${p.name}** ${m.direction} ${moneyLine(m.amountMinor, m.currency)} (${m.category})${m.note ? ` — ${m.note}` : ""}`,
    ),
  );
  if (money.length) {
    lines.push(money.join("\n"));
    lines.push(
      "",
      `In: ${moneyLine(summary.moneyInMinor, "USD")}. Out: ${moneyLine(summary.moneyOutMinor, "USD")}.`,
    );
  } else {
    lines.push("No money recorded.");
  }
  lines.push("", "## What is next", "");
  lines.push(summary.next.length ? summary.next.map((item) => `- ${item}`).join("\n") : "_Nothing listed._", "");
  lines.push("## Project journals", "");
  if (input.projects.length) {
    for (const project of input.projects) {
      lines.push(`- [${project.name}](../${project.slug}/daily/${input.day}.md)`);
    }
  } else {
    lines.push("No projects.");
  }
  lines.push("");
  return lines.join("\n");
}
