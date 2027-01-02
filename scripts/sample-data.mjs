// Takes only the sample categories and products out of supabase/seed.sql.
// scripts/dev-database.mjs loads them into SpeedSix-Dev after every merge. Run
// alone (`node scripts/sample-data.mjs`), it prints them and connects to nothing.
// Never use its output in production. See docs/operations/dev-database.md.
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

const START = "-- sample-data:start";
const END = "-- sample-data:end";

/**
 * The part of the seed file between the two sample-data marks. Throws unless
 * there is exactly one of each and the start comes first, so nothing outside
 * the marks is ever printed.
 * @param {string} seed the text of supabase/seed.sql
 * @returns {string}
 */
export function sampleData(seed) {
  const lines = seed.split(/\r?\n/);
  const start = lines.indexOf(START);
  const end = lines.indexOf(END);
  if (
    start === -1 ||
    end < start ||
    start !== lines.lastIndexOf(START) ||
    end !== lines.lastIndexOf(END)
  ) {
    throw new Error(
      `The seed file needs exactly one "${START}" line followed by exactly one "${END}" line.`,
    );
  }
  return `${lines.slice(start + 1, end).join("\n")}\n`;
}

// Run only when started directly, not when a test imports the file.
const startedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

if (startedDirectly) {
  try {
    const seed = new URL("../supabase/seed.sql", import.meta.url);
    process.stdout.write(sampleData(readFileSync(seed, "utf8")));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
