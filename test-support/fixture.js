import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ToolService } from '../src/service.js';

export function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'alcovia-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, 'actions_log.jsonl');
  const service = new ToolService(log);

  function call(caller_id, tool, args = {}) {
    const role = { P: 'parent', S: 'teen', C: 'coach' }[caller_id[0]];
    return service.call(tool, { caller_id, role, args });
  }

  const move = (caller, session_id, new_datetime) =>
    call(caller, 'reschedule_session', { session_id, new_datetime });

  function events() {
    if (!existsSync(log)) return [];
    return readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  }

  return { service, log, call, move, events };
}
