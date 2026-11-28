import {parseAccountId, parseMatchId} from './data-provider.js?v=10';
import {siteApiBase} from './site-api.js';
import {spokenHeroes, spokenItems} from './search-terms.js?v=10';

const clean = (value) => String(value ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\d]+/gu, ' ').trim();
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => (
  {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]
));
const images = /^https:\/\/(?:cdn\.cloudflare\.steamstatic\.com|cdn\.[a-z]+\.steamstatic\.com|avatars\.(?:akamai|fastly|cloudflare)\.steamstatic\.com)\/[^\s"<>]+$/i;
const image = (row, lazy = false) => images.test(row.image)
  ? '<img src="' + escape(row.image) + '" alt="" decoding="async"' + (lazy ? ' loading="lazy"' : '') + '>' : '';
const steam32 = /^STEAM_[01]:([01]):(\d{1,10})$/i;
const steam3 = /^\[?U:1:(\d{1,10})\]?$/i;

function playerId(input) {
  const old = steam32.exec(input);
  return parseAccountId(old ? String(Number(old[2]) * 2 + Number(old[1])) : steam3.exec(input)?.[1] ?? input);
}

export function itemUrl(id) {
  return '?view=items' + (/^[1-9]\d{0,5}$/.test(id ?? '') ? '&item=' + id : '');
}

function makeIndex(entries, aliases, kind, url) {
  return Object.values(entries ?? {}).map((entry) => ({
    title: entry.name, image: entry.image, href: url(entry.id), kind,
    aliases: clean(aliases[entry.key]).split(' ').filter(Boolean),
    name: clean(entry.name), key: clean(entry.key), id: entry.id,
  }));
}

function relevance(entry, query) {
  if (entry.name === query || entry.key === query) return 80;
  if (entry.aliases.includes(query)) return 75;
  if (entry.name.startsWith(query) || entry.key.startsWith(query)) return 55;
  if (query.length < 2) return 0;
  if (entry.name.split(' ').some((token) => token.startsWith(query)) || entry.aliases.some((token) => token.startsWith(query))) return 35;
  return entry.name.includes(query) || entry.key.includes(query) || entry.aliases.join(' ').includes(query) ? 20 : 0;
}

function resultsFor(index, query, limit) {
  if (!query) return [];
  return index.map((entry) => [entry, relevance(entry, query)]).filter(([, score]) => score)
    .sort(([a, first], [b, second]) => second - first || a.title.localeCompare(b.title)).slice(0, limit).map(([entry]) => entry);
}

export function identifierResults(value, {matchUrl, playerUrl}) {
  const query = value.trim();
  if (!query) return [];
  const matchPrefix = /^(?:матч|match)(?:\s*[:#]\s*|\s+)/i.exec(query);
  const playerPrefix = /^(?:игрок|player|friend\s*id|steam\s*id)(?:\s*[:#]\s*|\s+)/i.exec(query);
  const id = playerPrefix ? null : parseMatchId(matchPrefix ? query.slice(matchPrefix[0].length) : query.replace(/^#/, ''));
  const account = matchPrefix || query.startsWith('#') ? null : playerId(playerPrefix ? query.slice(playerPrefix[0].length) : query);
  const found = [];
  if (id && (id.length >= 7 || matchPrefix || query.startsWith('#') || query.includes('/'))) {
    found.push({title: 'Матч #' + id, kind: 'Матч', href: matchUrl(id)});
  }
  if (account) {
    const profile = {title: 'Игрок ' + account, kind: 'Профиль · Friend ID', href: playerUrl(account)};
    if (/^\d{1,9}$/.test(query)) found.unshift(profile);
    else found.push(profile);
  }
  return found;
}

function isNickname(raw) {
  return /[\p{L}\p{N}]/u.test(raw) && !/^\d+$/.test(raw) && !/https?:|[/\\]|\d{7}/i.test(raw) && raw.length >= 3 && raw.length <= 64;
}

async function findPlayers(query, signal) {
  const params = new URLSearchParams({q: query});
  const options = {credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(6500)])};
  try {
    return await fetch('https://api.opendota.com/api/search?' + params, options);
  } catch (error) {
    if (signal.aborted) throw error;
    return fetch(siteApiBase + '/search?' + params, {
      credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(5500)]),
    });
  }
}

export function mountPalette({dialog, trigger, metadata, navigate, matchUrl, heroUrl, playerUrl, pages, canOpen}) {
  const input = dialog.querySelector('input');
  const results = dialog.querySelector('[role=listbox]');
  const status = dialog.querySelector('[role=status]');
  let index = [];
  let choices = [];
  let selected = 0;
  let ready = false;
  let metadataJob;
  let playerDirectoryJob;
  let directory = [];
  let playerCooldown = 0;
  let timer;
  let controller;
  const remoteCache = new Map();

  function show(rows, message = '', keepSelection = false) {
    const keep = keepSelection ? choices[selected]?.href : null;
    choices = rows;
    selected = Math.max(0, rows.findIndex((entry) => entry.href === keep));
    results.innerHTML = rows.map((row, position) => '<div role="option" id="wl-search-option-' + position +
      '" aria-selected="false" data-search-result="' + position + '"><span class="wl-search__thumb">' +
      image(row) + '</span><strong>' + escape(row.title) + '</strong><small>' + escape(row.kind) + '</small></div>').join('');
    status.textContent = message;
    highlight(false);
  }

  function highlight(scroll) {
    const option = results.children[selected];
    for (const row of results.children) row.setAttribute('aria-selected', String(row === option));
    if (option) {
      input.setAttribute('aria-activedescendant', option.id);
      if (scroll) option.scrollIntoView({block: 'nearest'});
    } else input.removeAttribute('aria-activedescendant');
  }

  function cancelRemote() {
    clearTimeout(timer);
    controller?.abort();
    controller = null;
  }

  function update() {
    cancelRemote();
    const raw = input.value.trim();
    if (!raw) return show(pages);
    const identifiers = identifierResults(raw, {matchUrl, playerUrl});
    if (identifiers.length) return show(identifiers);
    const playerPrefix = /^(?:игрок|player)\s*:\s*/i.exec(raw);
    const nickname = (playerPrefix ? raw.slice(playerPrefix[0].length) : raw).trim();
    const query = clean(raw);
    const local = query && !playerPrefix ? resultsFor(index, query, 7) : [];
    const professionals = resultsFor(directory, clean(nickname), 4);
    const immediate = [...local, ...professionals];
    if (local.some((entry) => relevance(entry, query) >= 75) ||
      professionals.some((entry) => entry.name === clean(nickname))) return show(immediate);
    if (!isNickname(nickname)) return show(immediate, immediate.length ? '' : 'Уточните название или укажите числовой ID.');
    const key = nickname.toLowerCase();
    const cached = remoteCache.get(key);
    const merge = (rows) => [...immediate, ...rows.filter((row) => !immediate.some((entry) => entry.href === row.href))];
    if (cached?.until > Date.now()) return show(merge(cached.rows), immediate.length || cached.rows.length ? '' : 'Совпадений нет.');
    const limited = 'OpenDota ограничил поиск по никам. Можно открыть профиль по Friend ID.';
    if (Date.now() < playerCooldown) return show(immediate, immediate.length ? '' : limited);
    show(immediate, immediate.length ? '' : ready ? 'Поиск игроков в OpenDota…' : 'Загружаю каталог…');
    controller = new AbortController();
    const request = controller;
    timer = setTimeout(async () => {
      try {
        const response = await findPlayers(key, request.signal);
        if (response.status === 429) {
          playerCooldown = Date.now() + 60000;
          if (!request.signal.aborted) show(immediate, immediate.length ? '' : limited, true);
          return;
        }
        if (!response.ok) throw new Error('Search unavailable');
        const found = await response.json();
        const rows = (Array.isArray(found) ? found : []).slice(0, 5).flatMap((entry) => {
          const account = parseAccountId(entry.account_id);
          return account && typeof entry.personaname === 'string' ? [{
            title: entry.personaname.slice(0, 90), kind: 'Игрок · ' + account,
            image: entry.avatarfull, href: playerUrl(account),
          }] : [];
        });
        if (remoteCache.size > 50) remoteCache.delete(remoteCache.keys().next().value);
        remoteCache.set(key, {rows, until: Date.now() + 120000});
        if (!request.signal.aborted) show(merge(rows), immediate.length || rows.length ? '' : 'Совпадений нет.', true);
      } catch {
        if (!request.signal.aborted) show(immediate, immediate.length ? '' : 'Поиск по нику недоступен. Открыть профиль можно по Friend ID.', true);
      }
    }, 500);
  }

  function open() {
    if (dialog.open || !canOpen()) return;
    input.value = '';
    dialog.showModal();
    input.focus();
    input.setAttribute('aria-expanded', 'true');
    update();
    playerDirectoryJob ??= fetch('./wardlog/pro-players.json', {credentials: 'omit', signal: AbortSignal.timeout(6500)})
      .then((response) => {
        if (!response.ok) throw new Error('Player directory unavailable');
        return response.json();
      }).then(({players}) => {
        directory = players.map(([id, title]) => ({title, name: clean(title), key: clean(title), aliases: [],
          href: playerUrl(id), kind: 'Про-игрок · ' + id}));
        if (dialog.open && input.value) update();
      }).catch(() => { playerDirectoryJob = null; });
    metadataJob ??= metadata().then(({heroes, items}) => {
      index = [...makeIndex(heroes, spokenHeroes, 'Герой', heroUrl), ...makeIndex(items, spokenItems, 'Предмет', itemUrl)];
      ready = true;
      if (dialog.open && input.value) update();
    }).catch(() => { metadataJob = null; ready = true; });
  }

  function choose(position) {
    if (!choices[position]) return;
    dialog.close();
    navigate(choices[position].href);
  }

  trigger.addEventListener('click', open);
  input.addEventListener('input', update);
  dialog.querySelector('form').addEventListener('submit', (event) => { event.preventDefault(); choose(selected); });
  dialog.querySelector('[data-search-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
    const row = event.target.closest('[data-search-result]');
    if (row) choose(Number(row.dataset.searchResult));
  });
  dialog.addEventListener('close', () => { cancelRemote(); input.setAttribute('aria-expanded', 'false'); });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      dialog.close();
      return;
    }
    if (!choices.length || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length;
    highlight(true);
  });
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || !canOpen()) return;
    const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
    const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.target?.closest?.('input, textarea, select, [contenteditable]');
    if (shortcut || slash) { event.preventDefault(); open(); }
  });
}

