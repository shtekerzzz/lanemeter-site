import './rating-ledger.js';
const format = 'wardlog-journal';
const version = 1;
const maxFileSize = 4 * 1024 * 1024;
const limits = {games: 10000, reviews: 200, replayNotes: 15000, weeks: 4000, text: 20000};
const textFields = ['notes', 'errors', 'good', 'items'];
const scalarFields = ['externalId', 'account', 'heroId', 'heroImage', 'slot', 'role', 'duration', 'startTime', 'lobby', 'gameMode', 'patch', 'rank', 'delta'];
const amount = new Intl.NumberFormat('ru-RU');

function invalid(field) {
  throw new Error(`Проверь поле «${field}» в копии журнала.`);
}

function object(input, field) {
  if (!input || Object.getPrototypeOf(input) !== Object.prototype) invalid(field);
  return input;
}

function list(input, field, limit) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > limit) invalid(field);
  return input;
}

function text(input, field, limit = limits.text) {
  if (typeof input !== 'string' || input.length > limit || input.includes('\0')) invalid(field);
  return input;
}

function name(input, field) {
  const value = text(input, field, 80);
  if (!value.trim() || /[<>\r\n]/.test(value)) invalid(field);
  return value;
}

function integer(input, field, from, to) {
  if (!Number.isSafeInteger(input) || input < from || input > to) invalid(field);
  return input;
}

function bool(input, field) {
  if (typeof input !== 'boolean') invalid(field);
  return input;
}

function date(input, field) {
  const parsed = typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)
    ? new Date(`${input}T00:00:00Z`) : null;
  if (!parsed || !Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== input) invalid(field);
  return input;
}

function id(input, field) {
  if (typeof input !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(input)) invalid(field);
  return input;
}

function numericId(input, field, max = Number.MAX_SAFE_INTEGER) {
  const normalized = typeof input === 'number' ? String(input) : input;
  if (typeof normalized !== 'string' || !/^[1-9]\d{0,15}$/.test(normalized)) invalid(field);
  integer(Number(normalized), field, 1, max);
  return normalized;
}

function choice(input, field, values) {
  if (!values.includes(input)) invalid(field);
  return input;
}

function optional(output, input, field, check) {
  if (input[field] != null && input[field] !== '') output[field] = check(input[field], field);
}

function playerSlot(input, field) {
  return choice(input, field, [0, 1, 2, 3, 4, 128, 129, 130, 131, 132]);
}

function safeHeroImage(value) {
  if (typeof value !== 'string' || !value) return null;
  return /^(?:https:\/\/cdn\.cloudflare\.steamstatic\.com\/apps\/dota2\/images\/dota_react\/heroes\/|\/?img\/)[\w-]{1,80}\.png$/.test(value) ? value : null;
}

function review(input) {
  const row = object(input, 'разбор матча');
  const output = {date: date(row.date, 'дата разбора'), note: text(row.note, 'текст разбора')};
  optional(output, row, 'id', id);
  optional(output, row, 'time', (value, field) => integer(value, field, -7200, 172800));
  optional(output, row, 'playerSlot', playerSlot);
  return output;
}

function game(input) {
  const row = object(input, 'матч');
  const kda = list(row.kda, 'K/D/A', 3);
  if (kda.length !== 3) invalid('K/D/A');
  const output = {
    id: id(row.id, 'идентификатор записи'),
    date: date(row.date, 'дата матча'),
    hero: name(row.hero, 'герой'),
    result: choice(row.result, 'результат матча', ['Победа', 'Поражение']),
    kda: kda.map((value) => integer(value, 'K/D/A', 0, 999)),
    delta: row.delta == null ? null : integer(row.delta, 'изменение MMR', -1000, 1000),
    reviews: list(row.reviews, 'разборы матча', limits.reviews).map(review),
  };
  if (row.role != null && row.role !== '') {
    output.role = choice(String(row.role), 'позиция', ['1', '2', '3', '4', '5', 'Не указана']);
  }
  optional(output, row, 'externalId', numericId);
  optional(output, row, 'account', (value, field) => numericId(value, field, 4294967294));
  optional(output, row, 'heroId', (value, field) => integer(value, field, 1, 2048));
  optional(output, row, 'slot', playerSlot);
  optional(output, row, 'startTime', (value, field) => integer(value, field, 0, 4102444800));
  optional(output, row, 'duration', (value, field) => integer(value, field, 0, 172800));
  for (const field of ['lobby', 'gameMode', 'rank']) {
    optional(output, row, field, (value, key) => integer(value, key, 0, 1024));
  }
  optional(output, row, 'patch', (value, field) => name(value, field));
  const image = safeHeroImage(row.heroImage);
  if (image) output.heroImage = image;
  for (const field of textFields) optional(output, row, field, text);
  if (row.skills !== undefined) output.skills = list(row.skills, 'навыки', 25).map((value) => name(value, 'навык'));
  return output;
}

