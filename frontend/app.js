import { eventsPath, getJson, bulkPrice } from './api.js';
import { STATUS_LABELS } from './columns.js';
import { parseOperation, computeChanges, summarize, toBulkOperations, chunkOperations } from './pricing.js';

const $ = id => document.getElementById(id);
const state = {
  events: [], total: 0, page: 1, pageSize: 10,
  q: '', genre: '', status: '', sort: 'starts_at',
  genres: new Map(),
  selected: new Map(), selectedOnly: false,
  busy: false, error: '',
  previewBusy: false, applyBusy: false,
  serverPreview: null, lastResult: null,
};
let pendingRequest;
let requestNumber = 0;
const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Europe/Moscow' });
const timeFormat = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
const moneyFormat = new Intl.NumberFormat('ru-RU');

function element(tag, className = '', text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}
function announce(message) { $('announcement').textContent = message; }
function connection(kind, message) {
  $('connection').className = `connection ${kind}`;
  $('connection-text').textContent = message;
}

function viewRows() {
  if (!state.selectedOnly) return state.events;
  const start = (state.page - 1) * state.pageSize;
  return [...state.selected.values()].slice(start, start + state.pageSize);
}
function viewTotal() { return state.selectedOnly ? state.selected.size : state.total; }

async function loadEvents() {
  pendingRequest?.abort();
  pendingRequest = new AbortController();
  const currentRequest = ++requestNumber;
  state.error = '';
  if (state.selectedOnly) {
    state.busy = false;
    state.page = Math.min(state.page, Math.max(1, Math.ceil(state.selected.size / state.pageSize)));
    renderTable();
    return;
  }
  state.busy = true;
  renderTable();
  try {
    const result = await getJson(eventsPath(state), pendingRequest.signal);
    if (currentRequest !== requestNumber) return;
    if (!Array.isArray(result.data) || !Number.isInteger(result.meta?.total)) {
      throw new Error('Ответ API не содержит корректный список событий.');
    }
    state.events = result.data;
    state.total = result.meta.total;
    const lastPage = Math.max(1, Math.ceil(state.total / state.pageSize));
    if (state.page > lastPage) { state.page = lastPage; return loadEvents(); }
    for (const event of state.events) {
      if (state.selected.has(event.id)) state.selected.set(event.id, event);
    }
    connection('ready', 'Каталог подключён');
  } catch (error) {
    if (currentRequest !== requestNumber || error.name === 'AbortError') return;
    state.events = [];
    state.error = error.message;
    connection('failed', 'Нет подключения');
  } finally {
    if (currentRequest === requestNumber) {
      state.busy = false;
      renderTable();
      renderPreview();
    }
  }
}

async function loadGenres() {
  try {
    const result = await getJson('/api/v1/meta/genres');
    if (!Array.isArray(result.data)) return;
    state.genres = new Map(result.data.map(item => [item.code, item.name]));
    $('genre').replaceChildren(new Option('Все категории', ''));
    for (const [code, name] of state.genres) $('genre').append(new Option(name, code));
    $('genre').value = state.genre;
    renderTable();
    renderQuickFilters();
  } catch {
    $('genre').title = 'Справочник категорий пока недоступен.';
  }
}

function renderQuickFilters() {
  const container = $('quick-filters');
  if (!container) return;
  container.replaceChildren();
  const allBtn = element('button', 'quick-filter-btn active', 'Все');
  allBtn.type = 'button';
  allBtn.addEventListener('click', () => { $('genre').value = ''; applyFilters(); });
  container.append(allBtn);
  for (const [code, name] of state.genres) {
    const btn = element('button', 'quick-filter-btn', name);
    btn.type = 'button';
    btn.dataset.code = code;
    btn.addEventListener('click', () => { $('genre').value = code; applyFilters(); });
    container.append(btn);
  }
}

function emptyRow(title, description) {
  const row = element('tr');
  const cell = element('td', 'empty-state');
  cell.colSpan = 5;
  cell.append(element('strong', '', title), element('span', '', description));
  row.append(cell);
  return row;
}

