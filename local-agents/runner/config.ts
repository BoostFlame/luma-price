import { homedir } from "node:os";
import path from "node:path";

export const REPO = "BoostFlame/luma-price";
/** Only this account can mark tickets ready, answer, or allow pipeline changes. */
export const OWNER = "BoostFlame";
export const KEYCHAIN_SERVICE = "luma-agents-claude-token";

/** Saved progress lives here, outside the repo. */
export function stateDir(): string {
  return process.env.LUMA_AGENTS_HOME ?? path.join(homedir(), ".luma-agents");
}

/** Where the dashboard is on this Mac. */
export const DASHBOARD_PORT = Number(process.env.LUMA_DASHBOARD_PORT ?? 4747);

export const POLL_MS = 60_000;
export const IDLE_MS = 2_000;
/** Tries an agent gets for one step before the project owner is asked. */
export const MAX_TRIES = 3;
/** Wait this long when Claude gives no usable reset time. */
export const UNKNOWN_LIMIT_MS = 60 * 60_000;
/** Wait this long after Docker, GitHub or the test database failed. */
export const TROUBLE_MS = 5 * 60_000;

export const AGENTS = {
  designer: { model: "opus", minutes: 45 },
  architect: { model: "opus", minutes: 20 },
  developer: { model: "sonnet", minutes: 45 },
  "code-review": { model: "opus", minutes: 20 },
  security: { model: "opus", minutes: 20 },
  qa: { model: "opus", minutes: 30 },
  merge: { model: "sonnet", minutes: 15 },
  "product-owner": { model: "sonnet", minutes: 15 },
} as const;

/** Looks each PR gets before the project owner decides. */
export const MAX_ROUNDS = 3;
/** How often to look at GitHub's checks, and when to stop waiting for them. */
export const CHECKS_EVERY_MS = 30_000;
export const CHECKS_LIMIT_MS = 60 * 60_000;

/** The agents' own rules. Changing them needs the project owner's allow:pipeline label. */
export const PROTECTED_PATHS = [
  ".github/",
  ".claude/",
  "local-agents/",
  "CLAUDE.md",
  "AGENTS.md",
];