export function mountItemCatalog(host, {metadata, id}) {
  host.innerHTML = '<div class="wl-catalog-shell"><header class="page-heading"><div><div class="eyebrow">Предметы Dota 2</div>' +
    '<h1>Каталог предметов</h1></div><a class="app-button" data-route href="?view=builds">Сборки с таймингами</a></header>' +
    '<section class="wl-panel wl-items"><label for="wl-item-filter">Название предмета</label>' +
    '<input type="search" id="wl-item-filter" autocomplete="off" placeholder="БКБ, блинк или Black King Bar">' +
    '<div class="wl-items__grid" aria-busy="true"><div class="loading-bar"></div></div></section></div>';
  const input = host.querySelector('#wl-item-filter');
  const grid = host.querySelector('.wl-items__grid');
  let active = true;
  metadata().then(({items}) => {
    if (!active) return;
    const entries = makeIndex(items, spokenItems, 'Предмет', itemUrl).sort((a, b) => a.title.localeCompare(b.title));
    const current = entries.find((entry) => String(entry.id) === id);
    input.value = current?.title ?? '';
    function draw() {
      const query = clean(input.value);
      const visible = query ? resultsFor(entries, query, 80) : entries;
      grid.innerHTML = visible.length ? visible.map((row) => '<a data-route href="' + row.href + '"' +
        (String(row.id) === id ? ' aria-current="page"' : '') + '>' +
        '<span class="wl-search__thumb">' + image(row, true) + '</span><strong>' + escape(row.title) + '</strong></a>').join('') :
        '<p>Предметы с таким названием не найдены.</p>';
    }
    grid.setAttribute('aria-busy', 'false');
    input.addEventListener('input', draw);
    draw();
  }).catch(() => {
    if (!active) return;
    grid.setAttribute('aria-busy', 'false');
    grid.textContent = 'Каталог временно недоступен.';
  });
  return () => { active = false; };
}
