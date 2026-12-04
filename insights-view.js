import { indexDraftMatches, renderDraftSimulator } from './draft-premium.js?v=13';

const valveImages = 'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes';
const fallbackHeroes = [
  [1, 'Anti-Mage', 'antimage'], [2, 'Axe', 'axe'], [6, 'Drow Ranger', 'drow_ranger'],
  [7, 'Earthshaker', 'earthshaker'], [8, 'Juggernaut', 'juggernaut'],
  [11, 'Shadow Fiend', 'nevermore'], [15, 'Razor', 'razor'], [16, 'Sand King', 'sand_king'],
  [18, 'Sven', 'sven'], [21, 'Windranger', 'windrunner'], [22, 'Zeus', 'zuus'],
  [23, 'Kunkka', 'kunkka'], [26, 'Lion', 'lion'], [28, 'Slardar', 'slardar'],
  [41, 'Faceless Void', 'faceless_void'], [42, 'Wraith King', 'skeleton_king'],
  [44, 'Phantom Assassin', 'phantom_assassin'], [48, 'Luna', 'luna'],
  [54, 'Lifestealer', 'life_stealer'], [64, 'Jakiro', 'jakiro'], [67, 'Spectre', 'spectre'],
  [70, 'Ursa', 'ursa'], [87, 'Disruptor', 'disruptor'], [93, 'Slark', 'slark'],
  [94, 'Medusa', 'medusa'], [100, 'Tusk', 'tusk'], [104, 'Legion Commander', 'legion_commander'],
  [109, 'Terrorblade', 'terrorblade'], [114, 'Monkey King', 'monkey_king'],
  [119, 'Dark Willow', 'dark_willow'], [123, 'Hoodwink', 'hoodwink'],
  [129, 'Mars', 'mars'], [131, 'Ringmaster', 'ringmaster']
];
const draftPool = new Map([
  [64, 'Замедление и контроль по площади. Подходит, чтобы удерживать противников в зоне урона керри и давить вышку.'],
  [87, 'Возвращает отступающих героев через Glimpse. Подходит, если керри может быстро добить изолированную цель.'],
  [131, 'Помогает пережить фокус с Escape Act. Подходит керри, которому нужно время, чтобы выйти из опасной позиции.'],
  [26, 'Два способа прервать противника и быстрый урон по одной цели. Подходит керри, готовому развить ранний контроль.'],
  [21, 'Shackleshot даёт долгий контроль при хорошей позиции. Подходит, если керри может атаковать цель во время связки.'],
  [123, 'Дальний контроль рядом с деревьями. Подходит, если нужно ловить соперников на краю линии или из тумана.']
]);
const rankNames = ['Все рейтинги', 'Рекрут', 'Страж', 'Рыцарь', 'Герой', 'Легенда', 'Властелин', 'Божество', 'Титан'];
const integer = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const pluralGames = new Intl.PluralRules('ru-RU');
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const fullDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Krasnoyarsk' });
const DAY = 86400000;
const currentPatches = [
  { name: '7.42', date: '2026-11-18T21:28:07.019Z' },
  { name: '7.41', date: '2026-03-24T00:50:59.580Z' },
  { name: '7.40', date: '2025-12-16T00:50:40.281Z' }
];

const finite = (value) => value !== '' && value != null && Number.isFinite(Number(value)) ? Number(value) : null;
const display = (value) => value == null ? '—' : integer.format(value);
const percentage = (value) => value == null ? '—' : `${decimal.format(value)}%`;
const signed = (value, formatter = integer) => value == null ? '—' : `${value > 0 ? '+' : ''}${formatter.format(value)}`;
const magnitude = (value) => value == null ? '—' : `${Math.floor(Math.abs(value) / 60)}:${String(Math.floor(Math.abs(value) % 60)).padStart(2, '0')}`;
const signedTime = (value) => value == null ? '—' : `${value < 0 ? '−' : value > 0 ? '+' : ''}${magnitude(value)}`;
const games = (count) => `${display(count)} ${{ one: 'игра', few: 'игры', many: 'игр' }[pluralGames.select(count)] ?? 'игры'}`;
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const idOf = (match) => String(match?.externalId ?? match?.matchId ?? match?.match_id ?? match?.id ?? '');
const mean = (rows) => rows.length ? rows.reduce((sum, row) => sum + row.value, 0) / rows.length : null;
const trimmed = (value) => String(value ?? '').trim();

function stamp(value) {
  if (value == null || value === '') return NaN;
  const numeric = finite(value);
  return numeric == null ? Date.parse(value) : numeric < 10 ** 12 ? numeric * 1000 : numeric;
}

function matchTime(match) {
  return stamp(match.startedAt ?? match.startTime ?? match.start_time ?? match.date ?? match.createdAt);
}

