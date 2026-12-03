export const PRICE_MIN = 0;
export const PRICE_MAX = 2147483647;

export function parseOperation({ mode, amount, percent }) {
  if (mode === 'amount') {
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 0) throw new Error('Введите неотрицательную сумму.');
    if (!Number.isInteger(value)) throw new Error('Сумма должна быть целым числом рублей.');
    return { mode: 'amount', value };
  }
  const value = Number(percent);
  if (!Number.isFinite(value) || value < 0 || value > 1000) throw new Error('Введите процент от 0 до 1000.');
  return { mode: 'percent', value };
}

export function newPrice(current, direction, operation) {
  const base = Number(current) || 0;
  const delta = operation.mode === 'amount' ? operation.value : base * operation.value / 100;
  const raw = base + direction * delta;
  return Math.min(PRICE_MAX, Math.max(PRICE_MIN, Math.round(raw)));
}

export function computeChanges(events, direction, operation) {
  return events.map(event => {
    const before = Number(event.price_rub) || 0;
    const after = newPrice(before, direction, operation);
    return { event, before, after, changed: after !== before };
  });
}

export function summarize(changes) {
  const changed = changes.filter(c => c.changed);
  const totalBefore = changed.reduce((s, c) => s + c.before, 0);
  const totalAfter = changed.reduce((s, c) => s + c.after, 0);
  const free = changes.filter(c => c.after === 0).length;
  return { count: changed.length, totalBefore, totalAfter, delta: totalAfter - totalBefore, free };
}

export function toBulkOperations(changes) {
  return changes.filter(c => c.changed).map(c => ({
    op: 'update',
    id: c.event.id,
    fields: { price_rub: c.after },
  }));
}

export function chunkOperations(operations, size = 200) {
  const result = [];
  for (let i = 0; i < operations.length; i += size) result.push(operations.slice(i, i + size));
  return result;
}