function replayNote(input) {
  const row = object(input, 'заметка к реплею');
  const output = {
    id: id(row.id, 'идентификатор заметки'),
    matchId: numericId(row.matchId, 'идентификатор матча'),
    time: integer(row.time, 'время события', -7200, 172800),
    playerSlot: row.playerSlot == null ? null : playerSlot(row.playerSlot, 'слот игрока'),
    date: date(row.date, 'дата заметки'),
    text: text(row.text, 'заметка'),
  };
  optional(output, row, 'heroId', (value, field) => integer(value, field, 1, 2048));
  optional(output, row, 'queued', bool);
  return output;
}

function weeks(input) {
  if (input === undefined) return {};
  const rows = Object.entries(object(input, 'план на неделю'));
  if (rows.length > limits.weeks) invalid('план на неделю');
  return Object.fromEntries(rows.map(([key, task]) => {
    date(key, 'дата задачи');
    const row = object(task, 'задача на день');
    const output = {};
    optional(output, row, 'text', text);
    optional(output, row, 'done', bool);
    return [key, output];
  }));
}

function journal(input) {
  const source = object(input, 'журнал');
  if (!Array.isArray(source.games)) invalid('матчи журнала');
  const prep = source.prep == null ? {} : object(source.prep, 'подготовка');
  const output = {
    base: source.base == null ? 0 : integer(source.base, 'начальный MMR', -10000000, 10000000),
    games: list(source.games, 'матчи', limits.games).map(game),
    replayNotes: list(source.replayNotes, 'заметки к реплеям', limits.replayNotes).map(replayNote),
    prep: {
      hero: prep.hero ? name(prep.hero, 'герой для подготовки') : 'Jakiro',
      tasks: prep.tasks == null ? '' : text(prep.tasks, 'задачи на игру'),
      focus: list(prep.focus, 'фокус тренировки', 25).map((value) => name(value, 'навык для тренировки')),
    },
    weeks: weeks(source.weeks),
  };
  if (source.ratingCheckpoints !== undefined) output.ratingCheckpoints = list(source.ratingCheckpoints, 'отметки MMR', 5000).map(row => ({
    at: integer(row.at, 'время отметки', 0, 9000000000000), date: date(row.date, 'дата отметки'),
    value: integer(row.value, 'MMR', 0, 30000), through: list(row.through, 'игры до отметки', limits.games).map(id => text(id, 'ID записи', 180)),
  }));
  optional(output, source, 'ratingSet', bool);
  optional(output, source, 'goalDate', date);
  return output;
}

function profileId(state) {
  const linked = state.journalId ?? state.dotabuff?.account;
  return linked == null || linked === '' ? null : numericId(linked, 'профиль Steam', 4294967294);
}

export function createJournalBackup(current, now = new Date()) {
  return {format, version, exportedAt: now.toISOString(), profileId: profileId(current), journal: journal(current)};
}

function backupData(value) {
  const source = object(value, 'файл');
  if (source.format !== format) throw new Error('Выбери JSON-копию журнала Лейнометра.');
  if (source.version !== version) throw new Error('Эта версия копии журнала не поддерживается.');
  const exportedAt = typeof source.exportedAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(source.exportedAt)
    && Number.isFinite(Date.parse(source.exportedAt)) ? source.exportedAt : invalid('дата копии');
  const account = source.profileId == null ? null : numericId(source.profileId, 'профиль Steam', 4294967294);
  return {format, version, exportedAt, profileId: account, journal: journal(source.journal)};
}

export function parseJournalBackup(raw) {
  if (typeof raw !== 'string' || raw.length > maxFileSize || new TextEncoder().encode(raw).length > maxFileSize) {
    throw new Error('Копия журнала должна быть меньше 4 МБ.');
  }
  let value;
  try {
    value = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Не удалось прочитать JSON. Выбери копию журнала Лейнометра.');
  }
  return backupData(value);
}

