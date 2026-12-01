const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const datetime = require('../lib/datetime');

test('store timezone formatting is stable for date, time, weekday and ISO input', () => {
  const value = '2026-12-01T04:05:00.000Z';
  assert.equal(datetime.formatDate(value, 'Asia/Shanghai'), '2026/12/01');
  assert.equal(datetime.formatTime(value, 'Asia/Shanghai'), '12:05');
  assert.equal(datetime.formatDateTime(value, 'Asia/Shanghai'), '2026/12/01 12:05');
  assert.equal(datetime.formatWeekday(value, 'Asia/Shanghai'), '周二');
  assert.equal(datetime.dateInZone('Asia/Shanghai', new Date(value)), '2026-12-01');
  assert.equal(datetime.localNoonIso('2026-12-01', 'Asia/Shanghai'), '2026-12-01T04:00:00.000Z');
});

test('date formatting falls back to native Date when Intl is unavailable', () => {
  const module = { exports: {} };
  const source = fs.readFileSync(require.resolve('../lib/datetime'), 'utf8');
  vm.runInNewContext(source, { module, exports: module.exports, Date, Intl: undefined, Number, String, Array });
  const fallback = module.exports;
  const value = new Date('2026-12-01T04:05:00.000Z');
  const expectedDate = `${value.getFullYear()}/${String(value.getMonth() + 1).padStart(2, '0')}/${String(value.getDate()).padStart(2, '0')}`;
  const expectedTime = `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
  assert.equal(fallback.formatDate(value, 'Asia/Shanghai'), expectedDate);
  assert.equal(fallback.formatTime(value, 'Asia/Shanghai'), expectedTime);
  assert.doesNotThrow(() => fallback.localNoonIso('2026-12-01', 'Asia/Shanghai'));
});

test('an unsupported IANA timezone falls back instead of breaking the page', () => {
  const value = new Date('2026-12-01T04:05:00.000Z');
  const expected = `${value.getFullYear()}/${String(value.getMonth() + 1).padStart(2, '0')}/${String(value.getDate()).padStart(2, '0')}`;
  assert.equal(datetime.formatDate(value, 'Invalid/Timezone'), expected);
});
