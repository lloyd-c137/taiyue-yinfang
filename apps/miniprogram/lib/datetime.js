const pad = (value) => {
  const text = String(value);
  return text.length < 2 ? `0${text}` : text;
};
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function dateParts(value, timezone) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return {};
  if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone || 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23'
      }).formatToParts(date);
      return parts.reduce((result, part) => { result[part.type] = part.value; return result; }, {});
    } catch (_) { /* Older mini-program runtimes may not provide Intl or IANA timezone data. */ }
  }
  return {
    year: String(date.getFullYear()), month: pad(date.getMonth() + 1), day: pad(date.getDate()),
    hour: pad(date.getHours()), minute: pad(date.getMinutes()), weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()]
  };
}

function formatDate(value, timezone) {
  if (!value) return '';
  const part = dateParts(value, timezone);
  return part.year ? `${part.year}/${part.month}/${part.day}` : '';
}

function formatTime(value, timezone) {
  const part = dateParts(value, timezone);
  return part.hour ? `${pad(part.hour)}:${pad(part.minute)}` : '';
}

function formatDateTime(value, timezone) {
  const date = formatDate(value, timezone);
  const time = formatTime(value, timezone);
  return date && time ? `${date} ${time}` : date;
}

function formatMonthDay(value, timezone) {
  const part = dateParts(value, timezone);
  return part.month ? `${part.month}/${part.day}` : '';
}

function formatWeekday(value, timezone) {
  const part = dateParts(value, timezone);
  const index = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(part.weekday);
  return index < 0 ? '' : WEEKDAYS[index];
}

function dateInZone(timezone, value = new Date()) {
  const part = dateParts(value, timezone);
  return part.year ? `${part.year}-${part.month}-${part.day}` : '';
}

function localNoonIso(date, timezone) {
  const [year, month, day] = date.split('-').map(Number);
  const targetUtc = Date.UTC(year, month - 1, day, 12);
  const parts = dateParts(new Date(targetUtc), timezone);
  if (parts.year) {
    const localAsUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    return new Date(targetUtc - (localAsUtc - targetUtc)).toISOString();
  }
  return new Date(year, month - 1, day, 12).toISOString();
}

module.exports = { dateInZone, dateParts, formatDate, formatDateTime, formatMonthDay, formatTime, formatWeekday, localNoonIso };
