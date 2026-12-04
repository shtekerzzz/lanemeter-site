import {checkpointFromLink, ratingPanel, poolPanel} from './player-overview.js';
import {illustratedMatch, localArt} from './replay-assets.js';
import {createDotaProvider, normalizeRecentMatch, parseAccountId, parseMatchId} from './data-provider.js?v=10';
import {renderMatchView} from './match-view.js?v=19';
import {renderPlayerInsights} from './player-insights.js';
import {createDraftStats, renderDraft, renderProgress} from './insights-view.js?v=20';
import {mountPlayerDashboard} from './player-dashboard.js?v=16';
import {mountItemCatalog, mountPalette} from './search-palette.js?v=16';
import {renderTrends, renderHeroFocus, mountDashboardCharts} from './home-dashboard.js';
import {renderHomeLatest, hydrateHomeLatest} from './home-latest.js?v=19';
import {renderHomeBuilds} from './home-builds.js';
import {renderHeroesMeta} from './home-meta.js?v=17';
import {renderWorkspace} from './wardlog-workspace.js?v=13';
import {renderJournalRecords} from './journal-records.js?v=13';
import {readSavedMatches, toggleSavedMatch, isMatchSaved, renderSavedMatches} from './saved-matches.js';
import {renderJournalBackup} from './journal-backup.js?v=19';
import {mountLastGameCoach, selectLatestCoachEntry} from './last-game-coach.js?v=13';
import {createRouteTransition} from './route-transition.js?v=20';
import {siteApiBase} from './site-api.js';
import {
  JOURNAL_KEY, confirmedProgress, connectJournal, currentJournal, dateKey, fetchRankedHistory,
  isProfileAutoSyncEnabled, mergeRecentMatches, recordReplayNote, saveJournal, setProfileAutoSyncEnabled,
} from './journal-store.js?v=19';

const OPEN_DOTA = 'https://api.opendota.com/api';
const DEMO = '7944311818';
const view = document.querySelector('#view');
const transitionToRoute = createRouteTransition({
  view, stage: document.querySelector('#lane-stage'),
  title: document.querySelector('#lane-route-title'), status: document.querySelector('#lane-route-status'),
});
const profile = document.querySelector('#profile-dialog');
const profileForm = document.querySelector('#profile-form');
const profileError = document.querySelector('#profile-error');
const connectInput = profileForm.elements.account;
const formatNumber = new Intl.NumberFormat('ru-RU');
const formatDate = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short'});
const localHeroSlugs = {Jakiro: 'jakiro', Disruptor: 'disruptor', Ringmaster: 'ringmaster', Lion: 'lion', Windranger: 'windrunner', Hoodwink: 'hoodwink', 'Winter Wyvern': 'winter_wyvern'};
const filters = {period: '', mode: '', outcome: ''};
const pageNames = {heroes: 'Герои', players: 'Игроки', builds: 'Сборки', items: 'Предметы', matches: 'Матчи', draft: 'Драфт', coach: 'Советчик после матча', progress: 'Прогресс', workspace: 'Моя игра', record: 'Запись матча'};
const matches = new Map();
const assets = new Map();
let sampleEntries;
let state = currentJournal();
let accountInfo = null;
let syncAttempt = 0;
let syncing = false;
let syncStatus = '';
let syncGeneration = 0;
let active = 0;
let cleanView;
let coachSignature;

const fetchData = async (url, options = {}) => {
  const timed = {...options, credentials: 'omit', signal: options.signal ?? AbortSignal.timeout(10000)};
  const endpoint = String(url);
  const path = endpoint.startsWith(siteApiBase + '/') ? endpoint.slice(siteApiBase.length) : '';
  if (!path || path.startsWith('/stratz/') || path.startsWith('/draft-sample')) return fetch(url, timed);
  let first;
  try {
    first = await fetch(url, timed);
    if (first.ok && first.headers.get('content-type')?.includes('json')) return first;
  } catch {}
  try {
    return await fetch(OPEN_DOTA + path, {...timed, signal: AbortSignal.timeout(9000)});
  } catch (error) {
    if (first && !first.ok) return first;
    throw error;
  }
};

const provider = createDotaProvider({apiBase: siteApiBase, stratzEndpoint: siteApiBase + '/stratz/matches',
  metadataUrl: './wardlog/metadata.json', snapshotUrl: './wardlog/match-7944311818.json?v=10'});
const getMatch = (id) => {
  if (!matches.has(id)) {
    const result = id === DEMO ? demoMatch().catch(() => provider.getMatch(id)) : provider.getMatch(id);
    matches.set(id, result.then((match) => match.mapImage?.endsWith('/detailed_733.webp')
      ? {...match, mapImage: './wardlog/map-733.webp'} : match).catch((error) => { matches.delete(id); throw error; }));
  }
  return matches.get(id);
};
const getDraftStats = createDraftStats({fetchImpl: fetchData, apiBase: siteApiBase, sampleUrl: siteApiBase + '/draft-sample',
  snapshotUrl: './wardlog/draft-opendota-snapshot.json', getMatch});

