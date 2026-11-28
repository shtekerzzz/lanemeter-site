export const SAVED_MATCHES_KEY = 'wardlog-saved-matches-v1';

const noteLimit = 1500;
const collator = new Intl.Collator('ru', {sensitivity: 'base'});
const dayLabel = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});
const allowedHeroImages = new Set([
  'cdn.cloudflare.steamstatic.com',
  'shared.cloudflare.steamstatic.com',
  'shared.fastly.steamstatic.com',
]);
const tabs = new Map([
  ['overview', 'Ход матча'], ['compare', 'Статистика'], ['support', 'Игра на пятёрке'],
]);

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

function matchId(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const id = String(value).trim();
  return /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? id : null;
}

function integer(value, min, max) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+$/.test(value))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : null;
}

function shortText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalizedDay(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const date = new Date(value < 1e12 ? value * 1000 : value);
    return Number.isFinite(date.getTime()) && date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : '';
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)) return '';
  const day = value.slice(0, 10);
  const date = new Date(day);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? day : '';
}

function heroImage(value) {
  if (typeof value !== 'string') return '';
  if (/^\/?img\/[a-z0-9_-]+\.(?:png|webp|jpg)$/i.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && allowedHeroImages.has(url.host) && !url.username && !url.password
      && /^\/apps\/dota2\/images(?:\/dota_react)?\/heroes\/[a-z0-9_-]+\.(?:png|webp|jpg)$/i.test(url.pathname)) {
      return url.href;
    }
  } catch {
    return '';
  }
  return '';
}

function normalizeSavedMatch(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = matchId(entry.id);
  if (!id) return null;
  return {
    id,
    savedAt: integer(entry.savedAt, 0, 253402300799999) ?? 0,
    hero: integer(entry.hero, 0, 255),
    heroName: shortText(entry.heroName, 100),
    heroImage: heroImage(entry.heroImage),
    second: integer(entry.second, -99999, 99999),
    tab: tabs.has(entry.tab) ? entry.tab : 'overview',
    outcome: shortText(entry.outcome, 32),
    duration: integer(entry.duration, 0, 99999),
    date: normalizedDay(entry.date),
    note: shortText(entry.note, noteLimit),
  };
}

export function normalizeSavedMatches(value) {
  if (!Array.isArray(value)) return [];
  const records = new Map();
  for (const input of value) {
    const entry = normalizeSavedMatch(input);
    if (entry && (!records.has(entry.id) || records.get(entry.id).savedAt < entry.savedAt)) records.set(entry.id, entry);
  }
  return [...records.values()];
}

export function readSavedMatches() {
  try {
    return normalizeSavedMatches(JSON.parse(localStorage.getItem(SAVED_MATCHES_KEY) ?? '[]'));
  } catch {
    return [];
  }
}

export function writeSavedMatches(entries) {
  const records = normalizeSavedMatches(entries);
  localStorage.setItem(SAVED_MATCHES_KEY, JSON.stringify(records));
  return records;
}

export function isMatchSaved(id) {
  const value = matchId(id);
  return value !== null && readSavedMatches().some((entry) => entry.id === value);
}

export function toggleSavedMatch(summary) {
  const entry = normalizeSavedMatch({...summary, savedAt: Date.now()});
  if (!entry) throw new TypeError('У матча нет корректного ID.');
  const records = readSavedMatches();
  if (records.some((record) => record.id === entry.id)) {
    writeSavedMatches(records.filter((record) => record.id !== entry.id));
    return false;
  }
  writeSavedMatches([entry, ...records]);
  return true;
}

