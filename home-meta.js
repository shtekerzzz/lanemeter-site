import {spokenHeroes} from './search-terms.js?v=10';

const number = new Intl.NumberFormat('ru-RU');
const percentage = new Intl.NumberFormat('ru-RU', {minimumFractionDigits: 1, maximumFractionDigits: 1});
const dayFormat = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'long', year: 'numeric'});
const clockFormat = new Intl.DateTimeFormat('ru-RU', {hour: '2-digit', minute: '2-digit'});
const rankNames = ['Все ранги', 'Рекрут', 'Страж', 'Рыцарь', 'Герой', 'Легенда', 'Властелин', 'Божество', 'Титан'];
const dotabuffMetaUrl = 'https://www.dotabuff.com/heroes?show=heroes&view=meta&mode=all-pick&date=7d';
const dotabuffRankUrl = 'https://www.dotabuff.com/heroes/meta';
const dotabuffLeaders = [
  ['Riki', 56.52, 14.61, 1.72],
  ['Meepo', 55.84, 2.88, 2.51],
  ['Phantom Assassin', 54.26, 20.57, 1.17],
];
const dotabuffPercentage = new Intl.NumberFormat('ru-RU', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const leadersThreshold = 25;
const sorts = {winRate: 'Винрейт', pickRate: 'Частота выбора', games: 'Матчи'};
const defaultHeroUrl = (id) => id ? `?view=heroes&hero=${id}` : '?view=heroes';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
const percent = (value) => Number.isFinite(value) ? `${percentage.format(value)}%` : '—';
const validHero = (id) => Number.isInteger(id) && id > 0;
const validRank = (rank) => Number.isInteger(rank) && rank >= 0 && rank < rankNames.length;
const safeImage = (value) => typeof value === 'string' && /^https:\/\//i.test(value) ? value : '';
const cleanSearch = (value) => String(value ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\d]+/gu, ' ').trim();

function count(value, one, few, many) {
  const digit = value % 10;
  const teens = value % 100 >= 11 && value % 100 <= 14;
  return `${number.format(value)} ${teens ? many : digit === 1 ? one : digit >= 2 && digit <= 4 ? few : many}`;
}

function parsePatchList(patches) {
  return (patches ?? []).map((patch) => ({...patch, time: Date.parse(patch.date)})).filter(({time, name}) => Number.isFinite(time) && name)
    .sort((a, b) => a.time - b.time);
}

function rankGroup(rank) {
  const tier = Number.isFinite(rank) ? Math.floor(rank / 10) : 0;
  return validRank(tier) ? tier : 0;
}

function readAllPickRanks(raw) {
  const ranks = new Map();
  for (const row of Array.isArray(raw) ? raw : []) {
    if (!row || !validRank(row.rank) || ranks.has(row.rank) || !Number.isSafeInteger(row.games) || row.games < 1 ||
      !(Number.isSafeInteger(row.first) && Number.isSafeInteger(row.last) && row.first > 0 && row.first <= row.last) ||
      !Array.isArray(row.heroes)) continue;
    const totals = new Map();
    let picked = 0;
    let won = 0;
    for (const values of row.heroes) {
      if (!Array.isArray(values) || values.length !== 5 || !values.every((value) => Number.isSafeInteger(value) && value >= 0)) continue;
      const [id, games, wins, radiant, radiantWins] = values;
      const dire = games - radiant;
      const direWins = wins - radiantWins;
      if (!validHero(id) || totals.has(id) || !games || games > row.games || wins > games || dire < 0 ||
        radiantWins > radiant || direWins < 0 || direWins > dire) continue;
      totals.set(id, {id, games, wins, radiant, radiantWins, dire, direWins});
      picked += games;
      won += wins;
    }
    if (picked === row.games * 10 && won === row.games * 5) {
      ranks.set(row.rank, {matchCount: row.games, first: row.first * 1000, last: row.last * 1000, totals});
    }
  }
  return ranks;
}

