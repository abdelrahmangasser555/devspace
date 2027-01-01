import { doctor } from "./doctor.js";

const args = process.argv.slice(2).filter((arg) => arg !== "--");
function flag(name: string): string | true | null {
  const i = args.indexOf(name);
  if (i < 0) return null;
  return args[i + 1] ?? true;
}

const user = flag("--user");
const repair = args.includes("--repair");
if (!user || user === true) {
  console.error("usage: pnpm workspace:doctor -- --user <userId> [--repair]");
  process.exit(2);
}

const report = await doctor(String(user), { repair });
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
