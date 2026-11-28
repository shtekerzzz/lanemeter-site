const roles = ['Керри', 'Мидер', 'Офлейнер', 'Четвёртая позиция', 'Пятая позиция'];
const mutedKeys = new Set(['blood_grenade', 'cheese', 'clarity', 'dust', 'enchanted_mango', 'faerie_fire', 'flask', 'greater_famango', 'smoke_of_deceit', 'tango', 'tango_single', 'tpscroll', 'tome_of_knowledge', 'ward_dispenser', 'ward_observer', 'ward_sentry']);
const starterKeys = new Set(['circlet', 'branches', 'gauntlets', 'mantle', 'slippers', 'ring_of_protection', 'fluffy_hat', 'blight_stone', 'quelling_blade', 'magic_stick', 'orb_of_venom', 'wind_lace', 'infused_raindrop', 'chainmail', 'ogre_axe', 'robe', 'band_of_elvenskin', 'blades_of_attack']);
const clock = new Intl.DateTimeFormat('ru-RU', {dateStyle: 'medium', timeZone: 'UTC'});

const html = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
const timeLabel = (seconds) => Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}` : '—';
const matchId = (value) => /^\d{6,16}$/.test(String(value ?? '').trim()) ? String(value).trim() : null;
const safeImage = (value) => /^https:\/\/[^\s]+$|^\/(?!\/)[^\s]+$/.test(String(value ?? '')) ? value : '';

function renderImage(source, className) {
  const image = safeImage(source);
  return image ? `<img class="${className}" src="${html(image)}" alt="" loading="lazy" decoding="async">`
    : `<span class="${className} ward-builds__image-blank" aria-hidden="true"></span>`;
}

function fallbackMatchId(value) {
  if (matchId(value)) return matchId(value);
  try {
    const link = new URL(value);
    if (!/^https?:$/.test(link.protocol)) return null;
    return matchId(link.searchParams.get('match')) ?? matchId(link.pathname.match(/\/matches?\/(\d+)(?:\/|$)/)?.[1]);
  } catch {
    return null;
  }
}

function fallbackHref(id, {hero, second, tab} = {}) {
  const params = new URLSearchParams({match: id});
  if (Number.isInteger(hero)) params.set('hero', hero);
  if (Number.isInteger(second)) params.set('t', second);
  if (tab) params.set('tab', tab);
  return `?${params}`;
}

function purchaseTimeline(player) {
  const inventory = player.items ?? [];
  const equipped = new Set(inventory.map((entry) => entry.key).filter(Boolean));
  const defensiveKey = player.firstDefensiveItem?.key;
  const byKey = new Map();
  for (const item of player.purchases ?? []) {
    const key = item.key;
    if (!key || mutedKeys.has(key) || key.startsWith('recipe_') || !Number.isFinite(item.time) || item.time < 0) continue;
    const existing = byKey.get(key);
    if (existing && existing.time <= item.time) continue;
    byKey.set(key, {
      ...item,
      priority: (key === defensiveKey ? 3 : equipped.has(key) ? 2 : starterKeys.has(key) ? 0 : 1),
    });
  }
  if (byKey.size) {
    return [...byKey.values()].sort((a, b) => b.priority - a.priority || a.time - b.time)
      .slice(0, 6).sort((a, b) => a.time - b.time);
  }
  return inventory.slice(0, 6).map((item) => ({...item, time: null}));
}

export function buildRows(match) {
  if (!matchId(match?.id)) return [];
  return (match.players ?? []).filter((player) => Number.isInteger(player.slot) && player.heroName)
    .map((player) => {
      const side = player.side === 'dire' || player.side === 'radiant' ? player.side : null;
      const won = side && typeof match.radiantWin === 'boolean' ? (side === 'radiant') === match.radiantWin : null;
      const role = Number(player.role);
      return {
        id: String(match.id), slot: player.slot, name: player.heroName, image: player.heroImage,
        role: Number.isInteger(role) && role >= 1 && role <= 5 ? role : null,
        kda: [player.kills, player.deaths, player.assists], items: purchaseTimeline(player),
        duration: match.duration, side, team: side === 'radiant' ? match.radiantName : side === 'dire' ? match.direName : '', won,
      };
    }).filter((row) => row.items.length > 0)
    .sort((a, b) => (a.role === 5 ? -1 : a.role ?? 6) - (b.role === 5 ? -1 : b.role ?? 6)
      || Number(b.won) - Number(a.won) || a.slot - b.slot);
}

function buildCard(row, href) {
  const analysis = html(href(row.id, {hero: row.slot, tab: 'overview'}));
  const team = row.team || (row.side === 'radiant' ? 'Radiant' : row.side === 'dire' ? 'Dire' : '');
  const status = row.won == null ? '' : row.won ? 'Победа' : 'Поражение';
  const kda = row.kda.map((value) => Number.isFinite(value) ? value : '—').join(' / ');
  return `<article class="ward-builds__card" data-side="${row.side ?? ''}">
    <a class="ward-builds__hero" data-route href="${analysis}" aria-label="Открыть разбор: ${html(row.name)}">
      ${renderImage(row.image, 'ward-builds__portrait')}
      <span><strong>${html(row.name)}</strong><small>${html(row.role ? roles[row.role - 1] : team || 'Позиция неизвестна')}</small></span>
      ${status ? `<span class="ward-builds__result" data-won="${row.won}">${status}</span>` : ''}
    </a>
    <div class="ward-builds__stats"><span title="Длительность матча">${timeLabel(row.duration)}</span><span title="Убийства, смерти, ассисты">${kda}</span>${row.role && team ? `<span class="ward-builds__team">${html(team)}</span>` : ''}</div>
    <ul class="ward-builds__items" aria-label="${row.items.some((item) => Number.isFinite(item.time)) ? 'Предметы и время покупки' : 'Инвентарь в конце матча'}">
      ${row.items.map((item) => {
        const timestamp = Number.isFinite(item.time) ? timeLabel(item.time) : '';
        const label = [item.name || item.key || 'Предмет', timestamp].filter(Boolean).join(' · ');
        const destination = timestamp ? href(row.id, {hero: row.slot, second: item.time, tab: 'overview'}) : analysis;
        return `<li><a data-route href="${timestamp ? html(destination) : destination}" title="${html(label)}" aria-label="${html(label)}">${renderImage(item.image, 'ward-builds__item-image')}${timestamp ? `<small>${timestamp}</small>` : ''}</a></li>`;
      }).join('')}
    </ul>
  </article>`;
}

function matchCaption(match, demo) {
  const date = Number.isFinite(match?.startedAt) ? clock.format(match.startedAt * 1000) : '';
  const label = demo ? 'Финал TI 2024' : `Матч #${html(match?.id)}`;
  return [label, match?.patch && `патч ${html(match.patch)}`, demo ? '' : html(date), html(match?.source)].filter(Boolean).join(' · ');
}