export function collectMetaData(metadata, snapshot) {
  const heroes = new Map(Object.values(metadata?.heroes ?? {}).filter((hero) => validHero(hero.id)).map((hero) => [hero.id, hero]));
  const patches = parsePatchList(metadata?.patches);
  if (snapshot?.source === 'OpenDota' && snapshot.kind === 'ranked-all-pick-6h') {
    const allPick = readAllPickRanks(snapshot.ranks);
    if (!allPick.size) throw new Error('Выборка All Pick недоступна.');
    const first = Math.min(...[...allPick.values()].map((row) => row.first));
    const last = Math.max(...[...allPick.values()].map((row) => row.last));
    const patch = patches.findLast((entry) => entry.time <= last);
    return {allPick, heroes, patch: patch?.time <= first ? patch : null, capturedAt: Date.parse(snapshot.capturedAt),
      rankCounts: rankNames.map((_, rank) => allPick.get(rank)?.matchCount ?? 0)};
  }
  const seen = new Set();
  const games = [];
  for (const match of Array.isArray(snapshot?.rows) ? snapshot.rows : []) {
    const id = String(match.match_id ?? '');
    const radiant = match.radiant_team;
    const dire = match.dire_team;
    const time = Number.isFinite(match.start_time) ? match.start_time * 1000 : NaN;
    if (!/^\d+$/.test(id) || seen.has(id) || match.lobby_type !== 7 || typeof match.radiant_win !== 'boolean' || !Number.isFinite(time)) continue;
    if (!Array.isArray(radiant) || !Array.isArray(dire) || radiant.length !== 5 || dire.length !== 5) continue;
    const picks = [...radiant, ...dire];
    if (picks.some((hero) => !validHero(hero)) || new Set(picks).size !== 10) continue;
    seen.add(id);
    games.push({time, rank: rankGroup(match.avg_rank_tier), radiant, dire, radiantWin: match.radiant_win});
  }
  games.sort((a, b) => a.time - b.time);
  const patch = patches.findLast((entry) => entry.time <= (games.at(-1)?.time ?? 0));
  const previousPatches = patch ? games.filter((game) => game.time < patch.time).length : 0;
  const relevant = previousPatches ? games.slice(previousPatches) : games;
  const rankCounts = Array(rankNames.length).fill(0);
  for (const game of relevant) rankCounts[game.rank]++;
  return {games: relevant, heroes, patch, rankCounts, capturedAt: Date.parse(snapshot?.capturedAt)};
}

function allPickHeroStats(data, rank) {
  const sources = rank ? [data.allPick.get(rank)].filter(Boolean) : [...data.allPick.values()];
  const matchCount = sources.reduce((total, sample) => total + sample.matchCount, 0);
  const totals = new Map();
  for (const sample of sources) {
    for (const row of sample.totals.values()) {
      if (!totals.has(row.id)) {
        totals.set(row.id, {...row});
        continue;
      }
      const saved = totals.get(row.id);
      for (const key of ['games', 'wins', 'radiant', 'radiantWins', 'dire', 'direWins']) saved[key] += row[key];
    }
  }
  return {matchCount, totals, first: sources.length ? Math.min(...sources.map((row) => row.first)) : undefined,
    last: sources.length ? Math.max(...sources.map((row) => row.last)) : undefined,
    rankedCount: rank ? matchCount : matchCount - (data.allPick.get(0)?.matchCount ?? 0)};
}

function snapshotHeroStats(data, rank) {
  const games = rank ? data.games.filter((game) => game.rank === rank) : data.games;
  const totals = new Map();
  for (const game of games) {
    for (const [team, side, won] of [[game.radiant, 'radiant', game.radiantWin], [game.dire, 'dire', !game.radiantWin]]) {
      for (const id of team) {
        if (!totals.has(id)) totals.set(id, {id, games: 0, wins: 0, radiant: 0, radiantWins: 0, dire: 0, direWins: 0});
        const row = totals.get(id);
        row.games++;
        row[side]++;
        if (won) { row.wins++; row[`${side}Wins`]++; }
      }
    }
  }
  return {matchCount: games.length, totals, first: games[0]?.time, last: games.at(-1)?.time, rankedCount: games.filter(({rank}) => rank).length};
}

