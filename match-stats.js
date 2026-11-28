const n = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1});
const noValue = '—';
const teams = {radiant: 'Radiant', dire: 'Dire'};

const groups = {
  combat: {label: 'Бой', initial: 'heroDamage', cols: [
    ['kills', 'Убийства'], ['deaths', 'Смерти'], ['assists', 'Ассисты'], ['killParticipation', 'Участие в убийствах', '%'],
    ['heroDamage', 'Урон героям'], ['towerDamage', 'Урон башням'], ['heroHealing', 'Лечение'],
  ]},
  economy: {label: 'Экономика', initial: 'netWorth', cols: [
    ['netWorth', 'Общая ценность'], ['gpm', 'Золото / мин'], ['xpm', 'Опыт / мин'], ['lastHits', 'Добивания'], ['denies', 'Денаи'],
  ]},
  vision: {label: 'Варды', initial: 'observerWards', cols: [
    ['observerWards', 'Observer поставлено'], ['sentryWards', 'Sentry поставлено'], ['observerKills', 'Observer снято'],
  ]},
};
const phaseMetrics = [['gold', 'Заработанное золото'], ['xp', 'Опыт'], ['lastHits', 'Добивания'], ['denies', 'Денаи'], ['netWorth', 'Общая ценность']];
const finalMetrics = [['heroDamage', 'Урон героям'], ['heroHealing', 'Лечение'], ['killParticipation', 'Участие в убийствах', '%'], ['netWorth', 'Общая ценность'], ['gpm', 'Золото / мин'], ['observerWards', 'Observer поставлено']];

const e = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
const textValue = (value, unit = '') => Number.isFinite(value) ? `${n.format(value)}${unit}` : noValue;
const timeLabel = (time) => `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;
const allowedImage = (value) => typeof value === 'string' && (value.startsWith('https://') || value.startsWith('/img/')) ? e(value) : '';

function name(player) {
  return player?.heroName || `Герой #${player?.heroId ?? '—'}`;
}

function portrait(player) {
  const url = allowedImage(player.heroImage);
  return url ? `<img src="${url}" alt="" loading="lazy" width="44" height="28">` : '<span class="wl-match-stats__empty-portrait" aria-hidden="true"></span>';
}

function valueRow(label, left, right, unit, ourSide, theirSide) {
  const top = Math.max(0, Number.isFinite(left) ? left : 0, Number.isFinite(right) ? right : 0);
  const size = (value) => top && Number.isFinite(value) ? Math.min(100, Math.max(0, value / top * 100)) : 0;
  return `<div class="wl-match-stats__duel-row"><span class="wl-match-stats__number">${textValue(left, unit)}</span><div class="wl-match-stats__bar wl-match-stats__bar--left" aria-hidden="true"><span data-side="${ourSide}" style="width:${size(left)}%"></span></div><span class="wl-match-stats__measure">${label}</span><div class="wl-match-stats__bar" aria-hidden="true"><span data-side="${theirSide}" style="width:${size(right)}%"></span></div><span class="wl-match-stats__number">${textValue(right, unit)}</span></div>`;
}

export function comparisonPhases(left, right) {
  const select = (series) => new Map((series ?? []).filter((row) => Number.isInteger(row.time) && row.time >= 300
    && phaseMetrics.some(([key]) => Number.isFinite(row[key]))).map((row) => [row.time, row]));
  const ours = select(left?.laneSeries);
  const theirs = select(right?.laneSeries);
  return [...ours.keys()].filter((time) => theirs.has(time) && time % 300 === 0).sort((a, b) => a - b)
    .map((time) => ({time, left: ours.get(time), right: theirs.get(time)}));
}

export function sortMatchPlayers(players, key, direction) {
  return [...players].sort((left, right) => {
    const a = left[key];
    const b = right[key];
    if (!Number.isFinite(a)) return Number.isFinite(b) ? 1 : left.slot - right.slot;
    if (!Number.isFinite(b)) return -1;
    return (direction === 'ascending' ? a - b : b - a) || left.slot - right.slot;
  });
}

