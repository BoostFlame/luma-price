import { isE2e } from "./planned-tests.ts";
import type { Command } from "./sandbox.ts";

const build: Command = {
  name: "build",
  run: ["sh", "-c", "pnpm build && pnpm check:bundle"],
};

/** The same five checks as CI. The browser tests use the build, so it comes before them. */
export const FIVE_CHECKS: Command[] = [
  { name: "lint", run: ["pnpm", "lint"] },
  { name: "typecheck", run: ["pnpm", "typecheck"] },
  build,
  {
    name: "unit",
    run: [
      "pnpm",
      "test",
      "--reporter=default",
      "--reporter=json",
      "--outputFile.json=/output/unit.json",
    ],
    report: "unit.json",
  },
  {
    name: "e2e",
    run: ["pnpm", "test:e2e", "--reporter=list,json"],
    report: "e2e.json",
  },
];

/**
 * Runs only the new tests. The app is built from the code without them: a new test often uses a
 * file that doesn't exist yet, and then the build's type check would stop everything.
 */
export function newTests(
  files: string[],
  base: string,
  checkpoint: string,
): Command[] {
  const buildBase: Command = {
    name: "build",
    run: [
      "sh",
      "-c",
      'git checkout -q --detach "$1" && pnpm build && git checkout -q --detach "$2"',
      "sh",
      base,
      checkpoint,
    ],
  };
  const unit = files.filter((f) => !isE2e(f));
  const e2e = files.filter(isE2e);
  return [
    ...(unit.length
      ? [
          {
            name: "unit",
            run: [
              "pnpm",
              "test",
              ...unit,
              "--reporter=json",
              "--outputFile.json=/output/unit.json",
            ],
            report: "unit.json",
          },
        ]
      : []),
    ...(e2e.length
      ? [
          buildBase,
          {
            name: "e2e",
            run: [
              "pnpm",
              "test:e2e",
              ...e2e.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
              "--reporter=list,json",
            ],
            report: "e2e.json",
          },
        ]
      : []),
  ];
}