function siteData(path) {
  if (!assets.has(path)) assets.set(path, fetch(path).then((response) => {
    if (!response.ok) throw new Error('Данные временно недоступны.');
    return response.json();
  }).catch((error) => { assets.delete(path); throw error; }));
  return assets.get(path);
}

const demoMatch = async () => illustratedMatch(await siteData('./wardlog/match-7944311818.json?v=10'),
  await siteData('./wardlog/stratz-7944311818.json').catch(() => null));
const metaOptions = ({hero, metaRank, metaMinimum, metaQuery, metaSort, metaAscending} = {}) => ({
  metadata: provider.getMetadata(), snapshot: siteData('./wardlog/meta-opendota-allpick.json')
    .catch(() => siteData('./wardlog/draft-opendota-snapshot.json')), heroUrl,
  initialHero: hero, initialRank: metaRank, initialMinimum: metaMinimum, initialQuery: metaQuery, initialSort: metaSort, initialAscending: metaAscending,
});
const buildsOptions = (full = false) => ({getMatch, demoMatch: demoMatch(), parseMatchId, matchHref: matchUrl, full});

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
const signed = (value) => (value > 0 ? '+' : '') + formatNumber.format(value);
const durationText = (value) => Number.isFinite(value) ? `${value < 0 ? '−' : ''}${Math.floor(Math.abs(value) / 60)}:${String(Math.abs(value) % 60).padStart(2, '0')}` : '—';
const dateText = (value) => {
  const date = new Date(`${value}T12:00:00`);
  return Number.isFinite(+date) ? formatDate.format(date) : '—';
};
const picture = (row) => localHeroSlugs[row.hero] ? `./img/${localHeroSlugs[row.hero]}.png` : localArt(row.heroImage);
const heroImage = (row, kind) => {
  const url = picture(row);
  return url ? `<img class="${kind}-portrait" src="${esc(url)}" alt="" ${kind === 'row' ? 'loading="lazy"' : ''}>`
    : `<span class="${kind}-portrait" aria-hidden="true"></span>`;
};

function currentRoute() {
  const query = new URLSearchParams(location.search);
  const id = parseMatchId(query.get('match'));
  const int = (key) => /^-?\d{1,5}$/.test(query.get(key) ?? '') ? +query.get(key) : undefined;
  const page = query.get('view');
  return {id, page: id ? 'match' : Object.hasOwn(pageNames, page) ? page : 'home',
    accountId: parseAccountId(query.get('account')), itemId: query.get('item'), entry: query.get('entry'),
    second: int('t'), hero: int('hero'), tab: query.get('tab') || undefined,
    metaRank: int('rank'), metaMinimum: int('min'), metaQuery: query.get('q'), metaSort: query.get('sort'), metaAscending: query.get('dir') === 'asc'};
}

function matchUrl(id, {second, hero, tab} = {}) {
  const url = new URL('./', location.href);
  url.searchParams.set('match', id);
  if (Number.isInteger(second)) url.searchParams.set('t', second);
  if (Number.isInteger(hero)) url.searchParams.set('hero', hero);
  if (tab) url.searchParams.set('tab', tab);
  return url;
}

function heroUrl(id, {rank, minimum, query: name, sort, ascending} = {}) {
  const query = new URLSearchParams({view: 'heroes'});
  if (Number.isSafeInteger(Number(id)) && Number(id) > 0) query.set('hero', String(id));
  if (rank) query.set('rank', rank);
  if (minimum > 1) query.set('min', minimum);
  if (name) query.set('q', name);
  if (sort && sort !== 'pickRate') query.set('sort', sort);
  if (ascending) query.set('dir', 'asc');
  return `?${query}`;
}

function playerUrl(id) {
  return '?' + new URLSearchParams({view: 'players', account: id});
}

function openCurrentRoute(options) {
  const route = currentRoute();
  const title = route.id ? `Матч #${route.id}` : pageNames[route.page] ?? 'Главная';
  transitionToRoute(title, () => renderRoute(route), options);
}

function navigate(href) {
  const target = new URL(href, location.href);
  if (target.href !== location.href) {
    history.pushState(null, '', target);
    openCurrentRoute({focus: true});
    autoSync();
  }
  window.scrollTo(0, 0);
}

function matchEntry(row) {
  const date = Number.isFinite(row.startedAt) ? dateKey(new Date(row.startedAt * 1000)) : '';
  return {externalId: String(row.id), date, hero: row.heroName, heroId: row.heroId, heroImage: row.heroImage,
    role: row.role, slot: row.slot, duration: row.duration, startTime: row.startedAt, lobby: row.lobby, gameMode: row.mode,
    patch: row.patch, rank: row.rank, result: row.win == null ? '' : row.win ? 'Победа' : 'Поражение', kda: [row.kills, row.deaths, row.assists]};
}

