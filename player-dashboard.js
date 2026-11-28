import {normalizeRecentMatch, parseAccountId} from './data-provider.js?v=10';

const EXAMPLE = '77490514';
const EXAMPLE_NAME = 'Boxi';
let exampleSnapshot;
const BOOKMARK_KEY = 'wardlog-saved-players-v1';
const PAGE_SIZE = 12;
const DAY = 86_400_000;
const digits = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 0});
const decimal = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 2});
const percent = new Intl.NumberFormat('ru-RU', {style: 'percent', maximumFractionDigits: 1});
const date = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short', year: 'numeric'});
const shortDate = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short'});
const matchDate = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
const rankNames = ['Рекрут', 'Страж', 'Рыцарь', 'Герой', 'Легенда', 'Властелин', 'Божество', 'Титан'];
const dayLabels = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));
const present = Number.isFinite;
const fmt = (value) => present(value) ? digits.format(value) : '—';
const fmtRate = (value) => present(value) ? percent.format(value) : '—';
const list = (value) => Array.isArray(value) ? value : [];
const fromUnix = (seconds) => new Date(seconds * 1000);
const dayKey = (value) => [value.getFullYear(), value.getMonth() + 1, value.getDate()].join('-');
const timeLabel = (seconds) => present(seconds) && seconds >= 0
  ? Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0') : '—';
const tone = (ratio) => ratio != null && ratio >= .55 ? 'win' : ratio != null && ratio < .45 ? 'loss' : '';
const profileUrl = (id) => '?view=players&account=' + encodeURIComponent(id);

function safeImage(input) {
  try {
    const url = new URL(input);
    return url.protocol === 'https:' && !url.username && !url.password
      && /(?:^|\.)(steamstatic\.com|steamcontent\.com)$/.test(url.hostname) ? url.href : '';
  } catch {
    return '';
  }
}

function picture(image, className, fallback = '', priority = false) {
  const url = safeImage(image);
  return url ? '<img class="' + className + '" src="' + esc(url) + '" alt="" ' + (priority ? '' : 'loading="lazy" ') + 'decoding="async">'
    : '<span class="' + className + '" aria-hidden="true">' + esc(fallback) + '</span>';
}

function readBookmarks() {
  try {
    return list(JSON.parse(localStorage.getItem(BOOKMARK_KEY) || '[]')).flatMap((entry) => {
      const id = parseAccountId(entry?.id);
      return id ? [{id, name: String(entry.name ?? '').slice(0, 80)}] : [];
    }).slice(0, 40);
  } catch {
    return [];
  }
}

function recordBookmark(id, name) {
  const saved = readBookmarks();
  const exists = saved.some((entry) => entry.id === id);
  const next = exists ? saved.filter((entry) => entry.id !== id) : [{id, name: String(name ?? '').slice(0, 80)}, ...saved].slice(0, 40);
  localStorage.setItem(BOOKMARK_KEY, JSON.stringify(next));
  return !exists;
}

function rankOf(value) {
  if (value === 80) return {group: 8, tier: 36, label: rankNames[7]};
  const group = Math.floor(value / 10);
  const stars = value % 10;
  if (!Number.isInteger(value) || group < 1 || group > 7 || stars < 1 || stars > 5) return null;
  return {group, tier: (group - 1) * 5 + stars, label: rankNames[group - 1] + ' ' + ['I', 'II', 'III', 'IV', 'V'][stars - 1]};
}

function winLoss(rows) {
  const wins = rows.filter(({win}) => win === true).length;
  const losses = rows.filter(({win}) => win === false).length;
  return {wins, losses, count: wins + losses, rate: wins + losses ? wins / (wins + losses) : null};
}

const winLossText = ({wins, losses, count}) => count ? fmt(wins) + ' п. / ' + fmt(losses) + ' пор.' : 'Нет результатов';

function fieldAverage(rows, field) {
  const covered = rows.filter((row) => present(row[field]));
  return {count: covered.length, value: covered.length ? covered.reduce((sum, row) => sum + row[field], 0) / covered.length : null};
}

export function summarizePublicPlayer(rows) {
  const kdaRows = rows.filter(({kills, deaths, assists}) => [kills, deaths, assists].every(present));
  const total = kdaRows.reduce((sum, row) => ({kills: sum.kills + row.kills, deaths: sum.deaths + row.deaths,
    assists: sum.assists + row.assists}), {kills: 0, deaths: 0, assists: 0});
  const byHero = new Map();
  for (const row of rows) {
    if (!row.heroId) continue;
    const group = byHero.get(row.heroId) ?? [];
    group.push(row);
    byHero.set(row.heroId, group);
  }
  return {
    ...winLoss(rows), kda: {
      count: kdaRows.length, value: kdaRows.length ? (total.kills + total.assists) / Math.max(1, total.deaths) : null,
      average: ['kills', 'deaths', 'assists'].map((key) => kdaRows.length ? (total[key] / kdaRows.length).toFixed(1).replace('.', ',') : '—').join(' / '),
    },
    metrics: Object.fromEntries(['gpm', 'xpm', 'heroDamage', 'towerDamage', 'killParticipation', 'observerWards', 'lastHits']
      .map((key) => [key, fieldAverage(rows, key)])),
    heroes: [...byHero.values()].map((group) => ({id: group[0].heroId, name: group[0].heroName, image: group[0].heroImage,
      total: group.length, ...winLoss(group)})).sort((a, b) => b.total - a.total || b.wins - a.wins || a.name.localeCompare(b.name)),
  };
}

