const WINDOW = 20;
const MIN_HERO_GAMES = 3;
const percent = new Intl.NumberFormat('ru-RU', {style: 'percent', maximumFractionDigits: 0});
const collator = new Intl.Collator('ru');

const html = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

const resultOf = (entry) => entry.result === 'Победа' ? 'win' : entry.result === 'Поражение' ? 'loss' : null;

function positionOf(entry) {
  const value = Number(entry.role);
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
}

function counted(count, one, few, many) {
  const mod = count % 10;
  const teens = count % 100 >= 11 && count % 100 <= 14;
  return `${count} ${!teens && mod === 1 ? one : !teens && mod >= 2 && mod <= 4 ? few : many}`;
}

const describeGames = (count) => counted(count, 'матч', 'матча', 'матчей');

function measure(rows) {
  let wins = 0;
  let losses = 0;
  for (const row of rows) {
    if (row.result === 'win') wins += 1;
    if (row.result === 'loss') losses += 1;
  }
  const count = wins + losses;
  return {wins, losses, count, total: rows.length, rate: count ? wins / count : null};
}

function groupByPosition(games) {
  const positions = new Map();
  for (const game of games) {
    if (game.position == null) continue;
    const rows = positions.get(game.position) ?? [];
    rows.push(game);
    positions.set(game.position, rows);
  }
  return Array.from(positions, ([position, rows]) => ({position, ...measure(rows)}))
    .sort((first, second) => second.total - first.total || first.position - second.position);
}

function groupByHero(games) {
  const idsByName = new Map();
  for (const game of games) {
    if (game.heroId != null && game.hero) idsByName.set(game.hero.toLowerCase(), game.heroId);
  }
  const byHero = new Map();
  for (const game of games) {
    if (!game.hero) continue;
    const name = game.hero.toLowerCase();
    const key = game.heroId ?? idsByName.get(name) ?? name;
    let group = byHero.get(key);
    if (!group) {
      group = {hero: game.hero, rows: []};
      byHero.set(key, group);
    }
    group.rows.push(game);
  }
  return Array.from(byHero.values(), ({hero, rows}) => ({hero, positions: groupByPosition(rows), ...measure(rows)}))
    .filter((row) => row.count >= MIN_HERO_GAMES)
    .sort((first, second) => second.count - first.count || second.rate - first.rate || collator.compare(first.hero, second.hero));
}

export function summarizePlayerForm(entries) {
  const games = entries.slice(0, WINDOW).map((entry) => {
    const id = Number(entry.heroId);
    return {entry, result: resultOf(entry), position: positionOf(entry), hero: String(entry.hero ?? '').trim(),
      heroId: Number.isSafeInteger(id) && id > 0 ? id : null};
  });
  const latestResult = games[0]?.result;
  let streak = 0;
  for (const game of games) {
    if (!latestResult || game.result !== latestResult) break;
    streak += 1;
  }
  return {
    games,
    streak: streak ? {count: streak, result: latestResult} : null,
    windows: [5, 10, WINDOW].map((size) => ({size, ...measure(games.slice(0, size))})),
    heroes: groupByHero(games),
    positions: groupByPosition(games),
  };
}

function gameHref(entry) {
  if (/^[1-9]\d{0,16}$/.test(String(entry.externalId ?? ''))) {
    const params = new URLSearchParams({match: entry.externalId});
    if (entry.slot != null && Number.isInteger(Number(entry.slot))) params.set('hero', entry.slot);
    return `?${params}`;
  }
  return entry.id == null ? '' : `journal.html?edit=${encodeURIComponent(entry.id)}#matches`;
}