function appendText(left = '', right = '') {
  if (!right || left === right) return left;
  if (!left) return right;
  const wrap = (value) => `\n${value.replace(/\r\n/g, '\n').trim()}\n`;
  if (wrap(left).includes(wrap(right))) return left;
  if (wrap(right).includes(wrap(left))) return right;
  return `${left}\n\n${right}`;
}

function mergeText(left, right, field) {
  const merged = appendText(left, right);
  if (merged.length > limits.text) throw new Error(`После объединения поле «${field}» превысит 20 000 символов. Сократи его в журнале и повтори.`);
  return merged;
}

function union(before = [], after = []) {
  return [...new Set([...before, ...after])];
}

function stableKey(...parts) {
  return JSON.stringify(parts);
}

function mergeNotes(current, incoming, naturalKey, content, limit) {
  const rows = current.slice();
  const byId = new Map(rows.filter((row) => row.id).map((row) => [row.id, row]));
  const byContent = new Map(rows.map((row) => [naturalKey(row), row]));
  let added = 0;
  for (const item of incoming) {
    const target = (item.id ? byId.get(item.id) : null) ?? byContent.get(naturalKey(item));
    if (target) {
      target[content] = mergeText(target[content], item[content], 'заметка');
      if (item.queued) target.queued = true;
      byContent.set(naturalKey(item), target);
    } else {
      rows.push(item);
      if (item.id) byId.set(item.id, item);
      byContent.set(naturalKey(item), item);
      added++;
    }
  }
  if (rows.length > limit) invalid('число заметок после объединения');
  return {rows, added};
}

function mergeGame(current, incoming) {
  for (const key of scalarFields) {
    if ((current[key] == null || current[key] === '' || key === 'role' && current[key] === 'Не указана') && incoming[key] != null) {
      current[key] = incoming[key];
    }
  }
  const names = {notes: 'заметки по игре', errors: 'ключевые ошибки', good: 'удачные решения', items: 'предметы'};
  for (const key of textFields) {
    if (incoming[key]) current[key] = mergeText(current[key], incoming[key], names[key]);
  }
  if (incoming.skills?.length) current.skills = union(current.skills, incoming.skills);
  const notes = mergeNotes(current.reviews ?? [], incoming.reviews,
    (row) => stableKey(row.date, row.note.trim(), row.time ?? null, row.playerSlot ?? null), 'note', limits.reviews);
  if (notes.rows.length) current.reviews = notes.rows;
  return notes.added;
}

function ratingValue(state) {
  return globalThis.WardlogRating.total(state);
}

function uniqueGameId(byId, input) {
  let index = 1;
  let copy;
  do {
    copy = `${input.slice(0, 76)}-import-${index++}`;
  } while (byId.has(copy));
  return copy;
}