function forPlayer(match, accountId, journal = match) {
  const players = Array.isArray(match.players) ? match.players : [];
  return (accountId != null ? players.find((player) => String(player.accountId ?? '') === String(accountId)) : null) ??
    players.find(player => Number.isInteger(journal.slot) && player.slot === journal.slot) ??
    players.find(player => journal.heroId != null && Number(journal.heroId) === player.heroId) ??
    match.me ?? match.player ?? match.perspective ?? players.find((player) => player.isMe === true) ?? match;
}

function personalOutcome(match, player) {
  const value = match.win ?? match.won ?? match.isVictory ?? player.win ?? player.isVictory;
  if (typeof value === 'boolean') return value;
  const outcome = String(match.result ?? match.outcome ?? '').toLowerCase();
  if (['win', 'victory', 'won', 'победа', 'w'].includes(outcome)) return true;
  if (['loss', 'lose', 'defeat', 'lost', 'поражение', 'l'].includes(outcome)) return false;
  const radiantWin = match.radiantWin ?? match.radiant_win;
  if (typeof radiantWin === 'boolean') {
    if (player.side === 'radiant' || player.side === 'dire') return radiantWin === (player.side === 'radiant');
    const slot = finite(player.player_slot ?? player.slot);
    if (slot != null) return radiantWin === (slot < 128);
  }
  return null;
}

function heroCatalog(heroes) {
  const catalog = new Map(fallbackHeroes.map(([id, name, key]) => [id, { id, name, key, image: `${valveImages}/${key}.png` }]));
  const entries = heroes instanceof Map ? heroes.entries() : Object.entries(heroes ?? {});
  for (const [index, hero] of entries) {
    const id = finite(hero?.id ?? hero?.hero_id ?? index);
    if (!id) continue;
    const key = String(hero.key ?? hero.shortName ?? hero.name ?? '').replace(/^npc_dota_hero_/, '');
    catalog.set(id, {
      id,
      key: key || catalog.get(id)?.key,
      name: hero.localized_name ?? hero.localizedName ?? hero.displayName ?? hero.name ?? catalog.get(id)?.name ?? `Герой ${id}`,
      image: hero.image ?? hero.heroImage ?? (hero.img ? `https://cdn.cloudflare.steamstatic.com${hero.img}` : catalog.get(id)?.image ?? `${valveImages}/${key}.png`)
    });
  }
  return catalog;
}

function heroArt(hero, className = '') {
  const url = String(hero?.image ?? hero?.heroImage ?? '');
  return url.startsWith('https://') || (/^\/(?!\/)/.test(url))
    ? `<img class="ins-hero-art ${className}" src="${escape(url)}" width="60" height="35" alt="" loading="lazy">` : '';
}

function patchOptions(input) {
  const values = Array.isArray(input) ? input : Object.values(input ?? {});
  const patches = new Map();
  for (const patch of [...currentPatches, ...values]) {
    const name = trimmed(patch?.name ?? patch?.patch ?? patch?.label);
    const start = stamp(patch?.date ?? patch?.startedAt ?? patch?.startTime);
    if (name && Number.isFinite(start)) patches.set(name, { name, start });
  }
  return [...patches.values()].sort((a,b) => b.start - a.start);
}

function sampleCell(sample) {
  if (!sample || !Number.isFinite(sample.matches)) return '<small class="ins-muted">—</small>';
  const count = sample.matches;
  const value = count > 0 && Number.isFinite(sample.wins) ? percentage(sample.wins / count * 100) : '—';
  return `<span class="ins-sample"><strong>${value}</strong><small>${count > 0 && count < 10 ? 'Всего ' : ''}${games(count)} · ${sample.patch ? `патч ${escape(sample.patch)}` : 'патч неизвестен'} · ${escape(sample.rank || 'ранг неизвестен')}</small></span>`;
}

function localHeroStats(matches, catalog, accountId) {
  const values = new Map([...draftPool].map(([id]) => [id, { matches: 0, resolved: 0, wins: 0 }]));
  for (const match of matches) {
    const player = forPlayer(match, accountId);
    const heroId = finite(player.heroId ?? player.hero_id ?? match.heroId) ??
      [...catalog.values()].find((hero) => hero.name.toLowerCase() === trimmed(player.heroName ?? player.hero ?? match.hero).toLowerCase())?.id;
    const sample = values.get(heroId);
    if (!sample) continue;
    const won = personalOutcome(match, player);
    sample.matches++;
    if (won != null) {
      sample.resolved++;
      if (won) sample.wins++;
    }
  }
  return values;
}