function loadedEntries() {
  const byId = new Map();
  const manual = [];
  for (const row of state.recentPublic ?? []) {
    byId.set(String(row.id), matchEntry(row));
  }
  for (const entry of state.games) {
    if (entry.externalId) {
      const id = String(entry.externalId);
      const previous = byId.get(id);
      byId.set(id, {...previous, ...entry, externalId: id, role: (entry.role && entry.role !== 'Не указана') ? entry.role : previous?.role});
    } else {
      manual.push(entry);
    }
  }
  return [...byId.values(), ...manual].sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.startTime || 0) - (a.startTime || 0));
}

function entryUrl(entry) {
  return entry.externalId ? matchUrl(entry.externalId, {hero: entry.slot}).href
    :  `?view=record&entry=${encodeURIComponent(entry.id)}`;
}

function kdaText(row) {
  return (row.kda ?? [null, null, null]).map((value) => Number.isFinite(value) ? value : '—').join(' / ');
}

function mmrChange(row) {
  return `<span class="mmr-change ${row.delta > 0 ? 'bright' : row.delta < 0 ? 'negative' : 'wl-muted'}"${row.delta == null ? ' title="MMR не подтверждён"' : ''}>${Number.isFinite(row.delta) ? signed(row.delta) : '—'}</span>`;
}

function routeButton(entry, label, css = 'table-open') {
  return `<a class="${css}" href="${esc(entryUrl(entry))}" ${entry.externalId ? 'data-route' : ''}>${label}</a>`;
}

function outcomeText(row) {
  return `<span class="match-outcome ${row.result === 'Победа' ? 'bright' : row.result === 'Поражение' ? 'negative' : 'wl-muted'}">${esc(row.result || '—')}</span>`;
}

function modeText(row) {
  if (row.lobby === 7 || row.externalId && row.lobby == null && row.id?.startsWith('db-')) return 'Рейтинг';
  if (row.lobby != null) return 'Обычный';
  return '—';
}

function matchesPanel(entries) {
  const dateCutoff = filters.period ? dateKey(new Date(Date.now() - Number(filters.period) * 86400000)) : '';
  const selected = (a, b) => a === b ? 'selected' : '';
  const filtered = entries.filter((entry) => (!dateCutoff || entry.date >= dateCutoff)
    && (!filters.mode || modeText(entry) === filters.mode) && (!filters.outcome || entry.result === filters.outcome)).slice(0, 20);
  const pending = !entries.length && (syncing || !state.dotabuff?.account && !sampleEntries);
  const demo = `<a class="demo-link" data-route href="${matchUrl(DEMO)}">Открыть пример с реальными данными</a>`;
  const empty = !entries.length ? `<strong>История матчей пока пуста</strong><p>Подключи профиль Dota 2 или запиши матч вручную.</p>${demo}`
    : '<strong>Нет матчей по этим фильтрам</strong><p>Измени период, режим или результат.</p>';
  return `<section class="wl-panel table-panel"><div class="section-heading"><h2>Последние матчи <span>${filtered.length} / 20</span></h2><div class="table-filters">
    <select aria-label="Период" data-filter="period"><option value="">Всё время</option><option value="7" ${selected(filters.period, '7')}>7 дней</option><option value="30" ${selected(filters.period, '30')}>30 дней</option></select>
    <select aria-label="Режим" data-filter="mode"><option value="">Все режимы</option><option ${selected(filters.mode, 'Рейтинг')}>Рейтинг</option><option ${selected(filters.mode, 'Обычный')}>Обычный</option></select>
    <select aria-label="Результат" data-filter="outcome"><option value="">Все результаты</option><option ${selected(filters.outcome, 'Победа')}>Победа</option><option ${selected(filters.outcome, 'Поражение')}>Поражение</option></select></div></div>
    <div class="table-scroll"><table class="matches-table"><thead><tr><th>Герой</th><th>Поз.</th><th>Режим</th><th>Итог</th><th>Время</th><th>K / D / A</th><th title="Подтверждённое изменение">MMR</th><th>Дата</th><th aria-label="Действие"></th></tr></thead><tbody>${filtered.map((row) => `
    <tr data-click="${esc(entryUrl(row))}"><td><div class="hero-cell">${heroImage(row, 'row')}${esc(row.hero)}</div></td><td class="wl-muted">${row.role && row.role !== 'Не указана' ? esc(row.role) : '—'}</td><td class="wl-muted">${esc(modeText(row))}</td><td>${outcomeText(row)}</td>
    <td><span class="duration">${durationText(row.duration)}</span></td><td><span class="kda">${kdaText(row)}</span></td><td>${mmrChange(row)}</td><td class="wl-muted">${esc(dateText(row.date))}</td><td>${routeButton(row, 'Открыть')}</td></tr>`).join('')}</tbody></table></div>
    ${pending ? `<div class="loading-shell" aria-label="Загрузка матчей">${'<div class="loading-bar"></div>'.repeat(5)}</div>` : filtered.length ? '' : `<div class="empty-state">${empty}</div>`}</section>`;
}

