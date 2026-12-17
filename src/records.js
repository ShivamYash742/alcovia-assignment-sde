import { readFileSync } from 'node:fs';
import { ToolError, invalid } from './errors.js';
import { checkDay, localTime } from './time.js';

export function readData(name) {
  return JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), 'utf8'));
}

export function normalize(text) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

function progressEntry({ log_id, student_id, date, text }) {
  const day = date.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, '$3-$2-$1');
  return { log_id, student_id: student_id.toUpperCase(), date: checkDay(day), text };
}

export function loadRecords() {
  const { now } = readData('meta');
  const students = new Map();
  const accounts = new Map();
  const rows = new Map(readData('students').map(row => [row.student_id, row]));

  for (const { student_id, name, grade, coach_id, status } of rows.values()) {
    students.set(student_id, { student_id, name: name.trim(), grade, coach_id, status });
    accounts.set(student_id, { role: 'teen', ids: new Set([student_id]) });
  }

  // Require both sides of each link to agree. Siblings may have different coaches.
  for (const { parent_id, student_ids } of readData('parents')) {
    const ids = student_ids.filter(id => rows.get(id)?.parent_ids.includes(parent_id));
    accounts.set(parent_id, { role: 'parent', ids: new Set(ids) });
  }
  for (const { coach_id, student_ids } of readData('coaches')) {
    const ids = student_ids.filter(id => rows.get(id)?.coach_id === coach_id);
    accounts.set(coach_id, { role: 'coach', ids: new Set(ids) });
  }

  const sessions = new Map();
  for (const row of readData('sessions')) {
    const { session_id, student_id, mentor_id, type, mentor_name, start, duration_min, status } = row;
    // Drop internal notes at the boundary, even if the family summary is empty.
    const session = {
      session_id, student_id, mentor_id, type, mentor_name,
      start: localTime(Date.parse(start), now), duration_min, status,
      summary: row.summary_for_family || null,
    };
    if (sessions.has(session_id) && JSON.stringify(sessions.get(session_id)) !== JSON.stringify(session)) {
      throw new Error(`Conflicting records for ${session_id}`);
    }
    sessions.set(session_id, session);
  }
  const roadmaps = new Map(readData('roadmaps').map(plan => [plan.student_id, plan]));
  const entries = readData('progress_logs').map(progressEntry).sort((a, b) => a.date.localeCompare(b.date));
  return { now, students, accounts, sessions, roadmaps, entries };
}

export function listStudents(records, allowed, name = '') {
  const query = normalize(name);
  const students = [...records.students.values()].filter(student =>
    allowed.has(student.student_id) && normalize(student.name).includes(query)
  );
  return { students };
}

export function getProgress(records, { student_id, from, to }) {
  if (from) checkDay(from);
  if (to) checkDay(to);
  if (from && to && from > to) invalid("'from' must be on or before 'to'.");
  const entries = records.entries.filter(entry =>
    entry.student_id === student_id && (!from || entry.date >= from) && (!to || entry.date <= to)
  );
  return { entries };
}

export function getRoadmap(records, id) {
  const plan = records.roadmaps.get(id);
  if (!plan) throw new ToolError('not_found', 'This student has no roadmap yet.');

  // Only flag explicit contradictions. Never infer a replacement status from prose.
  const completed = plan.goals.flatMap(g => g.milestones).filter(m => m.status === 'done');
  for (const entry of records.entries) {
    if (entry.student_id !== id || entry.date <= plan.updated_at) continue;
    const text = normalize(entry.text);
    for (const { title } of completed) {
      const [, after] = text.split(normalize(title));
      if (after && /^['"]? (?:is )?(?:still )?(?:pending|not submitted|not done)\b/.test(after)) {
        throw new ToolError('needs_clarification',
          `The plan and ${entry.log_id} disagree about "${title}". Check with the coach.`);
      }
    }
  }
  return plan;
}

export function publicSession({ session_id, student_id, type, mentor_name, start, duration_min, status, summary }) {
  return { session_id, student_id, type, mentor_name, start, duration_min, status, summary };
}

export function listSessions(records, { student_id, status }) {
  const now = Date.parse(records.now);
  const sessions = [...records.sessions.values()].filter(session => {
    if (session.student_id !== student_id) return false;
    const future = Date.parse(session.start) > now;
    if (status === 'upcoming') return future && session.status === 'scheduled';
    if (status === 'past') return !future;
    return true;
  });
  sessions.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return { sessions: sessions.map(publicSession) };
}
