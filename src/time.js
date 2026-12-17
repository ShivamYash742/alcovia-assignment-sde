import { invalid, ToolError } from './errors.js';

// Date.parse alone accepts impossible dates such as 2026-02-30.
export function checkDay(day) {
  const ms = Date.parse(day + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(ms) ||
      new Date(ms).toISOString().slice(0, 10) !== day) {
    invalid('Use a valid calendar date in YYYY-MM-DD format.');
  }
  return day;
}

export function parseStart(value) {
  const zone = value.match(/(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/);
  const local = zone ? value.slice(0, zone.index) : value;
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?$/;
  if (local[10] !== 'T' || !clock.test(local.slice(11))) {
    invalid('Use an ISO date and time, for example 2026-12-28T17:30:00+05:30.');
  }
  checkDay(local.slice(0, 10));
  if (!zone) {
    throw new ToolError('needs_clarification', 'Ask for a time zone and include a UTC offset or Z.');
  }
  return Date.parse(value);
}

// Asia/Kolkata uses the same offset throughout the year. Use the one in meta.json.
export function localTime(ms, now) {
  const offset = now.slice(-6);
  const [hours, minutes] = offset.slice(1).split(':').map(Number);
  const sign = offset[0] === '-' ? -1 : 1;
  const shift = sign * (hours * 60 + minutes) * 60_000;
  return new Date(ms + shift).toISOString().replace(/(\.000)?Z$/, offset);
}