export function renderMatchStats(container, {match, selectedSlot, onPlayerSelect, onSeek}) {
  const players = match.players ?? [];
  let slot = players.some((row) => row.slot === selectedSlot) ? selectedSlot : players[0]?.slot;
  let opponentSlot;
  let time = null;
  let group = 'combat';
  let sort = groups[group].initial;
  let direction = 'descending';

  function render() {
    const selected = players.find((player) => player.slot === slot);
    if (!selected) { container.innerHTML = '<p class="ward-match__empty">Составы матча пока недоступны.</p>'; return; }
    const opponents = players.filter((player) => player.side !== selected.side);
    const opponent = opponents.find((player) => player.slot === opponentSlot)
      ?? opponents.find((player) => selected.role != null && player.role === selected.role) ?? opponents[0];
    opponentSlot = opponent?.slot;
    const phases = comparisonPhases(selected, opponent);
    const phase = phases.find((sample) => sample.time === time);
    if (!phase) time = null;
    const metrics = phase ? phaseMetrics : finalMetrics;
    const table = groups[group];
    const tableRows = sortMatchPlayers(players, sort, direction);

    container.innerHTML = `<div class="wl-match-stats">
      ${opponent ? `<section class="wl-match-stats__card" aria-labelledby="wl-duel-title">
        <div class="wl-match-stats__header"><h2 id="wl-duel-title">Сравнение героев</h2><div class="wl-match-stats__actions">
          <label><span>Соперник</span><select data-stats-opponent aria-label="Соперник для сравнения">${opponents.map((candidate) => `<option value="${candidate.slot}" ${candidate.slot === opponentSlot ? 'selected' : ''}>${e(name(candidate))}</option>`).join('')}</select></label>
          <label><span>Срез</span><select data-stats-phase aria-label="Время сравнения"><option value="">Итог матча</option>${phases.map((sample) => `<option value="${sample.time}" ${sample.time === time ? 'selected' : ''}>${timeLabel(sample.time)}</option>`).join('')}</select></label>
          ${phase ? `<button type="button" data-stats-seek="${phase.time}">К моменту ${timeLabel(phase.time)}</button>` : ''}
        </div></div>
        <div class="wl-match-stats__opponents"><div data-side="${selected.side}">${portrait(selected)}<span>${e(name(selected))}<small>${teams[selected.side] ?? ''}</small></span></div><div data-side="${opponent.side}"><span>${e(name(opponent))}<small>${teams[opponent.side] ?? ''}</small></span>${portrait(opponent)}</div></div>
        <div class="wl-match-stats__duel">${metrics.map(([key, label, unit]) => valueRow(label, (phase?.left ?? selected)[key], (phase?.right ?? opponent)[key], unit, selected.side, opponent.side)).join('')}</div>
      </section>` : ''}
      <section class="wl-match-stats__card" aria-labelledby="wl-scoreboard-title">
        <div class="wl-match-stats__header"><h2 id="wl-scoreboard-title">Все игроки · итог матча</h2><div class="wl-match-stats__actions" role="group" aria-label="Показатели матча">${Object.entries(groups).map(([id, option]) => `<button type="button" data-stats-group="${id}" aria-pressed="${id === group}">${option.label}</button>`).join('')}</div></div>
        <div class="wl-match-stats__scroll" tabindex="0" aria-label="Таблица статистики игроков"><table><thead><tr><th scope="col">Герой</th>${table.cols.map(([key, label]) => `<th scope="col" ${key === sort ? `aria-sort="${direction}"` : ''}><button type="button" data-stats-sort="${key}">${label}${key === sort ? `<span class="wl-match-stats__sort" data-ascending="${direction === 'ascending'}" aria-hidden="true"></span>` : ''}</button></th>`).join('')}</tr></thead>
        <tbody>${tableRows.map((row) => `<tr ${row.slot === slot ? 'data-stats-active' : ''}><th scope="row"><button type="button" data-stats-player="${row.slot}" data-side="${row.side}" aria-pressed="${row.slot === slot}">${portrait(row)}<span>${e(name(row))}<small>${teams[row.side] ?? ''}${Number.isInteger(row.role) ? ` · поз. ${row.role}` : ''}</small></span></button></th>${table.cols.map(([key, , unit]) => `<td>${textValue(row[key], unit)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      </section></div>`;
  }

  function handleClick(event) {
    const button = event.target.closest('button');
    if (!button || !container.contains(button)) return;
    const {statsGroup, statsSort, statsPlayer, statsSeek} = button.dataset;
    if (statsSeek !== undefined) { onSeek?.(+statsSeek); return; }
    if (statsPlayer !== undefined) {
      slot = +statsPlayer;
      onPlayerSelect?.(slot);
      render();
      container.querySelector(`[data-stats-player="${slot}"]`)?.focus({preventScroll: true});
      return;
    }
    if (statsGroup && statsGroup !== group) {
      group = statsGroup; sort = groups[group].initial; direction = 'descending';
      render();
      container.querySelector(`[data-stats-group="${group}"]`)?.focus({preventScroll: true});
    } else if (statsSort) {
      direction = sort === statsSort && direction === 'descending' ? 'ascending' : 'descending';
      sort = statsSort;
      render();
      container.querySelector(`[data-stats-sort="${sort}"]`)?.focus({preventScroll: true});
    }
  }

  function handleChange(event) {
    const target = event.target;
    if (target.hasAttribute('data-stats-opponent')) {
      opponentSlot = +target.value;
      render();
      container.querySelector('[data-stats-opponent]')?.focus({preventScroll: true});
    } else if (target.hasAttribute('data-stats-phase')) {
      time = target.value === '' ? null : +target.value;
      render();
      container.querySelector('[data-stats-phase]')?.focus({preventScroll: true});
    }
  }

  container.addEventListener('click', handleClick);
  container.addEventListener('change', handleChange);
  render();
  return {
    setSelectedSlot(next) {
      if (slot === next || !players.some((row) => row.slot === next)) return;
      slot = next;
      render();
    },
    destroy() {
      container.removeEventListener('click', handleClick);
      container.removeEventListener('change', handleChange);
    },
  };
}
