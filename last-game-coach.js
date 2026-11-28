import {parseAccountId, parseMatchId} from './data-provider.js?v=10';

const list = (value) => Array.isArray(value) ? value : [];
const finite = Number.isFinite;
const number = new Intl.NumberFormat('ru-RU');
const plural = new Intl.PluralRules('ru-RU');
const date = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'});
const sameSlot = (left, right) => left != null && right != null && String(left) === String(right);
const safeImage = (value) => typeof value === 'string' && /^https:\/\/(?:cdn\.cloudflare\.steamstatic\.com|cdn\.[a-z]+\.steamstatic\.com)\/apps\/dota2\//i.test(value) ? value : null;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

function clock(time) {
  const seconds = Math.abs(Math.round(time));
  return (time < 0 ? '−' : '') + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function positionCode(player) {
  const role = Number(player?.role);
  return [1, 2, 3, 4, 5].includes(role) ? role : null;
}

function makeAdvice(key, label, title, evidence, task, time, weight) {
  return {key, label, title, evidence, task, time, weight};
}

function laneDeaths(player, ownDeaths) {
  const early = ownDeaths.filter(({time}) => time >= 0 && time < 600);
  const reported = Number.isInteger(player.earlyDeaths) && player.earlyDeaths >= early.length;
  const count = reported ? player.earlyDeaths : early.length;
  if (!count) return null;
  const first = early[0];
  const ending = {one: 'смерть', few: 'смерти', many: 'смертей'}[plural.select(count)] ?? 'смертей';
  const evidence = 'До 10:00 ' + (reported ? '' : 'в журнале ') + 'зафиксировано ' + count + ' ' + ending
    + (first ? '. Первый эпизод на ' + clock(first.time) + '.' : '. Точного времени в журнале нет.');
  return makeAdvice('lane', 'Линия', 'Проверь позицию перед первой смертью', evidence,
    'Перед выходом к следующей пачке крипов проверь мини-карту, позиции соперников и путь отхода.',
    first?.time ?? null, count > 1 ? 100 : 88);
}

function waveTempo(player) {
  const role = positionCode(player);
  if (role == null || role > 3) return null;
  const series = list(player.laneSeries);
  const five = series.find((sample) => sample?.time === 300);
  const ten = series.find((sample) => sample?.time === 600);
  if (!finite(five?.lastHits) || !finite(ten?.lastHits) || ten.lastHits < five.lastHits) return null;
  const gain = ten.lastHits - five.lastHits;
  if (gain >= five.lastHits || five.lastHits - gain < 6) return null;
  return makeAdvice('farm', 'Фарм', 'Разбери паузу в фарме после 5:00',
    'К 5:00 — ' + number.format(five.lastHits) + ' добитых крипов. С 5:00 до 10:00 — ещё ' + number.format(gain) + '.',
    'Перед ротацией сначала доведи пачку до безопасной точки и выбери следующую линию или ближайший лагерь.',
    300, 71);
}

function observerTiming(match, player) {
  const wards = list(match.wards).filter((ward) => ward?.type === 'observer' && sameSlot(ward.playerSlot, player.slot)
    && finite(ward.time) && finite(ward.destroyedAt) && ward.destroyedAt >= ward.time);
  const fastest = wards.sort((left, right) => (left.destroyedAt - left.time) - (right.destroyedAt - right.time))[0];
  const duration = fastest ? fastest.destroyedAt - fastest.time : Infinity;
  if (duration > 100) return null;
  return makeAdvice('vision', 'Обзор', 'Проверь маршрут к снятому Observer',
    'Observer установлен на ' + clock(fastest.time) + ' и снят через ' + clock(duration) + '.',
    'Перед следующим Observer проверь стандартную точку Sentry и ставь обзор под ближайшее действие команды.',
    fastest.destroyedAt, 76);
}

function teamfightLoss(match, player, deaths) {
  const fights = list(match.fights).filter((fight) => finite(fight?.start) && finite(fight.end) && fight.end >= fight.start)
    .sort((left, right) => left.start - right.start);
  for (const fight of fights) {
    const own = list(fight.players).find((entry) => sameSlot(entry?.slot, player.slot));
    const deathTime = list(own?.deathTimes).filter(finite).sort((left, right) => left - right)[0]
      ?? deaths.find(({time}) => time >= fight.start && time <= fight.end)?.time;
    if (!finite(deathTime) && !(own?.deaths > 0)) continue;
    const item = player.firstDefensiveItem;
    if (item?.name && finite(item.time) && item.time > fight.end && item.time - fight.start >= 45) {
      return makeAdvice('items', 'Предметы', 'Выбери защиту к первой важной драке',
        'Герой погиб в драке с ' + clock(fight.start) + '. Первый отмеченный защитный предмет — ' +
          item.name + ' на ' + clock(item.time) + '.',
        'До следующей драки определи главную угрозу и проверь, какие компоненты или расходники доступны до выхода.',
        deathTime ?? fight.start, 82);
    }
    const role = positionCode(player);
    const isSupport = role != null && role >= 4;
    return makeAdvice('fight', 'Драки', 'Пересмотри выход на командную драку',
      'Начало драки на ' + clock(fight.start) + (finite(deathTime) ? '. Герой погиб на ' + clock(deathTime) + '.' : '. В сводке отмечена смерть героя.'),
      isSupport ? 'Перед входом выбери союзника для прикрытия и точку, откуда сможешь применить защиту без раннего размена.'
        : 'Перед входом проверь, кто начинает драку, где стоит твоя команда и какие ключевые способности доступны.',
      deathTime ?? fight.start, 81);
  }
  return null;
}

function pressureWindow(match, player, deaths) {
  if (player.side !== 'radiant' && player.side !== 'dire') return null;
  const side = player.side === 'radiant' ? 1 : -1;
  const points = list(match.timeline).filter((point) => finite(point?.time) && finite(point.gold) && point.time >= 480)
    .sort((left, right) => left.time - right.time);
  let largest;
  for (let index = 1; index < points.length; index++) {
    const after = points[index];
    for (let beforeIndex = index - 1; beforeIndex >= 0; beforeIndex--) {
      const before = points[beforeIndex];
      if (after.time - before.time > 125) break;
      const lost = (before.gold - after.gold) * side;
      if (lost < 2000 || lost <= (largest?.lost ?? 0)) continue;
      const death = deaths.find(({time}) => time > before.time && time <= after.time);
      if (death) largest = {lost, before: before.time, after: after.time, death: death.time};
    }
  }
  if (!largest) return null;
  const objective = list(match.events).find((event) => event?.type === 'objective' && finite(event.time)
    && event.time >= largest.before && event.time <= largest.after && /^(Башня|Казармы|Рошан|Терзатель)/i.test(event.label ?? ''));
  return makeAdvice('pressure', 'Карта', 'Проверь решение на отрезке потери золота',
    'Разница по золоту изменилась на ' + number.format(largest.lost) + ' в пользу соперника между ' +
      clock(largest.before) + ' и ' + clock(largest.after) + '. Герой погиб на ' + clock(largest.death) + '.' +
      (objective ? ' Событие в этом отрезке — ' + objective.label + '.' : ''),
    'В похожем отрезке сначала оцени, какой объект команда может защищать впятером и какой ресурс взять в обмен.',
    largest.death, 78);
}

function keepResult(match, player, deaths) {
  if (player.earlyDeaths === 0 && !deaths.some(({time}) => time >= 0 && time < 600) &&
    finite(match.duration) && match.duration >= 600) {
    return makeAdvice('keep-lane', 'Что повторить', 'Сохрани темп безопасной линии',
      'В журнале не отмечено смертей до 10:00.',
      'На первых минутах снова проверяй, где безопасно стоять относительно своей пачки и союзника.',
      600, 40);
  }
  if (player.side !== 'radiant' && player.side !== 'dire') return null;
  const team = player.side === 'radiant' ? match.radiantScore : match.direScore;
  const own = finite(player.kills) && finite(player.assists) ? player.kills + player.assists : null;
  if (!finite(team) || !finite(own) || team < 8 || own / team < .6 || own > team) return null;
  return makeAdvice('keep-fights', 'Что повторить', 'Сохрани участие в командных действиях',
    'Убийство или ассист в ' + number.format(own) + ' из ' + number.format(team) + ' убийств команды.',
    'Повтори маршрут или момент выхода к союзникам, который помогал приходить к размену вовремя.',
    null, 35);
}

export function buildLastGameAdvice(match, player) {
  if (!match || player?.slot == null) return [];
  const deaths = [...new Map(list(match.events).filter((event) => ['kill', 'death'].includes(event?.type)
    && sameSlot(event.targetSlot, player.slot) && finite(event.time)).map((event) => [event.time, event])).values()]
    .sort((left, right) => left.time - right.time);
  const ranked = [
    laneDeaths(player, deaths), waveTempo(player), observerTiming(match, player),
    teamfightLoss(match, player, deaths), pressureWindow(match, player, deaths), keepResult(match, player, deaths),
  ].filter(Boolean).sort((left, right) => right.weight - left.weight);
  const selected = [];
  for (const item of ranked) {
    if (item.key === 'pressure' && selected.some((earlier) => earlier.time === item.time)) continue;
    selected.push(item);
    if (selected.length >= 3) break;
  }
  return selected;
}

export function selectLatestCoachEntry(entries, account) {
  const own = parseAccountId(account);
  return list(entries).find((entry) => entry && parseMatchId(entry.externalId)
    && (!own || !parseAccountId(entry.account) || parseAccountId(entry.account) === own)) ?? null;
}

function matchInformation(match, player) {
  const win = typeof match.radiantWin === 'boolean' && (player.side === 'radiant' || player.side === 'dire')
    ? (player.side === 'radiant') === match.radiantWin : null;
  const kda = [player.kills, player.deaths, player.assists].map((value) => finite(value) ? number.format(value) : '—').join(' / ');
  const portrait = safeImage(player.heroImage);
  return '<div class="lgc-match"><div class="lgc-match__identity">' +
    (portrait ? '<img src="' + esc(portrait) + '" alt="" width="62" height="36">' : '') +
    '<div><strong>' + esc(player.heroName || 'Герой') + '</strong><span>Матч #' + esc(match.id) +
    (match.patch ? ' · ' + esc(match.patch) : '') + '</span></div></div><div class="lgc-match__stats">' +
    (win === null ? '' : '<span class="' + (win ? 'lgc-win' : 'lgc-loss') + '">' + (win ? 'Победа' : 'Поражение') + '</span>') +
    '<strong>' + kda + '</strong>' + (finite(match.duration) ? '<span>' + clock(match.duration) + '</span>' : '') + '</div></div>';
}

function mountResult(host, {match, player, mode, matchUrl, canSave}) {
  const items = buildLastGameAdvice(match, player);
  const provenance = (mode === 'demo' ? 'Демонстрация · финал TI 2024' : 'Поставщик: ' + (match.source || 'открытые данные матча'));
  host.innerHTML = '<div class="lgc-result">' + matchInformation(match, player) +
    '<p class="lgc-source">' + esc(provenance) + ' · автоматические правила разбора</p>' + (items.length ?
    '<ol class="lgc-advice">' + items.map((item, index) => {
      const time = finite(item.time);
      const href = time && matchUrl(match.id, {second: item.time, hero: player.slot});
      return '<li class="lgc-card" data-advice-key="' + item.key + '"><div class="lgc-card__head"><span>' + esc(item.label) +
        '</span>' + (href ? '<a data-route href="' + esc(href) + '" aria-label="Открыть момент ' + clock(item.time) + '">' +
          clock(item.time) + '</a>' : '') + '</div><h3>' + esc(item.title) + '</h3><p>' + esc(item.evidence) + '</p>' +
        '<p class="lgc-card__task">' + esc(item.task) + '</p>' +
        (canSave && time ? '<button type="button" data-lgc-action="queue" data-index="' + index + '">В задачу на игру</button>' : '') + '</li>';
    }).join('') + '</ol>'
    : '<p class="lgc-empty">Доступна только сводка или в событиях нет достаточных данных для отдельного совета. Можно посмотреть полную страницу матча.</p>') +
    '<a class="table-open lgc-match-link" data-route href="' + esc(matchUrl(match.id, {hero: player.slot})) + '">Весь разбор матча</a>' +
    '<p class="lgc-status" role="status"></p></div>';
  return items;
}

export function mountLastGameCoach(host, {entry, accountId, getMatch, matchUrl, demoId, onQueueNote, initiallyOpen = false} = {}) {
  if (!host) return () => {};
  const account = parseAccountId(accountId);
  const latest = parseMatchId(entry?.externalId);
  let request = 0;
  let active = true;
  let shownMatch = null;
  let shownPlayer = null;
  let shownMode = null;
  let advice = [];
  const latestDate = finite(entry?.startTime) ? new Date(entry.startTime * 1000) : null;
  const latestLabel = latest ? [entry?.hero, '#' + latest, latestDate && finite(+latestDate) ? date.format(latestDate) : '']
    .filter(Boolean).join(' · ') : '';
  const prompt = latestLabel ? '<strong>' + esc(latestLabel) + '</strong>' :
    '<span>' + (account ? 'В загруженной истории пока нет публичного матча.' : 'Подключи профиль, чтобы разобрать последний публичный матч.') + '</span>';
  host.classList.add('lgc');
  host.classList.toggle('lgc--page', initiallyOpen);
  host.innerHTML = '<div class="lgc-head"><div class="lgc-copy">' +
    (initiallyOpen ? '' : '<span class="lgc-label">Тренер после матча</span>') +
    '<h2>Что улучшить в следующей игре</h2><p>' + prompt + '</p></div><div class="lgc-controls">' +
    (latest ? '<button class="button-accent" type="button" data-lgc-action="latest">Разобрать последний матч</button>'
      : (account ? '<button class="app-button" type="button" data-sync>Обновить матчи</button>'
        : '<button class="app-button" type="button" data-profile>Подключить профиль</button>')) +
    '<button class="app-button" type="button" data-lgc-action="demo">Пример TI</button></div></div>' +
    (initiallyOpen ? '<form class="lgc-form"><label>Матч по ссылке или ID<input name="match" type="text" autocomplete="off" maxlength="220" placeholder="Например, 7944311818" required></label>' +
      '<button class="app-button" type="submit">Разобрать матч</button></form>' :
      '<a class="lgc-open" data-route href="?view=coach">Разобрать другой матч</a>') +
    '<div class="lgc-output"></div><p class="lgc-announcement" role="status"></p>';
  const region = host.querySelector('.lgc-output');
  const announcement = host.querySelector('.lgc-announcement');

  function drawForPlayer(player) {
    shownPlayer = player;
    advice = mountResult(region.querySelector('.lgc-hero-review'), {
      match: shownMatch, player, mode: shownMode, matchUrl,
      canSave: shownMode !== 'demo' && Boolean(onQueueNote && account && parseAccountId(player.accountId) === account),
    });
  }

  async function load(id, mode) {
    const check = ++request;
    shownMode = mode;
    shownMatch = null;
    shownPlayer = null;
    advice = [];
    region.setAttribute('aria-busy', 'true');
    region.innerHTML = '<div class="lgc-loading" aria-hidden="true"><div class="loading-bar"></div><div class="loading-bar"></div></div>';
    announcement.textContent = 'Загружаем матч…';
    try {
      const match = await getMatch(id);
      if (!active || check !== request) return;
      const available = list(match?.players).filter((player) => Number.isInteger(player?.slot) && player.heroName);
      if (!available.length) throw new Error('В источнике пока нет состава этого матча.');
      const own = account ? available.find((player) => parseAccountId(player.accountId) === account) : null;
      const demo = available.find((player) => parseAccountId(player.accountId) === '91730177') ?? available[0];
      shownMatch = match;
      const select = mode !== 'latest' || !own;
      const selected = mode === 'demo' ? demo : own ?? (mode === 'manual' ? available[0] : null);
      region.innerHTML = (select ? '<label class="lgc-hero-choice">Игрок для разбора<select data-lgc-hero>' +
        (selected ? '' : '<option value="" disabled selected>Выбери героя из состава</option>') + available.map((player) => (
          '<option value="' + player.slot + '"' + (player.slot === selected?.slot ? ' selected' : '') + '>' +
          esc(player.heroName) + (player.name ? ' · ' + esc(player.name) : '') + '</option>'
        )).join('') + '</select></label>' : '') + '<div class="lgc-hero-review"></div>';
      if (selected) {
        drawForPlayer(selected);
        announcement.textContent = '';
      } else announcement.textContent = 'Источник не указал, какой герой связан с профилем. Для разбора выбери героя из состава.';
    } catch (error) {
      if (!active || check !== request) return;
      region.replaceChildren();
      announcement.textContent = error?.status === 429 ? 'Поставщик ограничил запросы. Попробуй чуть позже или открой пример.'
        : (error?.message ? 'Не удалось разобрать матч. ' + error.message : 'Не удалось загрузить матч. Проверь ID и повтори запрос.');
    } finally {
      if (active && check === request) region.removeAttribute('aria-busy');
    }
  }

  function click(event) {
    const button = event.target.closest('button[data-lgc-action]');
    if (!button) return;
    if (button.dataset.lgcAction === 'latest' && latest) load(latest, 'latest');
    if (button.dataset.lgcAction === 'demo' && demoId) load(demoId, 'demo');
    if (button.dataset.lgcAction !== 'queue' || !shownMatch || !shownPlayer) return;
    const item = advice[Number(button.dataset.index)];
    if (!item || !finite(item.time)) return;
    const status = region.querySelector('.lgc-status');
    const note = {matchId: shownMatch.id, playerSlot: shownPlayer.slot, heroId: shownPlayer.heroId, time: item.time, text: item.task};
    button.disabled = true;
    Promise.resolve().then(() => onQueueNote(note)).then(() => {
      button.textContent = 'Добавлено';
      if (status) status.textContent = 'Пункт добавлен в задачи на следующий матч.';
    }).catch(() => {
      button.disabled = false;
      if (status) status.textContent = 'Не удалось записать задачу в журнал.';
    });
  }

  function change(event) {
    if (!event.target.matches('[data-lgc-hero]') || !shownMatch) return;
    const player = list(shownMatch.players).find(({slot}) => String(slot) === event.target.value);
    if (player) {
      drawForPlayer(player);
      announcement.textContent = '';
    }
  }

  function submit(event) {
    if (!event.target.matches('.lgc-form')) return;
    event.preventDefault();
    const id = parseMatchId(event.target.elements.match.value);
    if (id) load(id, 'manual');
    else announcement.textContent = 'Укажи ID матча или ссылку Dotabuff, OpenDota или STRATZ.';
  }

  host.addEventListener('click', click);
  host.addEventListener('change', change);
  host.addEventListener('submit', submit);
  if (initiallyOpen && latest) load(latest, 'latest');
  return () => {
    active = false;
    host.removeEventListener('click', click);
    host.removeEventListener('change', change);
    host.removeEventListener('submit', submit);
  };
}
