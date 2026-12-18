import test from 'node:test';
import assert from 'node:assert/strict';
import { Duplex } from 'node:stream';
import { once } from 'node:events';
import { fixture } from '../test-support/fixture.js';
import { createApp } from '../src/http.js';
import { readData } from '../src/records.js';

// Exercise Node's HTTP parser and the actual server without binding a port.
function client(t) {
  const { service, events } = fixture(t);
  const app = createApp(service);

  async function request(method, path, body = '') {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    const chunks = [];
    const socket = new Duplex({
      read() {},
      write(chunk, encoding, done) {
        chunks.push(chunk);
        done();
      },
    });
    const finished = once(socket, 'finish');
    app.emit('connection', socket);
    socket.push(`${method} ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n` +
      `Content-Type: application/json\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
    await finished;
    socket.destroy();
    const [headers, json] = Buffer.concat(chunks).toString().split('\r\n\r\n');
    assert.match(headers, /Content-Type: application\/json/i);
    assert.ok(headers.includes('Content-Length: ' + Buffer.byteLength(json)));
    return { status: Number(headers.split(' ')[1]), body: JSON.parse(json) };
  }
  const post = (name, body) => request('POST', '/tools/' + name, body);
  return { request, post, events };
}

test('GET /tools describes all eight tools and their argument objects', async t => {
  const { request } = client(t);
  const { status, body } = await request('GET', '/tools');
  assert.equal(status, 200);
  assert.deepEqual(body.map(t => t.name).sort(), readData('sample_calls').map(s => s.tool).sort());
  for (const { description, parameters } of body) {
    assert.ok(description.length > 0);
    assert.equal(parameters.type, 'object');
    assert.equal(parameters.additionalProperties, false);
    for (const key of parameters.required) assert.ok(Object.hasOwn(parameters.properties, key));
  }
  const sessions = body.find(t => t.name === 'list_sessions').parameters;
  assert.deepEqual(sessions.required, ['student_id']);
  assert.deepEqual(sessions.properties.status.enum, ['upcoming', 'past']);
});

test('all eight published calls match the complete response, including the action receipts', async t => {
  const { post, events } = client(t);
  for (const { tool, request, response } of readData('sample_calls')) {
    assert.deepEqual(await post(tool, request), { status: 200, body: response }, tool);
  }
  assert.deepEqual(events().map(e => e.tool), ['reschedule_session', 'escalate_to_coach', 'log_feedback']);
});

test('malformed JSON, extra fields and unknown tools produce safe errors', async t => {
  const { request, post, events } = client(t);
  const base = { caller_id: 'P001', role: 'parent', args: {} };
  for (const bad of ['{', 'null', [], {}, { ...base, args: null }, { ...base, args: [] },
    { ...base, caller_id: 42 }, { ...base, args: { name: ' ' } }, { ...base, coach_id: 'C01' },
    '{"caller_id":"P001","role":"parent","args":{"__proto__":{"role":"coach"}}}']) {
    const { status, body } = await post('list_students', bad);
    assert.equal(status, 400);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'invalid_request');
    assert.equal(typeof body.error.message, 'string');
    assert.ok(!('data' in body));
  }
  assert.equal((await post('constructor', base)).status, 404);
  assert.equal((await post('reset', base)).status, 404);
  assert.equal((await request('GET', '/actions_log.jsonl')).status, 404);
  assert.equal((await request('GET', '/data/students.json')).status, 404);
  assert.deepEqual(events(), []);
});

test('the error envelope distinguishes access, invalid filters, contradictions and absent plans', async t => {
  const { post } = client(t);
  for (const [caller_id, student_id, status, code] of [
    ['P007', 'ST012', 403, 'forbidden'], ['P002', 'ST002', 422, 'needs_clarification'],
    ['P015', 'ST015', 404, 'not_found'],
  ]) {
    const result = await post('get_roadmap', { caller_id, role: 'parent', args: { student_id } });
    assert.equal(result.status, status);
    assert.equal(result.body.ok, false);
    assert.equal(result.body.error.code, code);
  }
  const badFilter = await post('list_sessions', {
    caller_id: 'P001', role: 'parent', args: { student_id: 'ST001', status: 'cancelled' },
  });
  assert.equal(badFilter.body.error.code, 'invalid_request');
});

test('concurrent calls cannot reserve the same mentor twice and reset restores both calendars', async t => {
  const { request, post, events } = client(t);
  const move = (caller_id, session_id) => post('reschedule_session', {
    caller_id, role: 'parent', args: { session_id, new_datetime: '2027-01-07T13:00:00+05:30' },
  });
  const list = student_id => post('list_sessions', {
    caller_id: student_id, role: 'teen', args: { student_id, status: 'upcoming' },
  });
  const calendars = () => Promise.all([list('ST001'), list('ST005')]);
  const original = await calendars();
  const attempts = await Promise.all([move('P001', 'S001'), move('P004', 'S002')]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 400]);
  assert.equal(events().length, 1);
  assert.notDeepEqual(await calendars(), original);
  assert.equal((await request('POST', '/reset')).body.ok, true);
  assert.deepEqual(events(), []);
  assert.deepEqual(await calendars(), original);
});

test('feedback with Unicode and line breaks is logged intact', async t => {
  const { post, events } = client(t);
  const text = 'अच्छा लगा!\nPlease do another workshop.';
  const { body } = await post('log_feedback', {
    caller_id: 'ST010', role: 'teen', args: { student_id: 'ST010', text },
  });
  assert.equal(body.ok, true);
  assert.equal(events()[0].args.text, text);
});
