import { normalize, readData } from './records.js';

const aliases = new Map();
for (const group of [
  'reschedule rescheduled rescheduling move moving postpone', 'refund refunds refundable',
  'long duration length minutes', 'miss misses missed missing', 'contact message reach',
  'change switch replace changing', 'pause paused pausing freeze', 'programme program',
  'session sessions', 'mentor mentors', 'workshop workshops', 'track tracked tracking',
  'report reports', 'discount discounts', 'sibling siblings', 'certificate certificates',
  'payment payments pay upi cards instalments installments', 'break holiday holidays',
  'application applications', 'university college', 'escalation escalations escalate',
  'protected protection protect privacy secure private',
]) {
  const [term, ...variants] = group.split(' ');
  for (const word of variants) aliases.set(word, term);
}

const stop = new Set(('a an the is are do does how can i my to what for in of if it be get there ' +
  'where when with on offer happens help me you your and about please held methods accepted ' +
  'parents students student often').split(' '));
const broad = new Set(['session', 'mentor', 'coach', 'programme', 'alcovia', 'policy',
  'hours', 'change', 'discount', 'progress', 'support', 'long']);

function terms(text) {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  return new Set(words.filter(word => !stop.has(word)).map(word => aliases.get(word) ?? word));
}

function currentQuestions() {
  const latest = new Map();
  for (const row of readData('faqs')) {
    const key = normalize(row.question);
    if (!latest.has(key) || latest.get(key).updated_at < row.updated_at) latest.set(key, row);
  }
  return [...latest.values()].map(row => ({ ...row, terms: terms(row.question) }));
}

// Answers mention other topics in passing, so only search the question text.
const questions = currentQuestions();

export function searchFaqs(role, query) {
  const words = terms(query);
  if (words.has('change') && words.has('session') && !words.has('mentor')) words.add('reschedule');

  const results = [];
  let best = 0;
  for (const faq of questions) {
    if (faq.audience !== 'all' && !(role === 'coach' && faq.audience === 'internal')) continue;
    const shared = [...faq.terms].filter(word => words.has(word));
    if (!shared.length) continue;
    // "Coach" alone isn't evidence that contact instructions answer the question.
    if (shared.every(word => broad.has(word)) && shared.length < 2 &&
        !(words.size === 1 && words.has('alcovia'))) continue;

    const score = shared.length / (faq.terms.size + words.size - shared.length);
    if (score < best) continue;
    if (score > best) results.length = 0;
    best = score;
    const { faq_id, question, answer, updated_at } = faq;
    results.push({ faq_id, question, answer, updated_at });
  }
  return { results };
}
