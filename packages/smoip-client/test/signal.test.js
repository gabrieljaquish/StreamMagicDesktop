import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signalQuality, describeBand } from '../dist/index.js';

test('score maps to a 5-level rating', () => {
  assert.equal(signalQuality({ score: 89.6 }).score, 90);
  assert.deepEqual([90, 70, 60, 45, 20].map((s) => signalQuality({ score: s }).level), [5, 4, 3, 2, 1]);
  assert.equal(signalQuality({ score: 90 }).label, 'Great');
  assert.match(signalQuality({ score: 10 }).label, /^Poor/);
});

test('falls back to signal_bars when there is no score', () => {
  const q = signalQuality({ bars: 3 });
  assert.equal(q.level, 4);
  assert.equal(q.score, undefined);
  assert.equal(signalQuality({}), undefined);
});

test('describes the Wi-Fi band and channel', () => {
  assert.equal(describeBand(2437), '2.4 GHz · ch 6');
  assert.equal(describeBand(5180), '5 GHz · ch 36');
});
