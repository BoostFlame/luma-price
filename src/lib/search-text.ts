/**
 * Simplifies text for comparing and searching: lowercase, no accents (ñ becomes
 * n), and single spaces with none at the ends. "Azúcar" gives "azucar".
 *
 * `public.normalize_text` in the database is its twin; a database test compares
 * the two. Change them together.
 */
export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[ \t\n\r\u00a0]+/g, " ")
    .replace(/^ | $/g, "");
}
