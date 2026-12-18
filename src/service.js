import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { validate } from './catalog.js';
import { ToolError } from './errors.js';
import { searchFaqs } from './faq.js';
import { getProgress, getRoadmap, listSessions, listStudents, loadRecords, publicSession } from './records.js';
import { proposeMove } from './scheduling.js';

function monthKey(studentId, timestamp) {
  return studentId + ':' + timestamp.slice(0, 7);
}

export class ToolService {
  records = loadRecords();
  counts = new Map();
  moves = new Map();

  constructor(logPath = new URL('../actions_log.jsonl', import.meta.url)) {
    this.logPath = logPath;
    if (existsSync(logPath)) {
      for (const line of readFileSync(logPath, 'utf8').split('\n')) {
        if (line) this.#apply(JSON.parse(line));
      }
    }
  }

  reset() {
    const fresh = loadRecords();
    writeFileSync(this.logPath, '', { mode: 0o600 });
    this.records = fresh;
    this.counts.clear();
    this.moves.clear();
  }

  // Use the same path on restart and just after appending a successful action.
  #apply({ tool, data, timestamp }) {
    this.counts.set(tool, (this.counts.get(tool) ?? 0) + 1);
    if (tool === 'reschedule_session') {
      const { session_id, student_id, start } = data.session;
      this.records.sessions.get(session_id).start = start;
      const key = monthKey(student_id, timestamp);
      this.moves.set(key, (this.moves.get(key) ?? 0) + 1);
    }
  }

  call(tool, body) {
    const args = validate(tool, body);
    const { role, caller_id } = body;
    const db = this.records;
    const account = db.accounts.get(caller_id);
    if (!account || account.role !== role) {
      throw new ToolError('forbidden', 'The caller ID and role do not match an account.');
    }
    if (tool === 'list_students') return listStudents(db, account.ids, args.name);
    if (tool === 'search_faqs') return searchFaqs(role, args.query);

    // A session's owner comes from the schedule, never from a second supplied ID.
    const session = db.sessions.get(args.session_id);
    const student_id = tool === 'reschedule_session' ? session?.student_id : args.student_id;
    if (!account.ids.has(student_id)) {
      throw new ToolError('forbidden', 'The caller cannot access this record.');
    }

    switch (tool) {
      case 'get_roadmap': return getRoadmap(db, student_id);
      case 'list_sessions': return listSessions(db, args);
      case 'get_progress': return getProgress(db, args);
    }

    const sequence = String((this.counts.get(tool) ?? 0) + 1).padStart(4, '0');
    let data;
    if (tool === 'reschedule_session') {
      const used = this.moves.get(monthKey(student_id, db.now)) ?? 0;
      const moved = proposeMove(db, session, args.new_datetime, used);
      data = { session: publicSession(moved) };
    } else if (tool === 'escalate_to_coach') {
      const coach_id = db.students.get(student_id).coach_id;
      data = { task: { task_id: 'T-' + sequence, student_id, coach_id, reason: args.reason } };
    } else if (tool === 'log_feedback') {
      data = { feedback: { feedback_id: 'FB-' + sequence, student_id } };
    } else {
      throw new ToolError('not_found', 'Unknown action.');
    }

    // Keep check, append and update synchronous in this single Node process.
    const event = { tool, timestamp: db.now, caller_id, role, args, data };
    appendFileSync(this.logPath, JSON.stringify(event) + '\n', { mode: 0o600 });
    this.#apply(event);
    return data;
  }
}