export function sampleHeroStats(data, rank = 0) {
  const stats = data.allPick ? allPickHeroStats(data, rank) : snapshotHeroStats(data, rank);
  for (const [id, row] of stats.totals) {
    const hero = data.heroes.get(id);
    row.name = hero?.name || `Герой #${id}`;
    row.image = safeImage(hero?.image);
    row.winRate = row.wins / row.games * 100;
    row.pickRate = row.games / stats.matchCount * 100;
  }
  return stats;
}

function compareRows(left, right, key, ascending = false) {
  const value = (left[key] - right[key]) * (ascending ? 1 : -1);
  return value || right.games - left.games || left.name.localeCompare(right.name) || left.id - right.id;
}

function portrait(hero, className = '') {
  const image = safeImage(hero?.image);
  return image ? `<img class="${className}" alt="" loading="lazy" src="${esc(image)}" width="64" height="36">`
    : `<span class="wl-meta__portrait-fallback ${className}" aria-hidden="true"></span>`;
}

function timeCaption(sample) {
  if (!Number.isFinite(sample.first)) return '';
  const day = dayFormat.format(sample.first);
  const first = clockFormat.format(sample.first);
  const last = clockFormat.format(sample.last);
  const endDay = dayFormat.format(sample.last);
  const description = day === endDay ? `${day}, ${first}–${last}` : `${day}, ${first} — ${endDay}, ${last}`;
  return description;
}

function patchBadge(patch) {
  return patch ? `<span class="wl-meta__patch" title="Патч выборки ${esc(patch.name)}">${esc(patch.name)}</span>` : '';
}

function sourceCaption(sample, capture, label) {
  const captured = Number.isFinite(capture) ? ` title="Данные сохранены ${esc(dayFormat.format(capture))}, ${esc(clockFormat.format(capture))}"` : '';
  const interval = timeCaption(sample);
  return `<p class="wl-meta__source"${captured}><a href="https://www.opendota.com/" target="_blank" rel="noopener noreferrer">OpenDota</a> · ${esc(label)}${interval ? ` · ${esc(interval)}` : ''}</p>`;
}

const sourceLabel = (data) => data.allPick ? 'Рейтинговый All Pick · сохранённая выборка' : 'Сохранённая выборка';

function dotabuffLink() {
  return `<a class="wl-meta__dotabuff-link" href="${esc(dotabuffMetaUrl)}" target="_blank" rel="noopener noreferrer">Смотреть на Dotabuff<span>All Pick · 7 дней</span></a>`;
}

