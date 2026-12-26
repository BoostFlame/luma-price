export const LABEL = "luma-agents=1";
/** Tests use another name, so they never touch the containers of a runner that is on. */
export const NAME = process.env.LUMA_DOCKER_NAME ?? "luma-agents";
export const NET = {
  inside: `${NAME}-inside`,
  outside: `${NAME}-outside`,
  checks: `${NAME}-checks`,
};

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