export function buildPlayerActivity(rows, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const first = new Date(today);
  first.setDate(today.getDate() - (today.getDay() + 6) % 7 - 84);
  const counts = new Map();
  const dated = rows.filter((row) => present(row.startedAt));
  let earliest = null;
  for (const {startedAt} of dated) {
    const when = fromUnix(startedAt);
    const key = dayKey(when);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (earliest == null || when < earliest) earliest = new Date(when.getFullYear(), when.getMonth(), when.getDate());
  }
  return Array.from({length: 91}, (_, index) => {
    const when = new Date(first);
    when.setDate(first.getDate() + index);
    const key = dayKey(when);
    return {date: when, key, count: counts.get(key) ?? 0, known: earliest != null && when >= earliest && when <= today};
  });
}

function section(title, extra = '') {
  return '<div class="section-heading"><h2>' + title + '</h2>' + extra + '</div>';
}

function score(label, value, detail, tint = '') {
  return '<div class="wl-player-metric"><span>' + label + '</span><strong data-tone="' + tint + '">' + value
    + '</strong><small>' + detail + '</small></div>';
}

function metricsPanel(rows, totalResults, allRows, currentPatch, attemptedKP = false) {
  const stats = summarizePublicPlayer(rows);
  const lastMonth = winLoss(allRows.filter(({startedAt}) => present(startedAt) && startedAt * 1000 >= Date.now() - DAY * 30));
  const patchStats = winLoss(allRows.filter(({patch}) => currentPatch && patch === currentPatch));
  const total = totalResults && totalResults.wins + totalResults.losses > 0 ? {
    ...totalResults, count: totalResults.wins + totalResults.losses, rate: totalResults.wins / (totalResults.wins + totalResults.losses),
  } : winLoss(allRows);
  const totalLabel = totalResults && totalResults.wins + totalResults.losses > 0 ? 'Вся публичная история' : 'Загруженная история';
  const coverage = (count) => count ? 'Матчей с данными · ' + fmt(count) : 'Нет данных';
  const metric = (key, label, asRate) => {
    const point = stats.metrics[key];
    return score(label, asRate ? fmtRate(point.value == null ? null : point.value / 100) : fmt(point.value), coverage(point.count));
  };
  const kpButton = !stats.metrics.killParticipation.count && rows.some((row) => Number.isInteger(row.slot)) && !attemptedKP
    ? '<button class="app-button" type="button" data-player-action="load-kp">Уточнить KP по матчам</button>' : '';
  return '<section class="wl-panel" data-player-results>' + section('Результаты', '<span class="wl-player-section-meta">OpenDota</span>')
    + '<div class="wl-player-metrics wl-player-metrics--wins">'
    + score(totalLabel, fmtRate(total.rate), winLossText(total), tone(total.rate))
    + score('Последние 30 дней¹', fmtRate(lastMonth.rate), winLossText(lastMonth), tone(lastMonth.rate))
    + score(currentPatch ? 'Патч ' + esc(currentPatch) + '¹' : 'Текущий патч¹', fmtRate(patchStats.rate), winLossText(patchStats), tone(patchStats.rate))
    + '</div><p class="wl-player-note">¹ По загруженным матчам. Выборка может охватывать часть периода.</p>'
    + '</section><section class="wl-panel">' + section('Показатели по выбранным матчам', '<span class="wl-player-section-meta">' + fmt(rows.length) + ' матчей</span>')
    + '<div class="wl-player-metrics">' + score('KDA', stats.kda.value == null ? '—' : decimal.format(stats.kda.value), stats.kda.count ? stats.kda.average : 'Нет данных')
    + metric('gpm', 'Золото / мин')
    + metric('xpm', 'Опыт / мин')
    + metric('heroDamage', 'Урон героям')
    + metric('towerDamage', 'Урон строениям')
    + metric('killParticipation', 'Участие в убийствах (KP)', true)
    + '</div>' + (kpButton ? '<div class="wl-player-inline">' + kpButton + '<span class="wl-player-note">До 6 свежих матчей с доступным счётом.</span></div>' : '') + '</section>';
}

