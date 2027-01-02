import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  type AgentKind,
  agentName,
  type AgentOutcome,
  claudeArgs,
  readClaude,
  WRITERS,
} from "./claude.ts";
import { AGENTS } from "./config.ts";
import { INBOX, PROJECT, type TestDatabase, TYPES_FILE } from "./database.ts";
import { LABEL, limits, NAME, NET } from "./docker.ts";
import { exec, must, ToolError } from "./exec.ts";
import { clean } from "./render.ts";
import type { Repo } from "./repo.ts";

export { LABEL, limits, NET };

export type AgentJob = {
  kind: AgentKind;
  issue: number;
  /** Folder on the Mac for this run: `input/` is shown to the agent, the rest is kept as a log. */
  dir: string;
  branch: string;
  base: string;
  start: string;
  /** Keep the commits between base and start, instead of leaving them as uncommitted files. */
  keepCommits: boolean;
  schema: string;
  prompt: string;
  /** Build the app and run it for this agent, with the test database behind it. */
  app?: boolean;
  signal: AbortSignal;
};
export type AgentRun = AgentOutcome & {
  /** Commit in the runner's own repository with every file as the agent left it. */
  files: string | null;
  /** The agent's last commit, or null when it made none. */
  head: string | null;
  /** Names of the screenshots it left, saved in `screens/` of the run's folder. */
  screens: string[];
};
export type ScanJob = {
  dir: string;
  branch: string;
  base: string;
  commit: string;
  signal: AbortSignal;
};
export type Command = {
  name: string;
  run: string[];
  /** File the command writes its results to, under /output. */
  report?: string;
};
export type CommandResult = {
  name: string;
  ok: boolean;
  log: string;
  report: string | null;
};
export type CheckJob = {
  issue: number;
  dir: string;
  branch: string;
  commit: string;
  commands: Command[];
  /** Also compare the database types file with the real tables. */
  types?: boolean;
  signal: AbortSignal;
};

/** The extra check's name in the results. */
export const TYPES_CHECK = "database types";

/** Where agents and checks run. Tests use a stand-in without Docker. */
export type Sandbox = {
  agent(job: AgentJob): Promise<AgentRun>;
  checks(job: CheckJob): Promise<CommandResult[]>;
  /** Runs the security scanners and returns their reports by file name. */
  scan(job: ScanJob): Promise<Record<string, string>>;
  /** Removes what a crashed run left behind. */
  cleanUp(): Promise<void>;
};

export const GATEWAY = `${NAME}-gateway`;
const STORE = `${NAME}-packages`;
/** Containers and volumes of one kind of run. Two kinds can run at the same time. */
const nameOf = (part: string, what: string) => `${NAME}-run-${part}-${what}`;
/** The app QA uses. The agent sees it as http://localhost:3000. */
const APP = nameOf("qa", "app");
export const SCANNERS = ["gitleaks", "pnpm audit", "semgrep"];

export class DockerSandbox implements Sandbox {
  readonly repo: Repo;
  readonly database: TestDatabase;
  private readonly context: string;
  private readonly token: string;
  readonly image: string;
  readonly scanners: string;

