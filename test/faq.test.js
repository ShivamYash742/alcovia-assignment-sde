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

test('distinguish a request to move a meeting from questions about duration or cancellation', () => {
  assert.deepEqual(ids('can I change the time of a mentor session?'), ['F017']);
  assert.deepEqual(ids('how long is a session?'), ['F004']);
  assert.deepEqual(ids('how do I cancel a mentor session?'), []);
  assert.deepEqual(ids('when is my next mentor session?'), []);
  assert.deepEqual(ids('how can I contact my mentor?'), []);
  assert.deepEqual(ids('how can I get in touch with my coach?'), ['F006']);
});

test('a question about workshop pricing is not a question about its schedule', () => {
  assert.deepEqual(ids('workshop timings'), ['F009']);
  assert.deepEqual(ids('what are the fees for workshops?'), []);
  assert.deepEqual(ids('how much does the Alcovia programme cost?'), []);
});

test('a personal break from the programme is different from the winter closure', () => {
  for (const query of ['take a break from the programme for exams', 'a break for my exams',
    'can I take a break from the program?', 'a break while travelling']) {
    assert.deepEqual(ids(query), ['F011'], query);
  }
  assert.deepEqual(ids('When is the programme winter break?'), ['F016']);
  assert.deepEqual(ids('break'), []);
  assert.deepEqual(ids('is there a summer break?'), []);
  assert.deepEqual(ids('is there a summer break in the programme?'), []);
  assert.deepEqual(ids('when is the programme break?'), []);
});

test('everyday phrasing finds the current public answer', () => {
  for (const [query, expected] of [
    ['money back', 'F018'], ['Can I get my fees back?', 'F018'],
    ['what time are workshops?', 'F009'], ['workshop times', 'F009'], ['what time do workshops start?', 'F009'],
    ['talk to my coach', 'F006'], ['How can I speak with my coach?', 'F006'],
    ['my kid skips a session', 'F005'], ['we skipped a mentor session', 'F005'],
  ]) {
    assert.deepEqual(ids(query, 'parent'), [expected], query);
  }
  assert.deepEqual(ids('talk to my mentor'), []);
  assert.deepEqual(ids('I skipped lunch'), []);
  assert.deepEqual(ids('Can I get money back for a missed session?'), []);
});

test('a bare discount query finds the sibling policy without exposing retention offers', () => {
  for (const role of ['teen', 'parent', 'coach']) {
    assert.deepEqual(ids('discount', role), ['F015']);
    assert.deepEqual(ids('group discount', role), []);
  }
  assert.deepEqual(ids('retention discount', 'parent'), []);
  assert.deepEqual(ids('retention discount', 'coach'), ['F020']);
});