export function mergeJournalBackup(current, backup) {
  const data = backupData(backup);
  const currentProfile = profileId(current);
  if (currentProfile && data.profileId && currentProfile !== data.profileId) {
    throw new Error('Копия создана для другого профиля Steam. Переключи профиль в Лейнометре и повтори.');
  }

  const original = JSON.stringify(current);
  const next = JSON.parse(original);
  const source = data.journal;
  const report = {gamesAdded: 0, gamesMatched: 0, reviewsAdded: 0, replayNotesAdded: 0, weekDaysAdded: 0,
    mmrBefore: ratingValue(current), mmrAfter: null, changed: false};
  const byId = new Map(next.games.map((row) => [row.id, row]));
  const byMatch = new Map(next.games.filter((row) => row.externalId).map((row) => [String(row.externalId), row]));
  for (const item of source.games) {
    const fromId = byId.get(item.id);
    const fromMatch = item.externalId ? byMatch.get(item.externalId) : null;
    const conflictingId = fromId?.externalId && item.externalId && String(fromId.externalId) !== item.externalId;
    const target = fromMatch ?? (conflictingId ? null : fromId);
    if (target) {
      report.gamesMatched++;
      report.reviewsAdded += mergeGame(target, item);
      if (target.externalId) byMatch.set(String(target.externalId), target);
    } else {
      const added = conflictingId ? {...item, id: uniqueGameId(byId, item.id)} : item;
      next.games.push(added);
      byId.set(added.id, added);
      if (added.externalId) byMatch.set(added.externalId, added);
      report.gamesAdded++;
      report.reviewsAdded += added.reviews.length;
    }
  }
  if (next.games.length > limits.games) invalid('число матчей после объединения');

  const replay = mergeNotes(next.replayNotes ?? [], source.replayNotes,
    (row) => stableKey(String(row.matchId), row.time, row.playerSlot ?? null, row.text.trim()), 'text', limits.replayNotes);
  report.replayNotesAdded = replay.added;
  if (replay.rows.length) next.replayNotes = replay.rows;

  if (report.mmrBefore == null && (source.ratingSet || source.base)) {
    next.base = source.base;
    if (source.ratingSet !== undefined) next.ratingSet = source.ratingSet;
  }
  if (source.ratingCheckpoints?.length) {
    const combined = new Map((next.ratingCheckpoints || []).map(point => [point.at, point]));
    for (const point of source.ratingCheckpoints) if (!combined.has(point.at)) combined.set(point.at, point);
    next.ratingCheckpoints = [...combined.values()].sort((a, b) => a.at - b.at);
  }
  if (!next.goalDate && source.goalDate) next.goalDate = source.goalDate;
  const activePrep = current.prep;
  const defaultPlan = !activePrep || activePrep.hero === 'Jakiro' && !activePrep.tasks
    && activePrep.focus?.length === 1 && activePrep.focus[0] === 'Вардинг';
  const pristine = defaultPlan && !current.games.length && !current.replayNotes?.length
    && !Object.keys(current.weeks ?? {}).length && !current.goalDate && report.mmrBefore == null;
  if (pristine) {
    next.prep = {...next.prep, ...source.prep};
  } else if (source.prep.tasks || source.prep.focus.length) {
    next.prep ??= {hero: 'Jakiro', tasks: '', focus: []};
    if (source.prep.tasks) next.prep.tasks = mergeText(next.prep.tasks, source.prep.tasks, 'задачи на игру');
    if (source.prep.focus.length) next.prep.focus = union(next.prep.focus, source.prep.focus);
  }
  for (const [dateKey, incoming] of Object.entries(source.weeks)) {
    next.weeks ??= {};
    if (!next.weeks[dateKey]) {
      next.weeks[dateKey] = incoming;
      report.weekDaysAdded++;
    } else {
      const active = next.weeks[dateKey];
      if (incoming.text) active.text = mergeText(active.text, incoming.text, 'задача на день');
      if (incoming.done) active.done = true;
    }
  }
  if (Object.keys(next.weeks ?? {}).length > limits.weeks) invalid('число записей плана после объединения');

  report.mmrAfter = ratingValue(next);
  report.changed = JSON.stringify(next) !== original;
  return {journal: next, report};
}