function renderTable() {
  const rows = viewRows();
  const total = viewTotal();
  const body = $('events-body');
  body.replaceChildren();
  $('events-scroll').setAttribute('aria-busy', String(state.busy));
  $('error-banner').hidden = !state.error;
  $('error-message').textContent = state.error;
  $('result-count').textContent = state.busy ? 'Загрузка…' : state.error ? 'Не удалось загрузить' : `Найдено: ${total}`;

  if (state.busy) body.append(emptyRow('Загружаем события…', 'Получаем данные из каталога.'));
  else if (state.error) body.append(emptyRow('Не удалось загрузить каталог', 'Нажмите «Повторить» в сообщении выше.'));
  else if (!rows.length) body.append(emptyRow(
    state.selectedOnly ? 'Пока ничего не выбрано' : 'Событий не найдено',
    state.selectedOnly ? 'Перейдите во «Все события» и отметьте нужные строки.' : 'Попробуйте изменить фильтры.',
  ));
  else for (const event of rows) {
    const row = element('tr', state.selected.has(event.id) ? 'selected' : '');
    const checkCell = element('td', 'check-cell');
    const check = element('input');
    check.type = 'checkbox';
    check.checked = state.selected.has(event.id);
    check.dataset.eventId = event.id;
    check.setAttribute('aria-label', `Выбрать событие «${event.title}»`);
    check.addEventListener('change', () => {
      if (check.checked) state.selected.set(event.id, event);
      else state.selected.delete(event.id);
      selectionChanged(event.id);
    });
    checkCell.append(check);

    const titleCell = element('td');
    titleCell.append(element('span', 'event-title', event.title));
    const genreName = state.genres.get(event.genre_code) ?? event.genre_code;
    const metaParts = [genreName, event.artist?.name, event.venue?.name].filter(Boolean);
    titleCell.append(element('span', 'event-subtitle', metaParts.join(' · ')));

    const dateCell = element('td', 'event-date');
    const date = new Date(event.starts_at);
    if (Number.isNaN(date.getTime())) dateCell.textContent = '—';
    else dateCell.append(element('span', '', dateFormat.format(date)), element('span', 'event-time', `${timeFormat.format(date)} · МСК`));

    const priceCell = element('td', 'event-price', event.price_rub === 0 ? 'Бесплатно' : `${moneyFormat.format(event.price_rub)} ₽`);

    const statusCell = element('td');
    const known = Object.hasOwn(STATUS_LABELS, event.status);
    statusCell.append(element('span', `status-badge${known ? ` status-${event.status}` : ''}`, STATUS_LABELS[event.status] ?? event.status));

    row.append(checkCell, titleCell, dateCell, priceCell, statusCell);
    body.append(row);
  }

  const checked = rows.filter(event => state.selected.has(event.id)).length;
  $('select-page').checked = rows.length > 0 && checked === rows.length;
  $('select-page').indeterminate = checked > 0 && checked < rows.length;
  $('select-page').disabled = state.busy || !!state.error || !rows.length;
  const pages = Math.max(1, Math.ceil(total / state.pageSize));
  $('page-info').textContent = state.error ? '—' : `Страница ${state.page} из ${pages}`;
  $('prev-page').disabled = state.busy || !!state.error || state.page <= 1;
  $('next-page').disabled = state.busy || !!state.error || state.page >= pages;
  $('all-view').setAttribute('aria-pressed', String(!state.selectedOnly));
  $('selected-view').setAttribute('aria-pressed', String(state.selectedOnly));
  for (const control of $('filters').elements) control.disabled = state.selectedOnly;
}

function selectionChanged(focusId) {
  if (state.selectedOnly) state.page = Math.min(state.page, Math.max(1, Math.ceil(state.selected.size / state.pageSize)));
  renderTable();
  renderPreview();
  if (focusId) {
    const check = [...$('events-body').querySelectorAll('input')].find(input => input.dataset.eventId === focusId);
    (check ?? $('selected-view')).focus({ preventScroll: true });
  }
  announce(`Выбрано событий: ${state.selected.size}.`);
}

function readOperation() {
  const mode = document.querySelector('input[name="mode"]:checked')?.value ?? 'percent';
  const direction = Number(document.querySelector('input[name="direction"]:checked')?.value ?? -1);
  try {
    return { op: parseOperation({ mode, amount: $('amount').value, percent: $('percent').value }), direction, error: '' };
  } catch (e) {
    return { op: null, direction, error: e.message };
  }
}

