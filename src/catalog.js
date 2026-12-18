import { invalid, ToolError } from './errors.js';

const text = (description, rules = {}) => ({ type: 'string', minLength: 1, description, ...rules });
const student_id = text('Exact ID from list_students. Never infer an ID from a name.');

function tool(name, description, properties, required = Object.keys(properties)) {
  return {
    name, description,
    parameters: { type: 'object', properties, required, additionalProperties: false },
  };
}

export const tools = [
  tool('list_students',
    'Find students this caller can act for. If several match, ask which one before using an ID. ' +
    'An empty list means no accessible match.',
    { name: text('Optional part of the name, case insensitive.') }, []),

  tool('get_roadmap',
    'Read goals, milestones, due dates and recorded status. not_found means no plan yet. ' +
    'On needs_clarification, check with the coach before claiming a milestone is complete.',
    { student_id }),

  tool('list_sessions',
    'Find session IDs, times in IST (UTC+05:30) and family summaries, earliest first. ' +
    'Use upcoming for the next scheduled session. Past uses start time. Omit status for all ' +
    'sessions, including cancellations. A null summary means no family summary is available.',
    { student_id, status: text('Optional time filter.', { enum: ['upcoming', 'past'] }) }, ['student_id']),

  tool('get_progress',
    'Read dated progress entries in order. Omit either bound for an open range. ' +
    'An empty list means no logs in range, which says nothing about work completed.',
    {
      student_id,
      from: text('First date, inclusive (YYYY-MM-DD).', { format: 'date' }),
      to: text('Last date, inclusive (YYYY-MM-DD).', { format: 'date' }),
    }, ['student_id']),

  tool('search_faqs',
    'Look up current programme policy or support details for this caller. ' +
    'If results are empty, say the FAQ does not establish an answer. This performs no action.',
    { query: text('A short question or topic such as "refund policy".') }),

  tool('reschedule_session',
    'Move one confirmed upcoming session. Check list_sessions first. Both starts need 12 hours ' +
    'of notice. Three moves per student per month. Avoid the winter break (30 Dec to 3 Jan IST). ' +
    'On invalid_request, check the reason before proposing another slot. On forbidden, stop.',
    {
      session_id: text('The exact session ID selected from list_sessions.'),
      new_datetime: text('Agreed time with offset, e.g. 2026-12-28T17:30:00+05:30. ' +
        'Ask for the time zone if unclear.', { format: 'date-time' }),
    }),

  tool('escalate_to_coach',
    'Create a task for the assigned coach when the caller wants follow-up. Ask for missing ' +
    'details first. A task ID confirms recording only. No message is sent.',
    {
      student_id,
      reason: text('Short reason, e.g. mentor_change.'),
      summary: text('What happened and what the caller wants the coach to do. Stick to known facts.'),
    }),

  tool('log_feedback',
    'Record feedback or a complaint. This creates no coach task and sends no message. ' +
    'Return the feedback ID as the receipt.',
    { student_id, text: text("The caller's feedback in their own words.") }),
];

const schemas = new Map(tools.map(t => [t.name, t.parameters]));
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = value => typeof value === 'string' && value.trim().length > 0;

export function validate(name, body) {
  const schema = schemas.get(name);
  if (!schema) throw new ToolError('not_found', 'Unknown tool. See GET /tools.');
  if (!isObject(body) || Object.keys(body).length !== 3 ||
      !isText(body.caller_id) || !isText(body.role) || !isObject(body.args)) {
    invalid('Send a caller_id, a role and an args object.');
  }

  const args = {};
  for (const [key, value] of Object.entries(body.args)) {
    if (!Object.hasOwn(schema.properties, key)) invalid('Use only the arguments listed for this tool.');
    if (!isText(value)) invalid(`${key} must be a non-empty string.`);
    const choices = schema.properties[key].enum;
    if (choices && !choices.includes(value.trim())) invalid(`Use ${choices.join(' or ')} for ${key}.`);
    args[key] = value.trim();
  }
  for (const key of schema.required) {
    if (Object.hasOwn(args, key)) continue;
    if (key === 'student_id' || key === 'session_id') {
      throw new ToolError('needs_clarification', `Ask which record to use and pass its ${key}.`);
    }
    invalid(`Missing ${key}.`);
  }
  return args;
}
