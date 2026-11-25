export { CsvParseError, parseCsvRows } from '@taiyue/shared';

/** Escape one CSV cell and neutralize spreadsheet formulas after leading control/space characters. */
export function csvCell(value: unknown): string {
  let text = value == null ? '' : String(value);
  if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
