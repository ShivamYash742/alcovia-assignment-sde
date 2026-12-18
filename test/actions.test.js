import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { fixture } from '../test-support/fixture.js';
import { ToolService } from '../src/service.js';
import { readData } from '../src/records.js';

test('cancelled, completed, past and short-notice sessions cannot move', t => {
  const { move, events } = fixture(t);
  for (const [caller, id] of [['ST004', 'S009'], ['ST010', 'S008'], ['ST002', 'S006'], ['ST007', 'S007']]) {
    assert.throws(() => move(caller, id, '2026-12-28T14:00:00+05:30'), { code: 'invalid_request' }, id);
  }
  assert.deepEqual(events(), []);
});

test('pausing a student preserves history and support but blocks a new booking', t => {
  const { service, call, move } = fixture(t);
  assert.equal(call('P013', 'list_students').students[0].status, 'paused');
  assert.ok(call('P013', 'list_sessions', { student_id: 'ST013', status: 'past' }).sessions.length);
  call('P013', 'log_feedback', { student_id: 'ST013', text: 'I need help with my pause.' });

  // Model an account paused after a session was already booked.
  service.records.students.get('ST001').status = 'paused';
  assert.throws(() => move('P001', 'S001', '2026-12-28T14:00:00+05:30'), /active/);
});

test('reject malformed dates, unchanged instants, past and near-term targets without writing', t => {
  const { call, move, events } = fixture(t);
  for (const time of ['next Friday', '2026-12-45T10:00:00+05:30', '2026-12-25T24:00:00Z',
    '2026-12-25T14:00:00+05:90', '2026-12-22T12:30:00Z', '2026-12-20T15:00:00+05:30',
    '2026-12-21T21:59:59+05:30']) {
    assert.throws(() => move('P001', 'S001', time), { code: 'invalid_request' }, time);
  }
  assert.throws(() => move('P001', 'S001', '2026-12-25T15:00:00'), { code: 'needs_clarification' });
  assert.deepEqual(events(), []);
  const { sessions } = call('ST001', 'list_sessions', { student_id: 'ST001', status: 'upcoming' });
  assert.equal(sessions[0].start, '2026-12-22T18:00:00+05:30');
});

test('exactly 12 hours of notice is enough for both starts', t => {
  const { move, events } = fixture(t);
  move('P001', 'S001', '2026-12-21T22:00:00+05:30');
  move('ST001', 'S001', '2026-12-23T13:00:00+05:30');
  assert.equal(events().length, 2);
});

test('check the whole slot against both ends of the winter break in India', t => {
  const { move, events } = fixture(t);
  for (const time of ['2026-12-29T23:30:00+05:30', '2026-12-29T18:30:00Z',
    '2027-01-01T10:00:00Z', '2027-01-03T23:59:00+05:30']) {
    assert.throws(() => move('P001', 'S001', time), /30 December/, time);
  }
  move('P001', 'S001', '2026-12-29T23:15:00+05:30');
  move('P001', 'S001', '2027-01-04T00:00:00+05:30');
  assert.equal(events().length, 2);
});

test('S068 exists during the break. Show the booking and allow moving it out', t => {
  const { call, move } = fixture(t);
  const { sessions } = call('ST015', 'list_sessions', { student_id: 'ST015', status: 'upcoming' });
  assert.equal(sessions[0].session_id, 'S068');
  move('P015', 'S068', '2027-01-05T14:00:00+05:30');
});

test('prevent overlaps by student or mentor without leaking the other booking', t => {
  const { move, events } = fixture(t);
  // S004 has the same student as S003. S002 has the same mentor as S001.
  assert.throws(() => move('P004', 'S003', '2026-12-24T16:30:00+05:30'), /unavailable/);
  assert.throws(() => move('P001', 'S001', '2026-12-26T16:44:59+05:30'), err => {
    assert.doesNotMatch(err.message, /S002|ST005|Kabir/);
    return err.code === 'invalid_request';
  });
  move('P001', 'S001', '2026-12-26T16:45:00+05:30');
  assert.equal(events().length, 1);
});

test('a move changes ordering across callers and restarts, reset undoes it', t => {
  const { service, log, move } = fixture(t);
  const request = { caller_id: 'C01', role: 'coach', args: { student_id: 'ST001', status: 'upcoming' } };
  const upcoming = app => app.call('list_sessions', request).sessions;
  const original = upcoming(service);
  const { session } = move('P001', 'S001', '2027-01-06T12:30:00Z');
  assert.equal(session.start, '2027-01-06T18:00:00+05:30');
  assert.deepEqual(upcoming(service), [original[1], session]);
  const restarted = new ToolService(log);
  assert.deepEqual(upcoming(restarted), [original[1], session]);
  restarted.reset();
  assert.deepEqual(upcoming(restarted), original);
  assert.equal(readFileSync(log, 'utf8'), '');
});

test('monthly limit follows the student across sessions, callers and restarts', t => {
  const { move, log, events } = fixture(t);
  move('P004', 'S003', '2026-12-23T13:00:00+05:30');
  move('ST006', 'S004', '2026-12-24T13:00:00+05:30');
  move('C02', 'S036', '2027-01-05T13:00:00+05:30');
  const restarted = new ToolService(log);
  const request = {
    caller_id: 'P004', role: 'parent',
    args: { session_id: 'S003', new_datetime: '2026-12-23T14:00:00+05:30' },
  };
  assert.throws(() => restarted.call('reschedule_session', request), /monthly/);
  restarted.call('reschedule_session', { ...request, args: { ...request.args, session_id: 'S002' } });
  assert.equal(events().length, 4); // sibling has a separate allowance
  restarted.reset();
  restarted.call('reschedule_session', request);
  assert.equal(events().length, 1);
});

test('a log write failure cannot move the session in memory', t => {
  const { service, log, move } = fixture(t);
  mkdirSync(log);
  assert.throws(() => move('P001', 'S001', '2026-12-28T16:00:00+05:30'), { code: 'EISDIR' });
  assert.equal(service.records.sessions.get('S001').start, '2026-12-22T18:00:00+05:30');
});

test('route each sibling to their own coach and preserve full text as one JSON line', t => {
  const { call, log, events } = fixture(t);
  const summary = 'Please discuss\nan earlier session.';
  for (const [student_id, coach] of [['ST005', 'C01'], ['ST006', 'C02']]) {
    const { task } = call('P004', 'escalate_to_coach', { student_id, reason: 'schedule', summary });
    assert.equal(task.coach_id, coach);
    call('P004', 'log_feedback', { student_id, text: 'I enjoyed the session.' });
  }
  const restarted = new ToolService(log);
  const { feedback } = restarted.call('log_feedback', {
    caller_id: 'ST005', role: 'teen', args: { student_id: 'ST005', text: 'Thanks!' },
  });
  const lines = events();
  assert.equal(lines.length, 5);
  assert.notEqual(lines[0].data.task.task_id, lines[2].data.task.task_id);
  assert.notEqual(lines[1].data.feedback.feedback_id, lines[3].data.feedback.feedback_id);
  assert.notEqual(lines[3].data.feedback.feedback_id, feedback.feedback_id);
  assert.equal(lines[0].args.summary, summary);
  assert.equal(lines[1].args.text, 'I enjoyed the session.');
  assert.equal(lines[0].caller_id, 'P004');
  for (const line of lines) assert.equal(line.timestamp, readData('meta').now);
});
