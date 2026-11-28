export const JOURNAL_KEY = 'wardlog-tracker-v1';
export const LEGEND_MMR = 3080;
const profileSyncKey = 'wardlog-profile-auto-sync';
const days = 86_400_000;
const tiers = ['Рекрут', 'Страж', 'Рыцарь', 'Герой', 'Легенда', 'Властелин', 'Божество'];
const steps = ['I', 'II', 'III', 'IV', 'V'];

export function dateKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function read(key) {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  try {
    const state = JSON.parse(raw);
    return state && Array.isArray(state.games) ? state : null;
  } catch {
    return null;
  }
}

function fresh() {
  return {base: 0, games: [], prep: {hero: 'Jakiro', tasks: '', focus: ['Вардинг']}, weeks: {}};
}

export function currentJournal() {
  return read(JOURNAL_KEY) ?? fresh();
}

export function saveJournal(state) {
  const raw = JSON.stringify(state);
  if (!state.journalId) {
    localStorage.setItem(JOURNAL_KEY, raw);
    return;
  }
  const namedKey = `${JOURNAL_KEY}-${state.journalId}`;
  const old = localStorage.getItem(namedKey);
  localStorage.setItem(namedKey, raw);
  try {
    localStorage.setItem(JOURNAL_KEY, raw);
  } catch (error) {
    if (old == null) localStorage.removeItem(namedKey);
    else localStorage.setItem(namedKey, old);
    throw error;
  }
}

export function isProfileAutoSyncEnabled() {
  try { return localStorage.getItem(profileSyncKey) !== 'off'; } catch { return false; }
}

export function setProfileAutoSyncEnabled(enabled) {
  localStorage.setItem(profileSyncKey, enabled ? 'on' : 'off');
}

export function connectJournal(id) {
  let state = currentJournal();
  const oldId = state.journalId ?? state.dotabuff?.account;
  if (oldId && String(oldId) !== id) {
    state.journalId = oldId;
    saveJournal(state);
    state = read(`${JOURNAL_KEY}-${id}`) ?? fresh();
  } else if (!oldId) {
    state = read(`${JOURNAL_KEY}-${id}`) ?? state;
  }
  state.journalId = id;
  state.dotabuff = {account: id, checked: String(state.dotabuff?.account) === id ? state.dotabuff.checked : 0};
  saveJournal(state);
  return state;
}

export function rankFor(mmr, apiRank) {
  if (mmr == null && Number.isInteger(apiRank) && apiRank >= 11 && apiRank <= 80) {
    const group = Math.floor(apiRank / 10) - 1;
    const step = apiRank % 10;
    return {group: group + 1, name: group < 7 ? `${tiers[group]} ${steps[step - 1] ?? ''}`.trim() : 'Титан', next: null};
  }
  if (mmr == null) return null;
  if (mmr >= 5620) return {group: 8, name: 'Титан', next: null};
  const group = Math.min(6, Math.floor(Math.max(0, mmr) / 770));
  const width = group === 6 ? 200 : 154;
  const start = group * 770;
  const division = Math.min(4, Math.floor(Math.max(0, mmr - start) / width));
  return {group: group + 1, name: `${tiers[group]} ${steps[division]}`, next: start + (division + 1) * width};
}

export function confirmedProgress(state, now = new Date()) {
  const recorded = state.games.filter((game) => Number.isFinite(game.delta));
  const hasStart = state.ratingSet === true || Number.isFinite(state.base) && state.base !== 0;
  const currentMmr = hasStart ? (state.base || 0) + recorded.reduce((sum, game) => sum + game.delta, 0) : null;
  const startOfWeek = dateKey(new Date(now.getTime() - days * 6));
  const today = dateKey(now);
  const week = recorded.filter((game) => game.date >= startOfWeek && game.date <= today);
  return {
    currentMmr, mmr: currentMmr, targetMmr: LEGEND_MMR, goalMmr: LEGEND_MMR,
    goalDate: state.goalDate ?? '', weeklyMmr: week.length ? week.reduce((sum, game) => sum + game.delta, 0) : null,
    weekMatchCount: week.length,
  };
}

