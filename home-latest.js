import {localArt} from './replay-assets.js';
const sampleId = '7944311818';
const sampleHero = {
  hero: 'Marci', heroId: 136, heroKey: 'marci', slot: 0, role: 5, duration: 2068, result: 'Поражение', kda: [3, 7, 8],
  heroImage: 'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/marci.png',
};
const portraits = Object.freeze({Jakiro: 'jakiro', Disruptor: 'disruptor', Ringmaster: 'ringmaster', Lion: 'lion', Windranger: 'windrunner', Hoodwink: 'hoodwink', 'Winter Wyvern': 'winter_wyvern'});
const isoDay = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short'});
const intFormat = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 0});
const activeMounts = new WeakMap();
const withImageFallback = new WeakSet();

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
const imageUrl = (url) => typeof url === 'string' && /^(https:\/\/|\.\/)/i.test(url) ? localArt(url) : '';
const localPortrait = (name) => Object.hasOwn(portraits, name) ? `./img/${portraits[name]}.png` : '';
const validId = (id) => /^[0-9]{1,18}$/.test(String(id ?? '')) ? String(id) : null;
const roleOf = (value) => /^[1-5]$/.test(String(value)) ? `Поз. ${value}` : '';
const fmtTime = (value) => Number.isFinite(value) && value >= 0 ? `${Math.floor(value / 60)}:${String(Math.trunc(value % 60)).padStart(2, '0')}` : '—';
const clip = (items, size) => Array.isArray(items) ? items.slice(0, size) : [];

function dayOf(row) {
  const date = Number.isFinite(row?.startTime) ? new Date(row.startTime * 1000) : new Date(`${row?.date}T12:00:00`);
  return Number.isFinite(date.valueOf()) ? isoDay.format(date) : '';
}

function portraitOf(row) {
  return imageUrl(row?.heroImage) || localPortrait(row?.hero ?? row?.heroName);
}

function heroArt(row, url) {
  const key = row?.heroKey || /\/(?:heroes|img)\/([a-z0-9_]+)\.png(?:\?|$)/i.exec(url)?.[1];
  if (!key || !/^[a-z0-9_]+$/i.test(key)) return '';
  return `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/crops/${key}.png`;
}

function restorePortrait(element) {
  if (!element?.matches?.('img[data-fallback-src]')) return;
  const src = element.dataset.fallbackSrc;
  element.removeAttribute('data-fallback-src');
  element.classList.remove('wl-latest__art--cutout');
  element.src = src;
}

function buttonHref(id, slot, matchUrl, tab = 'overview') {
  if (!id) return '';
  if (matchUrl) return String(matchUrl(id, {hero: Number.isInteger(slot) ? slot : undefined, tab}));
  const params = new URLSearchParams({match: id, tab});
  if (Number.isInteger(slot)) params.set('hero', slot);
  return `?${params}`;
}

function itemSlots(items) {
  if (!items?.length) return '';
  const slots = Array.from({length: 6}, (_, index) => {
    const item = items[index];
    if (!item) return '<span class="wl-latest__item wl-latest__item--empty" aria-hidden="true"></span>';
    const label = esc(item.name || 'Предмет');
    const url = imageUrl(item.image);
    return url ? `<img class="wl-latest__item" src="${esc(url)}" alt="${label}" title="${label}" width="42" height="30" loading="lazy">`
      : `<span class="wl-latest__item wl-latest__item--unknown" aria-label="${label}" title="${label}">?</span>`;
  });
  return `<div class="wl-latest__inventory" role="group" aria-label="Предметы героя">${slots.join('')}</div>`;
}

function teamSlots(match, side, slot, matchUrl) {
  const players = clip(match.players.filter((row) => row.side === side), 5);
  const title = side === 'radiant' ? 'Radiant' : 'Dire';
  return `<div class="wl-latest__squad wl-latest__squad--${side}" role="group" aria-label="${title}">${players.map((player) => {
    const hero = esc(player.heroName || 'Герой');
    const active = player.slot === slot ? ' wl-latest__mini--active' : '';
    const image = portraitOf(player);
    const body = image ? `<img src="${esc(image)}" alt="" width="22" height="18" loading="lazy">` : '<span aria-hidden="true">?</span>';
    return `<a class="wl-latest__mini${active}" data-route href="${esc(buttonHref(validId(match.id), player.slot, matchUrl))}" title="${hero}" aria-label="Разбор игры за ${hero}">${body}</a>`;
  }).join('')}</div>`;
}

function rosters(match, slot, matchUrl) {
  if (!Array.isArray(match?.players) || !match.players.some((row) => row.side === 'radiant') || !match.players.some((row) => row.side === 'dire')) return '';
  const score = [match.radiantScore, match.direScore];
  const known = score.every(Number.isFinite);
  const label = known ? `Счёт ${score[0]} : ${score[1]}` : 'Против';
  return `<div class="wl-latest__teams" aria-label="Составы команд">${teamSlots(match, 'radiant', slot, matchUrl)}<span class="wl-latest__score" aria-label="${label}">${known ? score.join(':') : 'против'}</span>${teamSlots(match, 'dire', slot, matchUrl)}</div>`;
}

