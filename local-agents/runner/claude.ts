import { AGENTS } from "./config.ts";

export type AgentName = keyof typeof AGENTS;
/** One kind of run. `tests` and `build` are both the developer agent; a fix is a `build` run. */
export type AgentKind = Exclude<AgentName, "developer"> | "tests" | "build";
export const agentName = (kind: AgentKind): AgentName =>
  kind === "tests" || kind === "build" ? "developer" : kind;
/** The only runs that hand back files. */
export const WRITERS: readonly AgentKind[] = ["designer", "tests", "build"];

export type AgentOutcome = {
  result:
    | { kind: "answer"; answer: unknown }
    | { kind: "limit"; until: number | null; reason: string }
    | { kind: "sign_in"; reason: string }
    | { kind: "failed"; reason: string };
  /** Claude said the account can go on to paid usage credits. */
  creditsOn: boolean;
  /** What the run took. Text that Claude had already read (its cache) isn't counted. */
  used?: { tokens: number; ms: number };
};

const READ_TOOLS = [
  "Read",
  "Glob",
  "Grep",
  "Bash(git log:*)",
  "Bash(git show:*)",
  "Bash(git diff:*)",
  "Bash(git status:*)",
];
/** The designer writes a page and commits it. It runs none of the project's code. */
const DESIGN_TOOLS = [
  "Edit",
  "Write",
  ...[
    "git add",
    "git restore --staged",
    "git reset --soft",
    "git rm docs/designs/",
    "git commit",
    "ls",
    "mkdir",
  ].map((command) => `Bash(${command}:*)`),
];
const CODE_TOOLS = [
  "Edit",
  "Write",
  ...[
    "pnpm add",
    "pnpm remove",
    "pnpm lint",
    "pnpm format",
    "pnpm typecheck",
    "pnpm test",
    "pnpm build",
    "pnpm check:bundle",
    "pnpm test:e2e",
    "pnpm exec playwright screenshot",
    "bash .claude/skills/branch-and-commit/scripts/branch-name.sh",
    "bash .claude/skills/branch-and-commit/scripts/verify-commits.sh",
    "git add",
    "git restore --staged",
    "git reset --soft",
    "git rm -r public/designs/",
    "git commit",
    "ls",
    "mkdir",
  ].map((command) => `Bash(${command}:*)`),
];

/** Browser settings by agent. Only the designer opens files: its prototype isn't served by an app. */
const BROWSERS: Partial<Record<AgentKind, string>> = {
  qa: "/opt/luma/browser.json",
  designer: "/opt/luma/browser-files.json",
};

/** What `claude` is started with. The project's own settings and hooks are never loaded. */
export function claudeArgs(kind: AgentKind, schema: string): string[] {
  const agent = AGENTS[agentName(kind)];
  const writes = WRITERS.includes(kind);
  const browser = BROWSERS[kind];
  const allowed = [
    ...READ_TOOLS,
    ...(kind === "designer" ? DESIGN_TOOLS : writes ? CODE_TOOLS : []),
    // Asks the test database as a sample account: container/as-person.mjs.
    ...(kind === "qa" ? ["Bash(ls:*)", "Bash(as-person:*)"] : []),
    ...(browser ? ["mcp__playwright"] : []),
  ];
  return [
    "-p",
    ...["--output-format", "stream-json", "--verbose"],
    ...["--json-schema", schema],
    ...["--model", agent.model],
    ...["--permission-mode", "dontAsk"],
    ...["--setting-sources", "user"],
    "--strict-mcp-config",
    ...(browser ? ["--mcp-config", browser] : []),
    "--no-session-persistence",
    ...["--append-system-prompt-file", "/input/system.md"],
    ...[
      "--tools",
      writes ? "Read,Glob,Grep,Bash,Edit,Write" : "Read,Glob,Grep,Bash",
    ],
    ...["--allowedTools", allowed.join(",")],
    ...[
      "--disallowedTools",
      "Bash(git push:*),Edit(.github/workflows/**),Write(.github/workflows/**)",
    ],
  ];
}

