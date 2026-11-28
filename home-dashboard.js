const inspectNumber = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1});
const sampleName = 'Пример · Seleri';
const wins = (row) => row.result === 'Победа';
const known = (row) => wins(row) || row.result === 'Поражение';
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
const ratioText = (value) => Number.isFinite(value) ? `${Math.round(value * 100)}%` : '—';
const durationText = (value) => Number.isFinite(value) ? `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}` : '—';

function fraction(group, fn) {
  return group.length ? group.filter(fn).length / group.length : null;
}

function stableHeroKey(row) {
  return row.heroId ? String(row.heroId) : String(row.hero || '').toLowerCase();
}

function pic(row, picture, size = '') {
  const url = picture(row);
  return url ? `<img class="wl-home__hero-image ${size}" src="${esc(url)}" alt="" loading="lazy" decoding="async">`
    : `<span class="wl-home__hero-image ${size}" aria-hidden="true"></span>`;
}

export function summarizeTrends(entries) {
  const games = entries.slice(0, 20);
  const results = games.filter(known);
  const modes = games.filter((row) => Number.isInteger(row.lobby));
  const kda = games.filter((row) => row.kda?.length === 3 && row.kda.every(Number.isFinite));
  const durations = games.map((row) => row.duration).filter(Number.isFinite);
  const heroes = new Map();
  for (const game of games) {
    const key = stableHeroKey(game);
    if (!key) continue;
    if (!heroes.has(key)) heroes.set(key, {entry: game, games: []});
    heroes.get(key).games.push(game);
  }
  return {
    games, results, victories: results.filter(wins).length,
    winRate: fraction(results, wins), ranked: fraction(modes, (row) => row.lobby === 7),
    kda: kda.length ? kda.reduce((sum, row) => sum + row.kda[0] + row.kda[2], 0) / Math.max(1, kda.reduce((sum, row) => sum + row.kda[1], 0)) : null,
    duration: durations.length ? Math.round(durations.reduce((sum, duration) => sum + duration, 0) / durations.length) : null,
    heroes: [...heroes.values()].sort((a, b) => b.games.length - a.games.length),
  };
}

export function renderTrends(entries, {entryUrl, picture, sample = false, pending = false}) {
  const trend = summarizeTrends(entries);
  const {games, results, victories} = trend;
  const w = games.length ? 100 * victories / games.length : 0;
  const result = games.length ? 100 * results.length / games.length : 0;
  const titleMeta = sample ? sampleName : games.length ? `${games.length} матчей` : 'Личная история';
  const empty = pending ? '<div class="wl-home__empty" aria-live="polite"><div class="loading-bar"></div><div class="loading-bar"></div></div>' : '<div class="wl-home__empty"><strong>Ожидаем первые матчи</strong><p>Подключи профиль Dota 2, чтобы смотреть свои тренды.</p><button type="button" class="app-button" data-profile>Подключить профиль</button></div>';
  return `<section class="wl-home-panel wl-trends" aria-labelledby="wl-trend-heading">
    <header class="wl-home-panel__head"><h2 id="wl-trend-heading">Тренды последних матчей</h2><span>${esc(titleMeta)}</span></header>
    <div class="wl-trends__stats">
      <div><strong class="wl-trends__wins">${ratioText(trend.winRate)}</strong><span>Процент побед</span></div>
      <div><strong>${ratioText(trend.ranked)}</strong><span>Рейтинговые</span></div>
      <div><strong>${trend.kda == null ? '—' : inspectNumber.format(trend.kda)}</strong><span>Среднее KDA</span></div>
      <div><strong>${durationText(trend.duration)}</strong><span>Среднее время</span></div>
      <div class="wl-trends__favorites"><strong>${trend.heroes.slice(0, 3).map(({entry}) => pic(entry, picture, 'small')).join('') || '—'}</strong><span>Самые частые</span></div>
    </div>
    ${games.length ? `<div class="wl-trends__body"><div class="wl-trends__donut-wrap">
      <div class="wl-trends__donut" style="--wins:${w}%;--known:${result}%" role="img" aria-label="${victories} побед, ${results.length - victories} поражений"><div><b>${games.length}</b><span>игр</span></div></div>
      <div class="wl-trends__legend"><span><i></i>${victories} В</span><span><i></i>${results.length - victories} П</span></div></div>
      <div class="wl-trends__rail-wrap"><button type="button" class="wl-trends__nav prev" data-wl-trend-dir="-1" aria-label="Предыдущие матчи"></button><div class="wl-trends__rail" aria-label="Результаты матчей">
      ${games.map((game) => `<a ${game.externalId ? 'data-route' : ''} class="wl-trends__match" href="${esc(entryUrl(game))}" aria-label="${esc(game.hero)} · ${esc(game.result || 'Результат неизвестен')}" title="${esc(game.hero)} · ${esc(game.result || 'Результат неизвестен')}">${pic(game, picture)}<span class="wl-trends__result" data-result="${known(game) ? wins(game) ? 'win' : 'loss' : 'unknown'}">${known(game) ? wins(game) ? 'В' : 'П' : '—'}</span></a>`).join('')}
      </div><button type="button" class="wl-trends__nav next" data-wl-trend-dir="1" aria-label="Следующие матчи"></button></div></div>` : empty}
    <div class="wl-home-panel__foot"><a data-route href="?view=matches">История матчей</a></div>
  </section>`;
}

