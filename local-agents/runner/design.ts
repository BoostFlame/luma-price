import { mkdirSync } from "node:fs";
import path from "node:path";

import { promptFor, writeInput } from "./context.ts";
import { must } from "./exec.ts";
import type { Issue } from "./github.ts";
import { readPicture } from "./pictures.ts";
import { clean, designComment } from "./render.ts";
import { ReviewSteps } from "./review.ts";
import type { Ticket } from "./store.ts";

type DesignerAnswer = {
  status: "done" | "blocked";
  blocked_reason: string | null;
  summary: string;
  screens: { name: string; file: string }[];
  screenshots_checked: number;
  lowest_contrast: number | null;
  pr_title: string | null;
  pr_body: string | null;
};

export const NOT_SCANNED =
  "The search for secrets didn't run, so nothing was pushed.";
/** The lowest contrast that is allowed for any text, however large. */
const LOWEST_CONTRAST = 3;

/** The steps before the plan, for a ticket with the `design` label. */
export class DesignSteps extends ReviewSteps {
  /** A design counts as approved only when the project owner did it, here or with the label. */
  protected async needsDesign(ticket: Ticket, issue: Issue): Promise<boolean> {
    if (!issue.labels.includes("design") || ticket.data.designApproved)
      return false;
    if (!issue.labels.includes("design:approved")) return true;
    const added = await this.c.github.labelAdded(
      ticket.issue,
      "design:approved",
    );
    return !added?.byOwner;
  }

  /** Saves the ticket's branch, and the commit its next work starts from. */
  protected async findBranch(ticket: Ticket, issue: Issue): Promise<void> {
    const { store, repo, rules } = this.c;
    const master = await repo.fetchMaster();
    const script = path.join(
      rules,
      ".claude/skills/branch-and-commit/scripts/branch-name.sh",
    );
    const branch =
      ticket.data.branch ??
      (
        await must("bash", [
          script,
          String(ticket.issue),
          issue.title,
          issue.labels.join(","),
        ])
      ).trim();
    const base = (await repo.fetchBranch(branch)) ?? master;
    store.saveData(ticket, { branch, base });
  }

  protected async design(ticket: Ticket, signal: AbortSignal): Promise<void> {
    const { store, rules, log } = this.c;
    const { issue, file } = await this.issueFile(ticket);
    if (issue.state !== "open")
      return store.move(ticket, "stopped", { note: "The ticket was closed" });
    await this.findBranch(ticket, issue);

    const before = store.latestDesign(ticket.issue);
    const { designRequest } = ticket.data;
    const files = { "ticket.md": file };
    writeInput(rules, this.runDir(ticket), "designer", files);
    const lines = [
      `Round: ${(before?.version ?? 0) + 1}`,
      ...(designRequest
        ? [`What the project owner asked for:\n${designRequest}`]
        : before
          ? [
              "The project owner started this ticket again without approving the last design. Bring it up to date with the ticket.",
            ]
          : []),
      ...(ticket.note
        ? [
            `Your last answer was refused, and nothing of it was kept. Do the work again. What to fix:\n${ticket.note}`,
          ]
        : []),
    ];
    const result = await this.agent<DesignerAnswer>(
      ticket,
      "designer",
      "designer",
      promptFor(
        ticket,
        before
          ? `Make a new version of your design. The last one is v${before.version}.`
          : "Design this ticket.",
        lines,
        Object.keys(files),
      ),
      signal,
    );
    if ("problem" in result)
      return this.again(ticket, "design", result.problem);
    const { answer, run } = result;
    if (answer.status === "blocked")
      return this.askOwner(
        ticket,
        `The designer is blocked:\n\n${answer.blocked_reason ?? "It gave no reason."}`,
      );
    const found = await this.designProblems(ticket, answer, run);
    if (found.length || !run.head)
      return this.again(ticket, "design", `- ${found.join("\n- ")}`);

    const { secrets } = this.c;
    store.move(ticket, "design_publish", {
      tries: ticket.tries,
      data: {
        head: run.head,
        newDesign: {
          commit: run.head,
          run: path.basename(this.runDir(ticket)),
          summary: clean(answer.summary, secrets),
          screens: answer.screens.map((s) => ({
            name: clean(s.name, secrets),
            file: s.file,
          })),
          lowestContrast: answer.lowest_contrast,
        },
        pr: { title: answer.pr_title, body: answer.pr_body },
      },
    });
    log.say(ticket.issue, "the design is finished and committed");
  }