function activityPanel(rows) {
  const days = buildPlayerActivity(rows);
  const active = days.findLast((day) => day.count > 0);
  const cell = (day) => {
    const label = date.format(day.date) + ' · ' + (day.known ? fmt(day.count) + ' матчей' : 'вне загруженной выборки');
    if (day.count) return '<button class="wl-player-day" type="button" title="' + esc(label) + '" aria-label="' + esc(label)
      + '" aria-pressed="false" tabindex="' + (day === active ? '0' : '-1') + '" data-day="' + esc(day.key) + '" data-intensity="' + Math.min(day.count, 4) + '"></button>';
    return '<span class="wl-player-day" title="' + esc(label) + '" aria-hidden="true" data-intensity="' + (day.known ? 0 : 'unknown') + '"></span>';
  };
  const status = rows.length ? 'Выберите день с матчами, чтобы отфильтровать историю.' : 'История матчей пока пуста.';
  return '<section class="wl-panel wl-player-activity">' + section('Календарь активности', '<span class="wl-player-section-meta">13 недель</span>')
    + '<div class="wl-player-activity-scroll"><div class="wl-player-activity-inner"><div class="wl-player-activity-dates"><span>'
    + shortDate.format(days[0].date) + '</span><span>' + shortDate.format(new Date()) + '</span></div><div class="wl-player-calendar">'
    + '<div class="wl-player-calendar-labels" aria-hidden="true">' + dayLabels.map((label) => '<span>' + label + '</span>').join('') + '</div>'
    + '<div class="wl-player-calendar-grid" role="group" aria-label="Дни за последние 13 недель">' + days.map(cell).join('')
    + '</div></div></div></div>'
    + '<div class="wl-player-activity-footer"><span class="wl-player-note" aria-live="polite" data-player-day-status>' + status + '</span>'
    + '<span class="wl-player-scale"><span>0</span>' + [0, 1, 2, 3, 4].map((value) => '<i class="wl-player-day" data-intensity="' + value + '"></i>').join('') + '<span>4+</span>'
    + '<i class="wl-player-day" data-intensity="unknown"></i><span>Вне выборки</span></span></div></section>';
}

function playTraits(rows, stats) {
  const listOfTraits = [];
  const {gpm, observerWards, towerDamage, killParticipation} = stats.metrics;
  if (gpm.count >= 6 && gpm.value >= 550) listOfTraits.push(['Высокий темп фарма', fmt(gpm.value) + ' GPM за ' + fmt(gpm.count) + ' матчей']);
  if (observerWards.count >= 6 && observerWards.value >= 3) listOfTraits.push(['Контроль обзора', decimal.format(observerWards.value) + ' Observer Ward за матч']);
  if (towerDamage.count >= 6 && towerDamage.value >= 2000) listOfTraits.push(['Давление на строения', fmt(towerDamage.value) + ' урона строениям за матч']);
  if (killParticipation.count >= 6 && killParticipation.value >= 65) listOfTraits.push(['Участие в командных убийствах', fmtRate(killParticipation.value / 100) + ' в ' + fmt(killParticipation.count) + ' матчах']);
  if (rows.length >= 6 && stats.heroes[0]?.total >= 4 && stats.heroes[0].total / rows.length >= .4) listOfTraits.push(['Сигнатурный герой', esc(stats.heroes[0].name) + ' · ' + fmt(stats.heroes[0].total) + ' матчей']);
  return listOfTraits;
}

function heroPanel(rows, heroUrl) {
  const stats = summarizePublicPlayer(rows);
  const traits = playTraits(rows, stats);
  const heroRows = stats.heroes.slice(0, 6).map((hero) => '<li><a href="' + esc(heroUrl(hero.id)) + '" data-route>'
    + picture(hero.image, 'wl-player-hero') + '<strong>' + esc(hero.name) + '</strong></a>'
    + '<span>' + fmt(hero.total) + ' игр</span><strong data-tone="' + tone(hero.rate) + '">' + fmtRate(hero.rate)
    + '<span class="sr-only"> · ' + winLossText(hero) + '</span></strong></li>').join('');
  return '<div class="wl-player-split"><section class="wl-panel">' + section('Сигнатурные герои', '<span class="wl-player-section-meta">По числу матчей</span>')
    + (heroRows ? '<ul class="wl-player-list">' + heroRows + '</ul>' : '<p class="wl-player-note">Нет матчей за выбранный период.</p>') + '</section>'
    + '<section class="wl-panel">' + section('Стиль игры', '<span class="wl-player-section-meta">По метрикам</span>')
    + (traits.length ? '<ul class="wl-player-traits">' + traits.map(([label, detail]) => '<li><strong>' + label
      + '</strong><span>' + detail + '</span></li>').join('') + '</ul>' : '<p class="wl-player-note">Для тегов нужны устойчивые показатели по нескольким матчам.</p>')
    + '</section></div>';
}

function rankHistoryPanel(confirmedProgress) {
  const manualRating = confirmedProgress?.currentMmr;
  return '<section class="wl-panel wl-player-rank-panel">' + section('История ранга')
    + (present(manualRating) ? '<p class="wl-player-note">В журнале · ' + fmt(manualRating) + ' MMR</p>' : '')
    + '<div class="wl-player-extra" data-player-ratings><button class="app-button" type="button" data-player-action="load-ratings">Загрузить историю ранга</button></div></section>';
}

function timestamp(value) {
  if (typeof value === 'string' && !/^\d+$/.test(value)) return Date.parse(value);
  const number = Number(value);
  return number > 0 ? number < 1e12 ? number * 1000 : number : NaN;
}

