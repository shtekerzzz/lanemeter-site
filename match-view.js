import {localArt} from './replay-assets.js';
import { renderMatchStats } from './match-stats.js';
import { renderSupportCoach } from './support-coach.js';

const number = new Intl.NumberFormat('ru-RU');
const compact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });

function html(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function asset(url) {
  return typeof url === 'string' && /^(https?:\/\/|\/(?!\/)|\.\/)/i.test(url) ? html(localArt(url)) : '';
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function integer(value) {
  if (value == null || value === '' || !Number.isSafeInteger(Number(value))) return null;
  return Number(value);
}

function stat(value) {
  return finite(value) ? number.format(value) : '—';
}

function clock(seconds) {
  if (!finite(seconds)) return '—';
  const whole = Math.trunc(Math.abs(seconds));
  return `${seconds < 0 ? '−' : ''}${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function sign(value) {
  return finite(value) ? `${value > 0 ? '+' : ''}${stat(value)}` : '—';
}

function playerName(player) {
  return player?.heroName || (player?.heroId ? `Герой ${player.heroId}` : 'Неизвестный герой');
}

function picture(url, className, alt = '') {
  const src = asset(url);
  return src ? `<img class="${className}" src="${src}" alt="${html(alt)}" decoding="async">` : '';
}

function compactItem(item, className, caption = '') {
  const name = item?.name || item?.key || (item?.id ? `#${item.id}` : '');
  if (!name) return '';
  return `<span class="ward-match__${className}" title="${html(name)}">${picture(item.image, 'ward-match__piece-image')}<span>${html(caption || name)}</span></span>`;
}

function hasCoordinates(point) {
  return finite(point?.x) && finite(point?.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
}

function pointStyle(point) {
  return `left:${point.x * 100}%;top:${point.y * 100}%`;
}

function closestAt(rows, time) {
  let closest = null;
  for (const row of rows) {
    if (finite(row.time) && (!closest || Math.abs(row.time - time) < Math.abs(closest.time - time))) closest = row;
  }
  return closest;
}

const eventTypes = {
  kill: 'Убийство', ward: 'Вард', objective: 'Объект', buyback: 'Выкуп', death: 'Смерть',
};

function eventName(event, players) {
  const actor = players.get(event.playerSlot);
  const target = players.get(event.targetSlot);
  if (event.type === 'kill' && actor && target) return `${playerName(actor)} убивает ${playerName(target)}`;
  if (event.type === 'death' && target) return `Погибает ${playerName(target)}`;
  if (event.type === 'buyback' && actor) return `${playerName(actor)} выкупается`;
  return event.label || eventTypes[event.type] || 'Событие';
}

function eventButton(event, players, selectedSlot, second) {
  const isDeath = ['kill', 'death'].includes(event.type) && event.targetSlot === selectedSlot;
  const kind = isDeath ? 'death' : event.type;
  const current = event.time === second;
  return `<button type="button" class="ward-match__event" data-at="${event.time}" ${current ? 'aria-current="true"' : ''}>
    <span class="ward-match__mono">${clock(event.time)}</span>
    <span><span class="ward-match__event-label">${html(eventName(event, players))}</span>
      <span class="ward-match__event-kind" data-kind="${html(kind)}">${html(eventTypes[kind] || 'Событие')}</span></span>
  </button>`;
}

const highlightLabels = { all: 'Все', fight: 'Драки', objective: 'Объекты', gold: 'Золото' };
const highlightKinds = { fight: 'Драка', objective: 'Объект', gold: 'Золото' };

function deathBalance(fight, players) {
  const rows = fight.players || [];
  if (!rows.length || rows.some((row) => !players.has(row.slot) || !finite(row.deaths))) return null;
  const totals = { radiant: 0, dire: 0 };
  for (const row of rows) {
    const side = players.get(row.slot).side;
    if (!Object.hasOwn(totals, side)) return null;
    totals[side] += row.deaths;
  }
  return totals.radiant + totals.dire === fight.deaths ? totals : null;
}

function goldSwings(timeline) {
  const interval = 120;
  const goldByTime = new Map(timeline.filter(({ gold }) => finite(gold)).map(({ time, gold }) => [time, gold]));
  const candidates = [];
  for (const [time, gold] of goldByTime) {
    const start = time - interval;
    if (!goldByTime.has(start) || !goldByTime.has(start + 60)) continue;
    const delta = gold - goldByTime.get(start);
    if (Math.abs(delta) >= 1500) candidates.push({ kind: 'gold', time, start, delta });
  }
  candidates.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.time - b.time);
  const strongest = [];
  for (const swing of candidates) {
    if (strongest.some((found) => swing.start < found.time && found.start < swing.time)) continue;
    strongest.push(swing);
    if (strongest.length === 4) break;
  }
  return strongest;
}

function highlightsFor(events, fights, timeline, maxTime) {
  const objectives = events.filter((event) => event.type === 'objective' && event.label &&
    !['Курьер убит', 'Строение разрушено'].includes(event.label));
  return [
    ...fights.map((fight) => ({ kind: 'fight', time: fight.start, fight })),
    ...objectives.map((event) => ({ kind: 'objective', time: event.time, event })),
    ...goldSwings(timeline.filter(({ time }) => time >= 0 && time <= maxTime)),
  ].filter(({ time }) => time >= 0 && time <= maxTime).sort((a, b) => a.time - b.time);
}

function highlightsPanel() {
  return `<section class="ward-match__panel ward-match__highlights" aria-labelledby="ward-match-highlights-title">
    <div class="ward-match__section-head"><h2 id="ward-match-highlights-title">Ключевые моменты</h2>
      <div class="ward-match__highlight-filters" role="group" aria-label="Тип ключевого момента">${Object.entries(highlightLabels).map(([key, label]) =>
        `<button type="button" data-highlight-filter="${key}" aria-controls="ward-match-highlights-list" aria-pressed="${key === 'all'}">${label}</button>`).join('')}</div>
    </div>
    <p class="ward-match__highlight-guide" data-ref="highlight-guide" role="status"></p>
    <ul class="ward-match__highlight-list" id="ward-match-highlights-list" data-ref="highlight-list"></ul>
  </section>`;
}

function highlightButton(row, players) {
  let title;
  let info;
  let score = '';
  if (row.kind === 'fight') {
    const deaths = deathBalance(row.fight, players);
    title = 'Командная драка';
    info = [finite(row.fight.end) ? `До ${clock(row.fight.end)}` : '', finite(row.fight.deaths) ? `Погибло ${stat(row.fight.deaths)}` : ''].filter(Boolean).join(' · ');
    if (deaths) score = `<span class="ward-match__highlight-score" title="Смерти в драке"><span data-side="radiant"><span class="sr-only">Смертей у Radiant </span>${stat(deaths.radiant)}</span> : <span data-side="dire"><span class="sr-only">смертей у Dire </span>${stat(deaths.dire)}</span></span>`;
  } else if (row.kind === 'objective') {
    const actor = players.get(row.event.playerSlot);
    title = row.event.label;
    info = actor ? playerName(actor) : '';
  } else {
    const side = row.delta > 0 ? 'radiant' : 'dire';
    title = row.delta > 0 ? 'Сдвиг в пользу Radiant' : 'Сдвиг в пользу Dire';
    info = `${clock(row.start)} – ${clock(row.time)}`;
    score = `<span class="ward-match__highlight-score" data-side="${side}">${sign(Math.abs(row.delta))}<span class="sr-only"> золота</span></span>`;
  }
  return `<li><button type="button" class="ward-match__highlight" data-at="${row.time}">
    <span class="ward-match__highlight-time ward-match__mono">${clock(row.time)}</span>
    <span class="ward-match__highlight-text"><span class="ward-match__highlight-title">${html(title)}</span>
      ${info ? `<span class="ward-match__highlight-info">${html(info)}</span>` : ''}</span>
    ${score}<span class="ward-match__highlight-kind" data-kind="${row.kind}">${highlightKinds[row.kind]}</span>
  </button></li>`;
}

function teamPanel(side, match, players, selectedSlot) {
  const headline = side === 'radiant' ? 'Radiant' : 'Dire';
  const team = side === 'radiant' ? match.radiantName : match.direName;
  const won = typeof match.radiantWin === 'boolean' && (side === 'radiant' ? match.radiantWin : !match.radiantWin);
  const members = players.filter((player) => player.side === side);
  return `<section class="ward-match__team" data-side="${side}" aria-label="${headline}">
    <div class="ward-match__team-title"><span>${headline}${team ? ` <span class="ward-match__team-name">· ${html(team)}</span>` : ''}</span>${won ? '<span class="ward-match__team-outcome">Победа</span>' : ''}</div>
    <div class="ward-match__roster" aria-label="Герои ${headline}">${members.map((player) => `
      <button type="button" class="ward-match__hero" data-hero="${player.slot}" aria-pressed="${player.slot === selectedSlot}" title="${html(playerName(player))}">
        <span class="ward-match__hero-portrait">${picture(player.heroImage, 'ward-match__hero-image')}</span>
        <span class="ward-match__hero-label">${html(playerName(player))}</span>
        <span class="ward-match__hero-score ward-match__mono">${stat(player.kills)}/${stat(player.deaths)}/${stat(player.assists)}</span>
      </button>`).join('')}</div></section>`;
}

function modeName(mode) {
  if (typeof mode === 'string' && !/^\d+$/.test(mode)) return mode;
  return ({ 1: 'All Pick', 2: 'Captains Mode', 3: 'Random Draft', 4: 'Single Draft', 5: 'All Random', 12: 'Least Played', 16: 'Captains Draft', 18: 'Ability Draft', 22: 'All Pick', 23: 'Turbo' })[mode] || '';
}

function dateName(value) {
  if (!value) return '';
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value);
  return Number.isNaN(date.valueOf()) ? '' : new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' }).format(date);
}

function inventoryRow(items, name) {
  if (!items) return '<span class="ward-match__muted">Нет данных</span>';
  return `<div class="ward-match__pieces" role="group" aria-label="${html(name)}">${items.map((item, index) => item
    ? compactItem(item, 'inventory-item')
    : `<span class="ward-match__slot-empty" title="Слот ${index + 1} пуст" aria-label="Слот ${index + 1} пуст">—</span>`).join('')}</div>`;
}

function aghanimRow(upgrades) {
  if (!upgrades?.length) return '<span class="ward-match__muted">Нет данных</span>';
  return `<div class="ward-match__upgrade-grid">${upgrades.map((upgrade) => {
    const state = upgrade.active === true ? 'Активен в конце' : upgrade.active === false ? 'Не активен в конце' : 'Статус неизвестен';
    return `<div class="ward-match__upgrade" data-active="${upgrade.active === true}">
      ${picture(upgrade.image, 'ward-match__piece-image')}
      <div><b>${html(upgrade.name)}</b><small>${state}</small></div>
      ${finite(upgrade.purchasedAt) ? `<button type="button" class="ward-match__upgrade-time ward-match__mono" data-at="${upgrade.purchasedAt}" aria-label="${html(`К покупке ${upgrade.name} в ${clock(upgrade.purchasedAt)}`)}" title="Время покупки">${clock(upgrade.purchasedAt)}</button>` : ''}
    </div>`;
  }).join('')}</div>`;
}

function damageColumn(name, sources) {
  const kinds = {ability: 'Способность', item: 'Предмет', attack: 'Обычные атаки и прочий урон', unknown: 'Тип источника не классифицирован'};
  const amount = sources?.reduce((sum, source) => sum + source.amount, 0) ?? 0;
  return `<div class="ward-match__damage-card">
    <div class="ward-match__damage-head"><h3>${name}</h3><strong class="ward-match__mono">${sources ? stat(amount) : '—'}</strong></div>
    ${amount > 0 ? `<ul class="ward-match__damage-list">${sources.map((source) => {
      const share = 100 * source.amount / amount;
      return `<li data-kind="${kinds[source.kind] ? source.kind : 'unknown'}">
        <div class="ward-match__damage-row">
          <span>${picture(source.image, 'ward-match__piece-image')}${html(source.name)}</span>
          <b class="ward-match__mono">${stat(source.amount)}</b>
        </div>
        <span class="ward-match__damage-track" aria-hidden="true"><span style="width:${share.toFixed(2)}%"></span></span>
        <small>${kinds[source.kind] || kinds.unknown} · ${stat(Math.round(share))}%</small>
      </li>`;
    }).join('')}</ul>` : `<p class="ward-match__muted">${sources ? 'Урон в журнале не зафиксирован.' : 'Источник не вернул боевой журнал.'}</p>`}
  </div>`;
}

function damagePanel(player) {
  return `<details class="ward-match__damage-breakdown">
    <summary>Урон по источникам${finite(player.heroDamage) ? ` · ${stat(player.heroDamage)} по героям` : ''}</summary>
    <p class="ward-match__damage-note">OpenDota распределяет урон по записям боевого журнала. Доля рассчитана от суммы показанных источников.</p>
    <div class="ward-match__damage-grid">
      ${damageColumn('Нанесено героям', player.damageDealt)}${damageColumn('Получено от героев', player.damageReceived)}
    </div>
  </details>`;
}

function itemThumb(item) {
  const src = asset(item.image);
  return src ? `<img class="ward-match__piece-image" src="${src}" alt="${html(item.name)}" decoding="async" loading="lazy">` : `<span>${html(item.name)}</span>`;
}

function equipmentTable(players, selectedSlot) {
  if (!players.length) return '';
  return `<section class="ward-match__panel ward-match__gear-panel" aria-labelledby="ward-match-gear">
    <h2 id="ward-match-gear">Предметы всех игроков</h2>
    <div class="ward-match__table-scroll" tabindex="0" aria-labelledby="ward-match-gear">
      <table class="ward-match__table ward-match__gear-table">
        <thead><tr><th scope="col">Герой</th><th scope="col">Инвентарь</th><th scope="col">Нейтральный слот</th><th scope="col">Aghanim</th><th scope="col">Урон героям</th></tr></thead>
        <tbody>${players.map((player) => {
          const inventory = player.inventory ?? player.items;
          const active = player.aghanim?.filter((item) => item.active === true);
          const upgradeInfo = active?.length ? active.map((item) => `<span title="${html(item.name)}">${itemThumb(item)}</span>`).join('') :
            player.aghanim?.every((item) => item.active === false) ? '—' : 'Нет данных';
          return `<tr>
            <th scope="row"><button type="button" class="ward-match__gear-hero" data-hero="${player.slot}" aria-pressed="${player.slot === selectedSlot}" aria-label="${html(`Открыть сборку ${playerName(player)}`)}">
              ${picture(player.heroImage, 'ward-match__lane-image')}${html(playerName(player))}
            </button></th>
            <td><div class="ward-match__gear-items">${inventory?.length ? inventory.map((item) => item
              ? `<span title="${html(item.name)}">${itemThumb(item)}</span>`
              : '<span class="ward-match__gear-empty" aria-label="Пустой слот">—</span>').join('') : 'Нет данных'}</div></td>
            <td><div class="ward-match__gear-items">${player.neutral || player.neutralEnhancement ?
              [player.neutral, player.neutralEnhancement].filter(Boolean).map((item) => `<span title="${html(item.name)}">${itemThumb(item)}</span>`).join('') :
              player.neutralKnown ? '—' : 'Нет данных'}</div></td>
            <td><div class="ward-match__gear-items">${upgradeInfo}</div></td>
            <td>${stat(player.heroDamage)}</td>
          </tr>`;
        }).join('')}</tbody>
      </table>
    </div>
  </section>`;
}

function buildPanel(player) {
  if (!player) return '<p class="ward-match__empty">Сборка героя недоступна.</p>';
  const inventory = player.inventory || (player.items?.length ? player.items : null);
  const purchases = (player.purchases || []).filter((item) => finite(item.time));
  const skills = player.skills || [];
  return `<header class="ward-match__build-title">
    ${picture(player.heroImage, 'ward-match__build-image')}
    <div><div class="ward-match__caption">Сборка героя${finite(player.role) ? ` · позиция ${player.role}` : ''}</div>
      <h2>${html(playerName(player))}</h2>${player.name ? `<span class="ward-match__player-name">${html(player.name)}</span>` : ''}</div>
    <div class="ward-match__player-stats"><span><b>${stat(player.kills)} / ${stat(player.deaths)} / ${stat(player.assists)}</b><small>K/D/A</small></span>
    <span><b>${stat(player.lastHits)} / ${stat(player.denies)}</b><small>Добивания / денаи</small></span><span><b>${stat(player.netWorth)}</b><small>Стоимость</small></span></div>
  </header>
  <div class="ward-match__build-grid">
    <div class="ward-match__equipment">
      <div><h3>Предметы в конце</h3>${inventoryRow(inventory, 'Основные предметы')}</div>
      ${player.backpack?.some(Boolean) ? `<div><h3>Рюкзак</h3>${inventoryRow(player.backpack, 'Предметы рюкзака')}</div>` : ''}
      <div><h3>Нейтральный слот</h3><div class="ward-match__pieces">
        ${player.neutral || player.neutralEnhancement ? [player.neutral, player.neutralEnhancement].map((item) => compactItem(item, 'inventory-item')).join('') : `<span class="ward-match__muted">${player.neutralKnown ? 'Пуст в конце матча' : 'Нет данных'}</span>`}
      </div>
      ${player.neutralHistory?.length ? `<details class="ward-match__skill-list"><summary>История нейтрального слота · ${player.neutralHistory.length}</summary>
        <div class="ward-match__purchase-list">${player.neutralHistory.map((entry) => `<button type="button" data-at="${entry.time}" class="ward-match__purchase"><span class="ward-match__mono">${clock(entry.time)}</span>${compactItem(entry.item, 'purchase-item')}${compactItem(entry.enhancement, 'purchase-item')}</button>`).join('')}</div>
      </details>` : ''}
      </div>
      <div><h3>Улучшения Aghanim</h3>${aghanimRow(player.aghanim)}</div>
    </div>
    <div><h3>Порядок прокачки</h3><div class="ward-match__pieces ward-match__skills">${skills.map((skill, index) => compactItem(skill, 'skill', String(index + 1))).join('') || '<span class="ward-match__muted">Нет данных</span>'}</div>
      ${skills.length ? `<details class="ward-match__skill-list"><summary>Список улучшений</summary><ol>${skills.map((skill) => `<li>${html(skill.name || skill.key || 'Нет названия')}${finite(skill.level) ? ` · ур. ${stat(skill.level)}` : ''}${finite(skill.time) ? ` · ${clock(skill.time)}` : ''}</li>`).join('')}</ol></details>` : ''}</div>
  </div>
  <details class="ward-match__purchases"><summary>Тайминги покупок${purchases.length ? ` · ${purchases.length}` : ''}</summary>
    ${purchases.length ? `<div class="ward-match__purchase-list">${purchases.map((item) => `<button type="button" data-at="${item.time}" class="ward-match__purchase"><span class="ward-match__mono">${clock(item.time)}</span>${compactItem(item, 'purchase-item')}</button>`).join('')}</div>` : '<p class="ward-match__empty">История покупок недоступна.</p>'}
  </details>
  ${damagePanel(player)}`;
}

function scoreboard(match, players, second, selectedSlot, allowSave) {
  const status = [match.series, modeName(match.mode), dateName(match.startedAt), match.patch ? `Патч ${match.patch}` : '', match.source].filter(Boolean);
  const dotabuff = /^\d{1,16}$/.test(String(match.id)) ? `https://www.dotabuff.com/matches/${match.id}` : '';
  return `<header class="ward-match__header">
    <div><div class="ward-match__caption">Разбор игры</div><h1>Матч <span class="ward-match__mono">#${html(match.id)}</span></h1></div>
    <div class="wl-match-header-tools"><div class="ward-match__meta">${status.map((value) => `<span>${html(value)}</span>`).join('')}</div>
    <div class="wl-match-external-actions"><button type="button" class="app-button moment-primary" data-share>Скопировать момент</button>${allowSave ? `<button type="button" class="app-button" data-ref="bookmark" aria-pressed="false">Сохранить момент</button><p role="status" data-ref="bookmark-status" hidden></p>` : ''}
    ${match.summarySource ? `<a class="app-button" href="${html(match.summarySource)}" target="_blank" rel="noopener noreferrer">Сводка STRATZ ↗</a>` : ''}${dotabuff ? `<a class="app-button" href="${dotabuff}" target="_blank" rel="noopener noreferrer">Dotabuff ↗</a>` : ''}</div><span class="ward-match__copy-status" role="status" data-ref="copy-status" hidden></span><input class="ward-match__copy-fallback" type="url" aria-label="Ссылка на момент" data-ref="copy-fallback" readonly hidden></div>
  </header>
  <div class="ward-match__scoreboard ward-match__panel">
    ${teamPanel('radiant', match, players, selectedSlot)}
    <div class="ward-match__score" aria-label="Radiant ${stat(match.radiantScore)}, Dire ${stat(match.direScore)}">
      <div class="ward-match__scoreline"><span data-side="radiant">${stat(match.radiantScore)}</span><span class="ward-match__score-separator">–</span><span data-side="dire">${stat(match.direScore)}</span></div>
      <span class="ward-match__duration" title="Длительность матча">${clock(match.duration)}</span>
    </div>
    ${teamPanel('dire', match, players, selectedSlot)}
  </div>
  <div class="ward-match__tabs" aria-label="Разделы матча"><button type="button" data-tab="overview">Ход матча</button><button type="button" data-tab="compare">Статистика</button><button type="button" data-tab="support">Игра на пятёрке</button></div>
  ${match.parsed === false ? '<p class="ward-match__availability" role="status">Подробный разбор пока недоступен. Доступны счёт и статистика игроков, полученные от источника.</p>' : ''}
  <details class="ward-match__panel ward-match__build" data-ref="build-details"><summary>Сборка и урон · <b data-ref="build-hero"></b></summary><div data-ref="build"></div></details>
  <div class="ward-match__overview" data-view="overview">
    <div class="ward-match__replay">
      <section class="ward-match__panel ward-match__map-panel">
        <div class="ward-match__section-head"><h2>Мини-карта</h2><span data-ref="map-status" class="ward-match__caption"></span></div>
        ${mapMarkup(match.mapImage, 'map')}
      </section>
      <section class="ward-match__panel ward-match__scrubber" aria-label="Шкала времени матча">
        <div class="ward-match__scrubber-actions">
          <button type="button" data-step="-30" title="На 30 секунд назад" aria-label="На 30 секунд назад">−30 c</button>
          <output class="ward-match__mono" data-ref="second">${clock(second)}</output>
          <button type="button" data-step="30" title="На 30 секунд вперёд" aria-label="На 30 секунд вперёд">+30 c</button>
          <button type="button" class="ward-match__share" data-share>Скопировать момент</button>
        </div>
        <input class="ward-match__slider" type="range" step="1" aria-label="Время матча" data-ref="scrub">
      </section>
      <section class="ward-match__panel ward-match__events-panel">
        <div class="ward-match__section-head"><h2>События</h2><span data-ref="event-range" class="ward-match__caption"></span></div>
        <div class="ward-match__death-nav" data-ref="death-nav"></div>
        <div class="ward-match__event-list" data-ref="event-list"></div>
      </section>
      <section class="ward-match__panel ward-match__chart-panel">
        <div class="ward-match__section-head"><h2>Преимущество команд</h2><div class="ward-match__chart-legend"><span data-series="gold">Золото <b data-ref="chart-gold">—</b></span><span data-series="xp">Опыт <b data-ref="chart-xp">—</b></span><span class="ward-match__chart-teams"><span data-side="radiant">+ Radiant</span><span data-side="dire">− Dire</span></span></div></div>
        <div class="ward-match__chart-zone" data-ref="chart-zone">
          <canvas data-ref="chart" aria-label="Изменение разницы в золоте и опыте со временем"></canvas>
          <span class="ward-match__chart-tooltip" data-ref="chart-tooltip" hidden></span>
        </div>
        <p class="ward-match__empty" data-ref="chart-unavailable" hidden>График преимущества недоступен.</p>
      </section>
    </div>
    ${highlightsPanel()}
  </div>
  <div class="ward-match__compare" data-view="compare" hidden><div data-ref="compare"></div>${equipmentTable(players, selectedSlot)}</div>
  <div class="ward-match__support" data-view="support" data-ref="support" hidden></div>`;
}

function mapMarkup(image, ref) {
  const src = asset(image);
  return `<div class="ward-match__map" data-ref="${ref}" ${src ? '' : 'data-unavailable'}>
    ${src ? `<img src="${src}" alt="Карта Dota 2" decoding="async" class="ward-match__map-image">` : ''}
    <span class="ward-match__map-missing">Карта недоступна</span><div class="ward-match__map-layer"></div>
  </div>`;
}

function laneHeatmap(image, player) {
  const density = (player?.laneDensity || []).map(([x, y, count]) => ({x, y, count}))
    .filter((point) => hasCoordinates(point) && finite(point.count) && point.count > 0);
  const src = asset(image);
  if (!src || !density.length) return '';
  const peak = Math.max(...density.map((point) => point.count));
  const samples = density.reduce((sum, point) => sum + point.count, 0);
  return `<figure class="ward-match__lane-density" data-side="${html(player.side)}">
    <div class="ward-match__map" data-ref="lane-map" role="img" aria-label="${html(`Тепловая карта лейнинга ${playerName(player)}`)}">
      <img src="${src}" alt="" decoding="async" loading="lazy" class="ward-match__map-image">
      <span class="ward-match__map-missing">Карта недоступна</span>
      <div class="ward-match__map-layer" aria-hidden="true">${density.map((point) => `<span style="${pointStyle(point)};opacity:${(.12 + .76 * Math.sqrt(point.count / peak)).toFixed(2)}"></span>`).join('')}</div>
    </div>
    <figcaption><h3>Тепловая карта лейнинга</h3><p>${html(playerName(player))} · до 10:00</p>
      <div class="ward-match__density-key" aria-hidden="true"><span>Реже</span><i></i><span>Чаще</span></div>
      <p>Показано ${stat(samples)} измерений позиции из OpenDota, включая время до старта.</p>
    </figcaption>
  </figure>`;
}

function wardLabel(ward) {
  return ward.type === 'sentry' ? 'Sentry Ward' : 'Observer Ward';
}

function laneRows(players, selected) {
  if (!selected?.lane || !['top', 'mid', 'bottom'].includes(selected.lane)) return [];
  return players.filter((player) => player.lane === selected.lane);
}

function laneStamp(player, time) {
  const row = closestAt(player?.laneSeries || [], time);
  return row?.time === time ? row : null;
}

function laneValue(row) {
  return finite(row?.netWorth) ? stat(row.netWorth) : '—';
}

function laneTable(players, selected, events, playerMap) {
  const lane = laneRows(players, selected);
  if (!lane.length) return '<p class="ward-match__empty">Источник не передал распределение игроков по линиям.</p>';
  const allyCore = lane.find((player) => player.side === selected.side && player.slot !== selected.slot && player.role === 1);
  const enemyCore = lane.find((player) => player.side !== selected.side && player.role === 3)
    || lane.find((player) => player.side !== selected.side && player.role === 1);
  const slots = new Set(lane.map((player) => player.slot));
  const moments = events.filter((event) => event.time >= 0 && event.time <= 600 && ['kill', 'death'].includes(event.type) && slots.has(event.targetSlot));
  const matchupDifference = (time, key) => {
    const ally = laneStamp(allyCore, time)?.[key];
    const enemy = laneStamp(enemyCore, time)?.[key];
    return finite(ally) && finite(enemy) ? ally - enemy : null;
  };
  const netWorth = [300, 600].map((time) => matchupDifference(time, 'netWorth'));
  const gold = [300, 600].map((time) => matchupDifference(time, 'gold'));
  const displayLane = { top: 'Верхняя', mid: 'Средняя', bottom: 'Нижняя' }[selected.lane];
  return `<p class="ward-match__muted">${displayLane} линия${allyCore ? ` · керри ${html(playerName(allyCore))}` : ''}${enemyCore ? ` · кор соперника ${html(playerName(enemyCore))}` : ''}</p>
    <div class="ward-match__table-scroll"><table class="ward-match__table"><thead><tr><th>Герой</th><th>Добивания 5:00</th><th>Стоимость 5:00</th><th>Добивания 10:00</th><th>Стоимость 10:00</th></tr></thead>
    <tbody>${lane.map((player) => {
      const five = laneStamp(player, 300);
      const ten = laneStamp(player, 600);
      return `<tr><th><span class="ward-match__lane-hero" data-side="${html(player.side)}">${picture(player.heroImage, 'ward-match__lane-image')}${html(playerName(player))}</span></th><td>${stat(five?.lastHits)}</td><td>${laneValue(five)}</td><td>${stat(ten?.lastHits)}</td><td>${laneValue(ten)}</td></tr>`;
    }).join('')}</tbody></table></div>
    <p class="ward-match__lane-diff">Разница стоимости коров <span>5:00 <b>${sign(netWorth[0])}</b></span><span>10:00 <b>${sign(netWorth[1])}</b></span></p>
    ${netWorth.some((value) => value == null) && gold.some(finite) ? `<p class="ward-match__lane-diff">Разница заработанного золота коров <span>5:00 <b>${sign(gold[0])}</b></span><span>10:00 <b>${sign(gold[1])}</b></span></p>` : ''}
    ${moments.length ? `<h3>Убийства и смерти до 10:00</h3><div class="ward-match__early-events">${moments.map((event) => eventButton(event, playerMap, selected.slot, null)).join('')}</div>` : ''}`;
}

const keyPurchases = new Set(['aeon_disk', 'aghanims_shard', 'arcane_boots', 'black_king_bar', 'blink', 'crimson_guard', 'force_staff', 'ghost', 'glimmer_cape', 'guardian_greaves', 'lotus_orb', 'mekansm', 'pavise', 'pipe', 'solar_crest', 'sphere', 'spirit_vessel', 'tranquil_boots', 'ultimate_scepter']);

function fightCards(fights, selected) {
  const rows = fights.map((fight, index) => ({ fight, index, player: fight.players?.find((entry) => entry.slot === selected?.slot) }))
    .filter(({ player }) => player && (player.participated || player.deaths > 0 || player.damage > 0 || player.healing > 0 || player.kills > 0 || player.assists > 0));
  if (!rows.length) return '<p class="ward-match__empty">Данные об участии героя в командных драках недоступны.</p>';
  return `<div class="ward-match__fights">${rows.map(({ fight, index, player }) => {
    const deaths = (player.deathTimes || []).filter(finite);
    const inventory = Array.isArray(player.itemsAtStart) ? player.itemsAtStart : null;
    const purchased = (selected.purchases || []).filter((item) => item.time <= fight.start && keyPurchases.has(item.key));
    const items = inventory?.length ? inventory : [...new Map(purchased.map((item) => [item.key, item])).values()];
    return `<article class="ward-match__fight" data-fight-row="${index}">
      <div class="ward-match__fight-main"><button class="ward-match__jump" data-at="${fight.start}" type="button">${clock(fight.start)} – ${clock(fight.end)}</button>
        <span>Урон <b>${stat(player.damage)}</b></span><span>Лечение <b>${stat(player.healing)}</b></span>
        <span>Смерти <b>${stat(player.deaths)}</b></span>${deaths.map((time) => `<button type="button" class="ward-match__jump" data-at="${time}">${clock(time)}</button>`).join('')}
        <button type="button" data-note-open="${index}">Добавить заметку</button></div>
      ${items.length ? `<div class="ward-match__pieces ward-match__fight-items"><span>${inventory?.length ? 'Предметы к началу' : 'Ключевые покупки к началу'}</span>${items.map((item) => compactItem(item, 'inventory-item')).join('')}</div>` : '<p class="ward-match__muted ward-match__fight-items">Предметы к началу драки не подтверждены.</p>'}
      <form class="ward-match__note" data-fight-note="${index}" hidden>
        <label>Заметка к ${clock(fight.start)}<textarea name="note" rows="2" maxlength="2000" required></textarea></label>
        <div><button type="submit" name="action" value="save">Сохранить заметку</button><button type="submit" name="action" value="queue">Сохранить и добавить задачу</button><span role="status"></span></div>
      </form>
    </article>`;
  }).join('')}</div>`;
}

export function renderMatchView(root, options) {
  const { match } = options;
  const players = Array.isArray(match.players) ? match.players : [];
  const playerMap = new Map(players.map((player) => [player.slot, player]));
  const requestedOwnSlot = integer(options.playerSlot ?? match.mySlot);
  const ownPlayer = playerMap.get(requestedOwnSlot) || (match.accountId == null ? null : players.find((player) => String(player.accountId) === String(match.accountId)));
  const events = (match.events || []).filter((event) => finite(event.time)).sort((a, b) => a.time - b.time);
  const wards = (match.wards || []).filter((ward) => finite(ward.time));
  const fights = (match.fights || []).filter((fight) => finite(fight.start));
  const timeline = (match.timeline || []).filter((point) => finite(point.time) && (finite(point.gold) || finite(point.xp))).sort((a, b) => a.time - b.time);
  const positions = (match.positions || []).filter((point) => finite(point.time));
  const itemTimes = players.flatMap((player) => [...(player.purchases || []), ...(player.neutralHistory || [])])
    .map((item) => item.time).filter(finite);
  const minTime = Math.max(-300, Math.min(0, ...events.map((event) => event.time), ...wards.map((ward) => ward.time), ...itemTimes));
  const maxTime = Math.max(0, Math.round(Number(match.duration) || 0));
  const highlights = highlightsFor(events, fights, timeline, maxTime);
  const clamp = (time) => Math.max(minTime, Math.min(maxTime, Math.round(time)));
  const initialHero = integer(options.hero);
  let slot = playerMap.has(initialHero) ? initialHero : (ownPlayer?.slot ?? players[0]?.slot ?? null);
  let second = clamp(integer(options.second) ?? 0);
  let tab = ['compare', 'support'].includes(options.tab) ? options.tab : 'overview';
  let highlightFilter = 'all';
  let wardFilter = 'mine';
  let focusedWard = null;
  let hoverTime = null;
  let chartWidth = 0;
  let chartHeight = 0;
  let copyTimer;
  let disposed = false;
  let clearCoach;

  const frame = document.createElement('section');
  frame.className = 'ward-match';
  frame.innerHTML = scoreboard(match, players, second, slot, Boolean(options.onToggleSaved));
  root.replaceChildren(frame);
  const ref = (name) => frame.querySelector(`[data-ref="${name}"]`);
  const scrub = ref('scrub');
  const canvas = ref('chart');
  const chartZone = ref('chart-zone');
  const tooltip = ref('chart-tooltip');
  const graph = canvas.getContext('2d');
  const matchStats = renderMatchStats(ref('compare'), {
    match, selectedSlot: slot, onPlayerSelect: (targetSlot) => setHero(targetSlot, false), onSeek: setTime,
  });
  const chartScale = Math.max(1, ...timeline.flatMap(({ gold, xp }) => [Math.abs(gold || 0), Math.abs(xp || 0)]));
  scrub.min = String(minTime);
  scrub.max = String(maxTime);
  scrub.disabled = maxTime === minTime;
  chartZone.hidden = !timeline.length || !graph;
  ref('chart-unavailable').hidden = !chartZone.hidden;

  function route() {
    return { second, hero: slot, tab };
  }

  function updateBookmark() {
    const button = ref('bookmark');
    if (!button) return;
    const saved = Boolean(options.isMatchSaved?.(match.id));
    button.setAttribute('aria-pressed', String(saved));
    button.textContent = saved ? 'Момент сохранён' : 'Сохранить момент';
    button.title = saved ? 'Убрать из сохранённых матчей' : 'Сохранить матч, таймкод и выбранного героя';
  }

  function toggleBookmark() {
    const status = ref('bookmark-status');
    if (!status) return;
    const player = playerMap.get(slot);
    const outcome = typeof match.radiantWin === 'boolean' && player
      ? (player.side === 'radiant') === match.radiantWin ? 'Победа' : 'Поражение' : '';
    try {
      const saved = options.onToggleSaved({id: match.id, ...route(), heroName: player?.heroName, heroImage: player?.heroImage,
        outcome, duration: match.duration, date: match.startedAt});
      updateBookmark();
      status.textContent = saved ? 'Матч и таймкод добавлены в сохранённое.' : 'Матч убран из сохранённого.';
    } catch {
      status.textContent = 'Не удалось сохранить изменение. Проверь доступ к хранилищу браузера.';
    }
    status.hidden = false;
  }

  function link() {
    if (options.shareUrl) return options.shareUrl(route());
    const url = new URL(window.location.href);
    url.searchParams.set('match', match.id);
    url.searchParams.set('t', second);
    if (slot != null) url.searchParams.set('hero', slot);
    url.searchParams.set('tab', tab);
    return url.href;
  }

  function updateMap() {
    const map = ref('map');
    const layer = map.querySelector('.ward-match__map-layer');
    const position = closestAt(positions, second);
    const markers = position && Math.abs(position.time - second) <= 30 ? (position.players || []).filter(hasCoordinates) : [];
    const localEvents = events.filter((event) => Math.abs(event.time - second) <= 30 && hasCoordinates(event));
    layer.innerHTML = markers.map((point) => {
      const player = playerMap.get(point.slot);
      return `<span class="ward-match__map-dot" data-side="${html(player?.side)}" ${point.slot === slot ? 'data-focused' : ''} style="${pointStyle(point)}" title="${html(playerName(player))}"></span>`;
    }).join('') + localEvents.map((event) => `<button type="button" data-at="${event.time}" class="ward-match__map-event" ${event.time === second ? 'aria-current="true"' : ''} style="${pointStyle(event)}" aria-label="${html(`${clock(event.time)} ${eventName(event, playerMap)}`)}" title="${html(`${clock(event.time)} ${eventName(event, playerMap)}`)}">${event.type === 'ward' ? '◇' : '×'}</button>`).join('');
    ref('map-status').textContent = map.hasAttribute('data-unavailable') ? '' : markers.length ? `Позиции · ${clock(position.time)}` : localEvents.length ? 'Координаты событий' : 'Нет координат в этом отрезке';
  }

  function updateEvents() {
    const around = events.filter((event) => Math.abs(event.time - second) <= 30);
    const deaths = events.filter((event) => ['kill', 'death'].includes(event.type) && event.targetSlot === slot);
    ref('event-range').textContent = `${clock(Math.max(minTime, second - 30))} – ${clock(Math.min(maxTime, second + 30))}`;
    ref('death-nav').innerHTML = deaths.length ? `<span>Смерти · ${html(playerName(playerMap.get(slot)))}</span><div>${deaths.map(event =>
      `<button type="button" data-at="${event.time}" aria-pressed="${event.time === second}" aria-label="Смерть ${html(playerName(playerMap.get(slot)))} на ${clock(event.time)}">${clock(event.time)}</button>`).join('')}</div>` : '';
    ref('event-list').innerHTML = around.length ? around.map((event) => eventButton(event, playerMap, slot, second)).join('') : `<p class="ward-match__empty">${events.length ? 'В этом отрезке нет событий.' : 'Хронология событий недоступна.'}</p>`;
  }

  function markActiveHighlight() {
    const list = ref('highlight-list');
    list.querySelector('[aria-current]')?.removeAttribute('aria-current');
    list.querySelector(`[data-at="${second}"]`)?.setAttribute('aria-current', 'true');
  }

  function updateHighlights() {
    const rows = highlightFilter === 'all' ? highlights : highlights.filter((row) => row.kind === highlightFilter);
    for (const button of frame.querySelectorAll('[data-highlight-filter]')) {
      button.setAttribute('aria-pressed', String(button.dataset.highlightFilter === highlightFilter));
    }
    const guide = ref('highlight-guide');
    guide.textContent = rows.length
      ? highlightFilter === 'gold' ? 'Сильнейшие сдвиги разницы в золоте за две минуты. Метка ведёт к концу отрезка.'
        : 'Выберите момент, чтобы открыть его на шкале.'
      : highlights.length ? 'Моменты этого типа не найдены.' : 'В данных матча нет ключевых моментов.';
    ref('highlight-list').innerHTML = rows.map((row) => highlightButton(row, playerMap)).join('');
    markActiveHighlight();
  }

  function graphBox() {
    return { left: 41, right: Math.max(42, chartWidth - 13), top: 11, bottom: Math.max(12, chartHeight - 22) };
  }

  function plotX(time, box) {
    return box.left + Math.min(1, Math.max(0, time / Math.max(1, maxTime))) * (box.right - box.left);
  }

  function plotY(value, box) {
    return box.top + (1 - value / chartScale) * (box.bottom - box.top) / 2;
  }

  function drawChart() {
    if (chartZone.hidden || !chartWidth || !chartHeight) return;
    const box = graphBox();
    graph.clearRect(0, 0, chartWidth, chartHeight);
    graph.font = '11px ui-monospace, Consolas, monospace';
    graph.textBaseline = 'middle';
    const axisMarks = [-1, -0.5, 0, 0.5, 1];
    for (const fraction of axisMarks) {
      const y = plotY(fraction * chartScale, box);
      graph.strokeStyle = fraction === 0 ? '#4b5965' : '#26333c';
      graph.lineWidth = 1;
      graph.beginPath();
      graph.moveTo(box.left, y);
      graph.lineTo(box.right, y);
      graph.stroke();
      if (fraction === 0 || Math.abs(fraction) === 1) {
        graph.fillStyle = '#a3afb7';
        graph.fillText(compact.format(fraction * chartScale), 0, y);
      }
    }
    const timeStep = maxTime > 3600 ? 900 : maxTime > 1800 ? 600 : 300;
    for (let time = 0; time <= maxTime; time += timeStep) {
      const x = plotX(time, box);
      graph.fillStyle = '#a3afb7';
      graph.fillText(clock(time), Math.min(x, box.right - 30), box.bottom + 15);
    }
    for (const [key, color] of [['gold', '#d7ad66'], ['xp', '#6acac0']]) {
      graph.strokeStyle = color;
      graph.lineWidth = 2;
      graph.beginPath();
      let started = false;
      for (const point of timeline) {
        if (!finite(point[key])) { started = false; continue; }
        const x = plotX(point.time, box);
        const y = plotY(point[key], box);
        if (started) graph.lineTo(x, y);
        else { graph.moveTo(x, y); started = true; }
      }
      graph.stroke();
    }
    const markTime = hoverTime ?? second;
    const marked = plotX(markTime, box);
    graph.lineWidth = 1;
    graph.strokeStyle = '#dce8ee';
    graph.beginPath();
    graph.moveTo(marked, box.top);
    graph.lineTo(marked, box.bottom);
    graph.stroke();
    const current = markTime >= 0 ? closestAt(timeline, markTime) : null;
    for (const [key, color] of [['gold', '#d7ad66'], ['xp', '#6acac0']]) {
      if (!finite(current?.[key])) continue;
      graph.fillStyle = color;
      graph.beginPath();
      graph.arc(plotX(current.time, box), plotY(current[key], box), 3.4, 0, Math.PI * 2);
      graph.fill();
    }
  }

  function resizeChart() {
    if (chartZone.hidden || tab !== 'overview') return;
    chartWidth = chartZone.clientWidth;
    chartHeight = chartZone.clientHeight;
    if (!chartWidth || !chartHeight) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(chartWidth * dpr);
    canvas.height = Math.round(chartHeight * dpr);
    graph.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawChart();
  }

  function updateTime() {
    scrub.value = String(second);
    scrub.setAttribute('aria-valuetext', clock(second));
    ref('second').textContent = clock(second);
    const current = second >= 0 ? closestAt(timeline, second) : null;
    ref('chart-gold').textContent = sign(current?.gold);
    ref('chart-xp').textContent = sign(current?.xp);
    updateMap();
    updateEvents();
    markActiveHighlight();
    drawChart();
  }

  function visibleWards() {
    const player = playerMap.get(slot);
    if (!player) return [];
    return wards.filter((ward) => {
      if (wardFilter === 'mine') return ward.playerSlot === player.slot;
      return ward.side && (wardFilter === 'team' ? ward.side === player.side : ward.side !== player.side);
    }).sort((a, b) => a.time - b.time);
  }

  function watchMapImage(map) {
    const image = map?.querySelector('img');
    if (!image) return;
    const unavailable = () => {
      map.setAttribute('data-unavailable', '');
      if (map === ref('map')) ref('map-status').textContent = '';
    };
    image.addEventListener('error', unavailable, { once: true });
    if (image.complete && !image.naturalWidth) unavailable();
  }

  function updateWards() {
    const map = ref('ward-map');
    if (!map) return;
    const rows = visibleWards();
    const focused = rows.find((ward) => String(ward.id) === focusedWard);
    for (const button of frame.querySelectorAll('[data-ward-filter]')) button.setAttribute('aria-pressed', String(button.dataset.wardFilter === wardFilter));
    map.querySelector('.ward-match__map-layer').innerHTML = rows.filter(hasCoordinates).map((ward) => `
      <button type="button" data-ward="${html(ward.id)}" class="ward-match__ward-dot" data-kind="${html(ward.type)}" ${ward === focused ? 'aria-current="true"' : ''} style="${pointStyle(ward)}" title="${wardLabel(ward)} · ${clock(ward.time)}" aria-label="${wardLabel(ward)} · ${clock(ward.time)}"></button>`).join('');
    ref('ward-list').innerHTML = rows.length ? rows.map((ward) => `<button class="ward-match__ward-entry" type="button" data-ward="${html(ward.id)}" ${ward === focused ? 'aria-current="true"' : ''}><span class="ward-match__ward-key" data-kind="${html(ward.type)}"></span><span>${wardLabel(ward)}</span><span class="ward-match__mono">${clock(ward.time)}</span></button>`).join('') : '<p class="ward-match__empty">Варды по этому фильтру недоступны.</p>';
    const destroyer = focused?.destroyedBy || (focused?.destroyedBySlot != null && playerMap.has(focused.destroyedBySlot) ? playerName(playerMap.get(focused.destroyedBySlot)) : '');
    ref('ward-detail').innerHTML = focused ? `<h3>${wardLabel(focused)}</h3><p>Установка <b>${clock(focused.time)}</b> · Простаял <b>${clock(focused.duration)}</b>${finite(focused.destroyedAt) ? ` · Снят <b>${clock(focused.destroyedAt)}</b>` : ''}</p>${destroyer ? `<p>Снял ${html(destroyer)}</p>` : ''}<button type="button" data-at="${focused.time}">К моменту установки</button>` : '';
  }

  function updateSupport() {
    clearCoach?.();
    const player = playerMap.get(slot);
    const sourceName = ownPlayer?.slot === slot ? 'Ваш герой' : 'Выбранный герой';
    ref('support').innerHTML = `<div class="ward-match__support-caption">${player ? `${sourceName} · <b>${html(playerName(player))}</b>${finite(player.role) ? ` · позиция ${player.role}` : ''}` : 'Данные игрока недоступны'}</div>
      <section class="ward-match__panel ward-match__support-panel"><h2>Линия</h2>${laneTable(players, player, events, playerMap)}${laneHeatmap(match.mapImage, player)}</section>
      <section class="ward-match__panel ward-match__support-panel"><h2>Обзор</h2>
        <div class="ward-match__ward-filters" aria-label="Показывать варды"><button type="button" data-ward-filter="mine">Мои варды</button><button type="button" data-ward-filter="team">Вся команда</button><button type="button" data-ward-filter="enemy">Противник</button></div>
        <div class="ward-match__ward-grid">${mapMarkup(match.mapImage, 'ward-map')}<div><div class="ward-match__ward-detail" data-ref="ward-detail"></div><div class="ward-match__ward-list" data-ref="ward-list"></div></div></div>
      </section>
      <section class="ward-match__panel ward-match__support-panel"><h2>Командные драки</h2>${fightCards(fights, player)}</section>
      <div data-ref="coach"></div>`;
    watchMapImage(ref('ward-map'));
    watchMapImage(ref('lane-map'));
    updateWards();
    clearCoach = renderSupportCoach(ref('coach'), {match, player, onSeek: setTime,
      onCreateNote: options.onCreateNote, onQueueNote: options.onQueueNote});
  }

  function updateTabs() {
    for (const button of frame.querySelectorAll('[data-tab]')) {
      button.setAttribute('aria-pressed', String(button.dataset.tab === tab));
    }
    for (const panel of frame.querySelectorAll('[data-view]')) panel.hidden = panel.dataset.view !== tab;
    if (tab === 'support') updateSupport();
    else {
      clearCoach?.();
      clearCoach = null;
      if (tab === 'overview') resizeChart();
    }
  }

  function updateHero() {
    for (const button of frame.querySelectorAll('[data-hero]')) button.setAttribute('aria-pressed', String(Number(button.dataset.hero) === slot));
    const player = playerMap.get(slot);
    matchStats?.setSelectedSlot(slot);
    ref('build-hero').textContent = player ? playerName(player) : 'Нет данных';
    ref('build').innerHTML = buildPanel(player);
    if (tab === 'support') updateSupport();
    updateTime();
  }

  function setHero(targetSlot, openBuild = true) {
    if (!playerMap.has(targetSlot)) return;
    slot = targetSlot;
    focusedWard = null;
    updateHero();
    if (openBuild) ref('build-details').open = true;
    options.onRouteChange?.(route());
  }

  function setTime(value, stayInTab = false) {
    if (!finite(value)) return;
    second = clamp(value);
    if (tab !== 'overview' && !stayInTab) {
      tab = 'overview';
      updateTabs();
      scrub.focus({ preventScroll: true });
      scrub.scrollIntoView?.({ block: 'nearest' });
    }
    ref('copy-fallback').hidden = true;
    updateTime();
    options.onRouteChange?.(route());
  }

  async function copyMoment() {
    const url = link();
    const fallback = ref('copy-fallback');
    const status = ref('copy-status');
    clearTimeout(copyTimer);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(url);
      if (disposed) return;
      status.textContent = 'Ссылка скопирована';
      fallback.hidden = true;
    } catch {
      if (disposed) return;
      fallback.value = url;
      fallback.hidden = false;
      fallback.focus();
      fallback.select();
      let copied = false;
      try { copied = Boolean(document.execCommand?.('copy')); } catch { /* Use the selected link. */ }
      status.textContent = copied ? 'Ссылка скопирована' : 'Скопируйте выделенную ссылку';
      if (copied) {
        fallback.hidden = true;
        frame.querySelector('[data-share]').focus();
      }
    }
    status.hidden = false;
    copyTimer = setTimeout(() => { status.hidden = true; }, 2500);
  }

  async function saveFightNote(event) {
    const form = event.target.closest('[data-fight-note]');
    if (!form) return;
    event.preventDefault();
    const fight = fights[Number(form.dataset.fightNote)];
    const textarea = form.elements.namedItem('note');
    const text = textarea.value.trim();
    if (!fight || !text) { textarea.focus(); return; }
    const player = playerMap.get(slot);
    const queue = event.submitter?.value === 'queue';
    const save = queue ? options.onQueueNote : options.onCreateNote;
    const status = form.querySelector('[role="status"]');
    const buttons = [...form.querySelectorAll('button')];
    if (!save) { status.textContent = 'Журнал заметок недоступен'; return; }
    buttons.forEach((button) => { button.disabled = true; });
    try {
      await save({ matchId: match.id, time: fight.start, playerSlot: player?.slot ?? null, heroId: player?.heroId ?? null, text });
      textarea.value = '';
      status.textContent = queue ? 'Заметка сохранена, задача добавлена' : 'Заметка сохранена';
    } catch {
      status.textContent = 'Не удалось сохранить заметку. Попробуйте ещё раз.';
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  function handleClick(event) {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.closest('[data-ref="compare"], [data-ref="coach"]')) return;
    const { hero, tab: targetTab, at, step, highlightFilter: targetFilter, wardFilter: filter, ward, noteOpen } = button.dataset;
    if (hero !== undefined) {
      setHero(Number(hero));
      if (button.classList.contains('ward-match__gear-hero')) {
        const summary = ref('build-details').querySelector('summary');
        summary.focus({preventScroll: true});
        summary.scrollIntoView?.({block: 'nearest'});
      }
    } else if (targetTab && targetTab !== tab) {
      tab = targetTab;
      updateTabs();
      options.onRouteChange?.(route());
    } else if (at !== undefined && finite(Number(at))) {
      setTime(Number(at));
      if (button.classList.contains('ward-match__highlight')) {
        scrub.focus({ preventScroll: true });
        scrub.scrollIntoView?.({ block: 'nearest' });
      } else if (!button.isConnected) scrub.focus({ preventScroll: true });
    } else if (step !== undefined) setTime(second + Number(step), true);
    else if (targetFilter && targetFilter !== highlightFilter && Object.hasOwn(highlightLabels, targetFilter)) {
      highlightFilter = targetFilter;
      updateHighlights();
    }
    else if (button.hasAttribute('data-share')) void copyMoment();
    else if (button.dataset.ref === 'bookmark') toggleBookmark();
    else if (filter) { wardFilter = filter; focusedWard = null; updateWards(); }
    else if (ward !== undefined) {
      focusedWard = ward;
      const selectedWard = visibleWards().find(row => String(row.id) === ward);
      if (selectedWard) setTime(selectedWard.time, true);
      updateWards();
      [...frame.querySelectorAll('.ward-match__ward-entry')].find((entry) => entry.dataset.ward === ward)?.focus({ preventScroll: true });
    } else if (noteOpen !== undefined) {
      const form = frame.querySelector(`[data-fight-note="${Number(noteOpen)}"]`);
      form.hidden = !form.hidden;
      if (!form.hidden) form.querySelector('textarea').focus();
    }
  }

  function eventChartTime(event) {
    const bounds = canvas.getBoundingClientRect();
    const box = graphBox();
    const fraction = (event.clientX - bounds.left - box.left) / (box.right - box.left);
    return clamp(Math.max(0, fraction) * maxTime);
  }

  frame.addEventListener('click', handleClick);
  frame.addEventListener('submit', saveFightNote);
  scrub.addEventListener('input', () => setTime(Number(scrub.value), true));
  canvas.addEventListener('click', (event) => setTime(eventChartTime(event), true));
  canvas.addEventListener('pointermove', (event) => {
    hoverTime = eventChartTime(event);
    const point = closestAt(timeline, hoverTime);
    if (!point) return;
    tooltip.textContent = `${clock(point.time)} · Золото ${sign(point.gold)} · Опыт ${sign(point.xp)}`;
    tooltip.style.left = `${Math.max(0, Math.min(chartWidth - 225, plotX(hoverTime, graphBox())))}px`;
    tooltip.hidden = false;
    drawChart();
  });
  canvas.addEventListener('pointerleave', () => { hoverTime = null; tooltip.hidden = true; drawChart(); });
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resizeChart) : null;
  observer?.observe(chartZone);
  watchMapImage(ref('map'));
  updateHighlights();
  updateTabs();
  updateHero();
  updateBookmark();
  window.addEventListener('storage', updateBookmark);

  return () => {
    disposed = true;
    clearTimeout(copyTimer);
    observer?.disconnect();
    clearCoach?.();
    matchStats?.destroy();
    window.removeEventListener('storage', updateBookmark);
    frame.remove();
  };
}