function selector(id, name, catalog) {
  const options = [...catalog.values()].sort((a,b) => a.name.localeCompare(b.name, 'en'));
  return `<label class="ins-field" for="${id}"><span>${name}</span><select id="${id}" name="${id}">
    <option value="">Выбрать героя</option>${options.map((hero) => `<option value="${hero.id}">${escape(hero.name)}</option>`).join('')}
  </select></label>`;
}

export function renderDraft(host, options = {}) {
  if (options.lane) {
    host.innerHTML = '<header class="page-heading"><div><span class="over-label">Позиция 5 / Драфт</span><h1>Кого взять?</h1></div><a class="app-button" data-route href="?view=draft">Тренажёр драфта</a></header><div data-line-draft></div>';
    return renderLineDraft(host.querySelector('[data-line-draft]'), options);
  }
  const { heroes, patches, getDraftStats } = options;
  const source = getDraftStats ?? defaultDraftStats;
  return renderDraftSimulator(host, {
    catalog: heroCatalog(heroes),
    patches: patchOptions(patches).slice(0, 3),
    rankNames,
    source: (query) => source({ ...query, patches }),
    mountLine: (target) => renderLineDraft(target, options)
  });
}

function renderLineDraft(host, { heroes, patches, accountId, matches = [], getDraftStats } = {}) {
  const catalog = heroCatalog(heroes);
  const versions = patchOptions(patches).slice(0, 1);
  const personal = localHeroStats(matches, catalog, accountId);
  const source = getDraftStats ?? defaultDraftStats;
  let revision = 0;
  host.innerHTML = `<section class="ins-view" aria-label="Сравнение героев на линии">
    <section class="ins-panel"><form class="ins-draft-form">
      ${selector('ins-carry', 'Мой керри', catalog)}
      ${selector('ins-enemy-one', 'Соперник на линии', catalog)}
      ${selector('ins-enemy-two', 'Второй соперник', catalog)}
      <label class="ins-field" for="ins-patch"><span>Патч</span><select id="ins-patch" name="ins-patch">
        ${versions.map((patch) => `<option>${escape(patch.name)}</option>`).join('')}
      </select></label>
      <label class="ins-field" for="ins-rank"><span>Средний ранг матча</span><select id="ins-rank" name="ins-rank">
        ${rankNames.map((name, id) => `<option value="${id}">${name}</option>`).join('')}
      </select></label>
      <button type="submit" class="ins-button ins-button-primary">Сравнить героев</button>
    </form><p class="ins-draft-status" role="status" aria-live="polite">Выбери керри или соперника, чтобы собрать выборку.</p></section>
    <section class="ins-panel ins-draft-results"><div class="ins-section-label"><h2>Мой пул</h2><span>Рейтинговые матчи</span></div><div class="ins-scroll"></div></section>
    <section class="ins-panel"><div class="ins-section-label"><h2>Моя статистика</h2><span>Матчи из журнала</span></div>
      <div class="ins-scroll"><table class="ins-table ins-personal-table"><thead><tr><th scope="col">Герой</th><th scope="col">Матчи</th><th scope="col">Винрейт</th><th scope="col">Данные выборки</th></tr></thead>
      <tbody>${[...draftPool].map(([id]) => {
        const hero = catalog.get(id);
        const sample = personal.get(id);
        return `<tr><th scope="row">${heroArt(hero)}<span>${escape(hero.name)}</span></th><td>${games(sample.matches)}</td>
          <td>${sample.resolved ? percentage(sample.wins / sample.resolved * 100) : '—'}</td><td class="ins-muted">${sample.resolved ? `${sample.resolved < 10 ? 'Всего ' : ''}${games(sample.resolved)} с исходом · все патчи и ранги журнала` : 'Исходы пока не записаны'}</td></tr>`;
      }).join('')}</tbody></table></div></section>
  </section>`;
  const form = host.querySelector('form');
  const status = host.querySelector('[role="status"]');
  const results = host.querySelector('.ins-draft-results .ins-scroll');
  function showRows(data, enemyIds = []) {
    const enemies = enemyIds.map((id) => catalog.get(id)?.name ?? `Герой ${id}`);
    results.innerHTML = `<table class="ins-table ins-draft-table"><thead><tr><th scope="col">Герой</th><th scope="col">Победы с керри</th>
      <th scope="col">${enemies.length ? `Против ${escape(enemies.join(' и '))}` : 'Против соперников'}</th>
      <th scope="col">Выигранные линии</th><th scope="col">Когда брать</th></tr></thead><tbody>
      ${[...draftPool].map(([id, role]) => {
        const hero = catalog.get(id);
        const record = data?.rows?.[id];
        const excluded = data?.excluded?.includes(id);
        const byEnemy = enemyIds.length > 1 && record ?
          `<details class="ins-splits"><summary>По соперникам</summary>
            ${enemyIds.map((enemy, index) => `<div><small>${escape(enemies[index])}</small>${sampleCell(record.against?.[enemy])}</div>`).join('')}
          </details>` : '';
        return `<tr><th scope="row">${heroArt(hero)}<span>${escape(hero.name)}</span></th>
          <td>${sampleCell(record?.synergy)}</td><td>${sampleCell(record?.headToHead)}${byEnemy}</td>
          <td>${sampleCell(record?.lane)}</td><td class="ins-draft-reason">${excluded ? 'Герой уже выбран в драфте.' : escape(role)}</td></tr>`;
      }).join('')}</tbody></table>`;
  }
  showRows();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const carry = Number(form.elements['ins-carry'].value);
    const opponents = ['ins-enemy-one', 'ins-enemy-two'].map((key) => Number(form.elements[key].value)).filter(Boolean);
    const next = ++revision;
    if (!carry && !opponents.length) {
      results.removeAttribute('aria-busy');
      results.classList.remove('ins-awaiting');
      status.textContent = 'Выбери хотя бы одного героя для сравнения.';
      showRows();
      return;
    }
    if (new Set([carry, ...opponents].filter(Boolean)).size !== opponents.length + Number(Boolean(carry))) {
      results.removeAttribute('aria-busy');
      results.classList.remove('ins-awaiting');
      status.textContent = 'Один герой может занять только одно место в драфте.';
      showRows();
      return;
    }
    status.textContent = 'Собираем выборку рейтинговых матчей…';
    showRows();
    results.setAttribute('aria-busy', 'true');
    results.classList.add('ins-awaiting');
    try {
      const data = await source({
        carryId: carry, opponentIds: opponents, poolIds: [...draftPool.keys()], patch: form.elements['ins-patch'].value,
        rank: Number(form.elements['ins-rank'].value), patches
      });
      if (next !== revision || !host.contains(results)) return;
      showRows(data, opponents);
      status.textContent = data?.sampleSize
        ? `${data.source ?? 'OpenDota'} · ${games(data.sampleSize)} в выборке. Победы с героем и против героев считаются по исходу матча. Выигранная линия — преимущество пары по золоту на 10:00 в разобранных играх.`
        : 'По этому патчу и рангу в текущей выборке игр нет.';
    } catch {
      if (next !== revision || !host.contains(results)) return;
      showRows();
      status.textContent = 'Источник статистики сейчас недоступен. Попробуй сравнить ещё раз.';
    } finally {
      if (next === revision) {
        results.removeAttribute('aria-busy');
        results.classList.remove('ins-awaiting');
      }
    }
  });
}

