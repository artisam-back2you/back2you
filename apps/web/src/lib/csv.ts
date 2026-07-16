/**
 * CSV serialization helpers (isomorphic; no server-only deps). Kept out of the
 * route handler so the escaping logic — which carries a security invariant — can
 * be unit-tested directly.
 */

/**
 * Escape a single CSV field: RFC-4180 quoting PLUS formula-injection
 * neutralization (CWE-1236).
 *
 * Free-text columns (item name/category/…) are user input; a value like
 * `=HYPERLINK(...)` or `=cmd|'/c calc'!A1` contains none of `" , \n \r`, so RFC
 * quoting alone would emit it verbatim and a spreadsheet (Excel/LibreOffice/
 * Sheets) would EXECUTE it as a formula when another user opens the export — a
 * stored, cross-user vector in a multi-tenant app. Prefixing a leading `'`
 * (BEFORE the RFC quoting) forces the cell to be read as literal text without
 * altering the visible value.
 */
export function csvField(value: unknown): string {
  let s =
    value == null
      ? ""
      : value instanceof Date
        ? value.toISOString()
        : String(value);
  // Neutralize formula injection first: any field starting with a formula
  // trigger (= + - @) or a leading tab/CR gets a `'` prefix.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