function drawRatings(entries) {
  const byTime = new Map();
  for (const entry of entries) {
    const rank = rankOf(entry.rank);
    const time = timestamp(entry.time);
    if (rank && present(time)) byTime.set(time, {rank, time});
  }
  const timeline = [...byTime.values()].sort((a, b) => a.time - b.time).filter((point, index, rows) =>
    index === 0 || index === rows.length - 1 || point.rank.tier !== rows[index - 1].rank.tier).slice(-70);
  if (!timeline.length) return '<p class="wl-player-note">OpenDota не вернул даты изменения ранга.</p>';
  const start = timeline[0].time;
  const end = timeline.at(-1).time;
  const tiers = timeline.map(({rank}) => rank.tier);
  const min = Math.min(...tiers);
  const max = Math.max(...tiers);
  const points = timeline.map(({time, rank}) => [20 + (end > start ? (time - start) / (end - start) * 560 : 280),
    120 - (max > min ? (rank.tier - min) / (max - min) * 98 : 49)]);
  const path = 'M' + points[0].join(' ') + points.slice(1).map(([x, y]) => ' H' + x + ' V' + y).join('');
  return '<figure class="wl-player-rank-chart"><svg viewBox="0 0 600 138" role="img" aria-label="График изменений медали Dota 2">'
    + '<path class="wl-player-rank-guide" d="M20 22H580 M20 71H580 M20 120H580"/>'
    + '<path class="wl-player-rank-line" d="' + path + '"/>' + points.map(([x, y], index) => '<circle cx="' + x + '" cy="' + y
      + '" r="3"><title>' + esc(date.format(timeline[index].time) + ' · ' + timeline[index].rank.label) + '</title></circle>').join('')
    + '</svg><figcaption><span>' + date.format(start) + '</span><span>' + date.format(end) + '</span></figcaption></figure>'
    + '<ul class="wl-player-rank-list">' + timeline.slice(-5).reverse().map(({time, rank}) => '<li><span>' + date.format(time) + '</span><strong>'
      + esc(rank.label) + '</strong></li>').join('') + '</ul>';
}

function peersPanel() {
  return '<section class="wl-panel wl-player-peers-panel">' + section('Союзники и соперники')
    + '<div class="wl-player-extra" data-player-peers><button class="app-button" type="button" data-player-action="load-peers">Загрузить пересечения</button></div></section>';
}

function drawPeers(peers) {
  const blocks = [['Союзники', 'withGames', 'withWins'], ['Соперники', 'againstGames', 'againstWins']].map(([label, gameKey, winKey]) => {
    const reliable = peers.filter((peer) => peer[gameKey] >= 5 && present(peer[winKey]) && peer[winKey] >= 0 && peer[winKey] <= peer[gameKey])
      .map((peer) => ({...peer, games: peer[gameKey], rate: peer[winKey] / peer[gameKey]})).sort((a, b) => b.rate - a.rate || b.games - a.games);
    const featured = reliable.length > 2 ? [reliable[0], reliable[1], reliable.at(-1)] : reliable;
    return '<div><h3>' + label + '</h3>' + (featured.length ? '<ul class="wl-player-list wl-player-list--peers">' + featured.map((peer) =>
      '<li><a href="' + esc(profileUrl(peer.id)) + '" data-route>' + esc(peer.name || 'Игрок ' + peer.id) + '</a><span>'
        + fmt(peer.games) + ' игр</span><strong data-tone="' + tone(peer.rate) + '">' + fmtRate(peer.rate) + '</strong></li>').join('') + '</ul>'
      : '<p class="wl-player-note">Нет пересечений от пяти игр.</p>') + '</div>';
  });
  return '<div class="wl-player-peer-results">' + blocks.join('') + '</div><p class="wl-player-note">Винрейт выбранного игрока вместе или против. До 100 последних публичных матчей. Показаны крайние значения при наличии данных.</p>';
}

function gameMode(row, modes) {
  const mode = modes?.[row.mode]?.name;
  if (row.mode === 23) return 'Turbo';
  if (row.lobby === 7) return 'Рейтинг';
  if (row.lobby === 1) return 'Лобби';
  if (row.mode === 22) return 'All Pick';
  return typeof mode === 'string' ? mode.replace(/^game_mode_/, '').replaceAll('_', ' ') : '—';
}