function dotabuffPanel(preview = false) {
  const previewTable = preview ? `<div class="wl-meta__dotabuff-preview">
      <table><caption>Все звания · 7 дней <span>Сводка проверена 28.11.2026</span></caption>
        <thead><tr><th scope="col">Герой</th><th scope="col">Винрейт</th><th scope="col">Пики</th><th scope="col">Баны</th></tr></thead>
        <tbody>${dotabuffLeaders.map(([hero, ...rates]) => `<tr><th scope="row">${hero}</th>${rates.map((rate) => `<td>${dotabuffPercentage.format(rate)}%</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
      <a href="${dotabuffRankUrl}" target="_blank" rel="noopener noreferrer">Сравнение групп званий за месяц на Dotabuff</a>
    </div>` : '';
  return `<aside class="wl-meta__provider"><div><strong>Мета Dotabuff</strong><p>Винрейт, пики и баны за 7 дней. Звание выбирается на Dotabuff.</p></div>${dotabuffLink()}${previewTable}</aside>`;
}

function mountData(container, className, title, metadata, snapshot, render) {
  if (!container) return () => {};
  let stopped = false;
  let dispose;
  const tag = className === 'directory' ? 'h1' : 'h2';
  const heading = `<div class="wl-meta__head"><${tag}>${title}</${tag}></div>`;
  container.innerHTML = `<section class="wl-meta wl-meta--${className}" aria-busy="true">${heading}<p class="wl-meta__message" role="status">Загружаю данные героев…</p></section>`;
  Promise.all([metadata, snapshot]).then(([catalogue, source]) => {
    if (!stopped) dispose = render(collectMetaData(catalogue, source));
  }).catch(() => {
    if (!stopped) container.innerHTML = `<section class="wl-meta wl-meta--${className}">${heading}${dotabuffPanel(className === 'directory')}<p class="wl-meta__message" role="status">Выборка OpenDota пока недоступна.</p></section>`;
  });
  return () => { stopped = true; dispose?.(); };
}

export function renderHomeMeta(container, {metadata, snapshot, heroUrl = defaultHeroUrl} = {}) {
  return mountData(container, 'home', 'Мета по званиям', metadata, snapshot, (data) => {
    const sample = sampleHeroStats(data);
    const leaders = [...sample.totals.values()].filter((row) => row.games >= leadersThreshold)
      .sort((left, right) => compareRows(left, right, 'winRate')).slice(0, 5);
    container.innerHTML = `<section class="wl-meta wl-meta--home" aria-labelledby="wl-meta-home-title">
      <div class="wl-meta__head"><div class="wl-meta__title">${patchBadge(data.patch)}<h2 id="wl-meta-home-title">Мета по званиям</h2></div><a class="wl-meta__link" data-route href="${esc(heroUrl())}">Таблица героев</a></div>
      ${dotabuffPanel()}
      ${sample.matchCount ? `<dl class="wl-meta__summary"><div><dt>Рейтинговые матчи</dt><dd>${number.format(sample.matchCount)}</dd></div><div><dt>Героев в выборке</dt><dd>${number.format(sample.totals.size)}</dd></div><div><dt>С известным рангом</dt><dd>${number.format(sample.rankedCount)}</dd></div></dl>` : ''}
      ${leaders.length ? `<p class="wl-meta__eyebrow">Лидеры по винрейту <span>· от ${leadersThreshold} игр</span></p><div class="wl-meta__leaders">${leaders.map((hero) => `<a class="wl-meta__leader" data-route href="${esc(heroUrl(hero.id))}">
        ${portrait(hero)}<span class="wl-meta__leader-name">${esc(hero.name)}</span><strong>${percent(hero.winRate)}</strong><span class="wl-meta__leader-count">${count(hero.games, 'игра', 'игры', 'игр')}</span></a>`).join('')}</div>`
      : `<p class="wl-meta__message">${sample.matchCount ? 'Пока нет героев с достаточным числом матчей.' : 'Доступных рейтинговых матчей в выборке нет.'}</p>`}
      ${sourceCaption(sample, data.capturedAt, sourceLabel(data))}
    </section>`;
  });
}

function heroDetail(data, sample, all, id) {
  const hero = data.heroes.get(id) ?? all.totals.get(id);
  if (!hero) return '';
  const row = sample.totals.get(id);
  return `<section class="wl-meta__detail" aria-labelledby="wl-meta-detail-title"><div class="wl-meta__detail-top">
    ${portrait(hero, 'wl-meta__detail-portrait')}<div><h2 id="wl-meta-detail-title">${esc(hero.name)}</h2><p>${row ? `${count(row.wins, 'победа', 'победы', 'побед')} · ${count(row.games - row.wins, 'поражение', 'поражения', 'поражений')}` : 'У героя нет матчей в этой выборке.'}</p></div></div>
    ${row ? `<dl class="wl-meta__hero-summary"><div><dt>Винрейт</dt><dd>${percent(row.winRate)}</dd></div><div><dt>Частота выбора</dt><dd>${percent(row.pickRate)}</dd></div><div><dt>Матчи</dt><dd>${number.format(row.games)}</dd></div></dl>
      <div class="wl-meta__side-wrap">${[['radiant', 'Radiant'], ['dire', 'Dire']].map(([side, heading]) => `<div class="wl-meta__side" data-side="${side}"><b>${heading}</b><span>${count(row[side], 'игра', 'игры', 'игр')}</span><strong>${percent(row[side] ? row[`${side}Wins`] / row[side] * 100 : null)}</strong></div>`).join('')}</div>` : ''}</section>`;
}

export function renderHeroesMeta(container, {metadata, snapshot, initialHero, initialRank, initialMinimum, initialQuery, initialSort, initialAscending, heroUrl = defaultHeroUrl} = {}) {
  return mountData(container, 'directory', 'Мета героев по званиям', metadata, snapshot, (data) => {
    const currentHero = Number(initialHero);
    const all = sampleHeroStats(data);
    const rankSamples = new Map([[0, all]]);
    let rank = validRank(initialRank) ? initialRank : 0;
    let min = [1, 10, 25, 50].includes(initialMinimum) ? initialMinimum : 1;
    let query = String(initialQuery ?? '').trim().slice(0, 60);
    let sort = Object.hasOwn(sorts, initialSort) ? initialSort : 'pickRate';
    let ascending = Boolean(initialAscending);
    const rankCounts = [all.matchCount, ...data.rankCounts.slice(1)];
    container.innerHTML = `<section class="wl-meta wl-meta--directory" aria-labelledby="wl-meta-title"><div class="wl-meta__head"><div class="wl-meta__title"><h1 id="wl-meta-title">Мета героев по званиям</h1>${patchBadge(data.patch)}</div></div>
      ${dotabuffPanel(true)}
      <div class="wl-meta__source-heading"><h2>Выборка OpenDota</h2><span>${data.allPick ? 'Рейтинговый All Pick' : 'Рейтинговые матчи'}</span></div>
      <fieldset class="wl-meta__rank-picker"><legend>Среднее звание матча</legend><div class="wl-meta__ranks">${rankNames.map((name, index) => `
        <button class="wl-meta__rank" type="button" data-meta-rank="${index}" aria-pressed="${rank === index}">
          <img src="${index ? `img/rank${index}.png` : 'img/all-ranks-thumbnail.jpg'}" alt="" width="29" height="28" loading="lazy">
          <span><b>${name}</b><small>${count(rankCounts[index], 'матч', 'матча', 'матчей')}</small></span>
        </button>`).join('')}</div></fieldset>
      <form class="wl-meta__filters" role="search" aria-label="Фильтры героев"><label>Имя героя<input name="hero" type="search" placeholder="Например, Jakiro или бара" autocomplete="off" maxlength="60"></label>
      <label>Минимум матчей<select name="minimum"><option value="1">От 1</option><option value="10">От 10</option><option value="25">От 25</option><option value="50">От 50</option></select></label></form>
      <div data-meta-detail></div><div class="wl-meta__table-caption" data-meta-caption role="status"></div>
      <div class="wl-meta__table-scroll" tabindex="0" aria-label="Таблица показателей героев"><table data-meta-table><thead><tr><th scope="col">Герой</th>${Object.entries(sorts).map(([key, label]) => `<th scope="col" data-meta-col="${key}"><button class="wl-meta__sort" type="button" data-meta-sort="${key}">${label}<span aria-hidden="true"></span></button></th>`).join('')}</tr></thead><tbody></tbody></table></div><div data-meta-source></div>
    </section>`;
    const form = container.querySelector('.wl-meta__filters');
    const table = container.querySelector('[data-meta-table]');
    const caption = container.querySelector('[data-meta-caption]');
    const detail = container.querySelector('[data-meta-detail]');
    const source = container.querySelector('[data-meta-source]');
    const rankPicker = container.querySelector('.wl-meta__rank-picker');
    form.elements.minimum.value = String(min);
    form.elements.hero.value = query;

    function update() {
      if (!rankSamples.has(rank)) rankSamples.set(rank, sampleHeroStats(data, rank));
      const sample = rankSamples.get(rank);
      const search = cleanSearch(query);
      const rows = [...sample.totals.values()].filter((row) => {
        const hero = data.heroes.get(row.id);
        return row.games >= min && (!search || cleanSearch(row.name).includes(search) || cleanSearch(spokenHeroes[hero?.key]).includes(search));
      })
        .sort((left, right) => compareRows(left, right, sort, ascending));
      if (validHero(currentHero)) detail.innerHTML = heroDetail(data, sample, all, currentHero);
      caption.textContent = `${rankNames[rank]} · ${count(sample.matchCount, 'матч', 'матча', 'матчей')} в выборке · ${count(rows.length, 'герой', 'героя', 'героев')}${sample.matchCount && sample.matchCount < 50 ? ' · малая выборка' : ''}`;
      source.innerHTML = sourceCaption(sample, data.capturedAt, sourceLabel(data));
      if (data.allPick) source.insertAdjacentHTML('beforeend', '<p class="wl-meta__method">Выборка включает до 180 игр из каждого шестичасового интервала. В общем списке учитываются матчи без известного звания.</p>');
      for (const button of rankPicker.querySelectorAll('[data-meta-rank]')) button.setAttribute('aria-pressed', String(Number(button.dataset.metaRank) === rank));
      for (const cell of table.querySelectorAll('[data-meta-col]')) {
        if (cell.dataset.metaCol === sort) cell.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
        else cell.removeAttribute('aria-sort');
      }
      table.tBodies[0].innerHTML = rows.length ? rows.map((row) => `<tr${row.id === currentHero ? ' class="wl-meta__selected"' : ''}>
        <th scope="row"><a class="wl-meta__hero-link" data-route href="${esc(heroUrl(row.id, {rank, minimum: min, query, sort, ascending}))}"${row.id === currentHero ? ' aria-current="page"' : ''}>${portrait(row)}<span>${esc(row.name)}</span></a></th>
        <td><span class="wl-meta__winrate${row.winRate < 50 ? ' wl-meta__winrate--low' : ''}">${percent(row.winRate)}</span></td><td>${percent(row.pickRate)}</td><td>${number.format(row.games)}</td></tr>`).join('')
        : `<tr><td class="wl-meta__no-results" colspan="4">${sample.matchCount ? 'По этим фильтрам герои не найдены.' : 'Для этого звания в выборке OpenDota нет матчей. Результаты за 7 дней можно открыть на Dotabuff.'}</td></tr>`;
    }

    function persistFilters() {
      if (new URLSearchParams(location.search).get('view') !== 'heroes') return;
      const href = heroUrl(validHero(currentHero) ? currentHero : undefined, {rank, minimum: min, query, sort, ascending});
      const url = new URL(href, location.href);
      if (url.origin === location.origin && url.href !== location.href) history.replaceState(history.state, '', url.href);
    }

    function filter(event) {
      if (event.target.name === 'minimum') min = Number(event.target.value);
      if (event.target.name === 'hero') query = event.target.value.trim();
      update();
      persistFilters();
    }

    function filterRank(event) {
      const button = event.target.closest('[data-meta-rank]');
      if (!button) return;
      const value = Number(button.dataset.metaRank);
      if (!validRank(value) || value === rank) return;
      rank = value;
      update();
      persistFilters();
    }

    function sortColumn(event) {
      const key = event.target.closest('[data-meta-sort]')?.dataset.metaSort;
      if (!key || !Object.hasOwn(sorts, key)) return;
      ascending = sort === key ? !ascending : false;
      sort = key;
      update();
      persistFilters();
    }

    function stayOnPage(event) { event.preventDefault(); }
    form.addEventListener('submit', stayOnPage);
    form.addEventListener('input', filter);
    rankPicker.addEventListener('click', filterRank);
    table.addEventListener('click', sortColumn);
    update();
    return () => {
      form.removeEventListener('submit', stayOnPage);
      form.removeEventListener('input', filter);
      rankPicker.removeEventListener('click', filterRank);
      table.removeEventListener('click', sortColumn);
    };
  });
}
