import test from 'node:test';
import assert from 'node:assert/strict';
import { newPrice, parseOperation, computeChanges, summarize, toBulkOperations, chunkOperations } from '../frontend/pricing.js';

test('сумма и процент', () => {
  assert.equal(newPrice(1500, 1, parseOperation({ mode: 'amount', amount: 500 })), 2000);
  assert.equal(newPrice(1000, -1, parseOperation({ mode: 'percent', percent: 10 })), 900);
});
test('границы и округление', () => {
  assert.equal(newPrice(1000, -1, parseOperation({ mode: 'amount', amount: 5000 })), 0);
  assert.equal(newPrice(2147483000, 1, parseOperation({ mode: 'amount', amount: 5000 })), 2147483647);
  assert.equal(newPrice(101, 1, parseOperation({ mode: 'percent', percent: 33 })), 134);
});
test('валидация ввода', () => {
  assert.throws(() => parseOperation({ mode: 'amount', amount: -5 }), /неотрицательную/);
  assert.throws(() => parseOperation({ mode: 'amount', amount: 1.5 }), /целым/);
  assert.throws(() => parseOperation({ mode: 'percent', percent: 5000 }), /процент/);
});
test('bulk-операции только для изменённых, чанки по 200', () => {
  const changes = computeChanges([{ id: 'a', price_rub: 100 }, { id: 'b', price_rub: 0 }], 1, parseOperation({ mode: 'amount', amount: 0 }));
  assert.equal(toBulkOperations(changes).length, 0);
  const many = Array.from({ length: 450 }, (_, i) => ({ op: 'update', id: String(i), fields: { price_rub: 1 } }));
  assert.deepEqual(chunkOperations(many).map(c => c.length), [200, 200, 50]);
});
test('summarize', () => {
  const s = summarize(computeChanges([{ id: 'a', price_rub: 1000 }, { id: 'b', price_rub: 500 }], 1, parseOperation({ mode: 'percent', percent: 10 })));
  assert.deepEqual({ count: s.count, totalBefore: s.totalBefore, totalAfter: s.totalAfter, delta: s.delta }, { count: 2, totalBefore: 1500, totalAfter: 1650, delta: 150 });
});