import { AGENTS } from "./config.ts";
import type { Issue } from "./github.ts";
import type { Store } from "./store.ts";

/** An open ticket on GitHub, as the runner last saw it. */
export type BacklogTicket = {
  number: number;
  title: string;
  labels: string[];
  byOwner: boolean;
  /** Who added the ready label, if it is there. */
  ready: "owner" | "other" | null;
  /** Open tickets and PRs that its text says it depends on. */
  waitsFor: number[];
  /** How many open tickets block it in GitHub's own list of dependencies. */
  blockedBy: number;
};
type Backlog = { at: number; tickets: BacklogTicket[] };

/** The numbers after "Depends on" or "Blocked by", up to the end of that sentence. */
export function dependencies(text: string): number[] {
  const sentences = text.matchAll(/\b(?:depends on|blocked by)\b([^.;\n]*)/gi);
  const numbers = [...sentences].flatMap(([, rest = ""]) =>
    [...rest.matchAll(/(?<![\w/])#(\d+)\b/g)].map((m) => Number(m[1])),
  );
  return [...new Set(numbers)];
}

export const toBacklogTicket = (
  issue: Issue,
  open: Set<number>,
  ready: BacklogTicket["ready"],
): BacklogTicket => ({
  number: issue.number,
  title: issue.title,
  labels: issue.labels,
  byOwner: issue.byOwner,
  ready,
  waitsFor: dependencies(issue.body).filter(
    (n) => n !== issue.number && open.has(n),
  ),
  blockedBy: issue.blockedBy,
});

export const saveBacklog = (store: Store, tickets: BacklogTicket[]) =>
  store.setMeta("backlog", JSON.stringify({ at: store.now(), tickets }));

/** Open tickets the runner hasn't taken yet, lowest number first. Null before its first look. */
export function backlog(store: Store): Backlog | null {
  const saved = store.meta("backlog");
  if (!saved) return null;
  const { at, tickets } = JSON.parse(saved) as Backlog;
  const taken = new Set(store.tickets().map((t) => t.issue));
  return {
    at,
    tickets: tickets
      .filter((t) => !taken.has(t.number))
      .sort((a, b) => a.number - b.number),
  };
}

/** Until the designer runs here, the runner would only stop on a ticket without a design. */
const HAS_DESIGNER = "designer" in AGENTS;
export const needsDesign = (t: BacklogTicket) =>
  t.labels.includes("design") && !t.labels.includes("design:approved");

/** Why a ticket can't go in the queue now, or null when it can. */
export function whyNot(
  t: BacklogTicket,
  hasDesigner = HAS_DESIGNER,
): string | null {
  if (t.ready === "other")
    return "someone else added the ready label, so it doesn't count. Remove the label on GitHub first";
  if (t.ready) return "it is already marked ready";
  if (t.waitsFor.length)
    return `it waits for ${t.waitsFor.map((n) => `#${n}`).join(" and ")}, still open`;
  if (t.blockedBy)
    return "GitHub lists another open ticket that has to be done first";
  if (needsDesign(t) && !hasDesigner)
    return "it needs an approved design first";
  return null;
}

/** Chosen, but not marked ready on GitHub yet. */
export function chosen(store: Store): Set<number> {
  const events = store
    .openEvents("queue")
    .flatMap((e) => numbersOf(e.payload.issues));
  const posts = store.unsent().filter((row) => row.kind === "ready");
  return new Set([...events, ...posts.map((row) => row.issue)]);
}
export const numbersOf = (value: unknown): number[] =>
  Array.isArray(value)
    ? [...new Set(value.map(Number))].sort((a, b) => a - b)
    : [];