function currentChanges() {
  const { op, direction, error } = readOperation();
  if (error || !op) return { changes: [], op, direction, error };
  const changes = computeChanges([...state.selected.values()], direction, op);
  return { changes, op, direction, error: '' };
}

function syncModeFields() {
  const mode = document.querySelector('input[name="mode"]:checked')?.value ?? 'percent';
  $('amount-field').classList.toggle('is-disabled', mode !== 'amount');
  $('percent-field').classList.toggle('is-disabled', mode !== 'percent');
  $('amount').disabled = mode !== 'amount';
  $('percent').disabled = mode !== 'percent';
}

function renderPreview() {
  const { changes, error } = currentChanges();
  const body = $('preview-body');
  body.replaceChildren();
  const empty = $('preview-empty');
  const scroll = $('preview-scroll');
  const has = state.selected.size > 0 && !error;
  empty.hidden = has;
  scroll.hidden = !has;

  if (!state.selected.size) $('preview-caption').textContent = 'Было → станет';
  else if (error) $('preview-caption').textContent = 'Проверьте параметры';
  else $('preview-caption').textContent = `Событий: ${state.selected.size}`;

  if (has) {
    for (const c of changes) {
      const row = element('tr', c.changed ? 'changed' : 'unchanged');
      row.append(
        element('td', '', c.event.title),
        element('td', 'price-before', `${moneyFormat.format(c.before)} ₽`),
        element('td', 'price-after', c.changed ? `${moneyFormat.format(c.after)} ₽` : '—'),
      );
      body.append(row);
    }
  }

  const s = error ? { count: 0, totalBefore: 0, totalAfter: 0, delta: 0, free: 0 } : summarize(changes);
  $('summary-count').textContent = s.count;
  $('summary-before').textContent = `${moneyFormat.format(s.totalBefore)} ₽`;
  $('summary-after').textContent = `${moneyFormat.format(s.totalAfter)} ₽`;
  $('summary-delta').textContent = `${s.delta >= 0 ? '+' : ''}${moneyFormat.format(s.delta)} ₽`;
  $('summary-free').textContent = s.free;

  const ops = error ? [] : toBulkOperations(changes);
  const chunks = chunkOperations(ops);
  const disabled = state.previewBusy || state.applyBusy || ops.length === 0;
  $('dry-run').disabled = disabled;
  $('apply').disabled = disabled;
  $('apply-hint').textContent = error ? error
    : ops.length === 0 ? 'Цены не изменятся — выберите другую операцию.'
    : `Операций: ${ops.length}, пакетов по 200: ${chunks.length}.`;
}

async function runServerPreview() {
  const { changes } = currentChanges();
  const ops = toBulkOperations(changes);
  if (!ops.length) return;
  state.previewBusy = true;
  renderPreview();
  const box = $('server-preview');
  box.hidden = false;
  $('server-preview-text').textContent = 'Проверяем на сервере…';
  try {
    const results = [];
    for (const chunk of chunkOperations(ops)) results.push(await bulkPrice(chunk, { dryRun: true }));
    const totalChanges = results.reduce((s, r) => s + r.changes.length, 0);
    const totalErrors = results.reduce((s, r) => s + r.errors.length, 0);
    state.serverPreview = { totalChanges, totalErrors, results };
    $('server-preview-text').textContent = totalErrors
      ? `Сервер подтвердил ${totalChanges} изменений, ошибок: ${totalErrors}.`
      : `Сервер подтвердил ${totalChanges} изменений без ошибок.`;
    announce(`Предпросмотр сервера: изменений ${totalChanges}, ошибок ${totalErrors}.`);
  } catch (e) {
    state.serverPreview = null;
    $('server-preview-text').textContent = e.message;
    announce(e.message);
  } finally {
    state.previewBusy = false;
    renderPreview();
  }
}

