import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  type AgentKind,
  type AgentOutcome,
  claudeArgs,
  readClaude,
} from "./claude.ts";
import { AGENTS } from "./config.ts";
import type { TestDatabase } from "./database.ts";
import { exec, must, ToolError } from "./exec.ts";
import { clean } from "./render.ts";
import type { Repo } from "./repo.ts";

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
  signal: AbortSignal;
};
export type AgentRun = AgentOutcome & {
  /** Commit in the runner's own repository with every file as the agent left it. */
  files: string | null;
  /** The agent's last commit, or null when it made none. */
  head: string | null;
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
  signal: AbortSignal;
};

/** Where agents and checks run. Tests use a stand-in without Docker. */
export type Sandbox = {
  agent(job: AgentJob): Promise<AgentRun>;
  checks(job: CheckJob): Promise<CommandResult[]>;
  /** Removes what a crashed run left behind. */
  cleanUp(): Promise<void>;
};

export const LABEL = "luma-agents=1";
export const NET = {
  inside: "luma-agents-inside",
  outside: "luma-agents-outside",
  checks: "luma-agents-checks",
};
export const GATEWAY = "luma-agents-gateway";
const STORE = "luma-agents-packages";

/** Limits every container gets. No extra rights, no way to gain any, no names from outside. */
export function limits(name: string, network: string): string[] {
  return [
    ...[
      "run",
      "--rm",
      "--init",
      "--name",
      name,
      "--label",
      LABEL,
      "--network",
      network,
    ],
    ...[
      "--user",
      "1000:1000",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
    ],
    ...["--pids-limit", "1024", "--memory", "4g", "--shm-size", "512m"],
    ...(network === "none" ? [] : ["--dns", "127.0.0.1"]),
  ];
}

export class DockerSandbox implements Sandbox {
  readonly repo: Repo;
  readonly database: TestDatabase;
  private readonly context: string;
  private readonly token: string;
  readonly image: string;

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
    const hash = createHash("sha256");
    for (const file of readdirSync(context).sort())
      hash.update(file).update(readFileSync(path.join(context, file)));
    this.image = `luma-agents:${hash.digest("hex").slice(0, 12)}`;
  }

  /** Builds the image when its files changed, and starts the gateway. */
  async prepare(): Promise<void> {
    if ((await exec("docker", ["info"], { timeoutMs: 30_000 })).code !== 0)
      throw new ToolError(
        "Docker isn't running. Open Docker Desktop and try again",
      );
    if ((await exec("docker", ["image", "inspect", this.image])).code !== 0)
      await must("docker", ["build", "-q", "-t", this.image, this.context], {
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

  async cleanUp(): Promise<void> {
    const boxes = (
      await must("docker", [
        "ps",
        "-aq",
        "--filter",
        `label=${LABEL}`,
        "--filter",
        "name=luma-agents-run",
      ])
    )
      .split("\n")
      .filter(Boolean);
    if (boxes.length) await exec("docker", ["rm", "-f", ...boxes]);
    const volumes = (
      await must("docker", [
        "volume",
        "ls",
        "-q",
        "--filter",
        `label=${LABEL}`,
        "--filter",
        "name=luma-agents-run",
      ])
    )
      .split("\n")
      .filter(Boolean);
    if (volumes.length) await exec("docker", ["volume", "rm", ...volumes]);
  }

  /** A new workspace with the ticket's code and its packages. No package runs install scripts. */
  private async workspace(
    job: { dir: string; branch: string; signal: AbortSignal },
    base: string,
    start: string,
    keepCommits: boolean,
  ): Promise<string[]> {
    await this.cleanUp();
    const input = path.join(job.dir, "input");
    mkdirSync(input, { recursive: true });
    await this.repo.bundle(path.join(input, "repo.bundle"), [base, start]);
    for (const name of ["luma-agents-run-files", "luma-agents-run-output"])
      await must("docker", ["volume", "create", "--label", LABEL, name]);
    const files = ["-v", "luma-agents-run-files:/workspace"];
    await must(
      "docker",
      [
        ...limits("luma-agents-run-load", "none"),
        ...files,
        "-v",
        `${input}:/input:ro`,
        ...(keepCommits ? ["-e", "KEEP_COMMITS=1"] : []),
        this.image,
        "/opt/luma/load.sh",
        job.branch,
        base,
        start,
      ],
      { signal: job.signal, timeoutMs: 120_000 },
    );
    const install = [
      "pnpm",
      "install",
      "--frozen-lockfile",
      "--ignore-scripts",
      "--ignore-pnpmfile",
      "--store-dir",
      "/store",
    ];
    await must(
      "docker",
      [
        ...limits("luma-agents-run-install", NET.inside),
        ...files,
        "-v",
        `${STORE}:/store`,
        "-e",
        `npm_config_registry=http://${GATEWAY}:8080/npm/`,
        this.image,
        ...install,
      ],
      {
        signal: job.signal,
        timeoutMs: 10 * 60_000,
      },
    );
    return [...files, "-v", "luma-agents-run-output:/output"];
  }

  /** How an agent's container starts. The isolation test uses the same one. */
  agentBox(dir: string, volumes: string[]): string[] {
    return [
      ...limits("luma-agents-run-agent", NET.inside),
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
      this.image,
    ];
  }

  async agent(job: AgentJob): Promise<AgentRun> {
    const volumes = await this.workspace(
      job,
      job.base,
      job.start,
      job.keepCommits,
    );
    const minutes =
      job.kind === "architect"
        ? AGENTS.architect.minutes
        : AGENTS.developer.minutes;
    const result = await exec(
      "docker",
      [
        ...this.agentBox(job.dir, volumes),
        "claude",
        ...claudeArgs(job.kind, job.schema),
      ],
      { input: job.prompt, signal: job.signal, timeoutMs: minutes * 60_000 },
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
    if (job.kind === "architect" || outcome.result.kind !== "answer")
      return { ...outcome, files: null, head: null };
    return { ...outcome, ...(await this.collect(job)) };
  }

  /** Brings the agent's work back as git objects. Nothing the agent wrote runs on the Mac. */
  private async collect(
    job: AgentJob,
  ): Promise<{ files: string; head: string | null }> {
    // Stops anything the agent left running before the files are read.
    await exec("docker", ["rm", "-f", "luma-agents-run-agent"]);
    const out = async (args: string[], file: string) => {
      const target = path.join(job.dir, file);
      const result = await exec(
        "docker",
        [
          ...limits("luma-agents-run-export", "none"),
          "-v",
          "luma-agents-run-files:/workspace:ro",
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

  async checks(job: CheckJob): Promise<CommandResult[]> {
    const volumes = await this.workspace(job, job.commit, job.commit, true);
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
            ...limits("luma-agents-run-check", NET.checks),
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
            ...command.run,
          ],
          { signal: job.signal, timeoutMs: 15 * 60_000 },
        );
        const log = `${run.stdout}\n${run.stderr}`.trim();
        writeFileSync(path.join(job.dir, `${command.name}.log`), log);
        let report: string | null = null;
        if (command.report) {
          const read = await exec("docker", [
            ...limits("luma-agents-run-read", "none"),
            "-v",
            "luma-agents-run-output:/output:ro",
            this.image,
            "cat",
            `/output/${command.report}`,
          ]);
          report = read.code === 0 ? read.stdout : null;
        }
        results.push({ name: command.name, ok: run.code === 0, log, report });
      }
      return results;
    } finally {
      await this.database.stop();
    }
  }
}