  constructor(
    repo: Repo,
    database: TestDatabase,
    context: string,
    token: string,
  ) {
    this.repo = repo;
    this.database = database;
    this.context = context;
    this.token = token;
    this.image = this.imageName("luma-agents", context);
    this.scanners = this.imageName(
      "luma-scanners",
      path.join(context, "scanners"),
    );
  }
  /** A new name whenever a file changes, so a changed container is always built again. */
  private imageName(name: string, folder: string): string {
    const hash = createHash("sha256");
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort(
      (a, b) => (a.name < b.name ? -1 : 1),
    ))
      if (entry.isFile())
        hash
          .update(entry.name)
          .update(readFileSync(path.join(folder, entry.name)));
    return `${name}:${hash.digest("hex").slice(0, 12)}`;
  }

  /** Builds the image when its files changed, and starts the gateway. */
  async prepare(): Promise<void> {
    if ((await exec("docker", ["info"], { timeoutMs: 30_000 })).code !== 0)
      throw new ToolError(
        "Docker isn't running. Open Docker Desktop and try again",
      );
    for (const [image, folder] of [
      [this.image, this.context],
      [this.scanners, path.join(this.context, "scanners")],
    ] as const)
      if ((await exec("docker", ["image", "inspect", image])).code !== 0)
        await must("docker", ["build", "-q", "-t", image, folder], {
          timeoutMs: 20 * 60_000,
        });
    for (const [name, flags] of [
      [NET.inside, ["--internal"]],
      [NET.checks, ["--internal"]],
      [NET.outside, []],
    ] as const)
      if ((await exec("docker", ["network", "inspect", name])).code !== 0)
        await must("docker", [
          "network",
          "create",
          "--label",
          LABEL,
          ...flags,
          name,
        ]);
    await this.cleanUp();
    await exec("docker", ["rm", "-f", GATEWAY]);
    // The token goes in through the environment, not the command line, where other programs could read it.
    const args = limits(GATEWAY, NET.outside).filter(
      (a) => a !== "--rm" && a !== "--dns" && a !== "127.0.0.1",
    );
    await must(
      "docker",
      [
        "create",
        ...args.slice(1),
        "-e",
        "CLAUDE_TOKEN",
        this.image,
        "node",
        "/opt/luma/gateway.mjs",
      ],
      {
        env: { ...process.env, CLAUDE_TOKEN: this.token },
      },
    );
    await must("docker", ["network", "connect", NET.inside, GATEWAY]);
    await must("docker", ["start", GATEWAY]);
  }
  async shutDown(): Promise<void> {
    await this.cleanUp();
    await exec("docker", ["rm", "-f", GATEWAY]);
  }

  /** Removes what runs left behind: every kind, or only one. */
  async cleanUp(part?: string): Promise<void> {
    const mine = [
      "--filter",
      `label=${LABEL}`,
      "--filter",
      `name=${NAME}-run-${part ? `${part}-` : ""}`,
    ];
    const lines = (text: string) => text.split("\n").filter(Boolean);
    const boxes = lines(await must("docker", ["ps", "-aq", ...mine]));
    if (boxes.length) await exec("docker", ["rm", "-f", ...boxes]);
    const volumes = lines(
      await must("docker", ["volume", "ls", "-q", ...mine]),
    );
    if (volumes.length) await exec("docker", ["volume", "rm", ...volumes]);
  }

  /** A new workspace with the ticket's code, and its packages when something has to run. No package runs install scripts. */
  private async workspace(
    part: string,
    job: { dir: string; branch: string; signal: AbortSignal },
    base: string,
    start: string,
    options: { keepCommits?: boolean; packages?: boolean } = {},
  ): Promise<string[]> {
    await this.cleanUp(part);
    const input = path.join(job.dir, "input");
    mkdirSync(input, { recursive: true });
    await this.repo.bundle(path.join(input, "repo.bundle"), [base, start]);
    for (const what of ["files", "output"])
      await must("docker", [
        "volume",
        "create",
        "--label",
        LABEL,
        nameOf(part, what),
      ]);
    const files = ["-v", `${nameOf(part, "files")}:/workspace`];
    await must(
      "docker",
      [
        ...limits(nameOf(part, "load"), "none"),
        ...files,
        "-v",
        `${input}:/input:ro`,
        ...(options.keepCommits ? ["-e", "KEEP_COMMITS=1"] : []),
        this.image,
        "/opt/luma/load.sh",
        job.branch,
        base,
        start,
      ],
      { signal: job.signal, timeoutMs: 120_000 },
    );
    if (options.packages)
      await must(
        "docker",
        [
          ...limits(nameOf(part, "install"), NET.inside),
          ...files,
          ...[
            "-v",
            `${STORE}:/store`,
            "-e",
            `npm_config_registry=http://${GATEWAY}:8080/npm/`,
            this.image,
          ],
          ...[
            "pnpm",
            "install",
            "--frozen-lockfile",
            "--ignore-scripts",
            "--ignore-pnpmfile",
            "--store-dir",
            "/store",
          ],
        ],
        { signal: job.signal, timeoutMs: 10 * 60_000 },
      );
    return [...files, "-v", `${nameOf(part, "output")}:/output`];
  }

  /** How an agent's container starts. The isolation test uses the same one. */
  agentBox(
    dir: string,
    volumes: string[],
    part = "agent",
    settings: string[] = [],
  ): string[] {
    return [
      ...limits(nameOf(part, "agent"), NET.inside),
      "-i",
      ...volumes,
      ...["-v", `${path.join(dir, "input")}:/input:ro`],
      // Not the real token: the gateway swaps it for the real one on the way out.
      ...[
        "-e",
        "CLAUDE_CODE_OAUTH_TOKEN=added-by-the-gateway",
        "-e",
        `ANTHROPIC_BASE_URL=http://${GATEWAY}:8080/claude`,
      ],
      ...[
        "-e",
        `npm_config_registry=http://${GATEWAY}:8080/npm/`,
        "-e",
        "npm_config_ignore_scripts=true",
      ],
      ...[
        "-e",
        "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
        "-e",
        "NEXT_PUBLIC_SUPABASE_ANON_KEY=not-a-real-key",
        "-e",
        "SUPABASE_SERVICE_ROLE_KEY=not-a-real-service-key",
      ],
      ...settings,
      this.image,
    ];
  }

  async agent(job: AgentJob): Promise<AgentRun> {
    const writes = WRITERS.includes(job.kind);
    try {
      const volumes = await this.workspace(job.kind, job, job.base, job.start, {
        keepCommits: job.keepCommits,
        // The designer runs none of the project's code.
        packages: (writes && job.kind !== "designer") || job.app,
      });
      const key = job.app ? await this.startApp(job, volumes) : null;
      // Agents that only read can't change a file, not even by mistake.
      const mounted = writes
        ? volumes
        : volumes.map((v) => v.replace(/:\/workspace$/, ":/workspace:ro"));
      const result = await exec(
        "docker",
        [
          ...this.agentBox(
            job.dir,
            mounted,
            job.kind,
            // Only the public key, which every page of the app carries too. Never the service key.
            key ? ["-e", `LUMA_TEST_PUBLIC_KEY=${key}`] : [],
          ),
          ...(job.app
            ? [
                "/opt/luma/with-local.sh",
                `3000=${APP}:3000 ${this.database.doors}`,
              ]
            : []),
          "claude",
          ...claudeArgs(job.kind, job.schema),
        ],
        {
          input: job.prompt,
          signal: job.signal,
          timeoutMs: AGENTS[agentName(job.kind)].minutes * 60_000,
        },
      );
      writeFileSync(
        path.join(job.dir, "agent.log"),
        clean(`${result.stdout}\n${result.stderr}`, [this.token]),
      );
      const outcome = readClaude(
        result.stdout,
        result.code,
        result.stderr,
        Date.now(),
      );
      const screens = writes || job.app ? await this.screens(job) : [];
      if (!writes || outcome.result.kind !== "answer")
        return { ...outcome, files: null, head: null, screens };
      return { ...outcome, ...(await this.collect(job)), screens };
    } finally {
      if (job.app) await this.database.stop();
      await this.cleanUp(job.kind);
    }
  }

  /** Runs a command that finds the test database and the inbox at its own address. */
  private atHome(...command: string[]): string[] {
    return ["/opt/luma/with-local.sh", this.database.doors, ...command];
  }

  /** Builds the app and runs it next to the test database. The agent's container reaches the app, the login with its data service, and the inbox, but not the database itself. Returns the public key. */
  private async startApp(job: AgentJob, volumes: string[]): Promise<string> {
    const settings = await this.database.start(
      this.repo,
      job.start,
      NET.checks,
    );
    const env = Object.entries(settings).flatMap(([name, value]) => [
      "-e",
      `${name}=${value}`,
    ]);
    await must(
      "docker",
      [
        ...limits(nameOf("qa", "build"), NET.checks),
        ...volumes,
        ...env,
        this.image,
        ...this.atHome("pnpm", "build"),
      ],
      { signal: job.signal, timeoutMs: 10 * 60_000 },
    );
    await must("docker", [
      ...limits(APP, NET.checks),
      "-d",
      ...volumes,
      ...env,
      this.image,
      ...this.atHome("pnpm", "start"),
    ]);
    for (const name of [APP, `supabase_kong_${PROJECT}`, INBOX])
      await must("docker", ["network", "connect", NET.inside, name]);
    const ask =
      'fetch("http://localhost:3000").then(() => process.exit(0), () => process.exit(1))';
    for (let i = 0; i < 60; i++) {
      if ((await exec("docker", ["exec", APP, "node", "-e", ask])).code === 0)
        return settings.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new ToolError("The built app didn't start for QA");
  }

  /** Copies screenshots to the Mac, one by one and only with plain names. */
  private async screens(job: AgentJob): Promise<string[]> {
    const read = (...command: string[]) => [
      ...limits(nameOf(job.kind, "read"), "none"),
      "-v",
      `${nameOf(job.kind, "output")}:/output:ro`,
      this.image,
      ...command,
    ];
    const listed = await exec("docker", read("ls", "/output/screens"));
    const names = listed.stdout
      .split("\n")
      .filter((n) => /^[\w][\w.-]*\.(png|jpe?g)$/.test(n))
      .slice(0, 40);
    if (names.length)
      mkdirSync(path.join(job.dir, "screens"), { recursive: true });
    for (const name of names)
      await exec("docker", read("cat", `/output/screens/${name}`), {
        toFile: path.join(job.dir, "screens", name),
      });
    return names;
  }

  /**
   * Runs the scanners on a commit. They run none of its code. Two have no network at all; the
   * list of packages is checked through the gateway. None gets the Claude token.
   */
  async scan(job: ScanJob): Promise<Record<string, string>> {
    try {
      const volumes = await this.workspace("scan", job, job.base, job.commit, {
        keepCommits: true,
      });
      const mounted = volumes.map((v) =>
        v.replace(/:\/workspace$/, ":/workspace:ro"),
      );
      const options = { signal: job.signal, timeoutMs: 10 * 60_000 };
      await exec(
        "docker",
        [...limits(nameOf("scan", "code"), "none"), ...mounted, this.scanners],
        options,
      );
      await exec(
        "docker",
        [
          ...limits(nameOf("scan", "packages"), NET.inside),
          ...mounted,
          "-e",
          `npm_config_registry=http://${GATEWAY}:8080/npm/`,
          this.image,
          "/opt/luma/audit.sh",
        ],
        options,
      );
      const reports: Record<string, string> = {};
      for (const name of [
        "gitleaks.json",
        "semgrep.json",
        "audit.json",
        "status.txt",
      ]) {
        const read = await exec("docker", [
          ...limits(nameOf("scan", "read"), "none"),
          "-v",
          `${nameOf("scan", "output")}:/output:ro`,
          this.image,
          "cat",
          `/output/${name}`,
        ]);
        if (read.code === 0) reports[name] = read.stdout;
      }
      // A scanner that didn't run is said out loud, never read as "nothing found".
      const ran = reports["status.txt"] ?? "";
      const missing = SCANNERS.filter(
        (name) => !ran.includes(`${name}: ran`),
      ).map((name) => `${name}: FAILED to run`);
      reports["status.txt"] = [ran.trim(), ...missing]
        .filter(Boolean)
        .join("\n");
      return reports;
    } finally {
      await this.cleanUp("scan");
    }
  }

  /** Brings the agent's work back as git objects. Nothing the agent wrote runs on the Mac. */
  private async collect(
    job: AgentJob,
  ): Promise<{ files: string; head: string | null }> {
    // Stops anything the agent left running before the files are read.
    await exec("docker", ["rm", "-f", nameOf(job.kind, "agent")]);
    const out = async (args: string[], file: string) => {
      const target = path.join(job.dir, file);
      const result = await exec(
        "docker",
        [
          ...limits(nameOf(job.kind, "export"), "none"),
          "-v",
          `${nameOf(job.kind, "files")}:/workspace:ro`,
          this.image,
          "/opt/luma/export.sh",
          ...args,
        ],
        {
          toFile: target,
          signal: job.signal,
          timeoutMs: 120_000,
        },
      );
      if (result.code !== 0 && result.code !== 3)
        throw new ToolError(
          `Couldn't read the agent's work: ${result.stderr.slice(-500)}`,
        );
      return result.code === 0 ? target : null;
    };
    const name = `${job.issue}/${path.basename(job.dir)}`;
    const filesBundle = await out(["files"], "files.bundle");
    if (!filesBundle) throw new ToolError("Couldn't read the agent's files");
    const files = await this.repo.take(
      filesBundle,
      "refs/luma/export",
      `${name}/files`,
    );
    const commits = await out(["commits", job.base], "commits.bundle");
    return {
      files,
      head: commits
        ? await this.repo.take(commits, "HEAD", `${name}/head`)
        : null,
    };
  }

  /** Compares the commit's types file with what the running test database gives. */
  private async compareTypes(job: CheckJob): Promise<CommandResult> {
    const written = (await this.repo.file(job.commit, TYPES_FILE)) ?? "";
    const real = await this.database.types();
    const ok = written === real;
    let log = `${TYPES_FILE} matches the real tables.`;
    if (!ok) {
      writeFileSync(path.join(job.dir, "types-written.ts"), written);
      writeFileSync(path.join(job.dir, "types-real.ts"), real);
      const diff = await exec(
        "git",
        [
          ...["diff", "--no-index", "--no-ext-diff", "--no-color"],
          ...["types-written.ts", "types-real.ts"],
        ],
        { cwd: job.dir },
      );
      log = `${TYPES_FILE} doesn't match the real tables. Apply exactly this difference to it by hand (\`-\` is what the file has now, \`+\` is what the database gives):\n${diff.stdout}`;
    }
    writeFileSync(path.join(job.dir, "database-types.log"), log);
    return { name: TYPES_CHECK, ok, log, report: null };
  }

  async checks(job: CheckJob): Promise<CommandResult[]> {
    const volumes = await this.workspace(
      "checks",
      job,
      job.commit,
      job.commit,
      { keepCommits: true, packages: true },
    );
    const env = await this.database.start(this.repo, job.commit, NET.checks);
    try {
      const results: CommandResult[] = [];
      for (const command of job.commands) {
        const settings = Object.entries({
          ...env,
          CI: "1",
          SUPABASE_DB_TESTS: "1",
        }).flatMap(([name, value]) => ["-e", `${name}=${value}`]);
        const run = await exec(
          "docker",
          [
            ...limits(nameOf("checks", "run"), NET.checks),
            ...volumes,
            ...settings,
            ...[
              "-e",
              "PATH=/opt/luma/db-only:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            ],
            ...[
              "-e",
              `PLAYWRIGHT_JSON_OUTPUT_FILE=/output/${command.report ?? "e2e.json"}`,
            ],
            this.image,
            ...this.atHome(...command.run),
          ],
          { signal: job.signal, timeoutMs: 15 * 60_000 },
        );
        const output = `${run.stdout}\n${run.stderr}`.trim();
        // At the end, because an agent gets the last part of a long log.
        const log = run.code === 0 ? output : output + this.database.note();
        writeFileSync(path.join(job.dir, `${command.name}.log`), log);
        let report: string | null = null;
        if (command.report) {
          const read = await exec("docker", [
            ...limits(nameOf("checks", "read"), "none"),
            "-v",
            `${nameOf("checks", "output")}:/output:ro`,
            this.image,
            "cat",
            `/output/${command.report}`,
          ]);
          report = read.code === 0 ? read.stdout : null;
        }
        results.push({ name: command.name, ok: run.code === 0, log, report });
      }
      if (job.types) results.push(await this.compareTypes(job));
      return results;
    } finally {
      await this.database.stop();
      await this.cleanUp("checks");
    }
  }
}