function normalizePublicMatch(match, rank, from, until) {
  const started = stamp(match.start_time);
  const average = finite(match.avg_rank_tier);
  if (!(started >= from && started < until) || Number(match.lobby_type) !== 7) return null;
  if (rank && (average == null || Math.floor(average / 10) !== rank)) return null;
  const radiant = match.radiant_team;
  const dire = match.dire_team;
  if (!Array.isArray(radiant) || !Array.isArray(dire) || radiant.length !== 5 || dire.length !== 5 || typeof match.radiant_win !== 'boolean') return null;
  const picks = [...radiant, ...dire].map(Number);
  if (picks.some((id) => !Number.isInteger(id) || id <= 0) || new Set(picks).size !== 10) return null;
  return { id: idOf(match), radiant: picks.slice(0, 5), dire: picks.slice(5), radiantWin: match.radiant_win };
}

function pairSample(entries, heroId, otherTest, context) {
  let matches = 0;
  let wins = 0;
  for (const entry of entries) {
    const isRadiant = entry.radiant.includes(heroId);
    const ours = isRadiant ? entry.radiant : entry.dire;
    const theirs = isRadiant ? entry.dire : entry.radiant;
    if (!ours.includes(heroId) || !otherTest(ours, theirs)) continue;
    matches++;
    if (isRadiant === entry.radiantWin) wins++;
  }
  return { matches, wins, ...context };
}

function laneResult(match, heroId, carryId, opponents) {
  const players = Array.isArray(match?.players) ? match.players : [];
  const support = players.find((player) => Number(player.heroId) === heroId && Number(player.role) === 5);
  if (!support || !['top', 'bottom'].includes(support.lane)) return null;
  const ours = players.filter((player) => player.lane === support.lane && player.side === support.side);
  const theirs = players.filter((player) => player.lane === support.lane && player.side !== support.side);
  if (ours.length !== 2 || theirs.length !== 2 || (carryId && !ours.some((player) => Number(player.heroId) === carryId && Number(player.role) === 1))) return null;
  if (opponents.some((id) => !theirs.some((player) => Number(player.heroId) === id))) return null;
  const goldAtTen = (team) => team.map((player) => finite(player.laneSeries?.find((row) => Number(row.time) === 600)?.gold));
  const ourGold = goldAtTen(ours);
  const theirGold = goldAtTen(theirs);
  if ([...ourGold, ...theirGold].some((value) => value == null)) return null;
  return ourGold[0] + ourGold[1] > theirGold[0] + theirGold[1];
}

