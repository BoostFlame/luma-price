/**
 * A QR code for the link that signs the phone in, so nobody has to type it and no package sees it.
 * Only what that link needs: text up to 230 bytes, the lowest error correction (ISO 18004, level L)
 * and always the same mask.
 */

/** For versions 1 to 9: error correction bytes in each block, blocks, and data bytes in each. */
const SIZES = [
  [7, 1, 19],
  [10, 1, 34],
  [15, 1, 55],
  [20, 1, 80],
  [26, 1, 108],
  [18, 2, 68],
  [20, 2, 78],
  [24, 2, 97],
  [30, 2, 116],
] as const;
const ALIGN = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
];

// Arithmetic in the field of 256 numbers that QR codes use.
const EXP: number[] = [];
const LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x = x << 1 > 255 ? (x << 1) ^ 0x11d : x << 1;
}
const times = (a: number, b: number) =>
  a && b ? EXP[((LOG[a] ?? 0) + (LOG[b] ?? 0)) % 255]! : 0;

/** The bytes that let a camera repair a block it read badly (Reed-Solomon). */
function repair(data: number[], count: number): number[] {
  let divisor = [1];
  for (let i = 0; i < count; i++) {
    const next = [...divisor, 0];
    divisor.forEach((d, at) => (next[at + 1]! ^= times(d, EXP[i]!)));
    divisor = next;
  }
  const rest = [...data, ...Array<number>(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = rest[i]!;
    divisor.forEach((d, at) => (rest[i + at]! ^= times(d, factor)));
  }
  return rest.slice(data.length);
}

/** Adds the check bits that protect the format and version numbers. */
function guarded(value: number, bits: number, divisor: number): number {
  let rest = value << bits;
  for (let at = 31; at >= bits; at--)
    if ((rest >>> at) & 1) rest ^= divisor << (at - bits);
  return (value << bits) | rest;
}

/** Rows of squares, true for a dark one. */
export function qrCode(text: string): boolean[][] {
  const bytes = [...Buffer.from(text)];
  const version =
    SIZES.findIndex(([, blocks, size]) => bytes.length + 2 <= blocks * size) +
    1;
  const found = SIZES[version - 1];
  if (!found) throw new Error("This text is too long for the QR code");
  const [repairs, blocks, size] = found;

  // The kind of text (4 bits), its length (8), the text, then filling.
  const all = [4, bytes.length >> 4, bytes.length & 15];
  for (const b of bytes) all.push(b >> 4, b & 15);
  all.push(0);
  const data: number[] = [];
  for (let i = 0; i < all.length; i += 2)
    data.push((all[i]! << 4) | (all[i + 1] ?? 0));
  for (let i = 0; data.length < blocks * size; i++)
    data.push(i % 2 ? 0x11 : 0xec);
  const parts = Array.from({ length: blocks }, (_, i) =>
    data.slice(i * size, (i + 1) * size),
  );
  const extra = parts.map((part) => repair(part, repairs));
  const stream: number[] = [];
  for (const group of [parts, extra])
    for (let i = 0; i < group[0]!.length; i++)
      for (const part of group) stream.push(part[i]!);

  const width = 17 + 4 * version;
  const dark = Array.from({ length: width }, () =>
    Array<boolean>(width).fill(false),
  );
  const fixed = Array.from({ length: width }, () =>
    Array<boolean>(width).fill(false),
  );
  const set = (row: number, column: number, on: boolean) => {
    if (row < 0 || column < 0 || row >= width || column >= width) return;
    dark[row]![column] = on;
    fixed[row]![column] = true;
  };
  for (let i = 0; i < width; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  // The three big squares in the corners, then the small ones.
  for (const [r, c] of [
    [3, 3],
    [3, width - 4],
    [width - 4, 3],
  ] as const)
    for (let y = -4; y <= 4; y++)
      for (let x = -4; x <= 4; x++) {
        const ring = Math.max(Math.abs(x), Math.abs(y));
        set(r + y, c + x, ring !== 2 && ring !== 4);
      }
  const align = ALIGN[version - 1] ?? [];
  for (const r of align)
    for (const c of align) {
      const corner =
        (r === 6 && c === 6) ||
        (r === 6 && c === width - 7) ||
        (r === width - 7 && c === 6);
      if (corner) continue;
      for (let y = -2; y <= 2; y++)
        for (let x = -2; x <= 2; x++)
          set(r + y, c + x, Math.max(Math.abs(x), Math.abs(y)) !== 1);
    }
  // Level L with mask 0, written twice.
  const format = guarded(0b01000, 10, 0x537) ^ 0x5412;
  for (let i = 0; i < 15; i++) {
    const on = ((format >> i) & 1) === 1;
    set(i < 6 ? i : i < 8 ? i + 1 : width - 15 + i, 8, on);
    set(8, i < 8 ? width - 1 - i : i === 8 ? 7 : 14 - i, on);
  }
  set(width - 8, 8, true);
  if (version >= 7) {
    const number = guarded(version, 12, 0x1f25);
    for (let i = 0; i < 18; i++) {
      const on = ((number >> i) & 1) === 1;
      const [a, b] = [Math.floor(i / 3), width - 11 + (i % 3)];
      set(a, b, on);
      set(b, a, on);
    }
  }

  // The text goes up and down in columns of two, from the right.
  let at = 0;
  for (let right = width - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let i = 0; i < width; i++) {
      const row = up ? width - 1 - i : i;
      for (const column of [right, right - 1]) {
        if (fixed[row]![column]) continue;
        const bit = ((stream[at >> 3] ?? 0) >> (7 - (at & 7))) & 1;
        at++;
        dark[row]![column] = (bit === 1) !== ((row + column) % 2 === 0);
      }
    }
  }
  return dark;
}

/** The code for a terminal: two rows in each line, black on white whatever its colors are. */
export function qrText(text: string): string {
  const rows = qrCode(text);
  const width = rows.length + 8;
  const at = (row: number, column: number) =>
    rows[row - 4]?.[column - 4] ?? false;
  const lines: string[] = [];
  for (let row = 0; row < width; row += 2) {
    let line = "";
    for (let column = 0; column < width; column++)
      line +=
        " ▀▄█"[(at(row, column) ? 1 : 0) + (at(row + 1, column) ? 2 : 0)] ?? "";
    lines.push(`\x1b[38;5;16;48;5;231m${line}\x1b[0m`);
  }
  return lines.join("\n");
}