function loadingCards() {
  return `<div class="ward-builds__grid" aria-hidden="true">${Array.from({length: 2}, () => '<div class="ward-builds__skeleton"><i></i><i></i><i></i></div>').join('')}</div>`;
}

export function renderHomeBuilds(container, {
  getMatch, demoMatch, demoId = '7944311818', full = false, buildPage = '?view=builds',
  parseMatchId = fallbackMatchId, matchHref = fallbackHref,
} = {}) {
  if (!container) return {ready: Promise.resolve(), destroy() {}};
  let revision = 0;
  let rows = [];
  const header = full ? '' : `<div class="ward-builds__heading"><h2>Сборки из матчей</h2><a data-route href="${html(buildPage)}">Все сборки</a></div>`;
  const filters = full ? `<div class="ward-builds__filters"><label><span>Герой</span><input type="search" data-build-filter placeholder="Имя героя" autocomplete="off"></label>
      <label><span>Позиция</span><select data-build-role><option value="">Все позиции</option>${roles.map((item, index) => `<option value="${index + 1}">${item}</option>`).join('')}</select></label>
      <span class="ward-builds__count" data-build-count aria-live="polite"></span></div>` : '';
  const form = full ? `<form class="ward-builds__match-form"><label><span>Посмотреть сборки из другого матча</span><span class="ward-builds__input-group"><input name="match" type="search" placeholder="ID матча или ссылка" autocomplete="off" required><button type="submit">Открыть</button></span></label>
    <button type="button" data-build-demo>Турнирный пример</button></form>` : '';
  container.innerHTML = `<section class="ward-builds${full ? ' ward-builds--full' : ''}" aria-label="Сборки из матчей">${header}${form}${filters}<p class="ward-builds__caption" data-build-status aria-live="polite"></p><div data-build-list>${loadingCards()}</div></section>`;
  const section = container.querySelector('.ward-builds');
  const status = section.querySelector('[data-build-status]');
  const list = section.querySelector('[data-build-list]');
  const count = section.querySelector('[data-build-count]');
  const heroFilter = section.querySelector('[data-build-filter]');
  const roleFilter = section.querySelector('[data-build-role]');
  const matchInput = section.querySelector('input[name="match"]');

  function draw() {
    const hero = heroFilter?.value.trim().toLocaleLowerCase('ru-RU');
    const role = Number(roleFilter?.value) || null;
    const visible = full ? rows.filter((row) => (!hero || row.name.toLocaleLowerCase('ru-RU').includes(hero)) && (!role || row.role === role)) : rows.slice(0, 2);
    if (count) count.textContent = `Сборки ${visible.length} / ${rows.length}`;
    list.innerHTML = visible.length ? `<div class="ward-builds__grid">${visible.map((row) => buildCard(row, matchHref)).join('')}</div>`
      : `<p class="ward-builds__empty">${rows.length ? 'По этим фильтрам сборок нет.' : 'В этом матче нет данных о предметах.'}</p>`;
  }

  let demoRequest;
  async function load(id, isDemo = false) {
    const request = ++revision;
    rows = [];
    status.textContent = isDemo ? 'Финал TI 2024' : `Матч #${id}`;
    if (count) count.textContent = '';
    list.setAttribute('aria-busy', 'true');
    list.innerHTML = loadingCards();
    try {
      if (isDemo && !demoRequest) demoRequest = Promise.resolve(demoMatch ?? getMatch?.(id)).catch((error) => { demoRequest = null; throw error; });
      const match = await (isDemo ? demoRequest : getMatch?.(id));
      if (request !== revision) return;
      if (!match?.id) throw new Error('Матч не найден');
      rows = buildRows(match);
      status.innerHTML = matchCaption(match, isDemo);
      draw();
    } catch {
      if (request !== revision) return;
      status.textContent = '';
      list.innerHTML = '<p class="ward-builds__empty">Сборки не загрузились. <button type="button" data-build-retry>Повторить</button></p>';
      list.querySelector('[data-build-retry]').addEventListener('click', () => load(id, isDemo), {once: true});
    } finally {
      if (request === revision) list.removeAttribute('aria-busy');
    }
  }

  function submit(event) {
    if (event.target !== matchInput?.form) return;
    event.preventDefault();
    const id = parseMatchId(matchInput.value);
    if (!id) {
      matchInput.setCustomValidity('Введи ID матча или ссылку на реплей.');
      matchInput.reportValidity();
      return;
    }
    if (heroFilter) heroFilter.value = '';
    if (roleFilter) roleFilter.value = '';
    load(String(id), String(id) === demoId);
  }

  function input(event) {
    if (event.target === matchInput) matchInput.setCustomValidity('');
    if (event.target === heroFilter && !list.hasAttribute('aria-busy')) draw();
  }

  function change(event) {
    if (event.target === roleFilter && !list.hasAttribute('aria-busy')) draw();
  }

  function click(event) {
    if (!event.target.closest('[data-build-demo]')) return;
    matchInput.value = '';
    matchInput.setCustomValidity('');
    heroFilter.value = '';
    roleFilter.value = '';
    load(demoId, true);
  }

  section.addEventListener('submit', submit);
  section.addEventListener('input', input);
  section.addEventListener('change', change);
  section.addEventListener('click', click);
  const ready = load(demoId, true);
  return {
    ready,
    destroy() {
      revision++;
      section.removeEventListener('submit', submit);
      section.removeEventListener('input', input);
      section.removeEventListener('change', change);
      section.removeEventListener('click', click);
    },
  };
}
