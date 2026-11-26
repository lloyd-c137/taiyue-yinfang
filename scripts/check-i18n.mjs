import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../apps/web/src/i18n/locales/', import.meta.url).pathname;
const locales = ['zh-CN', 'en-US'];
const namespaces = readdirSync(join(root, locales[0])).filter((file) => file.endsWith('.json'));
let failed = false;
for (const file of namespaces) {
  const messages = locales.map((locale) => JSON.parse(readFileSync(join(root, locale, file), 'utf8')));
  const [base, next] = messages;
  const a = Object.keys(base).sort(), b = Object.keys(next).sort();
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    failed = true;
    console.error(`${file}: locale keys differ (${a.filter((key) => !b.includes(key)).join(', ')} / ${b.filter((key) => !a.includes(key)).join(', ')})`);
    continue;
  }
  for (const key of a) {
    const placeholders = (value) => [...String(value).matchAll(/{{\s*([^}]+?)\s*}}/g)].map((match) => match[1]).sort();
    if (JSON.stringify(placeholders(base[key])) !== JSON.stringify(placeholders(next[key]))) {
      failed = true;
      console.error(`${file}:${key}: interpolation placeholders differ`);
    }
  }
}
if (failed) process.exit(1);
console.log(`i18n keys and placeholders match across ${locales.join(' and ')} (${namespaces.length} namespaces).`);
