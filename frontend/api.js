export function eventsPath({ page = 1, pageSize = 10, q = '', genre = '', status = '', sort = 'starts_at' } = {}) {
  const query = new URLSearchParams({ page: String(page), page_size: String(pageSize), include: 'venue,artist', sort });
  if (q.trim()) query.set('q', q.trim());
  if (genre) query.set('genre_code', genre);
  if (status) query.set('status', status);
  return `/api/v1/events?${query}`;
}

export async function getJson(path, signal) {
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', forwardAbort, { once: true });
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 20000);
  try {
    const response = await fetch(path, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) {
      const message = response.status === 503
        ? 'Сервер ещё готовится к работе. Подождите немного и повторите запрос.'
        : `Не удалось загрузить данные (HTTP ${response.status}). Попробуйте ещё раз.`;
      throw new Error(message);
    }
    return await response.json();
  } catch (error) {
    if (timedOut) throw new Error('Сервер не ответил за 20 секунд. Проверьте подключение и повторите запрос.');
    if (error.name === 'AbortError') throw error;
    if (error instanceof TypeError) throw new Error('Нет связи с сервером. Проверьте подключение и повторите запрос.');
    if (error instanceof SyntaxError) throw new Error('Сервер вернул неожиданный ответ. Проверьте работу API.');
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

export async function bulkPrice(operations, { dryRun = true, idempotencyKey, signal } = {}) {
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', forwardAbort, { once: true });
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 30000);

  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (!dryRun) {
    if (!idempotencyKey) throw new Error('Для применения нужен Idempotency-Key.');
    headers['Idempotency-Key'] = idempotencyKey;
  }

  try {
    const response = await fetch('/api/v1/events/bulk', {
      method: 'POST',
      headers,
      body: JSON.stringify({ dry_run: dryRun, operations }),
      signal: controller.signal,
    });

    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      const code = payload?.error?.code;
      const details = payload?.error?.details ?? {};
      let message;
      if (code === 'BULK_VALIDATION_FAILED') {
        const n = details.errors?.length ?? 0;
        message = `Пакет отклонён целиком: ${n} ошибок. Изменения не сохранены.`;
      } else if (code === 'IDEMPOTENCY_CONFLICT') {
        message = 'Этот ключ идемпотентности уже использован с другим запросом.';
      } else if (code === 'IDEMPOTENCY_KEY_REQUIRED') {
        message = 'Сервер требует Idempotency-Key для применения.';
      } else if (response.status === 503) {
        message = 'Сервер ещё не готов. Подождите и повторите.';
      } else {
        message = `Не удалось выполнить массовое изменение (HTTP ${response.status}).`;
      }
      const error = new Error(message);
      error.code = code;
      error.details = details;
      throw error;
    }

    return payload;
  } catch (error) {
    if (timedOut) throw new Error('Сервер не ответил за 30 секунд.');
    if (error.name === 'AbortError') throw error;
    if (error instanceof TypeError) throw new Error('Нет связи с сервером.');
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', forwardAbort);
  }
}