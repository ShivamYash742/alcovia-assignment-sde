import { normalize, readData } from './records.js';

const aliases = new Map();
for (const group of [
  'reschedule rescheduled rescheduling move moving postpone', 'refund refunds refundable',
  'long duration length minutes', 'miss misses missed missing', 'contact message reach touch reply respond',
  'change switch replace changing', 'pause paused pausing freeze', 'programme program',
  'session sessions', 'mentor mentors', 'workshop workshops', 'track tracked tracking',
  'report reports updates', 'discount discounts', 'sibling siblings', 'certificate certificates',
  'payment payments pay upi cards instalments installments', 'break holiday holidays',
  'application applications', 'university college', 'escalation escalations escalate',
  'protected protection protect privacy secure private', 'hours timings timing', 'held schedule',
]) {
  const [term, ...variants] = group.split(' ');
  for (const word of variants) aliases.set(word, term);
}

const stop = new Set(('a an the is are do does how can i my to what for in of if it be get there ' +
  'where when with on offer happens help me you your and about please methods accepted ' +
  'parents students student often').split(' '));
const broad = new Set(['session', 'mentor', 'coach', 'programme', 'alcovia', 'policy',
  'hours', 'change', 'discount', 'progress', 'support', 'long', 'app', 'workshop', 'held']);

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

function relevant(words, shared) {
  // A query about cancelling a mentor session shares two nouns with the duration
  // question. Require evidence for what was asked, not just the subject.
  if (!shared.length) return false;
  if (shared.some(word => !broad.has(word))) return true;
  if (shared.includes('long') && (shared.includes('session') || shared.includes('mentor'))) return true;
  if (shared.includes('change') && shared.includes('mentor')) return true;
  if (shared.includes('hours') && shared.includes('support')) return true;
  if (shared.length !== words.size) return false;
  return shared.includes('alcovia') || shared.includes('workshop') || shared.includes('app');
}

export function searchFaqs(role, query) {
  const words = terms(query);
  if (words.has('change') && words.has('session')) {
    words.delete('change');
    words.add('reschedule');
  }
  if (words.has('workshop') && words.has('hours')) {
    words.delete('hours');
    words.add('held');
  }

  const results = [];
  let best = 0;
  for (const faq of questions) {
    if (faq.audience !== 'all' && !(role === 'coach' && faq.audience === 'internal')) continue;
    if (words.has('workshop') && !faq.terms.has('workshop')) continue;
    if (words.has('mentor') && !words.has('coach') && faq.terms.has('contact')) continue;
    const shared = [...faq.terms].filter(word => words.has(word));
    if (!relevant(words, shared)) continue;

    // Jaccard similarity gives an exact match the highest possible score.
    const score = shared.length / (faq.terms.size + words.size - shared.length);
    if (score < best) continue;
    if (score > best) results.length = 0;
    best = score;
    const { faq_id, question, answer, updated_at } = faq;
    results.push({ faq_id, question, answer, updated_at });
  }
  return { results };
}