type Message = {
  type?: string;
  is_error?: boolean;
  result?: string;
  subtype?: string;
  structured_output?: unknown;
  duration_ms?: number;
  usage?: Record<string, unknown>;
  error?: string;
  rate_limit_info?: {
    status?: string;
    resetsAt?: number;
    errorCode?: string;
    overageEnabled?: boolean;
    isUsingOverage?: boolean;
  };
};

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Reads "resets 3:45pm" or "resets Mon 12:00am". The container's clock is set to UTC. */
export function resetTime(text: string, now: number): number | null {
  const found =
    /resets\s+(?:(sun|mon|tue|wed|thu|fri|sat)[a-z]*\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(
      text,
    );
  if (!found) return null;
  const [, day, hour, minute, half] = found;
  const at = new Date(now);
  at.setUTCHours(
    (Number(hour) % 12) + (half?.toLowerCase() === "pm" ? 12 : 0),
    Number(minute ?? 0),
    0,
    0,
  );
  if (day)
    at.setUTCDate(
      at.getUTCDate() +
        ((DAYS.indexOf(day.toLowerCase()) - at.getUTCDay() + 7) % 7),
    );
  while (at.getTime() <= now) at.setUTCDate(at.getUTCDate() + (day ? 7 : 1));
  return at.getTime();
}

/** Later results of one run repeat what came before them, so the highest number is the total. */
function used(results: Message[]): { tokens: number; ms: number } {
  const number = (value: unknown) =>
    typeof value === "number" && value > 0 ? Math.round(value) : 0;
  const most = (read: (m: Message) => number) => Math.max(...results.map(read));
  return {
    tokens: most(
      ({ usage = {} }) =>
        number(usage.input_tokens) +
        number(usage.cache_creation_input_tokens) +
        number(usage.output_tokens),
    ),
    ms: most((m) => number(m.duration_ms)),
  };
}

/** Turns what `claude` printed into one outcome. */
export function readClaude(
  stdout: string,
  exitCode: number,
  stderr: string,
  now: number,
): AgentOutcome {
  const messages = stdout.split("\n").flatMap((line): Message[] => {
    try {
      return line.trim().startsWith("{") ? [JSON.parse(line) as Message] : [];
    } catch {
      return [];
    }
  });
  const limits = messages.flatMap((m) =>
    m.type === "rate_limit_event" && m.rate_limit_info
      ? [m.rate_limit_info]
      : [],
  );
  const creditsOn = limits.some(
    (l) =>
      l.isUsingOverage || (l.status === "allowed_warning" && l.overageEnabled),
  );
  // The last result that carries an answer: background work can add another result after it.
  const results = messages.filter((m) => m.type === "result");
  const last =
    results.findLast((m) => m.structured_output !== undefined && !m.is_error) ??
    results.at(-1);
  const done = (result: AgentOutcome["result"]): AgentOutcome => ({
    result,
    creditsOn,
    used: results.length ? used(results) : undefined,
  });

  if (last && !last.is_error && last.structured_output !== undefined)
    return done({ kind: "answer", answer: last.structured_output });

  const text = [last?.result ?? "", stderr].join("\n").trim();
  const rejected = limits.findLast((l) => l.status === "rejected");
  if (
    rejected ||
    /hit your .{0,40}limit|usage limit|credits required/i.test(text)
  ) {
    const until = rejected?.resetsAt
      ? rejected.resetsAt * 1000
      : resetTime(text, now);
    return done({
      kind: "limit",
      until: until && until > now ? until : null,
      reason: text.split("\n")[0] || "Claude usage limit reached",
    });
  }
  const signIn = messages.some(
    (m) =>
      m.error === "authentication_failed" ||
      m.error === "oauth_org_not_allowed",
  );
  if (
    signIn ||
    /not logged in|invalid (api key|bearer token)|authentication_error|oauth token/i.test(
      text,
    )
  )
    return done({
      kind: "sign_in",
      reason: "Claude refused the sign-in token",
    });
  if (last && !last.is_error)
    return done({
      kind: "failed",
      reason: "The agent finished without giving its answer",
    });
  return done({
    kind: "failed",
    reason: text.slice(-500) || `claude stopped with code ${exitCode}`,
  });
}
