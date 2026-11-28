const pages = {
  records: {title: 'Рекорды', text: 'Лучшие игры по данным твоего журнала', symbol: 'chart'},
  saved: {title: 'Сохранённое', text: 'Матчи и эпизоды, к которым ты хочешь вернуться', symbol: 'bookmark'},
  notes: {title: 'Заметки', text: 'Выводы с таймкодами и задачи на игру', symbol: 'note'},
  backup: {title: 'Резервная копия', text: 'Перенос журнала между браузерами и устройствами', symbol: 'archive'},
  sources: {title: 'Dotabuff', text: 'Оригинальные страницы матчей и статистики', symbol: 'source'},
};
const dotabuff = 'https://www.dotabuff.com';
const links = [
  ['Герои и предметы', [['Мета героев', '/heroes/meta'], ['Тренды', '/heroes/trends'], ['Статистика линий', '/heroes/lanes'], ['Предметы', '/items']]],
  ['Игроки и матчи', [['Последние матчи', '/matches'], ['Рейтинг игроков', '/players/leaderboard'], ['Подтверждённые игроки', '/players'], ['TrueSight', '/pages/truesight']]],
  ['Киберспорт', [['Турнирные матчи', '/esports/matches'], ['Лиги', '/esports/leagues'], ['Команды', '/esports/teams']]],
];
const shapes = {
  chart: '<path d="M3.5 3.5v13h13M7 13V9m4 4V6m4 7V4"/>',
  bookmark: '<path d="M5 3.5h10v13l-5-3-5 3z"/>',
  note: '<path d="M5 4h10v9l-3 3H5zm3 4h4m-4 3h3"/>',
  archive: '<path d="M4 7h12v9H4zM3 4h14v3H3zM8.5 10.5h3"/>',
  source: '<circle cx="10" cy="10" r="6.5"/><path d="M3.5 10h13M10 3.5a10 10 0 0 1 0 13m0-13a10 10 0 0 0 0 13"/>',
};
const count = new Intl.NumberFormat('ru-RU');
const badge = (icon) => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[icon]}</svg>`;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));

function scoreTile(label, value, href) {
  return `<a class="wl-workspace__metric" data-route href="${href}"><strong>${count.format(value)}</strong><span>${label}</span></a>`;
}

function sourceLink(title, path) {
  return `<a href="${dotabuff}${path}" target="_blank" rel="noopener noreferrer">${title}<span>Dotabuff</span></a>`;
}

export function renderWorkspace(host, {tab, journal, savedCount, onAutoSyncChange, autoSyncOn = true, onSaveLink}) {
  const selected = Object.hasOwn(pages, tab) ? tab : 'records';
  const account = /^d{1,10}$/.test(String(journal.dotabuff?.account ?? '')) ? journal.dotabuff.account : null;
  const profileLink = account ? `<a class="app-button" href="${dotabuff}/players/${account}" target="_blank" rel="noopener noreferrer">Профиль на Dotabuff</a>` : '';
  const total = journal.games.length;
  const notes = (journal.replayNotes ?? []).length;
  host.innerHTML = `<div class="wl-workspace">
    <header class="wl-workspace__heading"><div><p>Личный журнал</p><h1>Моя игра</h1></div><div class="heading-actions">
      <a class="app-button" href="journal.html">Открыть журнал</a><a class="button-accent" href="journal.html?new=1">Записать матч</a></div></header>
    <div class="wl-workspace__metrics">${scoreTile('Матчи в журнале', total, '?view=matches')}${scoreTile('Заметки к разбору', notes, '?view=workspace&tab=notes')}<a class="wl-workspace__metric" data-route href="?view=workspace&tab=saved"><strong data-workspace-count>${count.format(savedCount)}</strong><span>Сохранённые матчи</span></a></div>
    <nav class="wl-workspace__tabs" aria-label="Разделы личного журнала">${Object.entries(pages).map(([key, page]) => `<a data-route href="?view=workspace&tab=${key}"${selected === key ? ' aria-current="page"' : ''}>${badge(page.symbol)}<span>${page.title}</span></a>`).join('')}</nav>
    <section class="wl-workspace__body" aria-label="${pages[selected].title}">
      ${selected === 'sources' || selected === 'notes' ? `<div class="wl-workspace__section-heading"><h2>${pages[selected].title}</h2><p>${pages[selected].text}</p></div>` : ''}
      ${selected === 'saved' ? `<form class="wl-workspace__save-form"><label for="workspace-match-link">Добавить матч по ID или ссылке</label><div><input type="text" id="workspace-match-link" name="match" maxlength="220" placeholder="Например, https://www.dotabuff.com/matches/…" autocomplete="off" required><button class="button-accent" type="submit">Сохранить</button></div><p role="status" data-workspace-save-status hidden></p></form>` : ''}
      ${selected === 'sources' ? `<div class="wl-workspace__source-info"><p>Ссылки открывают оригинальные страницы Dotabuff. Автоматический импорт использует OpenDota. Рекорды, сохранённое и резервные копии работают с данными этого браузера.</p>${profileLink}
        <label class="wl-workspace__switch"><input type="checkbox" data-workspace-sync ${autoSyncOn ? 'checked' : ''}>Фоновое обновление профиля через OpenDota</label><p class="wl-workspace__sync-status" role="status" data-workspace-sync-status hidden></p></div>
        <div class="wl-workspace__source-grid">${links.map(([title, entries]) => `<section class="wl-workspace__source-list"><h3>${esc(title)}</h3>${entries.map(([name,path]) => sourceLink(name, path)).join('')}</section>`).join('')}</div>` : ''}
      <div data-workspace-mount></div></section></div>`;
  const sync = host.querySelector('[data-workspace-sync]');
  function onSync(event) {
    const status = host.querySelector('[data-workspace-sync-status]');
    const enabled = event.currentTarget.checked;
    try {
      onAutoSyncChange(enabled);
      status.textContent = enabled ? 'Фоновое обновление включено.' : 'Фоновое обновление выключено.';
    } catch {
      event.currentTarget.checked = !enabled;
      status.textContent = 'Настройка не сохранилась. Проверь доступ к хранилищу браузера.';
    }
    status.hidden = false;
  }
  const form = host.querySelector('.wl-workspace__save-form');
  function submit(event) {
    event.preventDefault();
    const status = form.querySelector('[data-workspace-save-status]');
    const field = form.elements.match;
    try {
      const changed = onSaveLink(field.value);
      status.textContent = changed ? 'Матч добавлен в сохранённое.' : 'Этот матч уже сохранён.';
      field.value = '';
    } catch (error) {
      status.textContent = error?.message || 'Матч не сохранился.';
    }
    status.hidden = false;
  }
  sync?.addEventListener('change', onSync);
  form?.addEventListener('submit', submit);
  return {
    mount: host.querySelector('[data-workspace-mount]'),
    setSavedCount(value) {
      const target = host.querySelector('[data-workspace-count]');
      if (target) target.textContent = count.format(value);
    },
    setJournalCounts(value) {
      const matches = host.querySelector('.wl-workspace__metric[href="?view=matches"] strong');
      const replayNotes = host.querySelector('.wl-workspace__metric[href="?view=workspace&tab=notes"] strong');
      if (matches) matches.textContent = count.format(value.games.length);
      if (replayNotes) replayNotes.textContent = count.format((value.replayNotes ?? []).length);
    },
    destroy() {
      sync?.removeEventListener('change', onSync);
      form?.removeEventListener('submit', submit);
    },
  };
}
