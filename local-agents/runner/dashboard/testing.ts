import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Plan, VersionNote } from "../render.ts";
import { type BacklogTicket, saveBacklog } from "../backlog.ts";
import { type Step, Store, type Thread, type TicketData } from "../store.ts";
import type { SavedPlan } from "./pages.ts";
import { Dashboard } from "./server.ts";

/** A 1 × 1 PNG. */
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
export const HEAD = "1a2b3c4d5e6f".padEnd(40, "0");

export type Answer = {
  status: number;
  body: string;
  headers: Record<string, string | string[] | undefined>;
};
export type Ask = {
  method?: string;
  headers?: Record<string, string>;
  form?: Record<string, string>;
};

/** A dashboard over made-up tickets, and a browser that sends exactly the headers it is told to. */
export class Desk {
  readonly home: string;
  readonly store: Store;
  readonly dashboard: Dashboard;
  private readonly own: boolean;
  port = 0;
  cookie = "";

  /** By default with its own saved state. A test of the runner brings that one. */
  constructor(world?: { home: string; store: Store }) {
    this.own = !world;
    this.home = world?.home ?? mkdtempSync(path.join(tmpdir(), "luma-desk-"));
    this.store = world?.store ?? new Store(this.home);
    mkdirSync(path.join(this.home, "logs"), { recursive: true });
    this.dashboard = new Dashboard(this.home, this.store, { waitMs: 0 });
  }

  async start(port = 0) {
    this.port = await this.dashboard.listen(port);
  }
  async remove() {
    await this.dashboard.close();
    if (!this.own) return;
    this.store.close();
    rmSync(this.home, { recursive: true, force: true });
  }
  get origin() {
    return `http://127.0.0.1:${this.port}`;
  }
  ask(at: string, { method = "GET", headers = {}, form }: Ask = {}) {
    return new Promise<Answer>((resolve, reject) => {
      const sent = request(
        {
          host: "127.0.0.1",
          port: this.port,
          path: at,
          method,
          headers: {
            ...(this.cookie ? { cookie: this.cookie } : {}),
            ...(form
              ? {
                  "content-type": "application/x-www-form-urlencoded",
                  origin: this.origin,
                }
              : {}),
            ...headers,
          },
        },
        (response) => {
          let body = "";
          response.setEncoding("latin1");
          response.on("data", (d: string) => (body += d));
          response.on("end", () =>
            resolve({
              status: response.statusCode ?? 0,
              body: Buffer.from(body, "latin1").toString("utf8"),
              headers: response.headers,
            }),
          );
        },
      );
      sent.on("error", reject);
      sent.end(form ? new URLSearchParams(form).toString() : undefined);
    });
  }
  /** Signs in as the `luma open` command does. */
  async enter() {
    const answer = await this.ask(
      `/enter?code=${this.dashboard.keys.oneTimeCode(this.store)}`,
    );
    this.cookie = String(answer.headers["set-cookie"]).split(";")[0] ?? "";
    return answer;
  }
  async page(at = "/") {
    return (await this.ask(at)).body;
  }
  /** Sends a form the way the page would, with the hidden fields found on that page. */
  async press(at: string, type: string, extra: Record<string, string> = {}) {
    const page = await this.page(at);
    const form = [...page.matchAll(/<form[^>]*>[\s\S]*?<\/form>/g)]
      .map((m) => m[0])
      .find((f) => f.includes(`name="type" value="${type}"`));
    if (!form) throw new Error(`No ${type} form on ${at}`);
    const hidden = Object.fromEntries(
      [...form.matchAll(/type="hidden" name="([^"]+)" value="([^"]*)"/g)].map(
        (m) => [m[1] ?? "", m[2] ?? ""],
      ),
    );
    return this.ask("/do", {
      method: "POST",
      form: { ...hidden, ...extra },
    });
  }
  events() {
    return this.store.openEvents();
  }

