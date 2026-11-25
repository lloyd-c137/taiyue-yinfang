import { describe, expect, it } from 'vitest';
import { CsvParseError, csvCell, parseCsvRows } from '../src/lib/csv';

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

describe('student import CSV parser', () => {
  it('parses BOM, quoted delimiters, embedded newlines, CRLF, and line numbers', () => {
    expect(parseCsvRows('\uFEFF学号,姓名,班级\r\nS1001,"林, 小悦",周六班\r\nS1002,"李\n想",周日班')).toEqual([
      { line: 1, cells: ['学号', '姓名', '班级'] },
      { line: 2, cells: ['S1001', '林, 小悦', '周六班'] },
      { line: 3, cells: ['S1002', '李\n想', '周日班'] },
    ]);
  });

  it('detects pasted tab-separated rows and escaped quotes', () => {
    expect(parseCsvRows('学号\t姓名\t班级\nS1001\t"林""小悦"\t周六班')[1].cells).toEqual(['S1001', '林"小悦', '周六班']);
  });

  it('rejects malformed quoted cells with a source line', () => {
    expect(() => parseCsvRows('S1001,"未结束\n内容')).toThrow(CsvParseError);
    expect(() => parseCsvRows('S1001,名"字')).toThrow('第 1 行引号位置不正确');
  });
});