export function createDraftStats({ fetchImpl = (...args) => fetch(...args), apiBase = 'https://api.opendota.com/api', sampleUrl, snapshotUrl, getMatch } = {}) {
  const sampleCache = new Map();
  let snapshotRequest;
  async function readRows(url) {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('OpenDota ranked match sample unavailable');
    const body = await response.json();
    if (!Array.isArray(body.rows)) throw new Error('OpenDota returned an invalid match sample');
    return body;
  }
  async function fetchRanked(url, rank, from, until) {
    const body = await (url === snapshotUrl ? (snapshotRequest ??= readRows(url).catch((error) => {
      snapshotRequest = undefined;
      throw error;
    })) : readRows(url));
    const entries = new Map();
    for (const row of body.rows) {
      const match = normalizePublicMatch(row, rank, from, until);
      if (match?.id) entries.set(match.id, match);
    }
    return { entries: [...entries.values()], capturedAt: stamp(body.capturedAt) };
  }

  async function collectPublic(rank, from, until) {
    const seen = new Map();
    let cursor = '';
    for (let page = 0; page < 4; page++) {
      const parameters = new URLSearchParams();
      if (rank) {
        parameters.set('min_rank', String(rank * 10));
        parameters.set('max_rank', String(rank * 10 + 9));
      }
      if (cursor) parameters.set('less_than_match_id', cursor);
      const route = `${apiBase}/publicMatches${parameters.size ? `?${parameters}` : ''}`;
      let rows;
      try {
        const response = await fetchImpl(route, { signal: AbortSignal.timeout(9000) });
        if (!response.ok) throw new Error('OpenDota public match sample unavailable');
        rows = await response.json();
        if (!Array.isArray(rows)) throw new Error('OpenDota returned an invalid match sample');
      } catch (error) {
        if (!seen.size) throw error;
        break;
      }
      for (const row of rows) {
        const entry = normalizePublicMatch(row, rank, from, until);
        if (entry?.id) seen.set(entry.id, entry);
      }
      const next = idOf(rows.at(-1));
      if (!next || next === cursor || stamp(rows.at(-1)?.start_time) < from) break;
      cursor = next;
    }
    return { entries: [...seen.values()], source: 'OpenDota' };
  }

  async function readSnapshot(rank, from, until) {
    if (!snapshotUrl) return null;
    try {
      const { entries, capturedAt } = await fetchRanked(snapshotUrl, rank, from, until);
      const date = Number.isFinite(capturedAt) ? ' от ' + fullDate.format(capturedAt) : '';
      return { entries, source: 'OpenDota · сохранённая выборка' + date };
    } catch {
      return null;
    }
  }
  async function collectRanked(rank, from, until, preferSnapshot) {
    const snapshot = preferSnapshot ? await readSnapshot(rank, from, until) : null;
    if (snapshot?.entries.length >= 100) return snapshot;
    let sourceError;
    let sampleResult;
    if (sampleUrl) {
      try {
        const join = sampleUrl.includes('?') ? '&' : '?';
        const { entries } = await fetchRanked(`${sampleUrl}${join}rank=${rank}`, rank, from, until);
        sampleResult = { entries, source: 'OpenDota' };
        if (entries.length) return sampleResult;
      } catch (error) {
        sourceError = error;
      }
    }
    let fallback;
    try {
      fallback = await collectPublic(rank, from, until);
      if (fallback.entries.length >= 100 || !snapshotUrl) return fallback;
    } catch (error) {
      sourceError = error;
    }
    const saved = snapshot ?? await readSnapshot(rank, from, until);
    if (saved?.entries.length > (fallback?.entries.length ?? 0)) return saved;
    if (fallback || sampleResult) return fallback ?? sampleResult;
    if (sourceError) throw sourceError;
    return { entries: [], source: 'OpenDota' };
  }
  return async ({ carryId = 0, opponentIds = [], poolIds = [...draftPool.keys()], patch, rank = 0, patches, draftStudio = false, preferSnapshot = false }) => {
    const patchRows = patchOptions(patches);
    const index = patchRows.findIndex((row) => row.name === patch);
    if (index === -1) return { source: 'OpenDota', sampleSize: 0, rows: {} };
    const start = patchRows[index].start;
    const end = patchRows[index - 1]?.start ?? Infinity;
    const key = [patch, rank, preferSnapshot].join(':');
    let cached = sampleCache.get(key);
    if (!cached || Date.now() - cached.at > 300000) {
      const promise = collectRanked(rank, start, end, preferSnapshot).catch((error) => {
        sampleCache.delete(key);
        throw error;
      });
      cached = { at: Date.now(), promise };
      sampleCache.set(key, cached);
    }
    const { entries, source } = await cached.promise;
    if (draftStudio) {
      cached.draftIndex ??= indexDraftMatches(entries);
      return { sampleSize: entries.length, source, index: cached.draftIndex };
    }
    const context = { patch, rank: rank ? `ср. ранг: ${rankNames[rank]}` : rankNames[0] };
    const opponents = opponentIds.map(Number).filter(Boolean);
    const excluded = [Number(carryId), ...opponents].filter(Boolean);
    const rows = {};
    for (const id of poolIds) {
      if (excluded.includes(id)) continue;
      rows[id] = {
        synergy: carryId ? pairSample(entries, id, (ours) => ours.includes(Number(carryId)), context) : null,
        headToHead: opponents.length ? pairSample(entries, id, (_, theirs) => opponents.every((enemy) => theirs.includes(enemy)), context) : null,
        against: Object.fromEntries(opponents.map((enemy) => [enemy, pairSample(entries, id, (_, theirs) => theirs.includes(enemy), context)])),
        lane: null
      };
    }
    if (getMatch && opponents.length) {
      const candidates = new Map();
      for (const id of poolIds.filter((heroId) => !excluded.includes(heroId))) {
        candidates.set(id, entries.filter((entry) => {
          const ours = entry.radiant.includes(id) ? entry.radiant : entry.dire;
          const theirs = ours === entry.radiant ? entry.dire : entry.radiant;
          return ours.includes(id) && (!carryId || ours.includes(Number(carryId))) && opponents.every((hero) => theirs.includes(hero));
        }).slice(0, 2));
      }
      const selected = [...new Set([...candidates.values()].flatMap((list) => list.map((entry) => entry.id)))];
      const parsed = new Map();
      for (let index = 0; index < selected.length; index += 3) {
        const batch = selected.slice(index, index + 3);
        const settled = await Promise.allSettled(batch.map((id) => getMatch(id)));
        settled.forEach((outcome, offset) => {
          if (outcome.status === 'fulfilled') parsed.set(batch[offset], outcome.value);
        });
      }
      for (const [id, list] of candidates) {
        const results = list.map((entry) => laneResult(parsed.get(entry.id), id, Number(carryId), opponents)).filter((value) => value != null);
        rows[id].lane = { matches: results.length, wins: results.filter(Boolean).length, ...context };
      }
    }
    return { sampleSize: entries.length, source, rows, excluded };
  };
}

