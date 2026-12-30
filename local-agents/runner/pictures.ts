import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
} from "node:fs";

/** Agents make these files, so only real pictures are sent on, and links are never followed. */
export function readPicture(
  file: string,
): { type: string; bytes: Buffer } | null {
  let opened: number;
  try {
    opened = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    const { size } = fstatSync(opened);
    if (!fstatSync(opened).isFile() || size > 20_000_000) return null;
    const bytes = readFileSync(opened);
    const start = bytes.subarray(0, 8).toString("hex");
    if (start === "89504e470d0a1a0a") return { type: "image/png", bytes };
    if (start.startsWith("ffd8ff")) return { type: "image/jpeg", bytes };
    return null;
  } finally {
    closeSync(opened);
  }
}
