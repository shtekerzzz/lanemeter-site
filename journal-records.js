const number = new Intl.NumberFormat('ru-RU');
const ratio = new Intl.NumberFormat('ru-RU', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const names = new Intl.Collator('ru');
const plural = new Intl.PluralRules('ru');
const formats = {one: 'матч', few: 'матча', many: 'матчей', other: 'матча'};
const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;

const criteria = [
  {key: 'kills', label: 'Больше всего убийств', title: 'Убийства', value: (value) => number.format(value)},
  {key: 'assists', label: 'Больше всего ассистов', title: 'Ассисты', value: (value) => number.format(value)},
  {key: 'deaths', label: 'Меньше всего смертей', title: 'Меньше смертей', value: (value) => number.format(value), ascending: true},
  {key: 'kda', label: 'Лучший KDA', title: 'KDA', value: (value) => ratio.format(value)},
  {key: 'duration', label: 'Самый долгий матч', title: 'Длительность', value: duration},
];

function duration(value) {
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value / 60) % 60;
  const seconds = String(value % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

function gameCount(value) {
  return `${number.format(value)} ${formats[plural.select(value)]}`;
}

function dateText(value) {
  return value ? `${value.slice(8)}.${value.slice(5, 7)}.${value.slice(0, 4)}` : '—';
}

function normalize(entries) {
  return entries.filter((entry) => entry && typeof entry === 'object').map((entry, index) => {
    const hero = String(entry.hero ?? '').trim();
    const role = typeof entry.role === 'string' && /^[1-5]$/.test(entry.role) ? Number(entry.role) : entry.role;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(entry.date ?? '') ? entry.date : '';
    const [kills, deaths, assists] = (Array.isArray(entry.kda) ? entry.kda : []).slice(0, 3).map(count);
    return {entry, index, hero, date, start: count(entry.startTime), role: Number.isInteger(role) && role >= 1 && role <= 5 ? role : null,
      outcome: entry.result === 'Победа' ? 'win' : entry.result === 'Поражение' ? 'loss' : 'unknown',
      kills: kills ?? null, deaths: deaths ?? null, assists: assists ?? null,
      kda: [kills, deaths, assists].every((value) => Number.isSafeInteger(value)) ? (kills + assists) / Math.max(deaths, 1) : null,
      duration: count(entry.duration) > 0 ? entry.duration : null};
  }).sort((left, right) => right.date.localeCompare(left.date) || (right.start ?? 0) - (left.start ?? 0) || left.index - right.index);
}

function matches(row, {hero, role, outcome}) {
  return (!hero || row.hero === hero) && (!role || (row.role == null ? 'unknown' : String(row.role)) === role)
    && (!outcome || row.outcome === outcome);
}

function sortedFor(rows, metric) {
  const direction = metric.ascending ? 1 : -1;
  return rows.filter((row) => row[metric.key] != null).sort((left, right) => direction * (left[metric.key] - right[metric.key]));
}

function summarize(rows, filters, sort) {
  const filtered = rows.filter((row) => matches(row, filters));
  const leaders = criteria.map((metric) => ({metric, row: sortedFor(filtered, metric)[0] ?? null}));
  let longest = null;
  let current = null;
  for (const row of rows) {
    if (!row.date || row.outcome !== 'win' || !matches(row, filters)) {
      current = null;
      continue;
    }
    if (current) current = {...current, games: current.games + 1, first: row};
    else current = {games: 1, first: row, last: row};
    if (!longest || current.games > longest.games) longest = current;
  }
  return {filtered, leaders, streak: longest,
    ordered: sortedFor(filtered, criteria.find(({key}) => key === sort) ?? criteria[3])};
}

export function summarizeJournalRecords(entries, filters = {}, sort = 'kda') {
  return summarize(normalize(entries), filters, sort);
}

function linkHref(row, entryUrl) {
  const href = String(entryUrl?.(row.entry) ?? '');
  return /^(?:\?|\/[^/]|journal\.html\?|https?:\/\/)/i.test(href) ? safe(href) : '';
}

function resultLabel(row) {
  if (row.outcome === 'win') return 'Победа';
  if (row.outcome === 'loss') return 'Поражение';
  return 'Исход не указан';
}

function statCard(label, value, info, row, entryUrl) {
  const href = row && linkHref(row, entryUrl);
  const body = `<span class="journal-records__label">${label}</span><strong>${value}</strong><span class="journal-records__detail">${safe(info)}</span>`;
  return `<li>${href ? `<a href="${href}" ${row.entry.externalId ? 'data-route' : ''}>${body}</a>` : `<div>${body}</div>`}</li>`;
}

function tableRow(row, entryUrl) {
  const href = linkHref(row, entryUrl);
  const title = row.hero || 'Герой не указан';
  return `<tr><th scope="row">${href ? `<a href="${href}" ${row.entry.externalId ? 'data-route' : ''}>${safe(title)}</a>` : safe(title)}</th>
    <td>${dateText(row.date)}</td><td>${row.role ?? '—'}</td><td class="journal-records__outcome journal-records__outcome--${row.outcome}">${resultLabel(row)}</td>
    <td>${[row.kills, row.deaths, row.assists].map((value) => value == null ? '—' : number.format(value)).join(' / ')}</td>
    <td>${row.kda == null ? '—' : ratio.format(row.kda)}</td><td>${row.duration == null ? '—' : duration(row.duration)}</td></tr>`;
}

export function renderJournalRecords(container, {entries = [], entryUrl} = {}) {
  const all = normalize(entries);
  if (!all.length) {
    container.innerHTML = `<section class="journal-records"><div class="journal-records__toolbar"><p class="journal-records__source">Данные личного журнала</p></div>
      <div class="journal-records__empty"><h2>Личные рекорды пока пусты</h2><p>Запиши матч, чтобы сравнивать свои результаты.</p><a class="app-button" href="journal.html?new=1">Записать матч</a></div></section>`;
    return () => {};
  }
  const heroes = [...new Set(all.map((row) => row.hero).filter(Boolean))].sort(names.compare);
  const roles = [...new Set(all.map((row) => row.role).filter((role) => role != null))].sort((left, right) => left - right);
  const filters = {hero: '', role: '', outcome: ''};
  let sort = 'kda';
  container.innerHTML = `<section class="journal-records" aria-label="Личные рекорды"><header class="journal-records__toolbar"><p class="journal-records__source">Данные личного журнала</p>
    <div class="journal-records__filters"><label>Герой<select data-filter-records="hero"><option value="">Все герои</option>${heroes.map((hero) => `<option value="${safe(hero)}">${safe(hero)}</option>`).join('')}</select></label>
    <label>Позиция<select data-filter-records="role"><option value="">Все позиции</option>${roles.map((role) => `<option value="${role}">Позиция ${role}</option>`).join('')}${all.some((row) => row.role == null) ? '<option value="unknown">Не указана</option>' : ''}</select></label>
    <label>Результат<select data-filter-records="outcome"><option value="">Все исходы</option><option value="win">Победа</option><option value="loss">Поражение</option><option value="unknown">Исход не указан</option></select></label></div></header>
    <p class="journal-records__count" data-records-count aria-live="polite"></p><ul class="journal-records__highlights" data-records-highlights></ul>
    <section class="journal-records__top" aria-labelledby="journal-records-top"><header><h2 id="journal-records-top">Лучшие матчи</h2>
    <label>Показатель<select data-records-sort>${criteria.map((metric) => `<option value="${metric.key}"${metric.key === sort ? ' selected' : ''}>${metric.title}</option>`).join('')}</select></label></header>
    <div class="journal-records__table-scroll" tabindex="0" aria-label="Прокручиваемая таблица лучших матчей"><table><thead><tr><th scope="col">Герой</th><th scope="col">Дата</th><th scope="col">Поз.</th><th scope="col">Результат</th><th scope="col">У / С / П</th><th scope="col">KDA</th><th scope="col">Длительность</th></tr></thead><tbody data-records-list></tbody></table></div>
    <p class="journal-records__foot">У / С / П — убийства, смерти, помощь. KDA при 0 смертей равен сумме убийств и помощи. Серии считаются по последовательности известных исходов в журнале.</p></section></section>`;
  const counter = container.querySelector('[data-records-count]');
  const highlights = container.querySelector('[data-records-highlights]');
  const list = container.querySelector('[data-records-list]');

  function draw() {
    const {filtered, leaders, streak, ordered} = summarize(all, filters, sort);
    counter.textContent = `${gameCount(filtered.length)} по фильтрам · ${gameCount(all.length)} в журнале`;
    const streakDate = streak && (streak.first.date === streak.last.date ? dateText(streak.last.date)
      : `${dateText(streak.first.date)} – ${dateText(streak.last.date)}`);
    highlights.innerHTML = `${leaders.map(({metric, row}) => statCard(metric.label, row ? metric.value(row[metric.key]) : '—',
      row ? `${row.hero || 'Герой не указан'} · ${dateText(row.date)}` : 'Нет данных', row, entryUrl)).join('')}
      ${statCard('Побед подряд', streak ? number.format(streak.games) : '—', streakDate || 'Нет данных', streak?.last, entryUrl)}`;
    list.innerHTML = ordered.length ? ordered.slice(0, 12).map((row) => tableRow(row, entryUrl)).join('')
      : `<tr><td class="journal-records__no-results" colspan="7">${filtered.length ? 'В этих матчах показатель не указан.' : 'По выбранным фильтрам матчей нет.'}</td></tr>`;
  }

  function change(event) {
    const filter = event.target.dataset.filterRecords;
    if (filter && Object.hasOwn(filters, filter)) filters[filter] = event.target.value;
    else if (event.target.hasAttribute('data-records-sort')) sort = event.target.value;
    else return;
    draw();
  }
  container.addEventListener('change', change);
  draw();
  return () => container.removeEventListener('change', change);
}
