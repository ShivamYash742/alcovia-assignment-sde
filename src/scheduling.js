import { invalid } from './errors.js';
import { localTime, parseStart } from './time.js';

// F017 supersedes F002. Count changes when requested, not in the destination month.
const notice = 12 * 60 * 60 * 1000;
const monthlyLimit = 3;

function inWinterBreak(local) {
  const monthDay = local.slice(5, 10);
  return monthDay >= '12-30' || monthDay <= '01-03';
}

export function proposeMove(records, session, requestedTime, movesThisMonth) {
  const now = Date.parse(records.now);
  const current = Date.parse(session.start);
  if (records.students.get(session.student_id).status !== 'active') {
    invalid('Only active students can reschedule.');
  }
  if (session.status !== 'scheduled' || current <= now) invalid('Only upcoming scheduled sessions can move.');
  if (movesThisMonth >= monthlyLimit) invalid('The student has reached the monthly reschedule limit.');

  const start = parseStart(requestedTime);
  if (start === current) invalid('That is already the session time.');
  if (Math.min(start, current) < now + notice) invalid('Both times must be at least 12 hours from now.');

  const end = start + session.duration_min * 60_000;
  const local = localTime(start, records.now);
  if (inWinterBreak(local) || inWinterBreak(localTime(end - 1, records.now))) {
    invalid('Choose a slot outside 30 December through 3 January IST.');
  }

  for (const other of records.sessions.values()) {
    if (other.status !== 'scheduled' || other.session_id === session.session_id) continue;
    if (other.student_id !== session.student_id && other.mentor_id !== session.mentor_id) continue;
    const otherStart = Date.parse(other.start);
    const otherEnd = otherStart + other.duration_min * 60_000;
    // Back-to-back sessions are fine. Don't reveal who already holds a slot.
    if (start < otherEnd && otherStart < end) invalid('This slot is unavailable. Choose another time.');
  }
  return { ...session, start: local };
}
