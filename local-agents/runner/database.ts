import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { exec, must, ToolError } from "./exec.ts";
import type { Repo } from "./repo.ts";

export const PROJECT = "luma-agents";

/** Gives the approved database settings another name and other ports (55320-55329). */
export function ownSettings(config: string): string {
  const changed = config
    .replace('"project_id": "luma-price"', `"project_id": "${PROJECT}"`)
    .replace(/\b5432(\d)\b/g, "5532$1");
  // Never start with the project owner's own database settings.
  if (
    !changed.includes(`"project_id": "${PROJECT}"`) ||
    !/\b55321\b/.test(changed) ||
    !/\b55322\b/.test(changed)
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
    // Settings come from the approved code. Only SQL comes from the ticket.
    writeFileSync(
      path.join(folder, "config.jsonc"),
      ownSettings(
        readFileSync(path.join(this.rules, "supabase/config.jsonc"), "utf8"),
      ),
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
    for (const part of ["kong", "db"])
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
      NEXT_PUBLIC_SUPABASE_URL: `http://supabase_kong_${PROJECT}:8000`,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: key("ANON_KEY"),
      SUPABASE_SERVICE_ROLE_KEY: key("SERVICE_ROLE_KEY"),
      LUMA_TEST_DB_HOST: `supabase_db_${PROJECT}`,
    };
  }

  /** Stops it and removes its data. Only ever this project's. */
  async stop(): Promise<void> {
    for (const network of ["luma-agents-checks", "luma-agents-inside"])
      for (const part of ["kong", "db"])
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
