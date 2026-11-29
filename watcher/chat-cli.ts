// Run by the agent inside its sandbox: `bun watcher/chat-cli.ts ack "<text>" --eta 4`.
// Only appends a JSON line to $CHANGE_SPOOL. No imports on purpose.
import { appendFileSync } from "node:fs";

const USAGE = `usage: chat ack "<text>" --eta <minutes> | step change|test | ask "<question>" [--choices a|b|c] | say "<text>" | done "<summary>"`;

export function buildLine(argv: string[]): object | string {
  const [cmd, ...rest] = argv;
  const flags: Record<string, string> = {};
  const pos: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a.startsWith("--")) {
      const v = rest[i + 1];
      if (v === undefined) return USAGE;
      flags[a.slice(2)] = v;
      i++;
    } else pos.push(a);
  }
  const text = pos[0]?.trim();
  switch (cmd) {
    case "ack": {
      const eta = Number(flags.eta);
      return text && pos.length === 1 && Number.isFinite(eta) && eta > 0 ? { op: "ack", text, eta } : USAGE;
    }
    case "step": return pos.length === 1 && (pos[0] === "change" || pos[0] === "test") ? { op: "step", step: pos[0] } : USAGE;
    case "ask": {
      if (!text || pos.length !== 1) return USAGE;
      if (flags.choices === undefined) return { op: "ask", text };
      const choices = flags.choices.split("|").map((c) => c.trim()).filter(Boolean);
      return choices.length ? { op: "ask", text, choices } : USAGE;
    }
    case "say": return text && pos.length === 1 ? { op: "say", text } : USAGE;
    case "done": return text && pos.length === 1 ? { op: "done", summary: text } : USAGE;
    default: return USAGE;
  }
}

if (import.meta.main) {
  const spool = process.env.CHANGE_SPOOL;
  const line = buildLine(process.argv.slice(2));
  if (!spool || typeof line === "string") {
    console.error(!spool ? "CHANGE_SPOOL is not set" : line);
    process.exit(2);
  }
  appendFileSync(spool, JSON.stringify(line) + "\n");
}
