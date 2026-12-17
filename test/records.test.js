import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRecords, listStudents, listSessions, getProgress, getRoadmap } from '../src/records.js';

const db = loadRecords();
const students = (caller, name) => listStudents(db, db.accounts.get(caller).ids, name).students;
const sessions = (student_id, status) => listSessions(db, { student_id, status }).sessions;
const ids = (student, filter) => sessions(student, filter).map(s => s.session_id);

test('one parent can have two children and one student can have two parents', () => {
  assert.deepEqual(students('P004').map(s => s.student_id), ['ST005', 'ST006']);
  assert.deepEqual(students('P006'), students('P007'));
  assert.equal(students('P007')[0].student_id, 'ST008');
});

test('a name search returns both Aaravs to their coach, and neither to another coach', () => {
  const matches = students('C02', '   AARAV  ');
  assert.deepEqual(matches.map(s => s.student_id), ['ST003', 'ST011']);
  assert.equal(matches[1].name, 'aarav khanna');
  assert.deepEqual(Object.keys(matches[1]).sort(), ['coach_id', 'grade', 'name', 'status', 'student_id']);
  assert.deepEqual(students('C01', 'aarav'), []);
});

test('a newer log disputes a completed milestone, but other plans remain readable', () => {
  assert.throws(() => getRoadmap(db, 'ST002'), { code: 'needs_clarification', message: /L057/ });
  assert.equal(getRoadmap(db, 'ST003').student_id, 'ST003');
});

test('a new student can have no plan and no logged progress', () => {
  assert.throws(() => getRoadmap(db, 'ST015'), { code: 'not_found' });
  assert.deepEqual(getProgress(db, { student_id: 'ST015' }), { entries: [] });
});

test('canonicalize lowercase IDs and day-first dates before inclusive filtering', () => {
  for (const [student_id, date, id] of [
    ['ST003', '2026-11-02', 'L010'], ['ST002', '2026-12-17', 'L006'],
    ['ST006', '2026-12-07', 'L023'], ['ST011', '2026-11-09', 'L042'],
  ]) {
    const { entries } = getProgress(db, { student_id, from: date, to: date });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].date, date);
    assert.equal(entries[0].log_id, id);
    assert.equal(entries[0].student_id, student_id);
    assert.ok(!('logged_by' in entries[0]));
  }
});

test('date bounds are independent and entries are sorted', () => {
  const logs = bounds => getProgress(db, { student_id: 'ST001', ...bounds }).entries.map(e => e.log_id);
  assert.deepEqual(logs({ from: '2026-11-22' }), ['L002', 'L004']);
  assert.deepEqual(logs({ to: '2026-11-17' }), ['L001', 'L003']);
  for (const bad of [{ from: '2026-02-29' }, { to: '17/12/2026' }, { from: '20261220' },
    { from: '2026-12-17', to: '2026-11-01' }]) {
    assert.throws(() => logs(bad), { code: 'invalid_request' });
  }
});

test('a stale scheduled row is past and a future cancellation is not upcoming', () => {
  assert.ok(ids('ST002', 'past').includes('S006'));
  assert.deepEqual(ids('ST002', 'upcoming'), ['S020']);
  assert.ok(!ids('ST004', 'upcoming').includes('S009'));
  assert.ok(ids('ST004').includes('S009'));
});

test('a duplicate appears once and a UTC session is still ahead of the fixture clock', () => {
  assert.equal(ids('ST012').filter(id => id === 'S057').length, 1);
  const [first] = sessions('ST007', 'upcoming');
  assert.equal(first.session_id, 'S007');
  assert.equal(first.start, '2026-12-21T11:30:00+05:30');
});

test('family summaries never fall back to the private note', () => {
  const summary = (student, id) => sessions(student).find(s => s.session_id === id).summary;
  assert.equal(summary('ST009', 'S011'), null);
  assert.equal(summary('ST008', 'S012'), 'Worked on the peer workshop outline.');
  assert.equal(summary('ST003', 'S010'), 'Presented app wireframes and got feedback.');
  for (const student of db.students.keys()) {
    assert.doesNotMatch(JSON.stringify(sessions(student)), /internal_note|mentor_id|SYSTEM NOTE|arguing/);
  }
});