function matchesPanel(rows, {shown, heroUrl, matchUrl, modes}) {
  const table = rows.slice(0, shown).map((row) => {
    const result = row.win == null ? '—' : row.win ? 'Победа' : 'Поражение';
    const kda = [row.kills, row.deaths, row.assists].map(fmt).join(' / ');
    return '<tr><th scope="row"><a class="wl-player-game-hero" href="' + esc(heroUrl(row.heroId)) + '" data-route>'
      + picture(row.heroImage, 'wl-player-hero') + '<span>' + esc(row.heroName) + '</span></a></th><td><strong data-tone="'
      + (row.win == null ? '' : row.win ? 'win' : 'loss') + '">' + result + '</strong><small>' + esc(gameMode(row, modes))
      + '</small></td><td>' + (present(row.startedAt) ? matchDate.format(fromUnix(row.startedAt)) : '—')
      + '</td><td>' + kda + '</td><td>' + fmt(row.gpm) + '</td><td>' + fmt(row.xpm) + '</td><td>'
      + fmtRate(row.killParticipation == null ? null : row.killParticipation / 100) + '</td><td>' + fmt(row.heroDamage)
      + '</td><td>' + fmt(row.towerDamage) + '</td><td>' + timeLabel(row.duration) + '</td><td>' + esc(row.patch || '—') + '</td>'
      + '<td><a href="' + esc(matchUrl(row.id, {hero: row.slot})) + '" data-route aria-label="Открыть матч ' + esc(row.id)
      + '">#' + esc(row.id) + '</a></td></tr>';
  }).join('');
  return '<section class="wl-panel wl-player-matches">' + section('История матчей', '<span class="wl-player-section-meta">' + fmt(rows.length) + ' загружено</span>')
    + (rows.length ? '<div class="wl-player-table-scroll" tabindex="0" role="region" aria-label="История матчей с горизонтальной прокруткой">'
      + '<table><thead><tr>' + ['Герой', 'Исход', 'Дата', 'У / С / П', 'GPM', 'XPM', 'KP', 'Урон героям', 'Урон строениям', 'Длительность', 'Патч', 'Матч']
        .map((label) => '<th scope="col">' + label + '</th>').join('') + '</tr></thead><tbody>' + table + '</tbody></table></div>'
      + (shown < rows.length ? '<div class="wl-player-inline"><button class="app-button" type="button" data-player-action="more">Показать ещё</button></div>' : '')
      : '<p class="wl-player-note">Нет матчей по этому фильтру.</p>') + '</section>';
}

function profileSearch(connectedAccount) {
  const connected = parseAccountId(connectedAccount);
  return '<section class="wl-player-masthead wl-panel"><div><p class="eyebrow">Dota 2 · игроки</p><h1 id="wl-player-title">Поиск игрока</h1>'
    + '<p>Откройте публичный профиль по SteamID, Friend ID или ссылке на профиль.</p></div>'
    + '<form data-player-search><label class="sr-only" for="wl-player-search">SteamID, Friend ID или ссылка</label>'
    + '<div><input id="wl-player-search" name="account" type="search" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="SteamID, Friend ID или ссылка" required>'
    + '<button type="submit" class="button-accent">Открыть</button></div><span role="alert" data-player-search-error></span></form></section>'
    + '<section class="wl-panel wl-player-saved">' + section('Профили')
    + '<ul class="wl-player-list"><li><a href="' + profileUrl(EXAMPLE) + '" data-route><strong>' + EXAMPLE_NAME + '</strong></a>'
    + '<span>Пример</span></li>' + (connected && connected !== EXAMPLE ? '<li><a href="' + profileUrl(connected)
      + '" data-route><strong>Мой профиль</strong></a><span>ID ' + connected + '</span></li>' : '')
    + readBookmarks().filter(({id}) => id !== EXAMPLE && id !== connected).map(({id, name}) => '<li><a href="' + esc(profileUrl(id))
      + '" data-route><strong>' + esc(name || 'Игрок ' + id) + '</strong></a><span>Избранное</span>'
      + '<button class="app-button" data-bookmark-id="' + id + '" type="button" aria-label="Убрать из избранного: ' + esc(name || id) + '">Убрать</button></li>').join('')
    + '</ul><p class="wl-player-note">Избранные профили сохраняются в этом браузере.</p></section>';
}

function profileHeader(id, player, snapshotTime) {
  const label = id === EXAMPLE ? EXAMPLE_NAME : String(player?.name || 'Игрок ' + id);
  const rank = rankOf(player?.rank);
  const saved = readBookmarks().some((entry) => entry.id === id);
  const snapshot = snapshotTime && present(Date.parse(snapshotTime));
  return '<header class="wl-player-masthead wl-panel"><div class="wl-player-identity">'
    + picture(player?.avatar, 'wl-player-avatar', label.slice(0, 1), true) + '<div><a class="wl-player-back" href="?view=players" data-route>← Все игроки</a>'
    + '<h1 id="wl-player-title">' + esc(label) + '</h1><p>Friend ID ' + id + (snapshot ? ' · Снимок OpenDota от ' + date.format(Date.parse(snapshotTime)) : ' · OpenDota')
    + '</p></div></div><div class="wl-player-profile-actions">'
    + (rank ? '<div class="wl-player-rank-badge"><img src="img/rank' + rank.group + '.png" alt=""><div><span>Ранг игрока</span><strong>' + rank.label
      + (Number.isInteger(player.leaderboardRank) && player.leaderboardRank > 0 ? ' · #' + fmt(player.leaderboardRank) : '') + '</strong></div></div>' : '')
    + '<div class="wl-player-links"><button type="button" class="app-button" data-player-action="bookmark" aria-pressed="' + saved + '">'
    + (saved ? 'В избранном' : 'В избранное') + '</button><a class="app-button" href="https://www.dotabuff.com/players/' + id
    + '" rel="noopener noreferrer" target="_blank">Dotabuff ↗</a></div></div></header>';
}