function gameToken(game) {
  const {entry, result, hero} = game;
  const href = gameHref(entry);
  const outcome = result === 'win' ? 'Победа' : result === 'loss' ? 'Поражение' : 'Исход неизвестен';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(entry.date ?? '') ? `${entry.date.slice(8)}.${entry.date.slice(5, 7)}` : '';
  const label = html([hero, outcome, date].filter(Boolean).join(' · '));
  const marker = result === 'win' ? '+' : result === 'loss' ? '−' : '·';
  const style = `player-form__token player-form__token--${result || 'unknown'}`;
  return `<li>${href ? `<a class="${style}" href="${html(href)}" ${href.startsWith('?') ? 'data-route' : ''} aria-label="${label}" title="${label}">${marker}</a>`
    : `<span class="${style}" aria-label="${label}" title="${label}">${marker}</span>`}</li>`;
}

function chartRows(windows) {
  return windows.filter(({total}, index) => total > 0 && (!index || total !== windows[index - 1].total)).map(({wins, count, total, rate}) => `
    <div class="player-form__window"><span>${total === 1 ? 'Последний матч' : `Последние ${total}`}</span><span class="player-form__bar" aria-hidden="true"><span style="width:${(rate ?? 0) * 100}%"></span></span>
    <strong>${rate == null ? '—' : percent.format(rate)}</strong><span class="player-form__counts" title="${total - count ? `Без результата ${total - count}` : 'Побед / матчей'}">${count ? `${wins}/${count}` : '—'}</span></div>`).join('');
}

function heroRows(heroes) {
  if (!heroes.length) return `<p class="player-form__empty">Процент побед появится после ${MIN_HERO_GAMES} матчей на одном герое.</p>`;
  return `<ul class="player-form__breakdown">${heroes.map((hero) => `
    <li><div><strong>${html(hero.hero)}</strong>${hero.positions.length ? `<span class="player-form__hint">${hero.positions.map(({position, total}) => `Поз. ${position} · ${total}`).join(' / ')}</span>` : ''}</div>
    <span class="player-form__counts" title="Побед / матчей">${hero.wins}/${hero.count}</span><strong class="player-form__rate">${percent.format(hero.rate)}</strong></li>`).join('')}</ul>`;
}

function positionRows(positions) {
  if (!positions.length) return '<p class="player-form__empty">Позиции пока не указаны.</p>';
  return `<ul class="player-form__breakdown">${positions.map(({position, wins, count, total, rate}) => `
    <li><div><strong>Поз. ${position}</strong><span class="player-form__hint">${describeGames(total)}</span></div>
    <span class="player-form__counts" title="Побед / матчей">${count ? `${wins}/${count}` : '—'}</span><strong class="player-form__rate">${count >= MIN_HERO_GAMES ? percent.format(rate) : '—'}</strong></li>`).join('')}</ul>`;
}

export function renderPlayerInsights(entries) {
  const {games, streak, windows, heroes, positions} = summarizePlayerForm(entries);
  const badge = streak && (streak.result === 'win' ? counted(streak.count, 'победа', 'победы', 'побед')
    : counted(streak.count, 'поражение', 'поражения', 'поражений'));
  return `<section class="wl-panel player-form" aria-labelledby="player-form-title">
    <div class="section-heading"><h2 id="player-form-title">Игровая форма <span>${games.length ? describeGames(games.length) : ''}</span></h2></div>
    ${games.length ? `<div class="player-form__grid"><div class="player-form__column">
      <div class="player-form__heading"><h3>Результаты</h3>${streak ? `<span class="player-form__streak player-form__streak--${streak.result}">${badge} подряд</span>` : ''}</div>
      <ol class="player-form__timeline" aria-label="Последние матчи от ранних к свежим">${[...games].reverse().map(gameToken).join('')}</ol>
      <div class="player-form__windows" aria-label="Доля побед по последним матчам">${chartRows(windows)}</div></div>
      <div class="player-form__column"><div class="player-form__heading"><h3>Герои</h3><span class="player-form__hint">от ${MIN_HERO_GAMES} матчей</span></div>${heroRows(heroes)}</div>
      <div class="player-form__column"><div class="player-form__heading"><h3>Позиции</h3></div>${positionRows(positions)}</div></div>`
    : '<p class="player-form__empty player-form__empty--panel">Серия и процент побед появятся после первого матча в истории.</p>'}
  </section>`;
}
