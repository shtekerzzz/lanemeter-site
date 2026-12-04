const heroes = new Set('abyssal_underlord chen dark_willow enchantress furion lich marci mirana pangolier puck pugna rattletrap venomancer visage warlock windrunner'.split(' '));
const items = new Set('arcane_boots black_king_bar blink boots bracer crimson_guard devastator force_staff greater_crit guardian_greaves gungir heavens_halberd hurricane_pike lifesteal magic_wand mithril_hammer monkey_king_bar null_talisman octarine_core pipe power_treads quelling_blade solar_crest soul_ring tranquil_boots travel_boots ultimate_scepter vanguard vladmir'.split(' '));
export function localArt(url) {
  if (typeof url !== 'string') return null;
  const match = /\/dota_react\/(heroes|items)\/([a-z0-9_]+)\.png(?:\?|$)/i.exec(url);
  if (match && (match[1] === 'heroes' ? heroes : items).has(match[2])) return './wardlog/art/' + match[1] + '/' + match[2] + '.webp';
  return url;
}
export function illustratedMatch(replay, overview) {
  if (!overview || String(overview.matchId) !== String(replay.id)) return replay;
  const scoreboard = new Map(overview.players.map(row => [row.heroId, row]));
  return {...replay, radiantScore: overview.radiantScore, direScore: overview.direScore, radiantWin: overview.radiantWin,
    duration: overview.duration, summarySource: overview.source.url, series: overview.league.name,
    players: replay.players.map(player => {
      const row = scoreboard.get(player.heroId);
      return row ? {...player, kills: row.kills, deaths: row.deaths, assists: row.assists, netWorth: row.netWorth, name: row.name} : player;
    })};
}