function downloadBackup(data) {
  const blob = new Blob([JSON.stringify(data), '\n'], {type: 'application/json;charset=utf-8'});
  if (blob.size > maxFileSize) throw new Error('Журнал превышает 4 МБ. Сохрани историю матчей отдельно через экспорт CSV.');
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `wardlog-${data.exportedAt.slice(0, 10)}.json`;
  document.body.append(link);
  try { link.click(); } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

function previewMarkup(report) {
  const rows = [
    ['Новые матчи', report.gamesAdded],
    ['Совпавшие записи', report.gamesMatched],
    ['Новые разборы', report.reviewsAdded],
    ['Заметки к реплеям', report.replayNotesAdded],
    ['Новые дни в плане', report.weekDaysAdded],
  ];
  const mmr = report.mmrBefore !== report.mmrAfter
    ? `<p>После пересчёта — ${report.mmrAfter == null ? 'MMR не указан' : `${amount.format(report.mmrAfter)} MMR`}.</p>` : '';
  return `<dl class="wl-backup__summary">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${amount.format(value)}</dd></div>`).join('')}</dl>${mmr}`;
}

export function renderJournalBackup(container, {currentJournal, saveJournal, onChange} = {}) {
  container.innerHTML = `<section class="wl-backup" aria-labelledby="wl-backup-title">
    <header class="wl-backup__head"><h2 id="wl-backup-title">Резервная копия журнала</h2><p>Переноси матчи, MMR, разборы и план тренировок между устройствами. Копия хранится у тебя.</p></header>
    <div class="wl-backup__actions">
      <button class="app-button" type="button" data-backup-download>Скачать JSON</button>
      <label class="wl-backup__file"><span>Копия для восстановления</span><input type="file" accept=".json,application/json" data-backup-file></label>
    </div>
    <div class="wl-backup__preview" data-backup-preview hidden>
      <h3>Предпросмотр объединения</h3><p class="wl-backup__filename" data-backup-name></p><div data-backup-report></div>
      <p>При совпадениях остаются значения текущего журнала. Заметки и задачи объединяются.</p>
      <div class="wl-backup__buttons"><button class="button-accent" type="button" data-backup-apply>Объединить с журналом</button><button class="app-button" type="button" data-backup-clear>Отмена</button></div>
    </div>
    <p class="wl-backup__status" data-backup-status role="status" aria-live="polite" hidden></p>
  </section>`;

  const file = container.querySelector('[data-backup-file]');
  const download = container.querySelector('[data-backup-download]');
  const preview = container.querySelector('[data-backup-preview]');
  const previewName = container.querySelector('[data-backup-name]');
  const previewReport = container.querySelector('[data-backup-report]');
  const status = container.querySelector('[data-backup-status]');
  const apply = container.querySelector('[data-backup-apply]');
  const clear = container.querySelector('[data-backup-clear]');
  let selected;
  let revision = 0;
  let baseline;

  function message(value = '', error = false) {
    status.hidden = !value;
    status.classList.toggle('is-error', error);
    status.textContent = value;
  }

  function clearPreview() {
    selected = null;
    baseline = undefined;
    preview.hidden = true;
  }

  function plan(current, name) {
    const result = mergeJournalBackup(current, selected);
    baseline = JSON.stringify(current);
    previewName.textContent = name;
    previewReport.innerHTML = previewMarkup(result.report);
    apply.disabled = !result.report.changed;
    preview.hidden = false;
    message(result.report.changed ? 'Копия проверена. Подтверди объединение.' : 'Копия проверена. Изменений для объединения нет.');
    return result;
  }

  async function choose() {
    const ticket = ++revision;
    clearPreview();
    const selectedFile = file.files[0];
    if (!selectedFile) { message(); return; }
    message('Проверяю копию…');
    try {
      if (selectedFile.size > maxFileSize) throw new Error('Копия журнала должна быть меньше 4 МБ.');
      const content = await selectedFile.text();
      if (ticket !== revision) return;
      selected = parseJournalBackup(content);
      plan(currentJournal(), selectedFile.name);
    } catch (error) {
      if (ticket !== revision) return;
      clearPreview();
      message(error.message || 'Не удалось проверить копию.', true);
    }
  }

  function cancel() {
    revision++;
    clearPreview();
    file.value = '';
    message();
    file.focus();
  }

  function save() {
    if (!selected || apply.disabled) return;
    let next;
    try {
      const current = currentJournal();
      if (JSON.stringify(current) !== baseline) {
        plan(current, previewName.textContent);
        if (!apply.disabled) message('Журнал обновился. Проверь новый предпросмотр и подтверди объединение.');
        return;
      }
      next = mergeJournalBackup(current, selected);
      saveJournal(next.journal);
    } catch (error) {
      const detail = error.name === 'QuotaExceededError' ? 'В браузере не хватает места для копии журнала.' : error.message;
      message(detail || 'Не удалось сохранить журнал.', true);
      return;
    }
    clearPreview();
    file.value = '';
    message(`Журнал обновлён. Добавлено матчей — ${amount.format(next.report.gamesAdded)}.`);
    download.focus();
    onChange?.(next.journal, next.report);
  }

  function exportNow() {
    try {
      downloadBackup(createJournalBackup(currentJournal()));
      message('Копия журнала скачана.');
    } catch (error) {
      message(error.message || 'Не удалось скачать копию.', true);
    }
  }

  file.addEventListener('change', choose);
  download.addEventListener('click', exportNow);
  apply.addEventListener('click', save);
  clear.addEventListener('click', cancel);
  return () => {
    revision++;
    file.removeEventListener('change', choose);
    download.removeEventListener('click', exportNow);
    apply.removeEventListener('click', save);
    clear.removeEventListener('click', cancel);
  };
}
