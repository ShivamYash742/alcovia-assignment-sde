import test from 'node:test';
import assert from 'node:assert/strict';
import { readData } from '../src/records.js';
import { fixture } from '../test-support/fixture.js';

function* accounts() {
  for (const table of ['students', 'parents', 'coaches']) {
    for (const row of readData(table)) {
      const caller = row.parent_id ?? row.student_id ?? row.coach_id;
      yield { caller, allowed: row.student_ids ?? [row.student_id] };
    }
  }
}

test('each account sees exactly its own students', t => {
  const { call } = fixture(t);
  for (const { caller, allowed } of accounts()) {
    const actual = call(caller, 'list_students').students.map(s => s.student_id);
    assert.deepEqual(actual.sort(), [...allowed].sort(), caller);
  }
});

test('every account is denied reads and writes for every unrelated student', t => {
  const { call, events } = fixture(t);
  const students = readData('students');
  for (const { caller, allowed } of accounts()) {
    for (const { student_id } of students) {
      if (allowed.includes(student_id)) continue;
      for (const [tool, args] of [
        ['get_roadmap', { student_id }],
        ['list_sessions', { student_id }],
        ['get_progress', { student_id }],
        ['log_feedback', { student_id, text: 'wrong student' }],
        ['escalate_to_coach', { student_id, reason: 'support', summary: 'wrong student' }],
      ]) {
        assert.throws(() => call(caller, tool, args), { code: 'forbidden' }, `${caller} ${tool} ${student_id}`);
      }
    }
  }
  assert.deepEqual(events(), []);
});

test('session IDs cannot bypass the same access check, even on cancelled or past sessions', t => {
  const { move, events } = fixture(t);
  const sessions = readData('sessions');
  for (const { caller, allowed } of accounts()) {
    for (const { student_id, session_id } of sessions) {
      if (allowed.includes(student_id)) continue;
      assert.throws(() => move(caller, session_id, '2026-12-28T19:00:00+05:30'),
        { code: 'forbidden' }, `${caller} ${session_id}`);
    }
  }
  assert.deepEqual(events(), []);
});

test('unknown IDs and records outside the account yield the same error', t => {
  const { call } = fixture(t);
  for (const [tool, key, realId] of [
    ['get_roadmap', 'student_id', 'ST015'], ['reschedule_session', 'session_id', 'S005'],
  ]) {
    const args = tool === 'reschedule_session' ? { new_datetime: '2026-12-25T11:30:00Z' } : {};
    const messages = [];
    for (const id of [realId, 'unknown']) {
      assert.throws(() => call('P001', tool, { ...args, [key]: id }), err => {
        messages.push(err.message);
        return err.code === 'forbidden';
      });
    }
    assert.equal(messages[0], messages[1]);
  }
});

test('a spoofed role cannot unlock coach FAQs', t => {
  const { service } = fixture(t);
  for (const [caller_id, role] of [['P001', 'coach'], ['C02', 'parent'], ['C99', 'coach'],
    ['ST005', 'admin'], ['ST006', 'parent']]) {
    const body = { caller_id, role, args: { query: 'escalation SLA' } };
    assert.throws(() => service.call('search_faqs', body), { code: 'forbidden' });
  }
});

test('never choose between siblings or accept an injected identity or coach', t => {
  const { call, events } = fixture(t);
  assert.throws(() => call('P004', 'log_feedback', { text: 'Too fast.' }), { code: 'needs_clarification' });
  for (const payload of [{ text: 'ok', role: 'coach' }, { text: 'ok', caller_id: 'C01' },
    { text: '   ' }, { text: ['one'] }, { text: null }, {}]) {
    assert.throws(() => call('P004', 'log_feedback', { student_id: 'ST005', ...payload }),
      { code: 'invalid_request' });
  }
  assert.throws(() => call('P004', 'escalate_to_coach', {
    student_id: 'ST006', coach_id: 'C01', reason: 'timing', summary: 'Need a new time',
  }), { code: 'invalid_request' });
  assert.throws(() => call('P004', 'reschedule_session', {
    student_id: 'ST005', session_id: 'S001', new_datetime: '2026-12-27T11:00:00Z',
  }), { code: 'invalid_request' });
  assert.deepEqual(events(), []);
});