function recentRows(rows) {
  return [...new Map(rows.map((row) => [row.id, row])).values()].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
}

async function exampleProfile(provider) {
  const options = {signal: AbortSignal.timeout(8000), credentials: 'omit'};
  exampleSnapshot ??= fetch('./wardlog/player-' + EXAMPLE + '.json', options).then((response) => {
    if (!response.ok) throw new Error('Снимок профиля недоступен.');
    return response.json();
  }).then((snapshot) => {
    if (snapshot.id !== EXAMPLE || !Array.isArray(snapshot.matches) || !snapshot.matches.length) throw new Error('Снимок профиля недоступен.');
    return snapshot;
  }).catch((error) => { exampleSnapshot = null; throw error; });
  const [snapshot, metadata] = await Promise.all([exampleSnapshot, provider.getMetadata()]);
  const {win, lose} = snapshot.winLoss ?? {};
  return {snapshotTime: snapshot.capturedAt, player: snapshot.player, metadata,
    rows: recentRows(snapshot.matches.map((row) => normalizeRecentMatch(row, metadata))),
    total: present(win) && present(lose) ? {wins: win, losses: lose} : null,
  };
}

function openDotaState(response) {
  if (response.status === 'fulfilled') return '';
  if (response.reason?.status === 429) return 'OpenDota ограничил частоту запросов. Попробуйте позже.';
  return 'OpenDota временно не вернул историю матчей.';
}