  ticket(issue: number, step: Step, data: TicketData = {}, note = "") {
    const { store } = this;
    store.addTicket(
      issue,
      TITLES[issue] ?? "Add a sum helper",
      ["feature"],
      `2026-12-23T10:00:${String(issue % 60).padStart(2, "0")}Z`,
    );
    store.move(store.ticket(issue)!, step, { note, data });
    return store.ticket(issue)!;
  }
  /** Open tickets on GitHub, as if the runner had just looked. */
  backlog(...tickets: (Partial<BacklogTicket> & { number: number })[]) {
    saveBacklog(
      this.store,
      tickets.map((t) => ({
        title: TITLES[t.number] ?? "Add a sum helper",
        labels: ["feature", "risk:low"],
        byOwner: true,
        ready: null,
        waitsFor: [],
        blockedBy: 0,
        ...t,
      })),
    );
  }
  plan(issue: number, change: Partial<Plan> = {}, note?: Partial<VersionNote>) {
    const plan: SavedPlan = {
      in_short:
        "Admins can change a product's price from its page. Helpers still only see it.",
      risk: { level: "high", reason: "It changes who can write prices." },
      decisions: [
        {
          question: "Can a Helper suggest a price?",
          answer: "No",
          recommendation: "No, it adds a second list to keep up",
        },
      ],
      what_could_go_wrong: [
        {
          risk: "A Helper changes a price",
          avoided_by: "The database refuses it, not only the screen",
          undo: "Remove the new rule with one migration",
        },
      ],
      tests: [
        {
          criterion: "AC-1",
          file: "src/lib/price.test.ts",
          test: "saves centavos",
          type: "unit",
          expected_today: "fail",
          why_today: "There is no save yet",
        },
      ],
      files: [
        {
          path: "src/lib/price.ts",
          action: "change",
          change: "Save the price in centavos",
        },
      ],
      steps: [{ do: "Add the rule.", true_after: "Helpers are refused." }],
      technical_choices: [{ choice: "One table", why: "It is simpler" }],
      not_included: ["Price history"],
      ...change,
      note: {
        what_changed: "First version",
        why: "A new ticket",
        asked_by: "the project owner",
        ...note,
      },
    };
    return this.store.addPlan(issue, plan.risk.level, JSON.stringify(plan));
  }
  /** A design version with its screenshots. */
  design(issue: number, pictures: Buffer[] = [PNG, PNG]) {
    const run = `${this.store.designs(issue).length + 3}-design`;
    const names = pictures.map((_, i) => `0${i + 1}-menu.png`);
    names.forEach((name, i) => this.screen(issue, run, name, pictures[i]));
    return this.store.addDesign(issue, {
      commit: HEAD,
      run: `${issue}-${run}`,
      summary: "The menu has a choice of light, dark or the phone's setting.",
      screens: names.map((name) => ({
        name: "Menu",
        file: `docs/designs/${issue}/screens/${name}`,
      })),
      lowestContrast: 4.8,
    });
  }
  finding(issue: number, change: Partial<Thread> = {}) {
    return this.store.addThread(issue, {
      key: `${issue}:${Math.random()}`,
      round: 1,
      raised_by: "code-review",
      severity: "bug",
      title: "The price is rounded wrong",
      body: "`Bs 9,50` is saved as 9.",
      path: "src/lib/price.ts",
      line: 12,
      status: "open",
      private: false,
      tracked_in: null,
      needs_check: false,
      urgent: null,
      replies: [],
      ...change,
    });
  }
  questions(issue: number) {
    this.store.addQuestions(issue, [
      {
        number: 1,
        question: "Who may see deleted products?",
        options: ["Only Admins", "Everyone"],
        recommendation: "Only Admins",
        why: "Helpers don't need them to look up a price.",
      },
      {
        number: 2,
        question: "How long are they kept?",
        options: ["30 days", "Forever"],
        recommendation: "30 days",
        why: "It is what the brief says.",
      },
    ]);
  }
  screen(issue: number, run: string, name: string, bytes: Buffer = PNG) {
    const folder = path.join(this.home, "runs", `${issue}-${run}`, "screens");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, name), bytes);
    return `/screen/${issue}/${issue}-${run}/${name}`;
  }
}
const TITLES: Record<number, string> = {
  17: "Change a product's price",
  21: "Show deleted products to Admins",
  24: "Search by category",
  26: "Import prices from a file",
  30: "Remember light or dark mode",
  12: "Show prices in Bs",
  31: "Show when a price last changed",
  33: "Keep the last search open",
  34: "Edit categories",
  36: "Move products between categories",
  38: "New look for the product page",
};
export const mergeData = (change: TicketData = {}): TicketData => ({
  head: HEAD,
  prNumber: 101,
  prUrl: "https://github.com/BoostFlame/luma-price/pull/101",
  pushed: HEAD,
  round: 2,
  limit: 3,
  risk: "high",
  reasons: ["The ticket is high risk"],
  said: { "code-review": "Fine", security: "Fine", qa: "Fine" },
  card: {
    commit: HEAD,
    doubts: [],
    what_changed: "Admins can change a price from the product's page.",
    conclusions: {
      code_review: "Matches the plan.",
      security: "Helpers are refused by the database.",
      qa: "Works on a phone, in both languages.",
    },
  },
  ...change,
});