function notesPanel({limit = 5, heading = true} = {}) {
  const notes = (state.replayNotes ?? []).slice(-limit).reverse();
  if (!notes.length) return '';
  return `<section class="wl-panel table-panel saved-notes">${heading ? '<div class="section-heading"><h2>Заметки к разбору</h2><a class="table-open" data-route href="?view=workspace&tab=notes">Все заметки</a></div>' : ''}<div>${notes.map((note) => `<a class="saved-note" data-route href="${matchUrl(note.matchId, {second: note.time, hero: note.playerSlot})}"><span class="duration">${durationText(note.time)}</span><span>${esc(note.text)}</span><span class="small wl-muted">${note.queued ? 'В задачах' : 'Заметка'}</span></a>`).join('')}</div></section>`;
}

function profileActions(account) {
  return `<div class="heading-actions">
    ${account ? `<button class="app-button" data-sync ${syncing ? 'disabled' : ''}>${syncing ? 'Обновляю…' : 'Обновить матчи'}</button>` : ''}
    <button type="button" class="app-button wl-home-toolbar__profile" data-profile>${account ? 'Настроить профиль' : 'Подключить профиль'}</button><a class="app-button" href="journal.html?new=1">Записать матч</a></div>`;
}

function loadSample() {
  return siteData('./wardlog/example-results.json').then((rows) => { sampleEntries = rows.map(matchEntry); return sampleEntries; });
}

function currentCoachContext(account = state.dotabuff?.account, entries = loadedEntries()) {
  const entry = selectLatestCoachEntry(entries, account);
  return {account, entry, signature: JSON.stringify([account, entry?.externalId, entry?.slot, entry?.hero])};
}

function mountPersonalCoach(host, {initiallyOpen, context = currentCoachContext()} = {}) {
  return mountLastGameCoach(host, {
    entry: context.entry, accountId: context.account, getMatch, matchUrl, demoId: DEMO, initiallyOpen,
    onQueueNote: (note) => recordReplayNote(note, true),
  });
}

function renderCoachPage(context = currentCoachContext()) {
  cleanView?.();
  coachSignature = context.signature;
  view.innerHTML = '<div class="wl-catalog-shell"><header class="page-heading"><h1>Советчик после матча</h1></header>'
    + '<div id="coach-page"></div><p class="sync-status wl-muted small" id="coach-sync-status" role="status"></p></div>';
  cleanView = mountPersonalCoach(view.querySelector('#coach-page'), {initiallyOpen: true, context});
  view.querySelector('#coach-sync-status').textContent = syncStatus;
}

function renderHome() {
  cleanView?.();
  const account = state.dotabuff?.account;
  const point = checkpointFromLink(location.hash);
  let progress = confirmedProgress(state);
  const hasNewerRating = point && (state.ratingCheckpoints || []).some(row => row.at >= point.at);
  let claim = point && !hasNewerRating ? point : null;
  function applyCheckpoint() {
    const latest = currentJournal();
    globalThis.WardlogRating.confirm(latest, point.value, point.date, point.at);
    if (point.goal) latest.goalDate ||= point.goal;
    saveJournal(latest);
    state = latest;
  }
  if (claim && progress.currentMmr == null && !state.games.length && !account) {
    applyCheckpoint();
    progress = confirmedProgress(state);
    claim = null;
  }
  const entries = loadedEntries();
  const usingSample = !entries.length && !account;
  const shown = usingSample ? sampleEntries ?? [] : entries;
  const feedLabel = usingSample ? 'Открытая выборка · Seleri · март 2026' : 'История игрока';
  const trendOptions = {entryUrl, picture, sample: usingSample, pending: syncing || usingSample && !sampleEntries};
  view.innerHTML = `<div class="player-console"><header class="console-title"><div><div class="over-label">Wardlog / Позиция 5</div>
    <h1>Путь к Легенде</h1><p>${account ? esc(accountInfo?.name ?? `Игрок ${account}`) : progress.currentMmr == null && !entries.length ? 'Гостевой обзор' : 'Личный журнал'} · Dota 2</p></div>${profileActions(account)}</header>
    ${syncStatus ? `<p class="sync-status" role="status">${esc(syncStatus)}</p>` : ''}
    <div class="console-lead">${ratingPanel({journal: state, progress, apiRank: accountInfo?.rank, claim})}
    <div class="console-latest">${renderHomeLatest(entries[0], {demoId: DEMO, matchUrl})}</div>
    <aside class="console-tools"><form id="console-match-search" class="wl-panel"><label for="direct-match">Открыть матч</label><div><input id="direct-match" name="query" type="search" required maxlength="250" placeholder="ID или ссылка на матч" autocomplete="off"><button type="submit" class="button-accent">Открыть</button></div><small>Dotabuff · OpenDota · STRATZ</small><p class="form-error" id="direct-error" role="alert" hidden></p></form>
    <nav class="console-shortcuts wl-panel" aria-label="Тренировка"><a data-route href="?view=draft&tab=lane"><b>Кого взять?</b><span>Драфт под твою линию</span></a><a href="journal.html#prepare"><b>План на матч</b><span>Герой, задачи и фокус</span></a><a href="journal.html#week"><b>Практика недели</b><span>Разборы и навыки</span></a></nav></aside></div>
    ${poolPanel(heroUrl)}
    <div class="console-feed"><header class="console-feed-head"><span class="over-label">${feedLabel}</span><a data-route class="table-open" href="?view=matches">История игр ↗</a></header><div id="match-list">${matchesPanel(shown)}</div></div>
    <div class="console-insights"><div class="wl-home__trend">${renderTrends(shown, trendOptions)}</div><div class="wl-home__hero">${renderHeroFocus(shown, {picture, heroUrl, sample: usingSample})}</div></div>${notesPanel()}</div>`;
  const stage = view.querySelector('.player-console');
  stage.querySelector('#console-match-search').addEventListener('submit', event => {
    event.preventDefault();
    const id = parseMatchId(event.currentTarget.elements.query.value);
    const error = stage.querySelector('#direct-error');
    if (!id) { error.hidden = false; error.textContent = 'Введи числовой ID матча или ссылку на его страницу.'; return; }
    navigate(matchUrl(id));
  });
  stage.querySelector('[data-claim-rating]')?.addEventListener('click', () => {
    applyCheckpoint();
    history.replaceState(null, '', location.pathname + location.search);
    renderHome();
  });
  hydrateHomeLatest(stage, {entry: entries[0], getMatch, matchUrl, demoId: DEMO, accountId: account});
  let removeCharts = mountDashboardCharts(stage);
  if (usingSample && !sampleEntries) loadSample().catch(() => []).then(sample => {
    if (!stage.isConnected) return;
    removeCharts();
    stage.querySelector('#match-list').innerHTML = matchesPanel(sample);
    stage.querySelector('.wl-home__trend').innerHTML = renderTrends(sample, {...trendOptions, pending: false});
    stage.querySelector('.wl-home__hero').innerHTML = renderHeroFocus(sample, {picture, heroUrl, sample: true});
    removeCharts = mountDashboardCharts(stage);
  });
  cleanView = () => removeCharts();
}

