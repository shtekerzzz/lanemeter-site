/* Shared by the journal and the dashboard. A checkpoint never creates a match. */
(() => {
  function orderedGames(state) {
    return [...state.games].sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || 0) - (b.startTime || 0));
  }
  function after(game, point) {
    if (Number.isFinite(game.startTime)) return game.startTime * 1000 > point.at;
    if (game.date !== point.date) return game.date > point.date;
    return !point.through.includes(String(game.id));
  }
  function points(state) {
    return [...(state.ratingCheckpoints || [])].sort((a, b) => a.at - b.at);
  }
  function total(state) {
    const point = points(state).at(-1);
    if (!point && !state.ratingSet && !state.base) return null;
    return state.games.reduce((value, game) => value + (Number.isFinite(game.delta) && (!point || after(game, point)) ? game.delta : 0), point?.value ?? state.base ?? 0);
  }
  function ledger(state) {
    const history = points(state);
    const running = new Map(history.map(point => [point, point.value]));
    let base = state.base || 0;
    return orderedGames(state).map(game => {
      const delta = Number.isFinite(game.delta) ? game.delta : 0;
      base += delta;
      let value = state.ratingSet || state.base || !history.length ? base : null;
      for (const point of history) if (after(game, point)) {
        value = running.get(point) + delta;
        running.set(point, value);
      }
      return {...game, mmr: value};
    });
  }
  function confirm(state, value, date, at = Date.now()) {
    if (!Number.isInteger(value) || value < 0 || value > 30000 || !Number.isSafeInteger(at)) throw new Error('Проверь значение MMR.');
    const history = state.ratingCheckpoints ||= [];
    if (history.some(point => point.at === at) || history.some(point => point.at > at)) return false;
    history.push({value, date, at, through: state.games.filter(game => game.date === date && !Number.isFinite(game.startTime)).map(game => String(game.id))});
    return true;
  }
  globalThis.WardlogRating = {total, ledger, confirm};
})();