async function applyChanges() {
  const { changes } = currentChanges();
  const ops = toBulkOperations(changes);
  if (!ops.length) return;
  state.applyBusy = true;
  renderPreview();
  $('progress').hidden = false;
  $('progress-bar').style.width = '0%';
  $('progress-text').textContent = 'Применяем…';
  const chunks = chunkOperations(ops);
  const results = [];
  let done = 0;
  try {
    for (const chunk of chunks) {
      try {
        const result = await bulkPrice(chunk, { dryRun: false, idempotencyKey: crypto.randomUUID() });
        results.push({ ok: result, error: null });
      } catch (e) {
        results.push({ ok: null, error: e });
        if (e.code === 'BULK_VALIDATION_FAILED') break;
      }
      done += 1;
      $('progress-bar').style.width = `${Math.round(done / chunks.length * 100)}%`;
      $('progress-text').textContent = `Пакетов обработано: ${done} из ${chunks.length}`;
    }
    const totalOk = results.reduce((s, r) => s + (r.ok?.updated ?? 0), 0);
    const totalFailed = results.reduce((s, r) =>
      s + (r.ok?.errors?.length ?? 0) + (r.error?.details?.errors?.length ?? 0), 0);
    state.lastResult = { chunks: results, totalOk, totalFailed };
    renderResult();
    await loadEvents();
    announce(`Готово: обновлено ${totalOk}, ошибок ${totalFailed}.`);
  } finally {
    state.applyBusy = false;
    $('progress').hidden = true;
    renderPreview();
  }
}

function renderResult() {
  const box = $('result');
  if (!state.lastResult) { box.hidden = true; return; }
  box.hidden = false;
  $('result-ok').textContent = state.lastResult.totalOk;
  $('result-failed').textContent = state.lastResult.totalFailed;
  const list = $('result-list');
  list.replaceChildren();
  let offset = 0;
  for (const r of state.lastResult.chunks) {
    const errors = [...(r.ok?.errors ?? []), ...(r.error?.details?.errors ?? [])];
    for (const err of errors) {
      const li = element('li');
      li.append(element('strong', '', `#${err.operation_index + offset} · ${err.code}`), element('span', 'muted', err.message));
      list.append(li);
    }
    offset += 200;
  }
  $('result-list-wrap').hidden = !list.children.length;
}

function applyFilters() {
  state.q = $('query').value.trim();
  state.genre = $('genre').value;
  state.status = $('status').value;
  state.sort = $('sort').value;
  state.page = 1;
  document.querySelectorAll('.quick-filter-btn').forEach(btn => {
    const active = btn.dataset.code === state.genre || (!state.genre && !btn.dataset.code);
    btn.classList.toggle('active', active);
  });
  loadEvents();
}

$('filters').addEventListener('submit', event => { event.preventDefault(); applyFilters(); });
for (const id of ['genre', 'status', 'sort']) $(id).addEventListener('change', applyFilters);
$('reset-filters').addEventListener('click', () => { $('filters').reset(); applyFilters(); });
$('retry').addEventListener('click', () => { loadGenres(); loadEvents(); });
$('page-size').addEventListener('change', () => { state.pageSize = Number($('page-size').value); state.page = 1; loadEvents(); });
for (const [id, direction] of [['prev-page', -1], ['next-page', 1]]) {
  $(id).addEventListener('click', () => { state.page += direction; loadEvents(); });
}
for (const [id, selectedOnly] of [['all-view', false], ['selected-view', true]]) {
  $(id).addEventListener('click', () => { state.selectedOnly = selectedOnly; state.page = 1; loadEvents(); });
}
$('select-page').addEventListener('change', () => {
  const checked = $('select-page').checked;
  for (const event of viewRows()) {
    if (checked) state.selected.set(event.id, event);
    else state.selected.delete(event.id);
  }
  selectionChanged();
});
$('clear-selection').addEventListener('click', () => { state.selected.clear(); selectionChanged(); });

for (const control of document.querySelectorAll('input[name="mode"], input[name="direction"]')) {
  control.addEventListener('change', () => { syncModeFields(); renderPreview(); });
}
for (const id of ['amount', 'percent']) $(id).addEventListener('input', renderPreview);
$('dry-run').addEventListener('click', runServerPreview);
$('apply').addEventListener('click', applyChanges);

syncModeFields();
renderPreview();
loadGenres();
loadEvents();