function renderMatches() {
  const account = state.dotabuff?.account;
  const entries = loadedEntries();
  const usingSample = !entries.length && !account;
  const shown = usingSample ? sampleEntries ?? [] : entries;
  view.innerHTML = `<div class="wl-catalog-shell"><div class="page-heading"><div><div class="eyebrow">История игр</div><h1>Матчи</h1>
    ${usingSample ? '<p>Пример · 20 публичных матчей Seleri за март 2026 г.</p>' : ''}</div>${profileActions(account)}</div>
    ${syncStatus ? `<p class="sync-status wl-muted small" role="status">${esc(syncStatus)}</p>` : ''}<div id="match-list">${matchesPanel(shown)}</div>
    <div id="match-form-insights">${renderPlayerInsights(shown)}</div></div>`;
  if (usingSample && !sampleEntries) {
    const mount = view.querySelector('#match-list');
    loadSample().then((sample) => {
      if (!mount.isConnected) return;
      mount.innerHTML = matchesPanel(sample);
      view.querySelector('#match-form-insights').innerHTML = renderPlayerInsights(sample);
    }).catch(() => {});
  }
}

function renderRecord(route, supplied) {
  const row = supplied ?? state.games.find(game => String(game.id) === route.entry);
  if (!row) {
    view.innerHTML = '<section class="wl-panel empty-state"><h1>Запись не найдена в этом журнале</h1><a data-route class="app-button" href="?view=matches">История матчей</a></section>';
    return;
  }
  const id = row.externalId;
  const notes = [['Ключевые ошибки',row.errors],['Удачные решения',row.good],['Предметы',row.items],['Заметки',row.notes]];
  view.innerHTML = `<div class="wl-catalog-shell"><header class="page-heading"><div><span class="eyebrow">Журнал / ${esc(dateText(row.date))}</span><h1>${esc(row.hero || 'Матч')}${id ? ' · #'+esc(id) : ''}</h1></div>
    ${row.id ? `<a class="app-button" href="journal.html?edit=${encodeURIComponent(row.id)}#matches">Редактировать запись</a>` : ''}</header><section class="wl-panel record-summary">
    ${heroImage(row,'row')} ${outcomeText(row)} · Позиция ${esc(row.role ?? '—')} · ${esc(kdaText(row))} K/D/A · ${mmrChange(row)} MMR
    <p>Подробный разбор пока недоступен</p>${id ? `<button class="app-button" data-retry>Повторить загрузку</button>` : 'Для публичной ссылки нужен ID матча.'}
    </section>${notes.filter(([,v])=>v).map(([k,v])=>`<section class="wl-panel record-summary"><h2>${k}</h2><p>${esc(v)}</p></section>`).join('')}</div>`;
}