export function mountPlayerDashboard(host, {
  accountId, connectedAccount, provider, navigate, matchUrl, heroUrl, getMatch = provider.getMatch, confirmedProgress,
}) {
  const id = parseAccountId(accountId);
  let mounted = true;
  let generation = 0;
  let period = 'recent';
  let onlyRanked = false;
  let selectedDay = '';
  let shown = PAGE_SIZE;
  let view = null;
  let ratings = null;
  let peers = null;
  let loadingRatings = false;
  let loadingPeers = false;
  let attemptedKP = false;
  let loadingKP = false;

  function visibleRows() {
    const monthStart = Date.now() - DAY * 30;
    return view.rows.filter((row) => (!onlyRanked || row.lobby === 7)
      && (period !== 'month' || present(row.startedAt) && row.startedAt * 1000 >= monthStart)
      && (period !== 'patch' || row.patch === view.currentPatch)
      && (!selectedDay || present(row.startedAt) && dayKey(fromUnix(row.startedAt)) === selectedDay));
  }

  function drawVisible() {
    const overview = host.querySelector('[data-player-overview]');
    const target = host.querySelector('[data-player-live]');
    if (!overview || !target) return;
    const rows = visibleRows();
    overview.innerHTML = metricsPanel(rows, view.total, view.rows, view.currentPatch, attemptedKP);
    target.innerHTML = heroPanel(rows, heroUrl) + matchesPanel(rows, {shown, heroUrl, matchUrl, modes: view.metadata?.modes});
    if (loadingKP) {
      const button = overview.querySelector('[data-player-action="load-kp"]');
      if (button) {
        button.disabled = true;
        button.textContent = 'Загружаем KP…';
      }
    }
  }

  function drawProfile() {
    const {rows, player, snapshotTime, notice, currentPatch} = view;
    const canLoad = !player?.matchHistoryUnavailable;
    const context = rows.length ? '<div class="wl-player-filters"><span>Последние ' + fmt(rows.length) + ' публичных матчей'
      + (rows.length >= 100 ? ' · ограничение выборки' : '') + '</span><div class="table-filters">'
      + '<label for="wl-player-period">Период</label><select id="wl-player-period" data-player-period><option value="recent">Все загруженные</option>'
      + '<option value="month">30 дней</option>' + (currentPatch ? '<option value="patch">Патч ' + esc(currentPatch) + '</option>' : '') + '</select>'
      + '<label class="wl-player-rank-filter"><input type="checkbox" data-player-ranked> Только рейтинг</label></div></div>' : '';
    const control = snapshotTime
      ? '<button class="app-button" data-player-action="refresh" type="button">Обновить из OpenDota</button>'
      : notice && canLoad ? '<button class="app-button" data-player-action="refresh" type="button">Повторить</button>' : '';
    host.innerHTML = '<section class="wl-player" aria-labelledby="wl-player-title">' + profileHeader(id, player, snapshotTime)
      + '<div class="wl-player-message" data-player-message role="status">' + esc(notice) + '</div>'
      + (control ? '<div class="wl-player-refresh">' + control + '</div>' : '') + context
      + (rows.length ? '<div class="wl-player-live" data-player-overview></div>' + activityPanel(rows) + '<div class="wl-player-live" data-player-live></div>' : '')
      + (rows.length && canLoad ? '<div class="wl-player-split">' + rankHistoryPanel(confirmedProgress) + peersPanel() + '</div>' : '')
      + '</section>';
    const select = host.querySelector('[data-player-period]');
    if (select) select.value = period;
    const ranked = host.querySelector('[data-player-ranked]');
    if (ranked) ranked.checked = onlyRanked;
    drawVisible();
    if (ratings) host.querySelector('[data-player-ratings]')?.replaceChildren(document.createRange().createContextualFragment(drawRatings(ratings)));
    if (peers) host.querySelector('[data-player-peers]')?.replaceChildren(document.createRange().createContextualFragment(drawPeers(peers)));
  }

  function lookupOrLoading() {
    host.innerHTML = id ? '<section class="wl-player" aria-busy="true" aria-label="Загрузка профиля"><div class="wl-panel wl-player-skeleton"></div>'
      + '<div class="wl-panel wl-player-skeleton"></div><div class="wl-panel wl-player-skeleton"></div></section>'
      : '<section class="wl-player" aria-labelledby="wl-player-title">' + profileSearch(connectedAccount) + '</section>';
  }

  async function load(preferSnapshot) {
    const request = ++generation;
    const active = () => mounted && request === generation;
    const initial = view == null;
    if (initial) lookupOrLoading();
    if (id === EXAMPLE && preferSnapshot) {
      try {
        const snapshot = await exampleProfile(provider);
        if (!active()) return;
        view = {...snapshot, currentPatch: latestPatch(snapshot.metadata)};
        drawProfile();
        return;
      } catch {}
    }
    const [profile, history, metadata] = await Promise.allSettled([provider.getPlayer(id), provider.getPlayerMatches(id), provider.getMetadata()]);
    if (!active()) return;
    const player = profile.status === 'fulfilled' ? profile.value : null;
    if (history.status === 'rejected' && view?.snapshotTime && player?.matchHistoryUnavailable !== true) {
      host.querySelector('[data-player-message]').textContent = openDotaState(history) + ' Снимок остаётся доступен.';
      const button = host.querySelector('[data-player-action="refresh"]');
      if (button) button.disabled = false;
      return;
    }
    const rows = player?.matchHistoryUnavailable || history.status !== 'fulfilled' ? [] : recentRows(history.value);
    const notFound = profile.status === 'rejected' && profile.reason?.status === 404 && !rows.length;
    const notice = player?.matchHistoryUnavailable
      ? 'Публичная история закрыта или недоступна по настройкам Dota 2.'
      : notFound ? 'OpenDota не нашёл профиль по этому ID.'
        : history.status === 'rejected' ? openDotaState(history)
        : !rows.length ? 'Публичных матчей пока нет. У игрока может быть выключена настройка «Общедоступная история матчей».' : '';
    const sourceMeta = metadata.status === 'fulfilled' ? metadata.value : null;
    view = {player, rows, metadata: sourceMeta, currentPatch: latestPatch(sourceMeta), notice, total: null};
    selectedDay = '';
    if (!view.currentPatch && period === 'patch') period = 'recent';
    drawProfile();
    if (!rows.length) return;
    try {
      const total = await provider.getPlayerWinLoss(id);
      if (active() && total) {
        view.total = total;
        const results = host.querySelector('[data-player-results]');
        if (results) {
          const template = document.createElement('template');
          template.innerHTML = metricsPanel(visibleRows(), total, view.rows, view.currentPatch, attemptedKP);
          results.replaceWith(template.content.firstElementChild);
        }
      }
    } catch {}
  }

  function latestPatch(metadata) {
    const now = Date.now();
    return list(metadata?.patches).reduce((latest, patch) => {
      const time = Date.parse(patch.date);
      return time <= now && time > latest.time ? {time, name: patch.name} : latest;
    }, {time: 0, name: null}).name;
  }

  function changeDay(button) {
    const same = selectedDay === button.dataset.day;
    selectedDay = same ? '' : button.dataset.day;
    for (const day of host.querySelectorAll('button[data-day]')) {
      day.setAttribute('aria-pressed', String(day === button && !same));
      day.tabIndex = day === button ? 0 : -1;
    }
    const status = host.querySelector('[data-player-day-status]');
    status.textContent = same ? 'Выберите день с матчами, чтобы отфильтровать историю.' : button.getAttribute('aria-label') + ' · повторное нажатие сбрасывает фильтр';
    if (!same) {
      period = 'recent';
      host.querySelector('[data-player-period]').value = period;
    }
    shown = PAGE_SIZE;
    drawVisible();
  }

  function handleKey(event) {
    const current = event.target.closest('button[data-day]');
    if (!current || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const buttons = [...host.querySelectorAll('button[data-day]')];
    const index = buttons.indexOf(current);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : Math.max(0, Math.min(buttons.length - 1, index + (['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1)));
    event.preventDefault();
    current.tabIndex = -1;
    buttons[next].tabIndex = 0;
    buttons[next].focus();
  }

  async function loadExtra(key, button) {
    const isRatings = key === 'ratings';
    if (isRatings ? loadingRatings : loadingPeers) return;
    if (isRatings) loadingRatings = true;
    else loadingPeers = true;
    button.disabled = true;
    button.textContent = 'Загрузка…';
    try {
      const value = await (isRatings ? provider.getPlayerRatings(id) : provider.getPlayerPeers(id));
      if (!mounted) return;
      if (isRatings) ratings = value;
      else peers = value;
      const panel = host.querySelector('[data-player-' + key + ']');
      if (panel) {
        panel.innerHTML = isRatings ? drawRatings(ratings) : drawPeers(peers);
        panel.tabIndex = -1;
        panel.focus({preventScroll: true});
      }
    } catch (error) {
      if (!mounted) return;
      button.disabled = false;
      button.textContent = error.status === 429 ? 'Лимит OpenDota · повторить позже' : 'Данные недоступны · повторить';
    } finally {
      if (isRatings) loadingRatings = false;
      else loadingPeers = false;
    }
  }

  async function loadKP(button) {
    if (loadingKP || !view) return;
    const request = generation;
    const sample = visibleRows().filter((row) => Number.isInteger(row.slot) && row.killParticipation == null).slice(0, 6);
    loadingKP = true;
    button.disabled = true;
    button.textContent = 'Загружаем KP…';
    const available = new Map();
    for (let index = 0; index < sample.length && mounted && request === generation; index += 2) {
      await Promise.allSettled(sample.slice(index, index + 2).map(async (row) => {
        const match = await getMatch(row.id);
        const player = match.players.find(({slot, heroId}) => slot === row.slot && heroId === row.heroId);
        if (present(player?.killParticipation)) available.set(row.id, player.killParticipation);
      }));
    }
    loadingKP = false;
    if (!mounted || request !== generation) return;
    attemptedKP = true;
    view.rows = view.rows.map((row) => available.has(row.id) ? {...row, killParticipation: available.get(row.id)} : row);
    drawVisible();
    host.querySelector('[data-player-message]').textContent = available.size
      ? 'Участие в убийствах загружено для ' + fmt(available.size) + ' матчей.' : 'Для выбранных матчей не удалось получить счёт команд.';
  }

  function onClick(event) {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-day')) {
      changeDay(button);
      return;
    }
    const bookmarkId = parseAccountId(button.dataset.bookmarkId);
    if (bookmarkId) {
      try {
        recordBookmark(bookmarkId);
        button.closest('li').remove();
      } catch {
        button.textContent = 'Повторить';
      }
      return;
    }
    const action = button.dataset.playerAction;
    if (action === 'bookmark') {
      try {
        const saved = recordBookmark(id, id === EXAMPLE ? EXAMPLE_NAME : view?.player?.name);
        button.setAttribute('aria-pressed', saved);
        button.textContent = saved ? 'В избранном' : 'В избранное';
      } catch {
        host.querySelector('[data-player-message]').textContent = 'В этом браузере не удалось сохранить избранное.';
      }
    }
    if (action === 'refresh') {
      button.disabled = true;
      host.querySelector('[data-player-message]').textContent = 'Запрашиваем публичные матчи…';
      void load(false);
    }
    if (action === 'load-ratings') void loadExtra('ratings', button);
    if (action === 'load-peers') void loadExtra('peers', button);
    if (action === 'load-kp') void loadKP(button);
    if (action === 'more') {
      shown += PAGE_SIZE;
      drawVisible();
      const next = host.querySelector('[data-player-action="more"]');
      if (next) next.focus();
      else host.querySelector('.wl-player-table-scroll')?.focus({preventScroll: true});
    }
  }

  function onSubmit(event) {
    const form = event.target.closest('[data-player-search]');
    if (!form) return;
    event.preventDefault();
    const entered = parseAccountId(form.elements.account.value);
    if (!entered) {
      form.querySelector('[data-player-search-error]').textContent = 'Укажите числовой SteamID, Friend ID или поддерживаемую ссылку.';
      form.elements.account.focus();
      return;
    }
    navigate(profileUrl(entered));
  }

  function onChange(event) {
    if (event.target.hasAttribute('data-player-period')) {
      period = event.target.value;
      selectedDay = '';
      for (const button of host.querySelectorAll('button[data-day][aria-pressed="true"]')) button.setAttribute('aria-pressed', 'false');
      host.querySelector('[data-player-day-status]').textContent = 'Выберите день с матчами, чтобы отфильтровать историю.';
    } else if (event.target.hasAttribute('data-player-ranked')) {
      onlyRanked = event.target.checked;
    } else {
      return;
    }
    shown = PAGE_SIZE;
    drawVisible();
  }

  host.addEventListener('click', onClick);
  host.addEventListener('submit', onSubmit);
  host.addEventListener('change', onChange);
  host.addEventListener('keydown', handleKey);
  if (id) void load(true);
  else lookupOrLoading();
  return () => {
    mounted = false;
    host.removeEventListener('click', onClick);
    host.removeEventListener('submit', onSubmit);
    host.removeEventListener('change', onChange);
    host.removeEventListener('keydown', handleKey);
  };
}
