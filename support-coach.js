const earlyPhase = 10 * 60;
const pluralRules = new Intl.PluralRules('ru');

const list = (value) => Array.isArray(value) ? value : [];
const validTime = (value) => Number.isFinite(value);
const sameSlot = (left, right) => left != null && right != null && String(left) === String(right);

function clock(time) {
  const seconds = Math.abs(Math.round(time));
  return `${time < 0 ? '−' : ''}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function quantity(value, forms) {
  return `${value} ${forms[pluralRules.select(value)] ?? forms.many}`;
}

function deathReview(match, player) {
  const deaths = list(match.events).filter((event) => ['kill', 'death'].includes(event?.type)
    && sameSlot(event.targetSlot, player.slot) && validTime(event.time) && event.time >= 0 && event.time < earlyPhase)
    .sort((a, b) => a.time - b.time);
  const logged = new Set(deaths.map((event) => event.time)).size;
  const documented = Number.isInteger(player.earlyDeaths) && player.earlyDeaths >= logged;
  const count = documented ? player.earlyDeaths : logged;
  if (!count && !documented) return null;
  if (!count) {
    return {
      key: 'lane', title: 'Линия до 10:00', value: '0 смертей',
      detail: 'Сверь свою позицию с передвижениями керри на линии.',
      time: validTime(match.duration) ? Math.max(0, Math.min(match.duration, earlyPhase)) : null,
      action: 'Перед уходом с линии проверю, может ли керри безопасно добивать крипов и видны ли ближайшие соперники.',
    };
  }
  return {
    key: 'lane', title: 'Смерти до 10:00', value: documented ? `${count}` : `${count} в логе`, time: deaths[0]?.time ?? null,
    detail: deaths.length ? `Первая в записи — ${clock(deaths[0].time)}. Посмотри, что было видно перед выходом.` : 'Точное время в логе отсутствует.',
    action: 'Перед выходом на опасный участок линии проверю мини-карту, позиции соперников и путь назад.',
  };
}

function wardReview(match, player) {
  const observers = list(match.wards).filter((ward) => ward?.type === 'observer' && sameSlot(ward.playerSlot, player.slot) && validTime(ward.time));
  if (!observers.length) return null;
  const removed = observers.filter((ward) => validTime(ward.destroyedAt) && ward.destroyedAt >= ward.time)
    .sort((a, b) => (a.destroyedAt - a.time) - (b.destroyedAt - b.time));
  const ward = removed[0];
  const knownDuration = observers.filter((ward) => validTime(ward.duration) && ward.duration >= 0)
    .sort((a, b) => b.duration - a.duration)[0];
  const latest = observers.reduce((latest, candidate) => candidate.time > latest.time ? candidate : latest);
  const observerCount = `${observers.length} Observer в логе`;
  const value = ward ? `Снят через ${clock(ward.destroyedAt - ward.time)}` : observerCount;
  const detail = ward
    ? `Самый короткий срок среди подтверждённых снятий. ${observerCount}.`
    : knownDuration ? `Самый долгий подтверждённый срок в логе — ${clock(knownDuration.duration)}.` : 'Длительность установки в логе отсутствует.';
  return {
    key: 'ward', title: 'Обзор', value, detail,
    time: ward?.destroyedAt ?? knownDuration?.time ?? latest.time,
    action: 'Перед установкой Observer проверю видимые позиции соперников и выберу точку по маршруту, который команда собирается использовать.',
  };
}

function fightReview(match, player) {
  const fights = list(match.fights).filter((fight) => validTime(fight?.start) && Array.isArray(fight.players))
    .sort((a, b) => a.start - b.start);
  if (!fights.length) return null;
  const involved = fights.flatMap((fight) => {
    const participant = fight.players.find((entry) => sameSlot(entry?.slot, player.slot));
    return participant ? [{fight, participant}] : [];
  });
  const casualty = involved.find(({participant}) => participant.deaths > 0 || list(participant.deathTimes).some(validTime));
  const deathTime = casualty ? list(casualty.participant.deathTimes).filter(validTime).sort((a, b) => a - b)[0] : null;
  const time = deathTime ?? casualty?.fight.start ?? involved[0]?.fight.start ?? fights[0].start;
  return {
    key: 'fight', title: 'Командные драки', value: `${involved.length} из ${fights.length}`, time,
    detail: casualty ? (validTime(deathTime) ? `Первая отмеченная смерть в драке — ${clock(deathTime)}.` : 'Первая драка со смертью героя, точного времени смерти нет.')
      : involved.length ? 'Участие по сводке разобранных драк.' : 'Участие героя в размеченных драках не зафиксировано. Открой первую драку для разбора.',
    action: 'Перед первой командной дракой определю, кого прикрываю, и займу позицию, с которой смогу применить защитную способность или предмет.',
  };
}

function purchaseReview(match, player) {
  const item = player.firstDefensiveItem;
  if (!item || !validTime(item.time) || !item.name) return null;
  const priorFights = list(match.fights).filter((fight) => validTime(fight?.start) && fight.start < item.time).length;
  return {
    key: 'purchase', title: 'Первый защитный предмет', value: `${item.name} · ${clock(item.time)}`, time: item.time,
    detail: priorFights ? `До покупки в логе — ${quantity(priorFights, {one: 'размеченная драка', few: 'размеченные драки', many: 'размеченных драк'})}.`
      : 'Тайминг указан по журналу покупок.',
    action: 'К первой крупной драке выберу защитный предмет под главную угрозу соперника и проверю, успеваю ли собрать нужный компонент.',
  };
}

export function buildSupportReview(match, player) {
  if (!match || player?.slot == null) return [];
  return [deathReview(match, player), wardReview(match, player), fightReview(match, player), purchaseReview(match, player)]
    .filter(Boolean);
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function control(text, className = '') {
  const button = node('button', className, text);
  button.type = 'button';
  return button;
}

export function renderSupportCoach(container, {match, player, onSeek, onCreateNote, onQueueNote}) {
  const rows = buildSupportReview(match, player);
  container.classList.add('support-coach');
  const heading = node('div', 'support-coach__heading');
  heading.append(node('h2', '', 'План разбора'));
  if (player?.heroName) heading.append(node('span', 'support-coach__hero', player.heroName));
  container.replaceChildren(heading);
  if (!rows.length) {
    container.append(node('p', 'support-coach__empty', 'В этом матче пока нет событий для разбора.'));
    return;
  }

  const review = node('ul', 'support-coach__rows');
  for (const row of rows) {
    const entry = node('li', 'support-coach__row');
    const metric = node('div', 'support-coach__metric');
    metric.append(node('span', 'support-coach__category', row.title), node('strong', 'support-coach__value', row.value));
    const details = node('p', 'support-coach__detail', row.detail);
    const buttons = node('div', 'support-coach__buttons');
    entry.append(metric, details, buttons);
    if (validTime(row.time) && onSeek) {
      const seek = control(clock(row.time), 'support-coach__seek');
      seek.setAttribute('aria-label', `${row.title} · открыть ${clock(row.time)}`);
      seek.addEventListener('click', () => onSeek(row.time));
      buttons.append(seek);
    }

    if ((onCreateNote || onQueueNote) && validTime(row.time)) {
      const add = control('Записать вывод');
      add.setAttribute('aria-expanded', 'false');
      add.setAttribute('aria-label', `${row.title} · записать вывод`);
      const form = node('form', 'support-coach__note');
      form.hidden = true;
      const label = node('label', '', 'Вывод на следующий матч');
      const input = node('textarea');
      input.value = row.action;
      input.rows = 2;
      input.maxLength = 400;
      input.required = true;
      label.append(input);
      const formActions = node('div', 'support-coach__note-actions');
      const status = node('span', 'support-coach__status');
      status.setAttribute('role', 'status');
      const actions = [];
      if (onCreateNote) actions.push([control('В заметки'), 'note']);
      if (onQueueNote) actions.push([control('На следующий матч'), 'queue']);
      for (const [button, value] of actions) {
        button.type = 'submit';
        button.name = 'action';
        button.value = value;
        formActions.append(button);
      }
      formActions.append(status);
      form.append(label, formActions);
      add.addEventListener('click', () => {
        form.hidden = !form.hidden;
        add.setAttribute('aria-expanded', String(!form.hidden));
        if (!form.hidden) input.focus();
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text) { input.focus(); return; }
        const queue = event.submitter?.value === 'queue' || !onCreateNote;
        const save = queue ? onQueueNote : onCreateNote;
        if (!save) return;
        for (const [button] of actions) button.disabled = true;
        try {
          await save({matchId: match.id, time: row.time, playerSlot: player.slot, heroId: player.heroId ?? null, text});
          status.textContent = queue ? 'Добавлено в задачи на матч.' : 'Добавлено в заметки.';
        } catch {
          status.textContent = 'Не удалось сохранить вывод.';
        } finally {
          for (const [button] of actions) button.disabled = false;
        }
      });
      buttons.append(add);
      entry.append(form);
    }
    review.append(entry);
  }
  container.append(review);
}