  /** Checks the commit itself, and saves its screenshots for the dashboard. */
  private async designProblems(
    ticket: Ticket,
    answer: DesignerAnswer,
    run: { files: string | null; head: string | null },
  ): Promise<string[]> {
    const { repo } = this.c;
    const { issue } = ticket;
    const { base = "" } = ticket.data;
    const { files, head } = run;
    if (!files || !head || !(await repo.sameFiles(files, head)))
      return ["There are changes that aren't committed. Commit everything."];

    const found = await repo.commitProblems(base, head, issue);
    const prototype = `public/designs/${issue}/index.html`;
    const screens = `docs/designs/${issue}/screens/`;
    const changes = await repo.changes(base, head);
    const outside = changes
      .map((c) => c.path)
      .filter(
        (p) =>
          !p.startsWith(`public/designs/${issue}/`) &&
          !p.startsWith(`docs/designs/${issue}/`),
      );
    if (outside.length)
      found.push(`A design can't change these files: ${outside.join(", ")}`);
    const links = await repo.notPlain(
      head,
      changes.filter((c) => c.status !== "D").map((c) => c.path),
    );
    if (links.length)
      found.push(`These aren't plain files: ${links.join(", ")}`);
    if ((await repo.file(head, prototype)) === null)
      found.push(`There is no ${prototype}`);

    if (!answer.screens.length) found.push("There are no screenshots");
    if (answer.screenshots_checked < answer.screens.length)
      found.push(
        `You opened ${answer.screenshots_checked} of ${answer.screens.length} screenshots. Look at every one`,
      );
    if (
      answer.lowest_contrast !== null &&
      answer.lowest_contrast < LOWEST_CONTRAST
    )
      found.push(
        `The lowest contrast is ${answer.lowest_contrast}:1. No text may be under ${LOWEST_CONTRAST}:1`,
      );
    const there = new Set(await repo.list(head, screens));
    const folder = path.join(this.runDir(ticket), "screens");
    mkdirSync(folder, { recursive: true });
    for (const { file } of answer.screens) {
      const name = file.slice(screens.length);
      if (!file.startsWith(screens) || !/^\w[\w.-]*\.png$/.test(name)) {
        found.push(`${file} isn't a PNG in ${screens}`);
        continue;
      }
      if (!there.has(file)) {
        found.push(`${file} isn't in the commit`);
        continue;
      }
      const copy = path.join(folder, name);
      await repo.save(head, file, copy);
      if (readPicture(copy)?.type !== "image/png")
        found.push(`${file} isn't a real PNG`);
    }
    return found;
  }

  /** Puts the design on GitHub in a draft PR, and waits for the project owner. */
  protected async designPublish(
    ticket: Ticket,
    signal: AbortSignal,
  ): Promise<void> {
    const { store, github, repo, log, secrets } = this.c;
    const { branch = "", head = "", newDesign, pr } = ticket.data;
    if (!newDesign) throw new Error(`Ticket ${ticket.issue} has no design`);
    const leaks = await this.leaks(ticket, signal);
    if (leaks && !leaks.ran) return this.askOwner(ticket, NOT_SCANNED);
    if (leaks) return this.again(ticket, "design", leaks.found);
    // A design never holds files that need the allow:pipeline label.
    await repo.push(ticket.issue, branch, head, false);
    this.c.at?.("design pushed");

    let open = await github.openPr(branch);
    if (!open) {
      const part = `Part of #${ticket.issue}`;
      const written = clean(pr?.body ?? "", secrets)
        // Only the finished build may close the ticket.
        .replace(
          /\b(close[sd]?|fix(e[sd])?|resolve[sd]?)(:?\s+#)/gi,
          "Part of$3",
        )
        .slice(0, 50_000);
      open = await github.createDraftPr(
        branch,
        clean(pr?.title ?? `feat: ${ticket.title}`, secrets)
          .replace(/\s+/g, " ")
          .slice(0, 70),
        [
          new RegExp(`${part}\\b`).test(written) ? "" : part,
          written,
          "This draft holds a design for the project owner to look at. The code comes after they approve it.",
        ]
          .filter(Boolean)
          .join("\n\n"),
      );
      this.c.at?.("design pr created");
    }
    const { url } = open;
    let version = 0;
    store.transaction(() => {
      version = store.addDesign(ticket.issue, newDesign);
      store.post(
        `${ticket.issue}:design:${version}`,
        ticket.issue,
        clean(
          designComment(ticket.issue, { ...newDesign, version }, url),
          secrets,
        ),
      );
      store.move(ticket, "design_approval", {
        data: {
          prUrl: url,
          newDesign: undefined,
          designRequest: undefined,
          head: undefined,
          pr: undefined,
        },
      });
    });
    log.say(
      ticket.issue,
      `design v${version} is ready and waits for the project owner`,
    );
  }
}