const defaultDraftStats = createDraftStats();

const metrics = [
  { key: 'early', title: 'Смерти до 10:00', average: 'в среднем за матч', get: (player) => finite(player.earlyDeaths ?? player.deathsBefore10), show: value => value == null ? '—' : decimal.format(value), delta: (value) => signed(value, decimal), good: -1 },
  { key: 'participation', title: 'Участие в убийствах', average: 'доля убийств команды', get: (player, match) => {
    const known = finite(player.killParticipation ?? player.kp);
    if (known != null) return known;
    const score = finite(player.side === 'radiant' ? match.radiantScore : player.side === 'dire' ? match.direScore : null);
    const kills = finite(player.kills);
    const assists = finite(player.assists);
    return score > 0 && kills != null && assists != null ? 100 * (kills + assists) / score : null;
  }, show: percentage, delta: (value) => value == null ? '—' : `${signed(value, decimal)} п. п.`, good: 1 },
  { key: 'item', title: 'Первый защитный предмет', average: 'среднее время покупки', get: (player) => {
    const item = player.firstDefensiveItem;
    return finite(typeof item === 'object' && item !== null ? item.time : item ?? player.firstDefensiveItemTime);
  }, show: magnitude, delta: signedTime, good: -1 }
];

const itemName = (player) => player.firstDefensiveItem?.name ?? player.firstDefensiveItemName ?? '';
const compareMetrics = (list, accountId) => metrics.map((metric) => list.flatMap(({ journal, detail }) => {
  const player = forPlayer(detail ?? journal, accountId, journal);
  const value = metric.get(player, detail ?? journal) ?? metric.get(forPlayer(journal, accountId), journal);
  return value == null ? [] : [{ match: journal, player, value }];
}));

