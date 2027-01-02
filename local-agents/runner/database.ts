import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { limits, NAME, NET } from "./docker.ts";
import { exec, must, ToolError } from "./exec.ts";
import { withLoginSettings } from "./login-settings.ts";
import type { Repo } from "./repo.ts";

/** Tests with real containers have their own name and ports, next to a runner that is on. */
export const PROJECT = NAME;
const PORTS = NAME === "luma-agents" ? "5532" : "5632";
/** The email inbox: the same program Supabase uses on a developer's computer. */
export const INBOX = `${NAME}-inbox`;
export const INBOX_IMAGE = "public.ecr.aws/supabase/mailpit:v1.31.3";

/** Describes every table to TypeScript. Agents write it without a database, so the runner checks it. */
export const TYPES_FILE = "src/lib/database.types.ts";

/** Gives the approved database settings another name and other ports (55320-55329, or 56320-56329 in tests). */
export function ownSettings(config: string): string {
  const changed = config
    .replace('"project_id": "luma-price"', `"project_id": "${PROJECT}"`)
    .replace(/\b5432(\d)\b/g, `${PORTS}$1`);
  // Never start with the project owner's own database settings.
  if (
    !changed.includes(`"project_id": "${PROJECT}"`) ||
    !changed.includes(`${PORTS}1`) ||
    !changed.includes(`${PORTS}2`)
  )
    throw new ToolError(
      "The database settings changed shape, so the runner can't give its test database its own name and ports",
    );
  return changed;
}

/** The runner's own local Supabase. It runs only during the checks and is emptied after. */
export class TestDatabase {
  private readonly rules: string;
  private readonly dir: string;
  private ignored: string[] = [];
  /**
   * Where a container finds the login and the inbox, for with-local.sh: at the same addresses as
   * on a developer's computer. The second port is the one in the links Supabase writes in emails.
   */
  readonly doors = [
    `54321=supabase_kong_${PROJECT}:8000`,
    `${PORTS}1=supabase_kong_${PROJECT}:8000`,
    `54324=${INBOX}:8025`,
  ].join(" ");

  /** @param rules folder with the approved code and its packages */
  constructor(rules: string, home: string) {
    this.rules = rules;
    this.dir = path.join(home, "database");
  }

  private supabase(...args: string[]): Promise<string> {
    const env = {
      ...process.env,
      PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`,
    };
    return must(path.join(this.rules, "node_modules/.bin/supabase"), args, {
      env,
      timeoutMs: 10 * 60_000,
    });
  }

  /** Starts it with a ticket's migrations and returns the settings the checks need. */
  async start(
    repo: Repo,
    commit: string,
    network: string,
  ): Promise<Record<string, string>> {
    await this.stop();
    const folder = path.join(this.dir, "supabase");
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(path.join(folder, "migrations"), { recursive: true });
    // Settings come from the approved code. A ticket brings its SQL, its emails' text, and only
    // the login settings that login-settings.ts allows.
    const approved = readFileSync(
      path.join(this.rules, "supabase/config.jsonc"),
      "utf8",
    );
    const settings = withLoginSettings(
      approved,
      await repo.file(commit, "supabase/config.jsonc"),
    );
    this.ignored = settings.ignored;
    writeFileSync(
      path.join(folder, "config.jsonc"),
      ownSettings(settings.config),
    );
    mkdirSync(path.join(folder, "templates"));
    for (const name of settings.emails)
      writeFileSync(
        path.join(this.dir, name),
        (await repo.file(commit, name)) ?? "",
      );
    for (const name of await repo.list(commit, "supabase/migrations"))
      if (/^supabase\/migrations\/\d+_\w+\.sql$/.test(name))
        writeFileSync(
          path.join(this.dir, name),
          (await repo.file(commit, name)) ?? "",
        );
    writeFileSync(
      path.join(folder, "seed.sql"),
      (await repo.file(commit, "supabase/seed.sql")) ?? "",
    );

    const leaveOut =
      "realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor";
    await this.supabase("start", "--workdir", this.dir, "-x", leaveOut);
    // Supabase's own inbox would have internet, and it can open links. This one has none. Login
    // sends every email to the first name below; a ticket can't change that.
    await must("docker", [
      ...limits(INBOX, network),
      ...["-d", "--tmpfs", "/tmp"],
      ...["--network-alias", `supabase_inbucket_${PROJECT}`],
      INBOX_IMAGE,
      "--disable-version-check",
      "--smtp-disable-rdns",
    ]);
    for (const part of ["kong", "db", "auth"])
      await must("docker", [
        "network",
        "connect",
        network,
        `supabase_${part}_${PROJECT}`,
      ]);
    const keys = await this.supabase(
      "status",
      "--workdir",
      this.dir,
      "-o",
      "env",
    );
    const key = (name: string) => {
      const found = new RegExp(`^${name}="(.*)"$`, "m").exec(keys)?.[1];
      if (!found)
        throw new ToolError(`The test database didn't report its ${name}`);
      return found;
    };
    return {
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      E2E_MAILPIT_URL: "http://127.0.0.1:54324",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: key("ANON_KEY"),
      SUPABASE_SERVICE_ROLE_KEY: key("SERVICE_ROLE_KEY"),
      LUMA_TEST_DB_HOST: `supabase_db_${PROJECT}`,
    };
  }

  /** The TypeScript types of the running database, exactly as `pnpm db:types` writes them. */
  async types(): Promise<string> {
    const made = await this.supabase(
      ...["gen", "types", "typescript", "--local", "--workdir", this.dir],
    );
    // The approved code's own formatter. It only reads the text and never runs it.
    return must(
      process.execPath,
      [
        path.join(this.rules, "node_modules/prettier/bin/prettier.cjs"),
        "--stdin-filepath",
        TYPES_FILE,
      ],
      { cwd: this.rules, input: made, timeoutMs: 60_000 },
    );
  }

  /** For a failed check: which of the ticket's settings its test database doesn't have. */
  note(): string {
    if (!this.ignored.length) return "";
    const names = this.ignored.slice(0, 20).join(", ");
    return `\n\nThe test database ignored these settings from the ticket's supabase/config.jsonc: ${names}. Only plain login settings are used (local-agents/runner/login-settings.ts).`;
  }

  /** Stops it and removes its data. Only ever this project's. */
  async stop(): Promise<void> {
    await exec("docker", ["rm", "-f", INBOX]);
    for (const network of [NET.checks, NET.inside])
      for (const part of ["kong", "db", "auth"])
        await exec("docker", [
          "network",
          "disconnect",
          "-f",
          network,
          `supabase_${part}_${PROJECT}`,
        ]);
    await this.supabase("stop", "--project-id", PROJECT, "--no-backup");
  }
}
