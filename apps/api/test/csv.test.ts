import { describe, expect, it } from 'vitest';
import { csvCell } from '../src/lib/csv';

describe('CSV spreadsheet safety', () => {
  it('quotes CSV delimiters and doubles embedded quotes', () => {
    expect(csvCell('A,"B"')).toBe('"A,""B"""');
    expect(csvCell('line\r\nnext')).toBe('"line\r\nnext"');
  });

  it('neutralizes formulas after leading spaces and control characters', () => {
    for (const value of ['=1+1', '+SUM(A1:A2)', '-1+2', '@cmd', '\t=1+1', '\r=1+1', ' \n@cmd']) {
      expect(csvCell(value).replace(/^"/, '').startsWith("'")).toBe(true);
    }
    expect(csvCell('普通文本')).toBe('普通文本');
  });
});
