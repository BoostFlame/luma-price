import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { isDesign } from "../agents.ts";
import {
  backlog,
  type BacklogTicket,
  chosen,
  needsDesign,
  whyNot,
} from "../backlog.ts";
import { DOING, isOn, NEEDS_OWNER, notices, when } from "../commands.ts";
import type { Plan, VersionNote } from "../render.ts";
import type { Design, Question, Store, Thread, Ticket } from "../store.ts";
import { html, Html, inline, link, prose } from "./html.ts";

export type View = {
  home: string;
  store: Store;
  /** Goes with every button of this page. */
  token: string;
  /** What became of the last action. */
  said: string | null;
};
type Place = "home" | "ticket";

const frame = (title: string, body: Html, view?: View): Html =>
  html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
        <meta name="color-scheme" content="light dark" />
        <title>${title}</title>
        <link rel="stylesheet" href="/style.css" />
        <link rel="icon" href="/icon.svg" />
        ${view && html`<script src="/app.js" defer></script>`}
      </head>
      <body>
        <header class="glass top">
          <a class="name" href="/">LumaPrice agents</a>${view && power(view)}
        </header>
        <main>
          <p id="offline" class="banner bad" role="status" hidden>
            The dashboard is off or out of reach. This page shows how things
            were.
          </p>
          <p id="news" class="banner" role="status" hidden>
            Something changed since you opened this page.
            <button id="reload">Show it</button>
          </p>
          ${view?.said && html`<p class="banner" role="status">${view.said}</p>`}
          ${body}
        </main>
      </body>
    </html>`;

/** Whether the runner works, and the button to pause it. */
function power(view: View): Html {
  const on = isOn(view.store);
  const paused = view.store.meta("paused") !== null;
  return html`<span class="power"
    ><span class="chip ${on && !paused ? "good" : "quiet"}"
      >${on ? (paused ? "Paused" : "On") : "Off"}</span
    >${form(view, "home", { type: paused ? "resume" : "pause" }, html`<button>${paused ? "Resume" : "Pause"}</button>`)}</span
  >`;
}

/** A form for one command. The server checks each of these again. */
const form = (
  view: View,
  place: Place,
  fields: Record<string, string | number>,
  body: Html,
): Html =>
  html`<form method="post" action="/do">
    ${Object.entries({ token: view.token, back: place, ...fields }).map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}" />`)}${body}
  </form>`;

const section = (title: string, body: Html[], empty: string) =>
  html`<section>
    <h2>
      ${title}${body.length > 1 && html` <span class="count">${body.length}</span>`}
    </h2>
    ${body.length ? body : html`<p class="quiet">${empty}</p>`}
  </section>`;
const more = (label: string, body: Html, open = false): Html =>
  open
    ? html`<details open>
        <summary>${label}</summary>
        ${body}
      </details>`
    : html`<details>
        <summary>${label}</summary>
        ${body}
      </details>`;
const list = (items: (string | Html)[]): Html =>
  html`<ul>
    ${items.map((i) => html`<li>${typeof i === "string" ? inline(i) : i}</li>`)}
  </ul>`;
const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export function enterPage(failed: boolean): Html {
  return frame(
    "Sign in",
    html`<section class="card glass sign-in">
      <h1>Sign in</h1>
      ${failed && html`<p class="banner bad">That didn’t work. A link from <code>luma open</code> works once, for one minute.</p>`}
      <p>
        In the project folder on the MacBook, run
        <code>local-agents/luma open</code>. It opens this page signed in.
      </p>
      ${withPasscode()}
    </section>`,
  );
}
/** The same on a phone. With the code of a link, one tap signs it in. */
export function enterPhonePage(failed: boolean, code: string | null): Html {
  return frame(
    "Sign in",
    html`<section class="card glass sign-in">
      <h1>Sign in on this phone</h1>
      ${failed && html`<p class="banner bad">That didn’t work. A link works once, for 5 minutes.</p>`}
      ${
        code
          ? html`<p>This phone then stays signed in for 30 days.</p>
              <form method="post" action="/enter">
                <input type="hidden" name="code" value="${code}" />
                <button class="main">Sign in</button>
              </form>`
          : html`<p>
              On the MacBook, in the project folder, run
              <code>local-agents/luma phone on</code>. Then scan the code it
              shows with this phone.
            </p>`
      }
      ${withPasscode()}
    </section>`,
  );
}
const withPasscode = (): Html =>
  more(
    "Use the passcode instead",
    html`<form method="post" action="/enter">
      <label for="passcode">Passcode</label
      ><input
        id="passcode"
        name="passcode"
        type="password"
        autocomplete="current-password"
        required
      />
      <p class="quiet">
        On the MacBook, it is in the file <code>dashboard.key</code>, in the
        runner’s folder.
      </p>
      <button class="main">Sign in</button>
    </form>`,
  );
export const messagePage = (text: string): Html =>
  frame(
    "LumaPrice agents",
    html`<section class="card glass sign-in">
      <p>${text}</p>
      <p><a href="/">Go to the start</a></p>
    </section>`,
  );

export function homePage(view: View): Html {
  const { store } = view;
  const tickets = store.tickets();
  const current = store.meta("current");
  const working = tickets.filter((t) => t.step in DOING);
  const urgent = store.urgent();
  const waiting = tickets.filter((t) => NEEDS_OWNER.includes(t.step));
  const now = working.filter((t) => String(t.issue) === current);
  const queue = working.filter((t) => String(t.issue) !== current);
  const done = tickets.filter((t) => t.step === "merged").reverse();
  const stopped = tickets.filter((t) => t.step === "stopped");
  return frame(
    waiting.length || urgent.length
      ? `(${waiting.length + (urgent.length ? 1 : 0)}) LumaPrice agents`
      : "LumaPrice agents",
    html`<h1 class="hidden">What the agents are doing</h1>
      ${problems(view)}
      <div class="columns">
        <div>
          ${section(
            "Needs you",
            [
              ...[...new Set(urgent.map((u) => u.issue))].map((issue) =>
                urgentCard(view, issue, "home"),
              ),
              ...waiting.map(
                (t) =>
                  html`<article class="card glass">
                    ${heading(t)}${decision(view, t, "home")}
                  </article>`,
              ),
            ],
            "Nothing needs you right now.",
          )}
        </div>
        <div>
          ${section(
            "Working now",
            now.map(
              (t) =>
                html`<article class="card glass">
                  ${heading(t)}${progress(view, t)}
                </article>`,
            ),
            "No ticket is being worked on.",
          )}
          ${section(
            "Queue",
            queue.map((t) => row(t, `Next: ${DOING[t.step]}`)),
            "Empty. Choose a ticket below.",
          )}
          ${nextUp(view)}
          ${section(
            "Done",
            done.slice(0, 20).map((t) => row(t, summary(store, t))),
            "No ticket is merged yet.",
          )}
          ${
            stopped.length > 0 &&
            section(
              "Stopped",
              stopped.map((t) => row(t, t.note)),
              "",
            )
          }
        </div>
      </div>`,
    view,
  );
}

export function ticketPage(view: View, ticket: Ticket): Html {
  const { store } = view;
  const { issue } = ticket;
  const plans = store.plans(issue);
  const threads = store.threads(issue);
  const answered = store.questions(issue).filter((q) => q.answer !== null);
  const usage = store.usage(issue);
  const pictures = screenshots(view.home, issue);
  const designs = store.designs(issue);
  const waiting = NEEDS_OWNER.includes(ticket.step);
  return frame(
    `Ticket ${issue}`,
    html`<p><a class="back" href="/">All tickets</a></p>
      <h1>${ticket.title}</h1>
      <p class="quiet links">
        ${link(`https://github.com/BoostFlame/luma-price/issues/${issue}`, `Ticket ${issue}`)}${ticket.data.prUrl && html` · ${link(ticket.data.prUrl, "Pull request")}`}${ticket.data.risk && html` · ${ticket.data.risk} risk`}
      </p>
      ${problems(view)}
      ${store.urgent().some((u) => u.issue === issue) && urgentCard(view, issue, "ticket")}
      ${waiting && section("Needs you", [html`<article class="card glass">${decision(view, ticket, "ticket")}</article>`], "")}
      ${
        !waiting &&
        html`<section>
          <h2>Now</h2>
          <article class="card glass">
            ${ticket.step in DOING ? progress(view, ticket) : html`<p>${ticket.step === "merged" ? `Merged. ${summary(store, ticket)}` : ticket.note}</p>`}
          </article>
        </section>`
      }
      ${
        designs.length > 0 &&
        html`<section>
          <h2>Design</h2>
          ${designs.map((d, i) => html`<article class="card glass">${more(`Design v${d.version}`, design(issue, d), i === 0 && (waiting || !plans.length))}</article>`)}
        </section>`
      }
      ${
        plans.length > 0 &&
        html`<section>
          <h2>Plan</h2>
          ${plans.map((p, i) => html`<article class="card glass">${more(`Plan v${p.version}`, plan(p.version, p.body), i === 0)}</article>`)}
        </section>`
      }
      ${
        threads.length > 0 &&
        section(
          "Findings",
          // The ones that still matter come first, then the newest.
          [
            ...threads.filter((t) => t.status !== "resolved"),
            ...threads.filter((t) => t.status === "resolved").reverse(),
          ].map(finding),
          "",
        )
      }
      ${
        answered.length > 0 &&
        html`<section>
          <h2>Questions and answers</h2>
          <article class="card glass">
            <dl>
              ${answered.map(
                (q) =>
                  html`<dt>${inline(q.question)}</dt>
                    <dd>${inline(q.answer ?? "")}</dd>`,
              )}
            </dl>
          </article>
        </section>`
      }
      ${
        pictures.length > 0 &&
        html`<section>
          <h2>QA’s screenshots</h2>
          ${shots(pictures)}
        </section>`
      }
      ${
        waiting &&
        html`<section>
          <h2>Latest steps</h2>
          <article class="card glass">${steps(view.home, issue, 12)}</article>
        </section>`
      }
      ${
        usage.length > 0 &&
        html`<section>
          <h2>Claude usage</h2>
          <article class="card glass">
            <div class="scroll" tabindex="0">
              <table>
                <thead>
                  <tr>
                    <th>Agent</th>
                    <th class="number">Time</th>
                    <th class="number">Tokens</th>
                  </tr>
                </thead>
                <tbody>
                  ${usage.map(
                    (u) =>
                      html`<tr>
                        <td>${u.agent.replaceAll("-", " ")}</td>
                        <td class="number">${minutes(u.ms)}</td>
                        <td class="number">${u.tokens.toLocaleString("en")}</td>
                      </tr>`,
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>`
      }
      ${
        ticket.step !== "merged" &&
        ticket.step !== "stopped" &&
        html`<section class="end">
          ${more(
            "Stop this ticket",
            html`<p>
                The agents stop at once, and what is on GitHub stays there. To
                start again, remove the ready label on GitHub and add it back.
              </p>
              ${form(view, "ticket", { type: "stop", issue }, html`<button class="danger">Stop ticket ${issue}</button>`)}`,
          )}
        </section>`
      }`,
    view,
  );
}

function problems({ store }: View): Html {
  const lines = notices(store);
  if (!isOn(store))
    lines.unshift(
      "The runner is off. What you decide here is saved, and happens when it is on again. Start it with: local-agents/luma start",
    );
  return html`${lines.map((l) => html`<p class="banner notice">${l}</p>`)}`;
}
const heading = (t: Ticket) =>
  html`<h3><a href="/ticket/${t.issue}">${t.title}</a></h3>
    <p class="quiet">Ticket ${t.issue}</p>`;
const row = (t: Ticket, text: string) =>
  html`<a class="card glass row" href="/ticket/${t.issue}"
    ><strong>${t.title}</strong
    ><span class="quiet">Ticket ${t.issue}. ${text}</span></a
  >`;

/** Older than this, the page says when the runner last looked at GitHub. */
const OLD_MS = 10 * 60_000;
/** Open tickets that haven't started, to choose which ones the agents work on. */
function nextUp(view: View): Html {
  const { store } = view;
  const all = backlog(store);
  const sent = chosen(store);
  const [coming, able, blocked]: BacklogTicket[][] = [[], [], []];
  for (const t of all?.tickets ?? [])
    (sent.has(t.number) || t.ready === "owner"
      ? coming
      : whyNot(t)
        ? blocked
        : able
    )?.push(t);
  return html`<section>
    <h2>Choose what’s next</h2>
    ${!all && html`<p class="quiet">The open tickets appear here after the runner’s next look at GitHub.</p>`}
    ${all && !all.tickets.length && html`<p class="quiet">Every open ticket has been started.</p>`}
    ${
      all &&
      store.now() - all.at > OLD_MS &&
      html`<p class="quiet">
        As it was on GitHub at ${when(all.at)}. The runner looks again between
        steps.
      </p>`
    }
    ${
      coming.length > 0 &&
      html`<article class="card glass">
        <h3>On the way to the queue</h3>
        ${coming.map((t) => html`<div class="pick">${about(t)}${onGitHub(t)}</div>`)}
      </article>`
    }
    ${
      able.length > 0 &&
      html`<article class="card glass">
        ${form(
          view,
          "home",
          { type: "queue" },
          html`<p class="quiet">
              The agents take them one at a time. Those chosen together go by
              number.
            </p>
            ${able.map(
              (t) =>
                html`<div class="pick">
                  <label class="choice"
                    ><input
                      type="checkbox"
                      name="pick"
                      value="${t.number}"
                    />${about(t)}</label
                  >${onGitHub(t)}
                </div>`,
            )}
            <div class="buttons">
              <button class="main">Add to the queue</button>
            </div>`,
        )}
      </article>`
    }
    ${
      blocked.length > 0 &&
      html`<article class="card glass">
        <h3>Can’t start yet</h3>
        ${blocked.map((t) => html`<div class="pick">${about(t, `Not yet: ${whyNot(t)}.`)}${onGitHub(t)}</div>`)}
      </article>`
    }
  </section>`;
}
function about(t: BacklogTicket, why?: string): Html {
  const risk = t.labels.find((l) => l.startsWith("risk:"))?.slice(5);
  const facts = [
    `Ticket ${t.number}`,
    risk && `${risk} risk`,
    !why && needsDesign(t) && "starts with a design",
    !t.byOwner && "written by someone else, so you read its text first",
  ].filter(Boolean);
  return html`<span class="about"
    ><strong>${t.title}</strong
    ><span class="quiet">${facts.join(", ")}</span
    >${why && html`<span>${why}</span>`}</span
  >`;
}
const onGitHub = (t: BacklogTicket): Html =>
  html`<a
    href="https://github.com/BoostFlame/luma-price/issues/${t.number}"
    target="_blank"
    rel="noopener noreferrer"
    aria-label="Read ticket ${t.number} on GitHub"
    >Read</a
  >`;

const minutes = (ms: number) => `${Math.max(1, Math.round(ms / 60_000))} min`;
const thousands = (tokens: number) =>
  tokens < 1000
    ? `${tokens} tokens`
    : `${Math.round(tokens / 1000)} thousand tokens`;
function summary(store: Store, ticket: Ticket): string {
  const usage = store.usage(ticket.issue);
  const parts = [count(ticket.data.round ?? 1, "round")];
  if (usage.length)
    parts.push(
      `${minutes(usage.reduce((sum, u) => sum + u.ms, 0))} of agents`,
      thousands(usage.reduce((sum, u) => sum + u.tokens, 0)),
    );
  return parts.join(", ");
}
function progress({ store, home }: View, ticket: Ticket): Html {
  const { round, limit } = ticket.data;
  const working = String(ticket.issue) === store.meta("current");
  return html`<p class="now">${working ? "" : "Next: "}${DOING[ticket.step]}</p>
    ${round && html`<p class="chip quiet">Round ${round} of ${limit ?? 3}</p>`}
    ${steps(home, ticket.issue, 5)}`;
}
/** The last lines of the runner's log about a ticket. */
function steps(home: string, issue: number, size: number): Html {
  let log = "";
  try {
    log = readFileSync(path.join(home, "logs/runner.log"), "utf8");
  } catch {}
  const mark = `  Ticket ${issue}: `;
  const lines = log
    .split("\n")
    .filter((l) => l.slice(16).startsWith(mark))
    .slice(-size)
    .reverse();
  if (!lines.length) return html`<p class="quiet">Nothing yet.</p>`;
  return html`<ol class="steps">
    ${lines.map((l) => html`<li><time>${l.slice(5, 16)}</time> ${inline(l.slice(16 + mark.length))}</li>`)}
  </ol>`;
}

/** Findings that can't wait. The private ones are shown only here. */
function urgentCard(view: View, issue: number, place: Place): Html {
  const found = view.store.urgent().filter((u) => u.issue === issue);
  return html`<article class="card glass alert">
    <h3>Urgent: found while working on ticket ${issue}</h3>
    ${found.map(
      ({ thread }) =>
        html`<div class="item">
          <p><strong>${inline(thread.title)}</strong></p>
          ${thread.urgent && html`<p>${inline(thread.urgent)}</p>`}${prose(thread.body)}${spot(thread)}${thread.private ? html`<p class="quiet">Kept on this Mac. It may already be in the app, so GitHub doesn’t show it.</p>` : ""}
        </div>`,
    )}
    ${form(view, place, { type: "seen", issue, ids: found.map((u) => u.thread.id).join(",") }, html`<button>I’ve read ${found.length === 1 ? "it" : "them"}</button>`)}
  </article>`;
}

/** What the project owner has to decide, with its buttons. */
function decision(view: View, ticket: Ticket, place: Place): Html {
  const { store } = view;
  const { issue, seq, step, data } = ticket;
  const about = { issue, seq };
  const change = (label: string, help: string) =>
    more(
      label,
      form(
        view,
        place,
        { type: "changes", ...about },
        html`<label for="text-${issue}">${help}</label
          ><textarea
            id="text-${issue}"
            name="text"
            rows="4"
            maxlength="20000"
            required
          ></textarea
          ><button>Send</button>`,
      ),
    );

  if (step === "design_approval") {
    const latest = store.latestDesign(issue);
    if (!latest) return prose(ticket.note);
    return html`${place === "ticket" ? html`<p>Look at the design below, then decide.</p>` : design(issue, latest)}
      <p>
        To try it, open the preview on the pull request and add
        <code>/designs/${issue}/index.html</code> to its address.
      </p>
      <p class="quiet">${link(data.prUrl, "Open the pull request")}</p>
      <div class="buttons">
        ${form(view, place, { type: "approve-design", ...about, version: latest.version }, html`<button class="main">Approve Design v${latest.version}</button>`)}
      </div>
      ${change("Ask for a change", "What should the designer change?")}`;
  }

  if (step === "answers") {
    const open = store.openQuestions(issue);
    return html`<p>The architect asks before writing the plan.</p>
      ${form(
        view,
        place,
        { type: "answer", ...about },
        html`${open.map((q) => question(issue, q))}
          <div class="buttons">
            <button class="main">Send my answers</button
            ><button name="all" value="1" formnovalidate>
              Use every recommendation
            </button>
          </div>`,
      )}`;
  }

  if (step === "approval") {
    const latest = store.plans(issue)[0];
    if (!latest) return prose(ticket.note);
    return html`${place === "ticket" && html`<p>Read the plan below, then decide.</p>`}${place === "home" && planTop(latest.version, latest.body)}
      ${place === "home" && html`<p><a href="/ticket/${issue}">Read the whole plan</a></p>`}
      <div class="buttons">
        ${form(view, place, { type: "approve", ...about, version: latest.version }, html`<button class="main">Approve Plan v${latest.version}</button>`)}
      </div>
      ${change("Ask for a change", "What should the architect change?")}`;
  }

  if (step === "merge_approval") {
    const { card, head = "", reasons = [], untested = [], said = {} } = data;
    const open = store.threads(issue).filter((t) => t.status === "open");
    const pictures = screenshots(view.home, issue).slice(0, 1);
    return html`${
        card &&
        html`<h4>What changes in the app</h4>
          ${prose(card.what_changed)}`
      }
      <h4>Why you are asked</h4>
      ${list(reasons)}
      ${
        open.length > 0 &&
        place === "home" &&
        html`<h4>Still open</h4>
          ${open.map(finding)}`
      }
      ${
        untested.length > 0 &&
        html`<h4>What QA couldn’t test</h4>
          ${list(untested)}`
      }
      <h4>What each agent concluded</h4>
      <dl>
        ${(
          [
            [
              "Code review",
              card?.conclusions.code_review ?? said["code-review"],
            ],
            ["Security", card?.conclusions.security ?? said.security],
            ["QA", card?.conclusions.qa ?? said.qa],
          ] as const
        ).map(
          ([who, what]) =>
            html`<dt>${who}</dt>
              <dd>${inline(what ?? "Hasn’t looked at this version yet")}</dd>`,
        )}
      </dl>
      ${
        place === "home" &&
        pictures.length > 0 &&
        html`<h4>Screenshots</h4>
          ${shots(pictures)}`
      }
      <p class="quiet">${link(data.prUrl, "Open the pull request")}</p>
      <p class="quiet">
        Your approval counts only for commit
        <code>${head}</code
        >.${open.length ? " It also settles the open findings: the code merges without them." : ""}
        Merging publishes nothing.
      </p>
      <div class="buttons">
        ${form(view, place, { type: "merge", ...about, commit: head }, html`<button class="main">Approve and merge ${head.slice(0, 7)}</button>`)}
      </div>
      ${change("Ask for changes", "What should the developer agent change?")}`;
  }

  // Stopped on a problem.
  if (data.textToAccept && data.textToRead)
    return html`<p>
        Agents work only from a text you have read. This one is new, changed, or
        written by someone else.
      </p>
      <h4>${data.textToRead.title}</h4>
      <div class="raw">${data.textToRead.body || "(empty)"}</div>
      <div class="buttons">
        ${form(view, place, { type: "accept", ...about, code: data.textToAccept }, html`<button class="main">Let agents use this text</button>`)}
      </div>`;
  const open = store.threads(issue).filter((t) => t.status === "open");
  return html`${prose(ticket.note)}
    ${open.length > 0 && place === "home" && open.map(finding)}
    <div class="buttons">
      ${form(view, place, { type: "retry", ...about }, html`<button class="main">Try again</button>`)}
    </div>
    ${(isDesign(data.retryStep) || data.pushed || store.latestPlan(issue)) && change("Ask for a change", `What should the ${isDesign(data.retryStep) ? "designer" : data.pushed ? "developer agent" : "architect"} change?`)}`;
}

function question(issue: number, q: Question): Html {
  const id = `${issue}-${q.number}`;
  const recommended = (o: string) =>
    o.trim().toLowerCase() === q.recommendation.trim().toLowerCase();
  return html`<fieldset>
    <legend>${q.number}. ${inline(q.question)}</legend>
    ${!q.options.some(recommended) && html`<p><strong>Recommended:</strong> ${inline(q.recommendation)}</p>`}
    <p class="quiet">${inline(q.why)}</p>
    ${q.options.map((o) => html`<label class="choice"><input type="radio" name="pick-${q.number}" value="${o}" /><span>${inline(o)}${recommended(o) && html` <span class="chip">Recommended</span>`}</span></label>`)}
    <label for="own-${id}">Or in your own words</label
    ><input
      id="own-${id}"
      name="own-${q.number}"
      type="text"
      maxlength="2000"
      autocomplete="off"
    />
  </fieldset>`;
}

const spot = (t: Thread) =>
  t.path &&
  html`<p class="quiet">
    <code>${t.path}${t.line ? `:${t.line}` : ""}</code>
  </p>`;
const KINDS: Record<Thread["severity"], string> = {
  bug: "Bug",
  rule: "Broken rule",
  vuln: "Security problem",
  suggestion: "Suggestion",
};
const BY = { "code-review": "Code review", security: "Security", qa: "QA" };
/** One finding with both sides. */
function finding(t: Thread): Html {
  const state =
    t.status === "open"
      ? "Open"
      : t.status === "sorting"
        ? "Being sorted"
        : t.tracked_in
          ? `Tracked in ticket ${t.tracked_in}`
          : "Settled";
  const body = html`${t.private && html`<p class="quiet">Private: kept on this Mac, not on GitHub.</p>`}${prose(t.body)}${spot(t)}${t.replies.map(
    (r) =>
      html`<div class="reply">
        <p>
          <strong>${r.by}</strong> <span class="quiet">round ${r.round}</span>
        </p>
        ${prose(r.text)}
      </div>`,
  )}`;
  return html`<article class="card glass finding">
    <p>
      <span class="chip ${t.status === "open" ? "bad" : "quiet"}"
        >${state}</span
      >
      <span class="quiet"
        >${KINDS[t.severity]}, from ${BY[t.raised_by]} in round ${t.round}</span
      >
    </p>
    <h3>${inline(t.title)}</h3>
    ${t.status === "resolved" ? more("Read it", body) : body}
  </article>`;
}

export type SavedPlan = Plan & { note?: VersionNote };
/** What the project owner reads: the first four sections. */
function planTop(version: number, text: string): Html {
  const p = JSON.parse(text) as SavedPlan;
  return html`${
      p.note &&
      html`<div class="note">
        <p>
          <strong
            >${version > 1 ? `Changed since v${version - 1}:` : "This version:"}</strong
          >
          ${inline(p.note.what_changed)}
        </p>
        <p><strong>Why:</strong> ${inline(p.note.why)}</p>
        <p><strong>Asked by:</strong> ${inline(p.note.asked_by)}</p>
      </div>`
    }
    <h4>1. In short</h4>
    ${prose(p.in_short)}
    <h4>2. Risk</h4>
    <p>
      <span class="chip ${p.risk.level === "high" ? "bad" : "quiet"}"
        >${p.risk.level}</span
      >
      ${inline(p.risk.reason)}
    </p>
    <h4>3. Decisions</h4>
    ${none(
      p.decisions.map(
        (d) =>
          html`<li>
            <p><strong>${inline(d.question)}</strong></p>
            <p>${inline(d.answer)}</p>
            <p class="quiet">Recommended: ${inline(d.recommendation)}</p>
          </li>`,
      ),
    )}
    <h4>4. What could go wrong</h4>
    ${none(
      p.what_could_go_wrong.map(
        (r) =>
          html`<li>
            <p><strong>${inline(r.risk)}</strong></p>
            <p>${inline(r.avoided_by)}</p>
            <p class="quiet">To undo: ${inline(r.undo)}</p>
          </li>`,
      ),
    )}`;
}
const none = (items: Html[]): Html =>
  items.length
    ? html`<ul class="plain">
        ${items}
      </ul>`
    : html`<p>None</p>`;
function plan(version: number, text: string): Html {
  const p = JSON.parse(text) as SavedPlan;
  return html`${planTop(version, text)}
    <h4>5. Tests</h4>
    ${none(
      p.tests.map(
        (t) =>
          html`<li>
            <p>
              <strong>${t.criterion}</strong> ${inline(t.test)}
              <span class="chip quiet">${t.type}</span>
            </p>
            ${t.file && html`<p><code>${t.file}</code></p>`}
            <p class="quiet">
              ${t.expected_today === "pass" ? "Already passes and must keep passing: " : "Fails today: "}${inline(t.why_today)}
            </p>
          </li>`,
      ),
    )}
    <h4>6. Files</h4>
    ${none(
      p.files.map(
        (f) =>
          html`<li>
            <p>
              <span class="chip quiet">${f.action}</span> <code>${f.path}</code>
            </p>
            <p>${inline(f.change)}</p>
          </li>`,
      ),
    )}
    <h4>7. Steps</h4>
    <ol>
      ${p.steps.map(
        (s) =>
          html`<li>
            <p>${inline(s.do)}</p>
            <p class="quiet">After this: ${inline(s.true_after)}</p>
          </li>`,
      )}
    </ol>
    <h4>8. Technical choices</h4>
    ${none(
      p.technical_choices.map(
        (c) =>
          html`<li>
            <p><strong>${inline(c.choice)}</strong></p>
            <p>${inline(c.why)}</p>
          </li>`,
      ),
    )}
    <h4>9. Not included</h4>
    ${p.not_included.length ? list(p.not_included) : html`<p>None</p>`}`;
}

function design(issue: number, d: Design): Html {
  const names = d.screens.map((s) => path.basename(s.file));
  return html`${prose(d.summary)}
    <p class="quiet">
      Lowest text contrast:
      ${d.lowestContrast === null ? "not measured" : `${d.lowestContrast}:1`}.
    </p>
    ${shots([{ run: d.run, names, issue }])}`;
}

type Shots = { run: string; names: string[]; issue: number };
/** The pictures of each run after the design, newest first. */
function screenshots(home: string, issue: number): Shots[] {
  const folder = path.join(home, "runs");
  const read = (at: string) => {
    try {
      return readdirSync(at, { withFileTypes: true });
    } catch {
      return [];
    }
  };
  return read(folder)
    .filter(
      (r) =>
        r.isDirectory() &&
        r.name.startsWith(`${issue}-`) &&
        !r.name.endsWith("-design"),
    )
    .map((r) => ({
      run: r.name,
      issue,
      names: read(path.join(folder, r.name, "screens"))
        .filter((f) => f.isFile() && /^\w[\w.-]*\.(png|jpe?g)$/.test(f.name))
        .map((f) => f.name)
        .sort(),
    }))
    .filter((r) => r.names.length)
    .sort((a, b) => Number(b.run.split("-")[1]) - Number(a.run.split("-")[1]));
}
const shots = (runs: Shots[]): Html =>
  html`${runs.map((r, i) => {
    const pictures = html`<div class="shots">
      ${r.names.map(
        (n) =>
          html`<figure>
            <a href="/screen/${r.issue}/${r.run}/${n}"
              ><img
                src="/screen/${r.issue}/${r.run}/${n}"
                alt="${n.replace(/\.\w+$/, "").replaceAll(/[-_]/g, " ")}"
            /></a>
            <figcaption>${n}</figcaption>
          </figure>`,
      )}
    </div>`;
    return i ? more("An earlier version", pictures) : pictures;
  })}`;