export function mergeRecentMatches(state, account, rows) {
  if (String(state.dotabuff?.account) !== account) return 0;
  const imported = (state.imported ??= {});
  const seen = new Set(imported[account] ?? []);
  const existing = new Map(state.games.filter((game) => game.externalId).map((game) => [String(game.externalId), game]));
  let added = 0;
  for (const row of rows) {
    if (!row.id || row.lobby !== 7 || row.win == null || !Number.isFinite(row.startedAt)) continue;
    const id = String(row.id);
    const date = dateKey(new Date(row.startedAt * 1000));
    const result = row.win ? 'Победа' : 'Поражение';
    const kda = [row.kills, row.deaths, row.assists];
    if (!kda.every(Number.isInteger)) continue;
    const current = existing.get(id);
    const metadata = {
      externalId: id, account, startTime: row.startedAt, heroId: row.heroId, duration: row.duration,
      heroImage: row.heroImage, slot: row.slot, gameMode: row.mode, lobby: row.lobby, patch: row.patch, rank: row.rank,
    };
    if (current) {
      for (const [field, value] of Object.entries(metadata)) if (value != null) current[field] = value;
      if ((!current.role || current.role === 'Не указана') && row.role != null) current.role = String(row.role);
      seen.add(id);
      continue;
    }
    if (seen.has(id)) continue;
    const manual = state.games.filter((game) => !game.externalId && game.date === date && game.hero === row.heroName
      && game.result === result && game.kda?.join('/') === kda.join('/'));
    if (manual.length === 1) {
      Object.assign(manual[0], metadata);
    } else {
      const game = {...metadata, id: `db-${account}-${id}`, hero: row.heroName, result, date, kda,
        role: row.role == null ? 'Не указана' : String(row.role), delta: null, reviews: []};
      state.games.push(game);
      existing.set(id, game);
      added += 1;
    }
    seen.add(id);
  }
  imported[account] = [...seen];
  state.dotabuff.checked = Date.now();
  return added;
}

export async function fetchRankedHistory(account, checked, readBatch) {
  const since = checked ? checked - days * 7 : Date.now() - days * 30;
  const lookback = Math.max(1, Math.ceil((Date.now() - since) / days) + 1);
  const rows = [];
  for (let offset = 0; ; offset += 100) {
    const query = new URLSearchParams({lobby_type: '7', limit: '100', date: String(lookback), offset: String(offset)});
    const batch = await readBatch(`/players/${account}/matches?${query}`);
    if (!Array.isArray(batch)) throw new Error('История OpenDota недоступна.');
    rows.push(...batch.filter((entry) => entry.start_time * 1000 >= since));
    if (batch.length < 100 || batch.at(-1).start_time * 1000 < since) break;
  }
  return rows;
}

export function recordReplayNote(note, queue = false) {
  const state = currentJournal();
  const text = String(note.text ?? '').trim();
  if (!text) throw new Error('Заполни заметку.');
  const matchId = String(note.matchId);
  const time = Math.round(Number(note.time) || 0);
  const slot = Number.isInteger(note.playerSlot) ? note.playerSlot : null;
  const list = state.replayNotes ??= [];
  let current = list.find((item) => item.matchId === matchId && item.time === time && item.playerSlot === slot && item.text === text);
  if (!current) {
    current = {id: crypto.randomUUID(), matchId, time, playerSlot: slot, heroId: note.heroId ?? null, text, date: dateKey()};
    list.push(current);
    const entry = state.games.find((game) => String(game.externalId) === matchId);
    if (entry) (entry.reviews ??= []).push({id: current.id, date: current.date, note: text, time, playerSlot: slot});
  }
  if (queue && !current.queued) {
    const prep = state.prep ??= fresh().prep;
    const seconds = Math.abs(time);
    const label = `${time < 0 ? '−' : ''}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    prep.tasks = [prep.tasks, `${label} · ${text}`].filter(Boolean).join('\n');
    current.queued = true;
  }
  saveJournal(state);
}