function latestContent({row, demo, id, match, player, matchUrl, status = ''}) {
  const name = player?.heroName || row?.hero || 'Герой матча';
  const result = row?.result || (typeof match?.radiantWin === 'boolean' && player?.side ? (match.radiantWin === (player.side === 'radiant') ? 'Победа' : 'Поражение') : '');
  const tone = result === 'Победа' ? 'win' : result === 'Поражение' ? 'loss' : 'none';
  const duration = match?.duration ?? row?.duration;
  const matchupDate = demo && id === sampleId ? 'TI 2024 · Гранд-финал' : dayOf(row);
  const patch = match?.patch ?? row?.patch;
  const role = roleOf(player?.role ?? row?.role);
  const image = portraitOf(player) || portraitOf(row);
  const art = image?.startsWith('./') ? '' : heroArt(player ?? row, image);
  const slot = player?.slot ?? row?.slot;
  const kda = player ? [player.kills, player.deaths, player.assists] : row?.kda;
  const formattedKda = Array.isArray(kda) && kda.some(Number.isFinite) ? kda.slice(0, 3).map((value) => Number.isFinite(value) ? intFormat.format(value) : '—').join(' / ') : '—';
  const mmr = Number.isFinite(row?.delta) ? `${row.delta > 0 ? '+' : ''}${intFormat.format(row.delta)} MMR` : '';
  const chart = match?.players?.length ? rosters(match, slot, matchUrl) : '';
  const items = itemSlots(player?.items);
  const href = id ? buttonHref(id, slot, matchUrl) : row?.id != null ? `?view=record&entry=${encodeURIComponent(row.id)}` : '';
  return `<header class="wl-latest__header"><div><h2>${demo ? 'Матч для разбора' : 'Последний матч'}</h2>${matchupDate ? `<p>${esc(matchupDate)}</p>` : ''}</div>${demo ? '<span class="wl-latest__sample">Пример</span>' : patch ? `<span class="wl-latest__sample">${esc(patch)}</span>` : ''}</header>
    <div class="wl-latest__hero wl-latest__hero--${tone}">
      ${image ? `<img class="wl-latest__art${art ? ' wl-latest__art--cutout' : ''}" src="${esc(art || image)}" ${art ? `data-fallback-src="${esc(image)}"` : ''} alt="" decoding="async" width="256" height="144">` : ''}
      <div class="wl-latest__identity"><strong>${esc(name)}</strong>${role ? `<span>${esc(role)}</span>` : ''}</div>
    </div>
    <div class="wl-latest__body">
      <div class="wl-latest__metrics"><span class="wl-latest__result wl-latest__result--${tone}">${esc(result || 'Итог неизвестен')}</span><span class="wl-latest__kda" title="Убийства, смерти, помощи">${formattedKda}</span><span class="wl-latest__duration" title="Длительность">${fmtTime(duration)}</span>${mmr ? `<span class="wl-latest__mmr${row.delta < 0 ? ' wl-latest__mmr--loss' : ''}">${mmr}</span>` : ''}</div>
      ${items}${chart}
      ${status ? `<p class="wl-latest__status" role="status">${esc(status)}</p>` : ''}
      ${href ? `<a class="wl-latest__action" data-route href="${esc(href)}">${id ? '<span class="wl-latest__play" aria-hidden="true"></span>Разобрать игру' : 'Разобрать игру'}</a>` : ''}
    </div>`;
}

function baseLatest(entry, demoId) {
  const demo = !entry;
  const id = validId(demo ? demoId : entry.externalId);
  const row = demo && id === sampleId ? sampleHero : entry;
  return {id, row, demo};
}

export function renderHomeLatest(entry, {demoId = sampleId, matchUrl} = {}) {
  const base = baseLatest(entry, demoId);
  return `<section class="wl-latest" data-home-latest aria-label="${base.demo ? 'Матч для разбора' : 'Последний матч'}">${latestContent({...base, matchUrl})}</section>`;
}

export async function hydrateHomeLatest(container, {entry, getMatch, matchUrl, demoId = sampleId, demoMatch, accountId} = {}) {
  const card = container?.matches?.('[data-home-latest]') ? container : container?.querySelector?.('[data-home-latest]');
  if (!card) return;
  if (!withImageFallback.has(card)) {
    card.addEventListener('error', (event) => restorePortrait(event.target), true);
    withImageFallback.add(card);
  }
  const currentPortrait = card.querySelector('[data-fallback-src]');
  if (currentPortrait?.complete && currentPortrait.naturalWidth === 0) restorePortrait(currentPortrait);
  const base = baseLatest(entry, demoId);
  const mount = Symbol();
  activeMounts.set(card, mount);
  if (!base.id || typeof getMatch !== 'function' && !(base.demo && demoMatch)) return;
  const ready = () => card.isConnected && activeMounts.get(card) === mount;
  try {
    const providedDemo = base.demo && demoMatch ? await Promise.resolve(demoMatch).catch(() => null) : null;
    if (!ready()) return;
    const match = String(providedDemo?.id) === base.id ? providedDemo : await getMatch(base.id);
    if (!ready()) return;
    if (String(match?.id) !== base.id || !Array.isArray(match.players)) throw new Error('Нет состава матча');
    const requestedAccount = base.demo ? null : (entry?.account ?? accountId);
    const player = match.players.find((row) => requestedAccount != null && String(row.accountId) === String(requestedAccount))
      ?? match.players.find((row) => Number.isInteger(base.row?.slot) && row.slot === base.row.slot)
      ?? match.players.find((row) => entry?.heroId != null && String(row.heroId) === String(entry.heroId))
      ?? match.players.find((row) => entry?.hero && row.heroName === entry.hero)
      ?? (base.demo ? match.players[0] : null);
    card.innerHTML = latestContent({...base, match, player, matchUrl});
  } catch {
    if (ready()) card.innerHTML = latestContent({...base, matchUrl, status: 'Состав и предметы пока не загрузились'});
  }
}