function goalPanel(progress, matches) {
  const current = finite(progress.currentMmr ?? progress.mmr);
  const target = finite(progress.targetMmr ?? progress.goalMmr);
  const remaining = current == null || target == null ? null : Math.max(0, target - current);
  const date = trimmed(progress.goalDate ?? progress.targetDate ?? progress.deadline);
  const localNow = new Date();
  const nowDate = new Date(localNow.getFullYear(), localNow.getMonth(), localNow.getDate());
  const due = date ? Date.parse(`${date}T00:00:00`) : NaN;
  const days = Number.isFinite(due) ? Math.ceil((due - nowDate.getTime()) / DAY) : null;
  const pace = remaining != null && days > 0 ? Math.ceil(remaining * 7 / days) : null;
  const week = matches.filter((match) => matchTime(match) >= Date.now() - 7 * DAY && matchTime(match) <= Date.now()).map((match) => {
    if (match.mmrConfirmed === false || match.confirmed === false) return null;
    if (typeof match.confirmedMmrDelta === 'number') return finite(match.confirmedMmrDelta);
    const before = finite(match.mmrBefore);
    const after = finite(match.mmrAfter);
    if (before != null && after != null) return after - before;
    return match.mmrConfirmed === true || match.confirmed === true ? finite(match.mmrDelta ?? match.delta ?? match.mmr) : null;
  }).filter((value) => value != null);
  const weekly = finite(progress.weeklyMmr ?? progress.weekDelta) ?? (week.length ? week.reduce((sum, value) => sum + value, 0) : null);
  const start = finite(progress.initialMmr ?? progress.startMmr) ?? 0;
  const percent = current == null || target == null || target <= start ? null :
    Math.min(100, Math.max(0, 100 * (current - start) / (target - start)));
  return `<section class="ins-panel"><div class="ins-section-label"><h2>Путь к Легенде</h2></div>
    <div class="ins-goal-stats"><div><span>Текущий MMR</span><strong>${display(current)}</strong></div>
      <div><span>Подтверждено за 7 дней</span><strong class="${weekly > 0 ? 'ins-positive' : weekly < 0 ? 'ins-negative' : ''}">${signed(weekly)}</strong></div>
      <div><span>Осталось до цели</span><strong>${display(remaining)}${remaining == null ? '' : ' MMR'}</strong></div>
      <div><span>Нужно за неделю</span><strong>${display(pace)}${pace == null ? '' : ' MMR'}</strong></div></div>
    ${percent == null ? '' : `<div class="ins-goal-bar"><progress value="${percent}" max="100" aria-label="Прогресс до Легенды"></progress><span>${percentage(percent)}</span></div>`}
    <form class="ins-goal-form"><label class="ins-field" for="ins-goal-date"><span>Дата цели</span>
      <input id="ins-goal-date" type="date" value="${escape(date)}" required></label>
      <button type="submit" class="ins-button">Сохранить дату</button><span class="ins-muted" role="status">${days == null ? '' : days < 0 ? 'Дата цели прошла.' : `Дней до цели: ${display(days)}`}</span>
    </form></section>`;
}

function groupHeading(group, fallback) {
  const dates = group.map((entry) => matchTime(entry.journal)).filter(Number.isFinite);
  if (!dates.length) return fallback;
  const from = shortDate.format(Math.min(...dates));
  const to = shortDate.format(Math.max(...dates));
  return from === to ? from : `${from} — ${to}`;
}

function groupRows(rows, metric, groupTitle, count, catalog) {
  return `<div><h3>${groupTitle} <span>${rows.length}/${count} с данными</span></h3>
    ${rows.length ? `<ul class="ins-game-list">${rows.map(({ match, player, value }) => {
      const id = idOf(match);
      const hero = catalog.get(finite(player.heroId ?? player.hero_id ?? match.heroId));
      const label = player.heroName ?? match.heroName ?? hero?.name ?? match.hero ?? 'Матч';
      const date = matchTime(match);
      const won = personalOutcome(match, player);
      const image = player.heroImage ? { image: player.heroImage } : hero;
      const detail = metric.key === 'item' && itemName(player) ? ` · ${escape(itemName(player))}` : '';
      const result = won === null ? '' : `<small class="${won ? 'ins-positive' : 'ins-negative'}">${won ? 'Победа' : 'Поражение'}</small>`;
      const content = `${heroArt(image)}<span class="ins-game-name"><strong>${escape(label)}</strong>
        <small>${Number.isFinite(date) ? shortDate.format(date) : ''}${detail}</small></span>${result}<strong>${metric.show(value)}</strong>`;
      return `<li>${/^\d{6,15}$/.test(id) ? `<button type="button" data-open-match="${escape(id)}">${content}</button>` : `<div>${content}</div>`}</li>`;
    }).join('')}</ul>` : '<p class="ins-empty">В этой группе нет матчей с данными для показателя.</p>'}</div>`;
}