function clock(second) {
  const total = Math.abs(second);
  return `${second < 0 ? '−' : ''}${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function fallbackMatchUrl(id, {hero, second, tab}) {
  const url = new URLSearchParams({match: id, tab});
  if (second != null) url.set('t', second);
  if (hero != null) url.set('hero', hero);
  return `?${url}`;
}

function matchCount(total) {
  const last = total % 10;
  const lastTwo = total % 100;
  const term = last === 1 && lastTwo !== 11 ? 'закладка'
    : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? 'закладки' : 'закладок';
  return `${total} ${term}`;
}

function matchMarkup(entry, matchUrl) {
  const title = entry.heroName || `Матч #${entry.id}`;
  const background = entry.heroImage
    ? `<img src="${esc(entry.heroImage)}" alt="" width="78" height="44" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : '<span class="wl-saved__no-portrait" aria-hidden="true">D2</span>';
  const outcome = entry.outcome.toLowerCase();
  const tone = outcome === 'победа' ? 'win' : outcome === 'поражение' ? 'loss' : '';
  const replayMeta = [
    entry.second == null ? '' : `<span class="wl-saved__time">${clock(entry.second)}</span>`,
    `<span>${tabs.get(entry.tab)}</span>`,
    entry.duration == null ? '' : `<span title="Продолжительность матча">${clock(entry.duration)}</span>`,
  ].filter(Boolean).join('');
  const date = entry.date ? dayLabel.format(new Date(entry.date))
    : entry.savedAt ? `Сохранён ${dayLabel.format(new Date(entry.savedAt))}` : '';
  const href = esc(matchUrl(entry.id, entry));
  return `<li class="wl-saved__card" data-saved-id="${entry.id}">
    <div class="wl-saved__card-main">
      <a class="wl-saved__portrait" href="${href}" data-route tabindex="-1" aria-hidden="true">${background}</a>
      <div class="wl-saved__body">
        <a class="wl-saved__entry" href="${href}" data-route>${esc(title)}</a>
        <div class="wl-saved__meta"><span>#${entry.id}</span>${date ? `<span>${esc(date)}</span>` : ''}${entry.outcome ? `<span class="wl-saved__outcome" data-outcome="${tone}">${esc(entry.outcome)}</span>` : ''}</div>
      </div>
      <div class="wl-saved__replay" aria-label="Сохранённый момент">${replayMeta}</div>
      <div class="wl-saved__actions">
        <a class="app-button button-accent" href="${href}" data-route>${entry.second == null ? 'Открыть матч' : 'К моменту'}</a>
        <a class="app-button" href="https://www.dotabuff.com/matches/${entry.id}" rel="noopener noreferrer" target="_blank" aria-label="Матч ${entry.id} на Dotabuff, новая вкладка">Dotabuff</a>
        <button class="wl-saved__remove" type="button" data-saved-remove="${entry.id}" aria-label="Убрать матч ${entry.id} из закладок" title="Убрать из закладок">
          <svg viewBox="0 0 20 20" width="17" height="17" fill="none" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-linecap="round" stroke-width="1.7"/></svg>
        </button>
      </div>
    </div>
    <details class="wl-saved__note">
      <summary>${entry.note ? 'Заметка' : 'Добавить заметку'}</summary>
      <form data-saved-note="${entry.id}">
        <label for="wl-saved-note-${entry.id}" class="sr-only">Заметка к матчу ${entry.id}</label>
        <textarea id="wl-saved-note-${entry.id}" name="note" rows="3" maxlength="${noteLimit}" placeholder="Что стоит пересмотреть?">${esc(entry.note)}</textarea>
        <button type="submit" class="app-button">Сохранить заметку</button>
      </form>
    </details>
  </li>`;
}

export function renderSavedMatches(container, {matchUrl = fallbackMatchUrl, onChange} = {}) {
  container.innerHTML = `<section class="wl-saved wl-panel" aria-label="Сохранённые матчи">
    <header class="wl-saved__header">
      <div class="wl-saved__heading"><strong data-saved-count></strong><span>Сохраняются в этом браузере</span></div>
      <div class="wl-saved__filters">
        <label for="wl-saved-search">Поиск по закладкам</label>
        <input id="wl-saved-search" data-saved-search type="search" placeholder="Герой или ID матча" autocomplete="off">
        <label for="wl-saved-sort" class="sr-only">Порядок закладок</label>
        <div class="wl-saved__select-wrap"><select id="wl-saved-sort" data-saved-sort>
          <option value="recent">Сначала новые</option><option value="older">Сначала старые</option><option value="hero">По имени героя</option>
        </select></div>
      </div>
    </header>
    <div class="wl-saved__feedback" data-saved-feedback hidden><span role="status" data-saved-status></span><button type="button" class="table-open" data-saved-undo hidden>Вернуть</button></div>
    <div data-saved-list></div>
  </section>`;

  const list = container.querySelector('[data-saved-list]');
  const count = container.querySelector('[data-saved-count]');
  const search = container.querySelector('[data-saved-search]');
  const sort = container.querySelector('[data-saved-sort]');
  const feedback = container.querySelector('[data-saved-feedback]');
  const status = container.querySelector('[data-saved-status]');
  const undo = container.querySelector('[data-saved-undo]');
  let records = readSavedMatches();
  let removed = null;

  function render() {
    const rawQuery = search.value.trim().toLocaleLowerCase('ru');
    const query = rawQuery.match(/\/matches\/([1-9]\d{0,15})(?:[/?#]|$)/)?.[1] ?? rawQuery.replace(/^#(?=\d)/, '');
    const visible = records.filter((entry) => !query || entry.id.includes(query) || entry.heroName.toLocaleLowerCase('ru').includes(query));
    visible.sort((a, b) => sort.value === 'older' ? a.savedAt - b.savedAt
      : sort.value === 'hero' ? (collator.compare(a.heroName || '\uffff', b.heroName || '\uffff') || b.savedAt - a.savedAt)
        : b.savedAt - a.savedAt);
    search.disabled = sort.disabled = records.length === 0;
    count.textContent = query && records.length ? `${visible.length} из ${records.length}` : matchCount(records.length);
    if (visible.length) {
      list.innerHTML = `<ul class="wl-saved__list">${visible.map((entry) => matchMarkup(entry, matchUrl)).join('')}</ul>`;
    } else if (records.length) {
      list.innerHTML = '<div class="wl-saved__empty"><h2>Совпадений нет</h2><p>Попробуй другое имя героя или ID матча.</p><button class="app-button" type="button" data-saved-clear>Очистить поиск</button></div>';
    } else {
      list.innerHTML = '<div class="wl-saved__empty"><h2>Закладок пока нет</h2><p>Открой разбор и нажми «Сохранить матч», чтобы вернуться к нужному моменту.</p><a class="app-button button-accent" href="?view=matches" data-route>К матчам</a></div>';
    }
  }

  function showStatus(message) {
    feedback.hidden = false;
    status.textContent = message;
    undo.hidden = !removed;
  }

  function update(action, message) {
    try {
      records = writeSavedMatches(action(readSavedMatches()));
    } catch {
      showStatus('Браузер не смог сохранить изменения.');
      return false;
    }
    render();
    showStatus(message);
    onChange?.(records);
    return true;
  }

  function handleClick(event) {
    const button = event.target.closest('button');
    if (!button || !container.contains(button)) return;
    if (button.hasAttribute('data-saved-clear')) {
      search.value = '';
      render();
      search.focus();
    }
    if (button.hasAttribute('data-saved-undo') && removed) {
      const entry = removed;
      removed = null;
      if (!update((entries) => entries.some(({id}) => id === entry.id) ? entries : [...entries, entry], 'Закладка возвращена.')) {
        removed = entry;
        undo.hidden = false;
        return;
      }
      list.querySelector(`[data-saved-id="${entry.id}"] .wl-saved__entry`)?.focus();
    }
    const id = button.dataset.savedRemove;
    if (!id) return;
    const entry = readSavedMatches().find((record) => record.id === id);
    if (!entry) return;
    const previous = removed;
    removed = entry;
    if (!update((entries) => entries.filter((record) => record.id !== id), 'Закладка удалена.')) {
      removed = previous;
      undo.hidden = !removed;
      return;
    }
    undo.focus();
  }

  function handleSubmit(event) {
    const form = event.target;
    const id = form.dataset.savedNote;
    if (!id) return;
    event.preventDefault();
    const note = shortText(form.elements.note.value, noteLimit);
    if (!update((entries) => entries.map((entry) => entry.id === id ? {...entry, note} : entry), 'Заметка сохранена.')) return;
    list.querySelector(`[data-saved-id="${id}"] summary`)?.focus();
  }

  function handleStorage(event) {
    if (event.key !== SAVED_MATCHES_KEY && event.key !== null) return;
    records = readSavedMatches();
    render();
    onChange?.(records);
  }

  search.addEventListener('input', render);
  sort.addEventListener('change', render);
  container.addEventListener('click', handleClick);
  container.addEventListener('submit', handleSubmit);
  window.addEventListener('storage', handleStorage);
  render();

  return () => {
    search.removeEventListener('input', render);
    sort.removeEventListener('change', render);
    container.removeEventListener('click', handleClick);
    container.removeEventListener('submit', handleSubmit);
    window.removeEventListener('storage', handleStorage);
  };
}
