import { spokenHeroes } from './search-terms.js';
import { DRAFT_GUIDES, DRAFT_TACTICS, draftCoverage, draftPracticePicks } from './draft-guidance.js?v=13';

const BASELINE_PRIOR = 20;
const PAIR_PRIOR = 16;
const MINIMUM_PAIR_GAMES = 5;
const MINIMUM_HERO_GAMES = 20;
const POSITIONS = ['Керри', 'Мидер', 'Оффлейнер', 'Поддержка', 'Полная поддержка'];
const SIDES = { radiant: 'Radiant', dire: 'Dire' };
const EMPTY_SLOT = { team: 'radiant', index: 0 };
const whole = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const plural = new Intl.PluralRules('ru-RU');
const markup = (value) => String(value ?? '').replace(/[&<>"']/g, (character) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const fold = (value) => String(value).normalize('NFKD').toLowerCase().replace(/ё/g, 'е').replace(/\p{Mark}|[^a-zа-я0-9]+/gu, ' ').trim();
const games = (count) => whole.format(count) + ' ' + ({ one: 'матч', few: 'матча', many: 'матчей' }[plural.select(count)] ?? 'матча');
const percent = (fraction) => decimal.format(100 * fraction) + '%';
const points = (fraction) => (fraction > 0.0005 ? '+' : '') + decimal.format(Math.abs(fraction) < 0.0005 ? 0 : 100 * fraction) + ' п. п.';

function vote(table, id, won) {
  let sample = table.get(id);
  if (!sample) {
    sample = { games: 0, wins: 0 };
    table.set(id, sample);
  }
  sample.games++;
  sample.wins += Number(won);
}

export function indexDraftMatches(entries) {
  const heroes = new Map();
  for (const game of entries) {
    for (const [team, against, won] of [[game.radiant, game.dire, game.radiantWin], [game.dire, game.radiant, !game.radiantWin]]) {
      for (const id of team) {
        let record = heroes.get(id);
        if (!record) {
          record = { games: 0, wins: 0, allies: new Map(), enemies: new Map() };
          heroes.set(id, record);
        }
        record.games++;
        record.wins += Number(won);
        for (const ally of team) if (id !== ally) vote(record.allies, ally, won);
        for (const enemy of against) vote(record.enemies, enemy, won);
      }
    }
  }
  return heroes;
}

function baseline(record) {
  return (record.wins + BASELINE_PRIOR / 2) / (record.games + BASELINE_PRIOR);
}

const logOdds = (probability) => Math.log(probability / (1 - probability));

export function recommendDraftPicks(index, { allies = [], enemies = [], excluded = new Set(), catalog, eligible = null, limit = 8 } = {}) {
  const contacts = allies.length + enemies.length;
  const candidates = [];
  for (const [id, hero] of index) {
    if (hero.games < MINIMUM_HERO_GAMES || excluded.has(id) || (catalog && !catalog.has(id)) || (eligible && !eligible.has(id))) continue;
    const base = baseline(hero);
    const pairs = [];
    for (const [relation, lineup] of [['allies', allies], ['enemies', enemies]]) {
      for (const peer of lineup) {
        const pair = hero[relation].get(peer);
        if (!pair || pair.games < MINIMUM_PAIR_GAMES) continue;
        const peerEffect = logOdds(baseline(index.get(peer))) * (relation === 'allies' ? 1 : -1);
        const expected = 1 / (1 + Math.exp(-(logOdds(base) + peerEffect)));
        const observed = pair.wins / pair.games;
        const advantage = (pair.wins - expected * pair.games) / (pair.games + PAIR_PRIOR);
        pairs.push({ id: peer, relation, games: pair.games, observed, expected, advantage });
      }
    }
    const advantage = pairs.length ? pairs.reduce((sum, pair) => sum + pair.advantage, 0) / contacts : null;
    candidates.push({ id, base, raw: hero.wins / hero.games, games: hero.games, pairs, advantage });
  }
  const context = candidates.some((hero) => hero.advantage != null);
  const rows = candidates.filter((hero) => !context || hero.advantage != null)
    .sort((a, b) => (context ? b.advantage - a.advantage : b.base - a.base) ||
      b.pairs.length - a.pairs.length || b.games - a.games || a.id - b.id)
    .slice(0, limit);
  return { context, contacts, rows };
}

function heroPortrait(hero, extra = '') {
  const url = String(hero?.image ?? '');
  return /^(https:\/\/|\/(?!\/))/.test(url)
    ? '<img class="draft-portrait ' + extra + '" src="' + markup(url) + '" width="88" height="50" alt="" loading="lazy" decoding="async">'
    : '<span class="draft-portrait draft-portrait-empty ' + extra + '" aria-hidden="true"></span>';
}

function slotName(slot) {
  return slot.team === 'bans' ? 'Бан' : SIDES[slot.team] + ' · ' + POSITIONS[slot.index];
}

function firstOpen(picks) {
  for (const team of Object.keys(SIDES)) {
    const index = picks[team].indexOf(null);
    if (index !== -1) return { team, index };
  }
  return picks.bans.length < 10 ? { team: 'bans', index: picks.bans.length } : null;
}

const tacticalFor = (patch) => patch === '7.42';
const verifiedCount = whole.format(DRAFT_GUIDES.size);

function adviceTags(coverage, id) {
  const [, abilities] = DRAFT_GUIDES.get(id) ?? [];
  if (!abilities?.length) return '';
  return '<ul class="draft-tool-tags" aria-label="Роль в составе">' + abilities.map((key) => {
    const label = DRAFT_TACTICS[key].label;
    const needed = coverage.documented > 0 && coverage.gaps.includes(key);
    return '<li' + (needed ? ' class="draft-tool-fit"' : '') + '>' + (needed ? '<span aria-hidden="true">+</span> ' : '') +
      markup(label) + (needed ? '<span class="draft-sr"> · дополнит состав</span>' : '') + '</li>';
  }).join('') + '</ul>';
}

export function renderDraftSimulator(host, { catalog, patches, rankNames, source, mountLine }) {
  const names = [...catalog.values()].map((hero) => ({
    ...hero,
    searchable: fold([hero.name, hero.key, spokenHeroes[hero.key]].filter(Boolean).join(' '))
  })).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const emptyPicks = () => ({ radiant: Array(5).fill(null), dire: Array(5).fill(null), bans: [] });
  let picks = emptyPicks();
  let active = EMPTY_SLOT;
  let sample = null;
  let loading = true;
  let failed = false;
  let revision = 0;
  let planSide = 'radiant';

  host.innerHTML = [
    '<section class="ins-view draft-studio" aria-labelledby="draft-title">',
      '<header class="draft-banner">',
        '<div><p class="ins-kicker">Тренировка составов</p><h1 id="draft-title">Тренажёр драфта</h1>',
        '<p>Советчик для 7.42. Выбери свою позицию, заполни известные пики и сравни, какие инструменты получит команда.</p></div>',
        '<div class="draft-actions"><button class="ins-button" type="button" data-example>Загрузить пример</button>',
        '<button class="ins-button" type="button" data-reset>Сбросить</button></div>',
      '</header>',
      '<div class="draft-columns">',
        '<div class="draft-builder">',
          '<section class="ins-panel draft-board" aria-label="Составы команд"><div class="draft-teams"></div><div class="draft-bans"></div></section>',
          '<section class="ins-panel draft-plan" aria-labelledby="draft-plan-title">',
            '<header class="draft-panel-top"><div><p class="ins-kicker">Тактика · 7.42</p><h2 id="draft-plan-title">План состава</h2></div>',
              '<button type="button" class="draft-refresh draft-jump" data-analysis-jump>Варианты пика</button></header>',
            '<div class="draft-plan-content" aria-live="polite"></div>',
          '</section>',
          '<section class="ins-panel draft-catalog" aria-labelledby="draft-catalog-title">',
            '<header class="draft-panel-top"><div><h2 id="draft-catalog-title">Герои</h2><p class="draft-slot-description"></p></div>',
              '<label class="ins-field"><span class="draft-sr">Имя героя</span><input type="search" class="draft-hero-search" placeholder="Поиск по имени или сленгу" autocomplete="off"></label>',
            '</header>',
            '<div class="draft-hero-grid" role="group" aria-label="Доступные герои"></div>',
          '</section>',
        '</div>',
        '<section class="ins-panel draft-analysis" aria-labelledby="draft-analysis-title">',
          '<header class="draft-panel-top"><div><p class="ins-kicker">OpenDota · рейтинговые матчи</p><h2 tabindex="-1" id="draft-analysis-title">Варианты пика</h2></div></header>',
          '<div class="draft-filters">',
            '<label class="ins-field"><span>Патч</span><select class="draft-patch">' +
              patches.map((patch) => '<option>' + markup(patch.name) + '</option>').join('') + '</select></label>',
            '<label class="ins-field"><span>Средний ранг</span><select class="draft-rank">' +
              rankNames.map((rank, index) => '<option value="' + index + '">' + markup(rank) + '</option>').join('') + '</select></label>',
          '</div>',
          '<label class="draft-role-control"><input type="checkbox" class="draft-role-filter" checked> Подбирать под выбранную роль</label>',
          '<div class="draft-data"><p class="draft-source"></p><button class="draft-refresh" type="button" data-refresh>Обновить выборку</button></div>',
          '<div class="draft-recommendations" aria-live="polite"></div>',
          '<details class="draft-method"><summary>Как считается преимущество</summary>',
            '<p>Для каждой пары сравниваем фактический винрейт с ожидаемым по базовым винрейтам обоих героев. Базу сглаживаем к 50%, разницу для небольших выборок сглаживаем к нулю. Пары с менее чем 5 матчами пропускаем. Итог усредняем по всем выбранным союзникам и соперникам, считая пары без данных нейтральными.</p>',
            '<p>Выборка OpenDota объединяет обе стороны и все позиции. Оценка показывает разницу в процентных пунктах. Фильтр роли использует редакторский список героев, а оценки матчей берутся из общей выборки выбранного ранга.</p>',
            '<p>OpenDota объединяет буквенные обновления в семейство 7.42. Описание механик сверено с обновлениями Valve. ' +
              '<a href="https://www.dota2.com/patches/7.42" target="_blank" rel="noopener noreferrer">Патч 7.42</a> · ' +
              '<a href="https://www.dota2.com/patches/7.42a" target="_blank" rel="noopener noreferrer">Патч 7.42a</a>.</p>',
          '</details>',
        '</section>',
      '</div>',
      '<p class="draft-sr draft-announcement" role="status"></p>',
      '<details class="ins-panel draft-line"><summary>Позиция 5 · Статистика пары на линии</summary><div class="draft-line-mount"></div></details>',
    '</section>'
  ].join('');

  const studio = host.querySelector('.draft-studio');
  const teams = studio.querySelector('.draft-teams');
  const bans = studio.querySelector('.draft-bans');
  const search = studio.querySelector('.draft-hero-search');
  const grid = studio.querySelector('.draft-hero-grid');
  const announcement = studio.querySelector('.draft-announcement');
  const description = studio.querySelector('.draft-slot-description');
  const recommendations = studio.querySelector('.draft-recommendations');
  const sampleLabel = studio.querySelector('.draft-source');
  const patchSelect = studio.querySelector('.draft-patch');
  const rankSelect = studio.querySelector('.draft-rank');
  const roleFilter = studio.querySelector('.draft-role-filter');
  const plan = studio.querySelector('.draft-plan');
  const planContent = studio.querySelector('.draft-plan-content');
  const refresh = studio.querySelector('[data-refresh]');
  const line = studio.querySelector('.draft-line');

  const usedHeroes = () => new Set([...picks.radiant, ...picks.dire, ...picks.bans].filter(Boolean));

  function teamCard(team) {
    const rows = picks[team].map((id, index) => {
      const hero = catalog.get(id);
      const selected = active?.team === team && active.index === index;
      const label = slotName({ team, index }) + (hero ? ' · ' + hero.name : ' · выбрать героя');
      return '<li class="draft-slot"><button type="button" data-team="' + team + '" data-slot="' + index + '" class="draft-pick" aria-label="' + markup(label) +
        '" aria-pressed="' + selected + '">' + (hero ? heroPortrait(hero) : '<span class="draft-slot-plus" aria-hidden="true">+</span>') +
        '<span><small>' + (index + 1) + ' · ' + POSITIONS[index] + '</small><strong>' + markup(hero?.name ?? 'Выбрать героя') + '</strong></span></button>' +
        (hero ? '<button type="button" class="draft-remove" data-remove="' + team + '" data-slot="' + index + '" aria-label="' + markup('Убрать ' + hero.name + ' из ' + SIDES[team]) + '">×</button>' : '') + '</li>';
    }).join('');
    return '<section class="draft-team draft-team-' + team + '"><header><h2>' + SIDES[team] + '</h2><span>' +
      picks[team].filter(Boolean).length + ' / 5</span></header><ul>' + rows + '</ul></section>';
  }

  function showBoard() {
    teams.innerHTML = teamCard('radiant') + teamCard('dire');
    bans.innerHTML = '<div class="draft-bans-heading"><h2>Баны</h2><span>' + picks.bans.length + ' / 10</span></div><div class="draft-ban-items">' +
      picks.bans.map((id, index) => {
        const hero = catalog.get(id);
        return '<button type="button" class="draft-ban" data-remove="bans" data-slot="' + index + '" aria-label="' + markup('Снять бан ' + hero.name) +
          '" title="' + markup(hero.name + ' · снять бан') + '">' + heroPortrait(hero) + '<span aria-hidden="true">×</span></button>';
      }).join('') + (picks.bans.length < 10
      ? '<button type="button" class="draft-add-ban" data-team="bans" data-slot="' + picks.bans.length + '" aria-pressed="' + (active?.team === 'bans') +
        '"><span aria-hidden="true">+</span> Добавить бан</button>'
      : '') + '</div>';
  }

  function showCatalog() {
    description.textContent = active ? slotName(active) : 'Все позиции и баны заполнены';
    const term = fold(search.value);
    const occupied = usedHeroes();
    const heroes = names.filter((hero) => term.split(/\s+/).every((part) => hero.searchable.includes(part)));
    grid.innerHTML = heroes.length ? heroes.map((hero) => {
      const unavailable = occupied.has(hero.id);
      return '<button type="button" class="draft-hero" data-hero="' + hero.id + '"' + (!active || unavailable ? ' disabled' : '') +
        (unavailable ? ' title="Уже в драфте"' : '') + '>' + heroPortrait(hero) + '<span>' + markup(hero.name) + '</span></button>';
    }).join('') : '<p class="draft-empty">Герои по этому запросу не найдены.</p>';
  }

  function sideCoverage(side, omitActive = false) {
    return draftCoverage(picks[side].filter((_, index) => !omitActive || index !== active.index));
  }

  function showPlan() {
    plan.hidden = !tacticalFor(patchSelect.value);
    roleFilter.closest('label').hidden = plan.hidden;
    if (plan.hidden) return;

    const opposite = planSide === 'radiant' ? 'dire' : 'radiant';
    const main = sideCoverage(planSide);
    const rival = sideCoverage(opposite);
    const replacing = active?.team === planSide && picks[planSide][active.index] != null;
    const focus = replacing ? sideCoverage(planSide, true) : main;
    const focusName = active?.team === planSide ? slotName(active) : SIDES[planSide];
    const rows = Object.entries(DRAFT_TACTICS).map(([key, { label }]) => {
      const owners = focus.tools[key].map((id) => catalog.get(id)?.name).filter(Boolean);
      return '<li' + (owners.length ? ' data-covered' : '') + '><strong>' + markup(label) + '</strong><span>' +
        (owners.length ? markup(owners.join(', ')) : focus.documented === focus.selected && focus.selected ? 'Без подтверждения' : 'Пока неизвестно') + '</span></li>';
    });
    const firstNeed = focus.gaps.find((key) => key === 'save' && rival.tools.engage.length) ?? focus.gaps[0];
    let advice = 'Выбери героев своего состава. Советчик отметит способности, которые уже есть у команды.';
    if (focus.documented) {
      advice = firstNeed ? DRAFT_TACTICS[firstNeed].hint :
        'Состав закрывает четыре задачи. Договорись, кто начинает драку, кто продолжает контроль и какую вышку брать после победы.';
    } else if (focus.selected) {
      advice = 'Для оценки этих пиков ещё нет подсказок. В списке вариантов можно выбрать героя с описанием способностей.';
    }
    const threat = focus.documented && !focus.tools.save.length && rival.tools.engage.length ?
      '<p class="draft-plan-threat">У ' + SIDES[opposite] + ' есть первый ход: ' +
        markup(rival.tools.engage.map((id) => catalog.get(id)?.name).filter(Boolean).join(', ')) + '.</p>' : '';
    planContent.innerHTML = '<div class="draft-plan-meta"><strong>' + markup(focusName) + '</strong><span>' + (replacing ? 'Замена · ' : '') + 'Подсказки по ' +
      whole.format(focus.documented) + ' из ' + whole.format(focus.selected) + ' пиков</span></div><ul class="draft-plan-grid">' + rows.join('') + '</ul>' +
      '<p class="draft-plan-advice"><strong>Что добавить</strong> ' + markup(advice) + '</p>' + threat +
      '<p class="draft-guide-credit">Тактические подсказки для ' + verifiedCount + ' героев · <a href="https://www.dota2.com/heroes" target="_blank" rel="noopener noreferrer">Каталог Valve</a></p>';
  }

  function practiceResults(coverage, excluded) {
    if (!active || active.team === 'bans' || !tacticalFor(patchSelect.value)) return '';
    const rows = draftPracticePicks(active.index + 1, coverage, excluded, catalog);
    if (!rows.length) return '';
    return '<section class="draft-practice" aria-label="Варианты по механикам"><h3>Варианты по механикам</h3>' +
      '<p>Подбор по роли и составу. Для оценки по этому рангу данных пока мало.</p><ol class="draft-results">' +
      rows.map(({ id }) => {
        const hero = catalog.get(id);
        return '<li class="draft-result"><div class="draft-result-row draft-practice-row">' + heroPortrait(hero) +
          '<strong>' + markup(hero.name) + '</strong><button type="button" class="draft-recommend-pick" data-hero="' + id +
          '" aria-label="' + markup('Выбрать ' + hero.name) + '">+</button></div>' + adviceTags(coverage, id) +
          '<p class="draft-result-note">' + markup(DRAFT_GUIDES.get(id)[2]) + '</p></li>';
      }).join('') + '</ol></section>';
  }

  function showRecommendation() {
    recommendations.setAttribute('aria-busy', String(loading));
    refresh.disabled = loading;
    sampleLabel.textContent = sample?.sampleSize ? sample.source + ' · ' + games(sample.sampleSize) :
      failed ? 'Источник недоступен' : loading ? 'Загружаем выборку' : 'Для этого фильтра нет матчей';
    if (loading) {
      recommendations.innerHTML = '<div class="draft-skeleton" aria-hidden="true"><i></i><i></i><i></i></div>';
      return;
    }
    if (!active || active.team === 'bans') {
      recommendations.innerHTML = '<p class="draft-empty">' +
        (active ? 'Выбери позицию в Radiant или Dire, чтобы увидеть варианты пика.' : 'Все места заняты. Выбери героя в составе, чтобы сравнить варианты замены.') + '</p>';
      return;
    }
    const ally = active.team;
    const enemy = ally === 'radiant' ? 'dire' : 'radiant';
    const useGuidance = tacticalFor(patchSelect.value);
    const coverage = sideCoverage(ally, true);
    const excluded = usedHeroes();
    if (!sample?.sampleSize) {
      const practice = practiceResults(coverage, excluded);
      recommendations.innerHTML = practice || '<p class="draft-empty">' +
        (failed ? 'Повтори загрузку выборки. Составы доступны для тренировки.' : 'Попробуй текущий патч или все рейтинги.') + '</p>';
      return;
    }
    const eligible = useGuidance && roleFilter.checked ? new Set([...DRAFT_GUIDES]
      .filter(([, [positions]]) => positions.includes(active.index + 1)).map(([id]) => id)) : null;
    const { rows, context, contacts } = recommendDraftPicks(sample.index, {
      allies: picks[ally].filter((id, index) => id && index !== active.index),
      enemies: picks[enemy].filter(Boolean), excluded, catalog, eligible
    });
    const headline = context ? 'С учётом выбранных героев' : contacts ? 'Базовый винрейт · мало данных о парах' : 'Базовый винрейт · выбери союзников или соперников';
    recommendations.innerHTML = '<div class="draft-recommendation-heading"><strong>' + markup(slotName(active)) + '</strong><small>' + headline + '</small></div>' +
      (!rows.length ? '<p class="draft-empty">Для этого фильтра нет героев с 20 или более матчами.</p>' + practiceResults(coverage, excluded) :
        '<ol class="draft-results">' + rows.map((row) => {
          const hero = catalog.get(row.id);
          const score = row.advantage == null ? percent(row.raw) : points(row.advantage);
          const tone = row.advantage > 0.0005 ? 'ins-positive' : row.advantage < -0.0005 ? 'ins-negative' : '';
          const pairs = row.pairs.length ? '<details class="draft-pair-detail"><summary>' + row.pairs.length + ' из ' + contacts + ' пар с данными</summary><ul>' +
            row.pairs.map((pair) => '<li><span>' + (pair.relation === 'allies' ? 'С ' : 'Против ') + markup(catalog.get(pair.id)?.name ?? pair.id) +
              '<small>' + games(pair.games) + ' · ' + percent(pair.observed) + ' при ожидании ' + percent(pair.expected) + '</small></span><strong>' +
              points(pair.advantage) + '</strong></li>').join('') + '</ul></details>' : '<small class="draft-result-count">' + games(row.games) + '</small>';
          return '<li class="draft-result"><div class="draft-result-row">' + heroPortrait(hero) + '<strong>' + markup(hero.name) + '</strong><span class="draft-score ' +
            tone + '">' + score + '</span><button type="button" class="draft-recommend-pick" data-hero="' + row.id + '" aria-label="' + markup('Выбрать ' + hero.name) +
            '">+</button></div>' + pairs +
            (useGuidance && DRAFT_GUIDES.has(row.id) ? adviceTags(coverage, row.id) +
              '<p class="draft-result-note">' + markup(DRAFT_GUIDES.get(row.id)[2]) + '</p>' : '') + '</li>';
        }).join('') + '</ol>');
  }

  function update() {
    showBoard();
    showCatalog();
    if (active && active.team !== 'bans') planSide = active.team;
    showPlan();
    showRecommendation();
  }

  async function load(preferSnapshot) {
    const attempt = ++revision;
    loading = true;
    failed = false;
    sample = null;
    showPlan();
    showRecommendation();
    try {
      const result = await source({ patch: patchSelect.value, rank: Number(rankSelect.value), draftStudio: true, preferSnapshot });
      if (attempt !== revision || !host.contains(studio)) return;
      sample = result;
    } catch {
      if (attempt !== revision || !host.contains(studio)) return;
      failed = true;
    }
    if (attempt === revision && host.contains(studio)) {
      loading = false;
      showRecommendation();
    }
  }

  studio.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { team, slot, remove, hero } = button.dataset;
    if (team) {
      active = { team, index: Number(slot) };
      update();
      teams.querySelector('[data-team="' + team + '"][data-slot="' + slot + '"]')?.focus({ preventScroll: true });
      if (team === 'bans') bans.querySelector('[data-team="bans"]')?.focus({ preventScroll: true });
    } else if (remove) {
      if (remove === 'bans') picks.bans.splice(Number(slot), 1);
      else picks[remove][Number(slot)] = null;
      active = { team: remove, index: remove === 'bans' ? picks.bans.length : Number(slot) };
      announcement.textContent = 'Герой убран из драфта.';
      update();
      studio.querySelector('[data-team="' + active.team + '"][data-slot="' + active.index + '"]')?.focus({ preventScroll: true });
    } else if (hero && active) {
      const id = Number(hero);
      if (!catalog.has(id) || usedHeroes().has(id)) return;
      if (active.team === 'bans') {
        if (picks.bans.length >= 10) return;
        picks.bans.push(id);
      } else {
        picks[active.team][active.index] = id;
      }
      announcement.textContent = catalog.get(id).name + ' · ' + slotName(active) + '.';
      const nextIndex = picks[active.team].indexOf(null);
      active = active.team !== 'bans' && nextIndex !== -1 ? { team: active.team, index: nextIndex } :
        active.team === 'bans' && picks.bans.length < 10 ? { team: 'bans', index: picks.bans.length } : firstOpen(picks);
      search.value = '';
      update();
      search.focus({ preventScroll: true });
    } else if (button.hasAttribute('data-example')) {
      picks = {
        radiant: [8, 17, null, null, 64].map((id) => catalog.has(id) ? id : null),
        dire: [54, 11, 2, null, null].map((id) => catalog.has(id) ? id : null),
        bans: [41, 71].filter((id) => catalog.has(id))
      };
      active = firstOpen(picks);
      search.value = '';
      update();
      announcement.textContent = 'Учебный состав загружен.';
    } else if (button.hasAttribute('data-reset')) {
      picks = emptyPicks();
      active = EMPTY_SLOT;
      search.value = '';
      update();
      announcement.textContent = 'Составы и баны сброшены.';
    } else if (button === refresh) {
      void load(false);
    } else if (button.hasAttribute('data-analysis-jump')) {
      studio.querySelector('#draft-analysis-title')?.focus();
    }
  });
  search.addEventListener('input', showCatalog);
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !search.value.trim()) return;
    const available = grid.querySelectorAll('button:not(:disabled)');
    if (available.length === 1) available[0].click();
  });
  patchSelect.addEventListener('change', () => void load(true));
  rankSelect.addEventListener('change', () => void load(true));
  roleFilter.addEventListener('change', showRecommendation);
  line.addEventListener('toggle', () => {
    const node = line.querySelector('.draft-line-mount');
    if (line.open && !node.hasChildNodes()) mountLine(node);
  });
  update();
  void load(true);
}

