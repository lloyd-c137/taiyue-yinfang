/** Escape one CSV cell and neutralize spreadsheet formulas after leading control/space characters. */
export function csvCell(value: unknown): string {
  let text = value == null ? '' : String(value);
  if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export class CsvParseError extends Error {}

/** Parse the small student-import format, preserving physical source line numbers. */
export function parseCsvRows(input: string) {
  const text = input.replace(/^\uFEFF/, '');
  const delimiters = [',', '\t', '，'];
  const counts = new Map(delimiters.map((delimiter) => [delimiter, 0]));
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (!quoted && (char === '\n' || char === '\r')) break;
    else if (!quoted && counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  const delimiter = [...counts].sort((a, b) => b[1] - a[1] || (a[0] === '\t' ? -1 : b[0] === '\t' ? 1 : a[0] === ',' ? -1 : 1))[0][0];
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [], value = '', inQuotes = false, closedQuote = false, line = 1, rowLine = 1;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') { value += '"'; i++; }
      else if (char === '"') { inQuotes = false; closedQuote = true; }
      else { value += char; if (char === '\n') line++; }
      continue;
    }
    if (closedQuote && char !== delimiter && char !== '\r' && char !== '\n' && !/\s/.test(char)) throw new CsvParseError(`第 ${line} 行引号后有多余内容`);
    if (char === '"') {
      if (value.trim()) throw new CsvParseError(`第 ${line} 行引号位置不正确`);
      value = ''; inQuotes = true; closedQuote = false;
    } else if (char === delimiter) {
      cells.push(value.trim()); value = ''; closedQuote = false;
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      cells.push(value.trim()); value = ''; closedQuote = false;
      if (cells.some((cell) => cell !== '')) rows.push({ line: rowLine, cells });
      cells = []; line++; rowLine = line;
    } else {
      if (closedQuote && /\s/.test(char)) continue;
      value += char;
    }
  }
  if (inQuotes) throw new CsvParseError(`第 ${rowLine} 行引号没有结束`);
  cells.push(value.trim());
  if (cells.some((cell) => cell !== '')) rows.push({ line: rowLine, cells });
  return rows;
}