function renderCatalog(route) {
  const heading = route.page === 'builds' ? '<div class="page-heading"><div><h1>Сборки</h1></div><a class="app-button" data-route href="?view=items">Каталог предметов</a></div>' : '';
  view.innerHTML = `<div class="wl-catalog-shell">${heading}<div id="catalog-mount"></div></div>`;
  const mount = view.querySelector('#catalog-mount');
  if (route.page === 'heroes') cleanView = renderHeroesMeta(mount, metaOptions(route));
  else cleanView = renderHomeBuilds(mount, buildsOptions(true)).destroy;
}

function renderWorkspacePage(route) {
  let cleanupPanel;
  const workspace = renderWorkspace(view, {
    tab: route.tab, journal: state, savedCount: readSavedMatches().length, autoSyncOn: isProfileAutoSyncEnabled(),
    onAutoSyncChange: setProfileAutoSyncEnabled,
    onSaveLink(value) {
      const id = parseMatchId(value);
      if (!id) throw new Error('Введи ID матча или ссылку Dotabuff, OpenDota или STRATZ.');
      if (isMatchSaved(id)) return false;
      const saved = toggleSavedMatch({id});
      if (!saved) throw new Error('Не удалось добавить матч. Проверь доступ к хранилищу браузера.');
      mountSaved();
      return true;
    },
  });
  const updateCounts = () => {
    state = currentJournal();
    workspace.setJournalCounts(state);
    workspace.setSavedCount(readSavedMatches().length);
  };
  function mountSaved() {
    cleanupPanel?.();
    workspace.setSavedCount(readSavedMatches().length);
    cleanupPanel = renderSavedMatches(workspace.mount, {matchUrl, onChange: (items) => workspace.setSavedCount(items.length)});
  }
  if (route.tab === 'saved') mountSaved();
  else if (route.tab === 'backup') cleanupPanel = renderJournalBackup(workspace.mount, {currentJournal, saveJournal, onChange: updateCounts});
  else if (route.tab === 'notes') workspace.mount.innerHTML = `${notesPanel({limit: Infinity, heading: false}) || '<section class="wl-panel empty-state"><strong>Заметок пока нет</strong><p>Запиши вывод во время разбора матча, чтобы вернуться к нему здесь.</p></section>'}<a class="app-button wl-workspace__note-action" href="journal.html#prepare">Задачи на игру</a>`;
  else if (route.tab !== 'sources') cleanupPanel = renderJournalRecords(workspace.mount, {entries: state.games, entryUrl});
  cleanView = () => { cleanupPanel?.(); workspace.destroy(); };
}

function refreshProfileViews() {
  const {page} = currentRoute();
  if (page === 'home') renderHome();
  if (page === 'matches') renderMatches();
  if (page === 'coach') {
    const context = currentCoachContext();
    if (!syncing && context.signature !== coachSignature) renderCoachPage(context);
    const status = view.querySelector('#coach-sync-status');
    if (status) status.textContent = syncStatus;
  }
}

function loading(title) {
  return `<div class="page-heading"><div><h1>${title}</h1></div></div><div class="loading-grid" aria-busy="true" aria-label="Загрузка"><div class="wl-panel loading-block"><div class="loading-bar"></div><div class="loading-bar"></div></div>
    <div class="wl-panel loading-block">${'<div class="loading-bar"></div>'.repeat(5)}</div></div>`;
}

function showMatch(route, generation) {
  view.innerHTML = loading(`Матч #${route.id}`);
  let resolved = false;
  const showSummary = entries => {
    if (active !== generation || resolved) return;
    const known = entries.find(entry => String(entry.externalId) === route.id);
    if (known) renderRecord(route, known);
  };
  showSummary(loadedEntries());
  if (sampleEntries) showSummary(sampleEntries);
  else loadSample().then(showSummary).catch(() => {});
  getMatch(route.id).then((match) => {
    resolved = true;
    if (active !== generation) return;
    const own = state.dotabuff?.account ? match.players.find((entry) => String(entry.accountId) === String(state.dotabuff.account)) : null;
    const saved = state.games.find((entry) => String(entry.externalId) === route.id);
    cleanView = renderMatchView(view, {
      match, second: route.second, hero: route.hero, tab: route.tab, playerSlot: own?.slot ?? saved?.slot,
      shareUrl: (options) => {
        const local = matchUrl(route.id, options);
        return location.hostname === 'kiruru-legend-climb.playfuldumpling4.chatgpt.site'
          ? new URL('./' + local.search, 'https://shtekerzzz.github.io/lanemeter-site/').href : local.href;
      },
      onRouteChange: (options) => history.replaceState(null, '', matchUrl(route.id, options)),
      onCreateNote: (note) => recordReplayNote(note), onQueueNote: (note) => recordReplayNote(note, true),
      isMatchSaved, onToggleSaved: toggleSavedMatch,
    });
  }).catch((error) => {
    if (active !== generation) return;
    const known = loadedEntries().concat(sampleEntries || []).find(entry => String(entry.externalId) === route.id);
    if (known) { renderRecord(route, known); return; }
    view.innerHTML = `<div class="page-heading"><h1>Матч #${route.id}</h1></div><section class="wl-panel empty-state"><strong>Матч пока не загрузился</strong><p>${esc(error?.message ?? 'Поставщик данных недоступен.')}</p><button type="button" class="app-button" data-retry>Повторить</button> <a class="demo-link" data-route href="${matchUrl(DEMO)}">Матч TI 2024</a></section>`;
  });
}

