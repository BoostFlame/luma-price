import { hideKeys } from "../render.ts";

/** Text that is safe to put in a page as it is. Only `html` below makes it. */
export class Html {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}
type Part = Html | string | number | null | undefined | false | Part[];

/** Characters nobody sees, or that change the order of the ones around them. */
const HIDDEN =
  /(?!\u200d(?=\p{Extended_Pictographic})|\ufe0f)[\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Default_Ignorable_Code_Point}\0-\x08\x0b-\x1f\x7f-\x9f\u2800]/gu;

/** The text as the project owner has to see it: no keys, and nothing hidden in it. */
export const shown = (text: string): string =>
  hideKeys(text.replace(/\r\n?/g, "\n")).replace(
    HIDDEN,
    (c) =>
      `[U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}]`,
  );

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escape = (text: string) =>
  shown(text).replace(/[&<>"']/g, (c) => ENTITIES[c] ?? "");

function put(part: Part): string {
  if (part === null || part === undefined || part === false) return "";
  if (part instanceof Html) return part.text;
  if (Array.isArray(part)) return part.map(put).join("");
  return escape(String(part));
}
/** Builds a piece of a page. Everything put in is escaped, unless `html` made it too. */
export const html = (parts: TemplateStringsArray, ...values: Part[]): Html =>
  new Html(parts.map((p, i) => p + put(values[i])).join(""));

/** Text with its line breaks, and `code` set apart. Nothing else in it has a meaning. */
export const prose = (text: string): Html =>
  html`<div class="prose">${inline(text.trim())}</div>`;
export const inline = (text: string): Html =>
  html`${text
    .split(/`([^`\n]+)`/)
    .map((part, i) => (i % 2 ? html`<code>${part}</code>` : html`${part}`))}`;

/** Only links to this project's GitHub open. Anything else is shown as text. */
export function link(url: string | undefined, label: string): Html {
  return /^https:\/\/github\.com\/[\w./#-]+$/.test(url ?? "")
    ? html`<a href="${url}" target="_blank" rel="noopener noreferrer"
        >${label}</a
      >`
    : html`${label}`;
}
