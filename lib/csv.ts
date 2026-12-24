/** Text that a spreadsheet would run as a formula is kept as text. Phone numbers are left alone. */
function cell(value: unknown): string {
  const raw = value instanceof Date ? value.toISOString() : String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) && !/^\+?[\d\s-]+$/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** A CSV file that Excel opens with the right letters. */
export const toCsv = (columns: [string, string][], rows: Record<string, unknown>[]) =>
  `\uFEFF${[columns.map(([, title]) => cell(title)), ...rows.map((r) => columns.map(([key]) => cell(r[key])))].map((line) => line.join(",")).join("\r\n")}\r\n`;