function showInsights(route, generation) {
  const title = route.page === 'draft' ? 'Тренажёр драфта' : 'Прогресс';
  view.innerHTML = `<div class="subpage"><div class="page-heading"><div><div class="eyebrow">${route.page === 'draft' ? 'Рейтинговый драфт' : 'Сравнение матчей'}</div><h1>${title}</h1></div></div><div id="insights-mount" aria-busy="true"><div class="wl-panel loading-shell"><div class="loading-bar"></div></div></div></div>`;
  provider.getMetadata().then((metadata) => {
    if (active !== generation) return;
    const options = {matches: loadedEntries(), heroes: metadata.heroes, patches: metadata.patches, accountId: state.dotabuff?.account};
    const mount = document.querySelector('#insights-mount');
    mount.removeAttribute('aria-busy');
    if (route.page === 'draft') view.querySelector('.page-heading')?.remove();
    cleanView = route.page === 'draft' ? renderDraft(mount, {...options, getDraftStats, lane: route.tab === 'lane'}) : renderProgress(mount, {
      ...options, progress: confirmedProgress(state), getMatch,
      openMatch: (id) => {
        const actual = parseMatchId(id);
        if (actual) navigate(matchUrl(actual));
      },
      saveGoal: (value) => {
        const date = typeof value === 'string' ? value : value?.goalDate;
        if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
          const latest = currentJournal();
          latest.goalDate = date;
          saveJournal(latest);
          state = latest;
        }
      },
    });
  }).catch((error) => {
    if (active !== generation) return;
    const mount = document.querySelector('#insights-mount');
    mount.removeAttribute('aria-busy');
    mount.textContent = error?.message ?? 'Данные недоступны.';
  });
}

function renderRoute(route = currentRoute()) {
  state = currentJournal();
  const generation = ++active;
  if (typeof cleanView === 'function') cleanView();
  cleanView = undefined;
  view.classList.toggle('is-home', route.page === 'home');
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === route.page || route.page === 'match' && link.dataset.nav === 'matches' || route.page === 'items' && link.dataset.nav === 'builds') link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = route.id ? `Матч #${route.id} — Wardlog` : pageNames[route.page] ? `${pageNames[route.page]} — Wardlog` : 'Wardlog — Путь к Легенде';
  if (route.page === 'match') showMatch(route, generation);
  else if (route.page === 'home') renderHome();
  else if (route.page === 'matches') renderMatches();
  else if (route.page === 'record') renderRecord(route);
  else if (route.page === 'coach') renderCoachPage();
  else if (route.page === 'heroes' || route.page === 'builds') renderCatalog(route);
  else if (route.page === 'items') cleanView = mountItemCatalog(view, {metadata: provider.getMetadata, id: route.itemId});
  else if (route.page === 'players') cleanView = mountPlayerDashboard(view, {
    accountId: route.accountId, connectedAccount: state.dotabuff?.account, provider, navigate, getMatch, matchUrl, heroUrl,
    confirmedProgress: route.accountId === String(state.dotabuff?.account) ? confirmedProgress(state) : null,
  });
  else if (route.page === 'workspace') renderWorkspacePage(route);
  else showInsights(route, generation);
}

async function syncProfile() {
  const account = String(state.dotabuff?.account ?? '');
  if (!account || syncing) return;
  const generation = ++syncGeneration;
  const checked = state.dotabuff?.checked;
  syncing = true;
  syncAttempt = Date.now();
  syncStatus = 'Загружаю историю открытых матчей…';
  refreshProfileViews();
  const [recent, ranked, player] = await Promise.allSettled([
    provider.getRecentMatches(account),
    Promise.all([provider.getMetadata(), fetchRankedHistory(account, checked, async (path) => {
      const response = await fetchData(siteApiBase + path);
      if (!response.ok) throw new Error(response.status === 429 ? 'Лимит запросов OpenDota.' : 'OpenDota временно недоступен.');
      return response.json();
    })]).then(([metadata, rows]) => rows.map((raw) => normalizeRecentMatch(raw, metadata))),
    provider.getPlayer(account),
  ]);
  if (generation !== syncGeneration) return;
  syncing = false;
  const latest = currentJournal();
  if (String(latest.dotabuff?.account ?? '') !== account) return;
  if (player.status === 'fulfilled') accountInfo = player.value;
  if (recent.status === 'fulfilled') latest.recentPublic = recent.value;
  const rows = ranked.status === 'fulfilled' ? ranked.value : recent.status === 'fulfilled' ? recent.value : [];
  let added = 0;
  if (ranked.status === 'fulfilled' || recent.status === 'fulfilled') {
    added = mergeRecentMatches(latest, account, [...(recent.status === 'fulfilled' ? recent.value : []), ...rows]);
    if (ranked.status === 'rejected') latest.dotabuff.checked = checked;
    saveJournal(latest);
  }
  state = latest;
  syncStatus = ranked.status === 'rejected' && recent.status === 'rejected' ? 'Источник матчей временно недоступен. Повтори обновление позже.'
    : added ? `Новых рейтинговых матчей · ${added}` : rows.length || latest.recentPublic?.length ? 'История обновлена' : 'Открытых матчей не найдено. Проверь Friend ID и настройки истории Dota 2.';
  refreshProfileViews();
}