export function renderProgress(host, { heroes, accountId, matches = [], progress = {}, openMatch, saveGoal, getMatch } = {}) {
  const catalog = heroCatalog(heroes);
  const shortlist = [...matches].sort((a, b) => (matchTime(b) || 0) - (matchTime(a) || 0)).slice(0, 20);
  const records = shortlist.map((journal) => ({ journal, detail: journal.detail ?? (journal.players ? journal : null) }));
  const recent = records.slice(0, 10);
  const prior = records.slice(10);
  let updatedProgress = progress;
  let selected = 0;
  host.innerHTML = `<section class="ins-view" aria-labelledby="ins-progress-title">
    <header class="ins-title"><div><p class="ins-kicker">Моя игра</p><h1 id="ins-progress-title">Прогресс по матчам</h1></div></header>
    <div class="ins-goal"></div>
    <section class="ins-panel"><div class="ins-section-label"><h2>Последние 10 / предыдущие 10</h2><span class="ins-progress-status" role="status"></span></div>
      <div class="ins-scroll ins-compare"></div><div class="ins-progress-games"></div>
    </section></section>`;
  const goal = host.querySelector('.ins-goal');
  const compare = host.querySelector('.ins-compare');
  const drilldown = host.querySelector('.ins-progress-games');
  const status = host.querySelector('.ins-progress-status');
  function showGoal() {
    goal.innerHTML = goalPanel(updatedProgress, matches);
    const form = goal.querySelector('form');
    if (!saveGoal) form.querySelector('button').disabled = true;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!saveGoal) return;
      const date = form.querySelector('input').value;
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        await saveGoal(date);
        updatedProgress = { ...updatedProgress, goalDate: date };
        showGoal();
        goal.querySelector('[role="status"]').textContent = 'Дата цели сохранена.';
      } catch {
        button.disabled = false;
        form.querySelector('[role="status"]').textContent = 'Не удалось сохранить дату.';
      }
    });
  }
  function showComparison() {
    const active = document.activeElement?.dataset?.metric;
    const recentRows = compareMetrics(recent, accountId);
    const priorRows = compareMetrics(prior, accountId);
    compare.innerHTML = `<table class="ins-table ins-progress-table"><thead><tr><th scope="col">Показатель</th>
      <th scope="col">Последние ${recent.length}<small>${groupHeading(recent, '—')}</small></th>
      <th scope="col">Предыдущие ${prior.length}<small>${groupHeading(prior, '—')}</small></th><th scope="col">Изменение</th></tr></thead>
      <tbody>${metrics.map((metric, index) => {
        const a = mean(recentRows[index]);
        const b = mean(priorRows[index]);
        const change = a == null || b == null ? null : metric.key === 'item' ? Math.round(a - b) : Math.round((a - b) * 10) / 10;
        const tone = change && change * metric.good > 0 ? 'ins-positive' : change && change * metric.good < 0 ? 'ins-negative' : '';
        return `<tr class="${index === selected ? 'ins-current' : ''}">
          <th scope="row"><button data-metric="${index}" type="button" aria-pressed="${index === selected}" aria-controls="ins-metric-games">${metric.title}<small>${metric.average}</small></button></th>
          <td>${metric.show(a)}<small>${recentRows[index].length}/${recent.length} с данными</small></td>
          <td>${metric.show(b)}<small>${priorRows[index].length}/${prior.length} с данными</small></td>
          <td class="${tone}">${metric.delta(change)}</td></tr>`;
      }).join('')}</tbody></table>`;
    if (active != null) compare.querySelector(`[data-metric="${active}"]`)?.focus({ preventScroll: true });
    const metric = metrics[selected];
    drilldown.innerHTML = `<div id="ins-metric-games" class="ins-drilldown" aria-label="${metric.title}">
      ${groupRows(recentRows[selected], metric, 'Последние матчи', recent.length, catalog)}
      ${groupRows(priorRows[selected], metric, 'Предыдущие матчи', prior.length, catalog)}</div>`;
  }
  compare.addEventListener('click', (event) => {
    const button = event.target.closest('[data-metric]');
    if (!button) return;
    selected = Number(button.dataset.metric);
    showComparison();
  });
  drilldown.addEventListener('click', (event) => {
    const button = event.target.closest('[data-open-match]');
    if (button) openMatch?.(button.dataset.openMatch);
  });
  showGoal();
  showComparison();
  const missing = records.filter((record) => !record.detail && /^\d{6,15}$/.test(idOf(record.journal)));
  if (getMatch && missing.length) {
    status.textContent = 'Загружаем детали матчей…';
    void (async () => {
      for (let index = 0; index < missing.length && host.contains(status); index += 3) {
        const group = missing.slice(index, index + 3);
        const settled = await Promise.allSettled(group.map(({ journal }) => getMatch(idOf(journal))));
        settled.forEach((outcome, offset) => {
          if (outcome.status === 'fulfilled') group[offset].detail = outcome.value;
        });
        if (host.contains(status)) showComparison();
      }
      if (host.contains(status)) status.textContent = '';
    })();
  }
}