export function renderHeroFocus(entries, {picture, heroUrl, sample = false}) {
  const {games, heroes} = summarizeTrends(entries);
  const top = heroes[0];
  if (!top) return `<section class="wl-home-panel wl-hero-focus"><header class="wl-home-panel__head"><h2>Твои герои</h2></header><div class="wl-home__empty"><p>Здесь появится статистика героев из твоих матчей.</p></div><div class="wl-home-panel__foot"><a data-route href="?view=heroes">Каталог героев</a></div></section>`;
  const hero = top.entry;
  const key = stableHeroKey(hero);
  const played = (game) => stableHeroKey(game) === key;
  const chronological = games.slice().reverse();
  const blocks = Array.from({length: Math.ceil(chronological.length / 4)}, (_, index) => chronological.slice(index * 4, index * 4 + 4));
  const heroResults = top.games.filter(known);
  const focusStats = [
    {title: 'Процент побед', share: fraction(heroResults, wins), color: 'green', values: blocks.map((block) => fraction(block.filter(played).filter(known), wins))},
    {title: 'Частота выбора', share: fraction(games, played), color: 'blue', values: blocks.map((block) => fraction(block, played))},
  ];
  const sparkline = (stat) => stat.values.filter(Number.isFinite).length >= 2
    ? `<canvas class="wl-hero-focus__plot" data-values="${esc(JSON.stringify(stat.values))}" data-color="${stat.color}" role="img" aria-label="${stat.title} по группам из четырёх матчей, от ранних к поздним">${stat.title}: ${ratioText(stat.share)}</canvas>`
    : '<p class="wl-hero-focus__no-chart">Мало данных для графика</p>';
  return `<section class="wl-home-panel wl-hero-focus" aria-labelledby="wl-hero-focus-heading">
    <header class="wl-home-panel__head"><h2 id="wl-hero-focus-heading">${sample ? 'Герои в примере' : 'Твои герои'}</h2><span>${sample ? 'Seleri' : 'До 20 игр'}</span></header>
    <div class="wl-hero-focus__identity">${pic(hero, picture)}<div><strong>${esc(hero.hero)}</strong><span>Самый частый выбор</span></div><span class="wl-hero-focus__count">${top.games.length} / ${games.length}</span></div>
    ${focusStats.map((stat) => `<div class="wl-hero-focus__stat"><div><span>${stat.title}</span><strong>${ratioText(stat.share)}</strong></div>${sparkline(stat)}</div>`).join('')}
    <div class="wl-home-panel__foot"><a data-route href="${esc(heroUrl(hero.heroId))}">Статистика героя</a></div>
  </section>`;
}

function plotSparkline(canvas) {
  const values = JSON.parse(canvas.dataset.values);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (!width || !height) return;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  const color = canvas.dataset.color === 'green' ? '#68d99a' : '#47c5ef';
  const margin = 5;
  const x = (index) => margin + index * (width - margin * 2) / Math.max(1, values.length - 1);
  const y = (value) => height - margin - value * (height - margin * 2);
  ctx.strokeStyle = '#344149';
  ctx.setLineDash([3, 4]);
  ctx.beginPath(); ctx.moveTo(margin, y(.5)); ctx.lineTo(width - margin, y(.5)); ctx.stroke();
  ctx.setLineDash([]); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.5;
  let previous = false;
  ctx.beginPath();
  values.forEach((value, index) => {
    if (!Number.isFinite(value)) { previous = false; return; }
    if (previous) ctx.lineTo(x(index), y(value)); else ctx.moveTo(x(index), y(value));
    previous = true;
  });
  ctx.stroke();
  values.forEach((value, index) => {
    if (!Number.isFinite(value)) return;
    ctx.beginPath(); ctx.arc(x(index), y(value), 2.4, 0, Math.PI * 2); ctx.fill();
  });
}

export function mountDashboardCharts(container) {
  const canvases = [...container.querySelectorAll('.wl-hero-focus__plot')];
  const rail = container.querySelector('.wl-trends__rail');
  const prev = container.querySelector('.wl-trends__nav.prev');
  const next = container.querySelector('.wl-trends__nav.next');
  function updateRail() {
    if (!rail) return;
    prev.disabled = rail.scrollLeft <= 1;
    next.disabled = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 2;
  }
  function shift(event) {
    rail?.scrollBy({left: Number(event.currentTarget.dataset.wlTrendDir) * Math.max(100, rail.clientWidth * .78),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
  }
  prev?.addEventListener('click', shift);
  next?.addEventListener('click', shift);
  rail?.addEventListener('scroll', updateRail, {passive: true});
  const draw = () => { canvases.forEach(plotSparkline); updateRail(); };
  const size = typeof ResizeObserver === 'function' ? new ResizeObserver(draw) : null;
  canvases.forEach((canvas) => size?.observe(canvas));
  if (rail) size?.observe(rail);
  draw();
  return () => {
    size?.disconnect();
    prev?.removeEventListener('click', shift);
    next?.removeEventListener('click', shift);
    rail?.removeEventListener('scroll', updateRail);
  };
}
