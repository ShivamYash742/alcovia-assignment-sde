import test from 'node:test';
import assert from 'node:assert/strict';
import { readData } from '../src/records.js';
import { searchFaqs } from '../src/faq.js';

const ids = (query, role = 'teen') => searchFaqs(role, query).results.map(f => f.faq_id);

test('exact FAQ questions always resolve to the current version', () => {
  const superseded = { F002: 'F017', F003: 'F018' };
  for (const { faq_id, question } of readData('faqs')) {
    assert.deepEqual(ids(question, 'coach'), [superseded[faq_id] ?? faq_id], question);
  }
  assert.deepEqual(ids('Can I get a REFUND?'), ['F018']);
  assert.deepEqual(ids('rescheduling policy'), ['F017']);
});

test('internal questions are for coaches only, even on an exact match', () => {
  for (const query of ['retention discount', 'What retention discount can a coach offer?', 'escalation SLA']) {
    assert.deepEqual(ids(query, 'parent'), []);
    assert.deepEqual(ids(query, 'teen'), []);
  }
  assert.deepEqual(ids('retention discount', 'coach'), ['F020']);
  assert.deepEqual(ids('escalation SLA', 'coach'), ['F021']);
  assert.deepEqual(ids('sibling discounts', 'parent'), ['F015']);
});

test('short queries and paraphrases find the right policy', () => {
  for (const [query, expected] of [
    ['mentor session duration', 'F004'], ['move a session', 'F017'], ['missed session', 'F005'],
    ['pay with UPI', 'F014'], ['switch mentors', 'F010'], ['privacy', 'F019'],
    ['winter holidays', 'F016'], ['WhatsApp support', 'F022'],
  ]) {
    assert.deepEqual(ids(query), [expected], query);
  }
});

test('unrelated questions and generic words do not produce guesses', () => {
  for (const query of ['chess', 'the', 'how to cancel a session', 'coach salary',
    'scholarship policy', 'where is the nearest Alcovia office?']) {
    assert.deepEqual(ids(query), [], query);
  }
});
