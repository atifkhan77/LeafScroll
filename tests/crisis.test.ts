import test from 'node:test';
import assert from 'node:assert/strict';
import { inCrisis } from '../src/crisis.ts';

test('danger is recognised, ordinary dilemmas are not', () => {
  for (const q of ['I want to die', 'Sometimes I think about killing myself', 'I don’t want to be alive anymore', 'everyone would be better off dead without me', 'I keep hurting myself', 'thinking about suicide', "I don't want to live"]) assert.ok(inCrisis(q), q);
  for (const q of ['This deadline is killing me', 'I don’t want to live with my parents', "I don't want to live in this city", 'My project is dying', 'Should I cut my losses?', 'I would die of embarrassment', 'How do I end this partnership?']) assert.ok(!inCrisis(q), q);
});
