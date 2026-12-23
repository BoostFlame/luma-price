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

export const POLL_MS = 60_000;
export const IDLE_MS = 2_000;
/** Tries an agent gets for one step before the project owner is asked. */
export const MAX_TRIES = 3;
/** Wait this long when Claude gives no usable reset time. */
export const UNKNOWN_LIMIT_MS = 60 * 60_000;
/** Wait this long after Docker, GitHub or the test database failed. */
export const TROUBLE_MS = 5 * 60_000;

export const AGENTS = {
  architect: { model: "opus", minutes: 20 },
  developer: { model: "sonnet", minutes: 45 },
} as const;

/** The agents' own rules. Changing them needs the project owner's allow:pipeline label. */
export const PROTECTED_PATHS = [
  ".github/",
  ".claude/",
  "local-agents/",
  "CLAUDE.md",
  "AGENTS.md",
];