function autoSync() {
  if (isProfileAutoSyncEnabled() && ['home', 'matches', 'coach'].includes(currentRoute().page) && !document.hidden && state.dotabuff?.account && Date.now() - Math.max(state.dotabuff.checked || 0, syncAttempt) >= 300000) syncProfile();
}

function openProfile() {
  profileError.hidden = true;
  connectInput.value = state.dotabuff?.account ?? '';
  profile.querySelector('[data-disconnect]').hidden = !state.dotabuff?.account;
  profile.showModal();
  connectInput.focus();
}

profileForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const account = parseAccountId(connectInput.value);
  if (!account) { profileError.textContent = 'Вставь ссылку на профиль или числовой Friend ID.'; profileError.hidden = false; return; }
  if (String(state.dotabuff?.account) !== account) {
    accountInfo = null;
    ++syncGeneration;
    syncing = false;
  }
  state = connectJournal(account);
  profile.close();
  syncProfile();
});
profile.querySelector('[data-close]').addEventListener('click', () => profile.close());
profile.querySelector('[data-disconnect]').addEventListener('click', () => {
  const latest = currentJournal();
  delete latest.dotabuff;
  delete latest.recentPublic;
  saveJournal(latest);
  ++syncGeneration;
  syncing = false;
  syncStatus = '';
  state = latest;
  accountInfo = null;
  profile.close();
  refreshProfileViews();
});
mountPalette({
  dialog: document.querySelector('#wl-search-dialog'), trigger: document.querySelector('#wardlog-search'),
  metadata: provider.getMetadata, navigate, playerUrl, heroUrl, matchUrl,
  canOpen: () => !profile.open,
  pages: [
    {title: 'Мета героев', kind: 'Раздел', href: '?view=heroes'},
    {title: 'Игроки', kind: 'Раздел', href: '?view=players'},
    {title: 'Тренажёр драфта', kind: 'Раздел', href: '?view=draft'},
    {title: 'Советчик после матча', kind: 'Раздел', href: '?view=coach'},
    {title: 'Каталог предметов', kind: 'Раздел', href: '?view=items'},
    {title: 'Финал TI 2024', kind: 'Матч', href: matchUrl(DEMO)},
  ],
});
document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const edge = event.target.closest('a[data-route], .topnav a:not([data-nav="legacy"]), .topbar .brand');
  if (edge) { event.preventDefault(); navigate(edge.href); return; }
  if (event.target.closest('a, input, select, textarea')) return;
  if (event.target.closest('[data-profile]')) openProfile();
  else if (event.target.closest('[data-sync]')) syncProfile();
  else if (event.target.closest('[data-retry]')) renderRoute();
  else if (!event.target.closest('button')) {
    const row = event.target.closest('[data-click]');
    if (row) row.querySelector('a')?.click();
  }
});
view.addEventListener('change', (event) => {
  if (Object.hasOwn(filters, event.target.dataset.filter)) {
    filters[event.target.dataset.filter] = event.target.value;
    const mount = view.querySelector('#match-list');
    const entries = loadedEntries();
    if (mount) mount.innerHTML = matchesPanel(!entries.length && !state.dotabuff?.account ? sampleEntries ?? [] : entries);
    view.querySelector(`[data-filter="${event.target.dataset.filter}"]`)?.focus();
  }
});
window.addEventListener('popstate', () => { openCurrentRoute(); autoSync(); });
window.addEventListener('hashchange', () => { if (currentRoute().page === 'home' && checkpointFromLink(location.hash)) renderRoute(); });
window.addEventListener('storage', (event) => {
  if (event.key !== JOURNAL_KEY) return;
  const latest = currentJournal();
  if (latest.dotabuff?.account !== state.dotabuff?.account) { accountInfo = null; ++syncGeneration; syncing = false; syncStatus = ''; }
  state = latest;
  refreshProfileViews();
});
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  state = currentJournal();
  renderRoute();
  autoSync();
});
document.addEventListener('visibilitychange', autoSync);
setInterval(autoSync, 30000);
openCurrentRoute();
autoSync();
