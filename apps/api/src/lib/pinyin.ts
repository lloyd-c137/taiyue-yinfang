import { pinyin } from 'pinyin-pro';

/** 「林小悦」→「lxy」，用于老师按拼音首字母搜学生 */
export function pinyinInitials(name: string) {
  try {
    return (pinyin(name, { pattern: 'first', toneType: 'none', type: 'array' }) as string[]).join('').toLowerCase().replace(/[^a-z0-9]/g, '');
  } catch { return ''; }
}
