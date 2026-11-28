const OPENDOTA = 'https://api.opendota.com/api';
const CONSTANTS = 'https://raw.githubusercontent.com/odota/dotaconstants/master/build/';
const STEAM = 'https://cdn.cloudflare.steamstatic.com';
const MAPS = 'https://raw.githubusercontent.com/odota/web/master/public/assets/images/dota2/map/';
const FALLBACK_HEROES = {
  9: ['mirana', 'Mirana'], 13: ['puck', 'Puck'], 21: ['windrunner', 'Windranger'],
  26: ['lion', 'Lion'], 51: ['rattletrap', 'Clockwerk'], 53: ['furion', "Nature's Prophet"],
  64: ['jakiro', 'Jakiro'], 87: ['disruptor', 'Disruptor'], 92: ['visage', 'Visage'],
  108: ['abyssal_underlord', 'Underlord'], 119: ['dark_willow', 'Dark Willow'],
  120: ['pangolier', 'Pangolier'], 123: ['hoodwink', 'Hoodwink'],
  131: ['ringmaster', 'Ringmaster'], 136: ['marci', 'Marci'],
};
const LANES = {1: 'bottom', 2: 'mid', 3: 'top', 4: 'jungle', 5: 'jungle'};
const LANE_ROLES = {1: 'safe', 2: 'mid', 3: 'off', 4: 'jungle'};
const POSITIONS = {POSITION_1: 1, POSITION_2: 2, POSITION_3: 3, POSITION_4: 4, POSITION_5: 5};
const STRATZ_LANES = {SAFE_LANE: 'safe', MID_LANE: 'mid', OFF_LANE: 'off', JUNGLE: 'jungle',
  SAFE: 'safe', MID: 'mid', OFF: 'off'};
const DEFENSIVE_ITEMS = new Set([
  'force_staff', 'glimmer_cape', 'ghost', 'aeon_disk', 'lotus_orb', 'pipe',
  'crimson_guard', 'pavise', 'solar_crest', 'black_king_bar', 'sphere', 'guardian_greaves',
]);
const OTHER_FIGHT_ITEMS = new Set([
  'blink', 'arcane_blink', 'overwhelming_blink', 'swift_blink', 'ultimate_scepter',
  'aghanims_shard', 'cyclone', 'wind_waker', 'sheepstick', 'mekansm', 'vladmir',
  'rod_of_atos', 'spirit_vessel', 'boots_of_bearing', 'orchid', 'bloodthorn',
  'refresher', 'manta', 'assault', 'heart', 'satanic', 'shivas_guard', 'butterfly',
]);
const OBJECTIVE_NAMES = {
  CHAT_MESSAGE_ROSHAN_KILL: 'Рошан убит',
  CHAT_MESSAGE_AEGIS: 'Подобран Aegis',
  CHAT_MESSAGE_AEGIS_STOLEN: 'Aegis украден',
  CHAT_MESSAGE_COURIER_LOST: 'Курьер убит',
  CHAT_MESSAGE_TORMENTOR_KILL: 'Мучитель убит',
  CHAT_MESSAGE_MINIBOSS_KILL: 'Мучитель убит',
};
const TEAM_SLOTS = [0, 1, 2, 3, 4, 128, 129, 130, 131, 132];
const HISTORY_FIELDS = [
  'hero_id', 'start_time', 'duration', 'kills', 'deaths', 'assists',
  'game_mode', 'lobby_type', 'lane', 'lane_role', 'position_est', 'average_rank',
];
const PLAYER_STATS_FIELDS = [
  'gold_per_min', 'xp_per_min', 'hero_damage', 'tower_damage', 'last_hits',
  'obs_placed', 'sen_placed', 'radiant_score', 'dire_score',
];

const list = (value) => Array.isArray(value) ? value : [];
const number = (value) => value !== '' && value != null && Number.isFinite(Number(value)) ? Number(value) : null;
const validId = (value) => /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value));
const safeKey = (value) => typeof value === 'string' && /^[a-zA-Z0-9_]+$/.test(value) ? value : null;
const titleCase = (value) => value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
const timeOrder = (a, b) => a.time - b.time;
const declineHero = (hero) => hero?.heroName || 'Неизвестный герой';

function parseDotaURL(input, collection) {
  const value = String(input ?? '').trim();
  if (/^\d+$/.test(value)) return value;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`);
    const host = url.hostname.replace(/^(www|api)\./, '');
    if (!['dotabuff.com', 'opendota.com', 'stratz.com', 'steamcommunity.com'].includes(host)) return null;
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    if (host === 'steamcommunity.com' && collection !== 'players') return null;
    const path = url.pathname.split('/');
    const index = path.indexOf(host === 'steamcommunity.com' ? 'profiles' : collection);
    return index >= 0 ? path[index + 1] : null;
  } catch {
    return null;
  }
}

export function parseMatchId(input) {
  const value = parseDotaURL(input, 'matches');
  return validId(value) ? value : null;
}

export function parseAccountId(input) {
  const value = parseDotaURL(input, 'players');
  if (!/^[1-9]\d{0,16}$/.test(value)) return null;
  const steamId = BigInt(value);
  const accountId = value.length === 17 ? steamId - 76561197960265728n : steamId;
  return accountId > 0n && accountId < 4294967295n ? String(accountId) : null;
}

function steamImage(path, fallback) {
  if (typeof path === 'string' && path.startsWith('/apps/dota2/')) return STEAM + path;
  return fallback ? `${STEAM}/apps/dota2/images/dota_react/${fallback}` : null;
}

export function normalizeMetadata(raw = {}) {
  const heroes = {};
  for (const [id, [key, name]] of Object.entries(FALLBACK_HEROES)) {
    heroes[id] = {id: Number(id), key, name, image: steamImage(null, `heroes/${key}.png`)};
  }
  for (const [id, entry] of Object.entries(raw.heroes ?? {})) {
    const key = safeKey(entry.name?.replace('npc_dota_hero_', ''));
    if (!key) continue;
    heroes[id] = {
      id: Number(id), key, name: entry.localized_name || titleCase(key),
      image: steamImage(entry.img, `heroes/${key}.png`),
    };
  }
  const items = {};
  const itemsByKey = {};
  for (const [id, key] of Object.entries(raw.item_ids ?? {})) {
    if (id === '0' || !safeKey(key)) continue;
    const entry = raw.items?.[key];
    const item = {id: Number(id), key, name: entry?.dname || titleCase(key),
      image: steamImage(entry?.img, `items/${key}.png`)};
    items[id] = item;
    itemsByKey[key] = item;
  }
  const abilities = {};
  for (const [id, key] of Object.entries(raw.ability_ids ?? {})) {
    if (!safeKey(key)) continue;
    const entry = raw.abilities?.[key];
    abilities[id] = {id: Number(id), key, name: entry?.dname || titleCase(key),
      image: steamImage(entry?.img, `abilities/${key}.png`)};
  }
  return {heroes, items, itemsByKey, abilities, patches: list(raw.patch),
    modes: raw.game_mode ?? {}, lobbies: raw.lobby_type ?? {}, mapImage: mapUrl(null)};
}

const DEFAULT_METADATA = normalizeMetadata();

function mapUrl(patch) {
  const match = /^(\d+)\.(\d+)/.exec(patch ?? '');
  const version = match ? Number(match[1]) * 100 + Number(match[2]) : 740;
  const available = [740, 738, 733, 732, 723, 720, 707, 700, 686, 682].find((entry) => entry <= version);
  return `${MAPS}detailed_${available ?? 'pre682'}.webp`;
}

function patchName(raw, metadata) {
  if (typeof raw.patch === 'string' && raw.patch.includes('.')) return raw.patch;
  const patch = metadata.patches.find((entry) => entry.id === number(raw.patch));
  if (patch) return patch.name;
  return metadata.patches.reduce((latest, entry) => {
    const date = Date.parse(entry.date) / 1000;
    return date <= raw.start_time && date > (Date.parse(latest?.date) / 1000 || 0) ? entry : latest;
  }, null)?.name ?? null;
}

function mapPoint(x, y) {
  const east = number(x);
  const north = number(y);
  if (east == null || north == null) return {x: null, y: null};
  const clamp = (value) => Math.min(1, Math.max(0, value));
  return {x: clamp((east - 64) / 127), y: clamp((191 - north) / 127)};
}

function getPlayerSlot(player) {
  const slot = number(player.player_slot);
  if (slot == null) return null;
  return slot < 5 || slot >= 128 ? slot : slot + 123;
}

function getLogPlayer(entry, players) {
  const slot = getPlayerSlot(entry) ?? TEAM_SLOTS[number(entry.slot)];
  return players.find((player) => player.slot === slot);
}

function namedItem(key, metadata) {
  const itemKey = safeKey(key);
  if (!itemKey) return null;
  return (Object.hasOwn(metadata.itemsByKey, itemKey) ? metadata.itemsByKey[itemKey] : null) ?? {id: null, key: itemKey, name: titleCase(itemKey),
    image: steamImage(null, `items/${itemKey}.png`)};
}

function inventorySlot(value, metadata) {
  const id = number(value);
  if (id != null && Number.isInteger(id) && id >= 0) {
    return id === 0 ? null : metadata.items[id] ?? {id, key: null, name: `Предмет #${id}`, image: null};
  }
  const key = safeKey(value)?.replace(/^item_/, '');
  return key ? namedItem(key, metadata) : null;
}

function slotGroup(values, metadata) {
  return values.some((value) => value != null)
    ? values.map((value) => inventorySlot(value, metadata))
    : null;
}

function aghanimStatus(raw, metadata, inventory, purchases) {
  return [
    {key: 'ultimate_scepter', consumedKey: 'ultimate_scepter_2', field: 'aghanims_scepter', buff: 2},
    {key: 'aghanims_shard', consumedKey: 'aghanims_shard', field: 'aghanims_shard', buff: 12},
  ].map(({key, consumedKey, field, buff}) => {
    const hasBuff = list(raw.permanent_buffs).some((entry) => number(entry?.permanent_buff) === buff);
    const flag = typeof raw[field] === 'boolean' ? Number(raw[field]) : number(raw[field]);
    const hasItem = inventory.some((item) => item?.key === key || item?.key === consumedKey);
    const latestPurchase = purchases.findLast((entry) => entry.key === key || entry.key === consumedKey);
    const active = hasBuff || hasItem || flag === 1 ? true : flag === 0 ? false : null;
    return {...namedItem(key, metadata), active, purchasedAt: latestPurchase?.time ?? null};
  });
}

function damageSources(values, metadata, abilitiesByKey) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return null;
  return Object.entries(values).flatMap(([rawKey, amount]) => {
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return [];
    const key = safeKey(rawKey);
    if (!key) return [];
    if (key === 'null') return [{key, name: 'Атаки и прочее', kind: 'attack', amount}];
    const item = Object.hasOwn(metadata.itemsByKey, key) ? metadata.itemsByKey[key] : null;
    if (item) return [{key, name: item.name, image: item.image, kind: 'item', amount}];
    const ability = abilitiesByKey.get(key);
    if (ability) return [{key, name: ability.name, image: ability.image, kind: 'ability', amount}];
    return [{key, name: titleCase(key), kind: 'unknown', amount}];
  }).sort((a, b) => b.amount - a.amount);
}

function normalizeLaneDensity(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value).flatMap(([x, column]) => {
    if (!column || typeof column !== 'object' || Array.isArray(column) || !/^\d+$/.test(x)) return [];
    return Object.entries(column).flatMap(([y, count]) => {
      if (!/^\d+$/.test(y) || !Number.isSafeInteger(count) || count <= 0) return [];
      if (Number(x) < 64 || Number(x) > 191 || Number(y) < 64 || Number(y) > 191) return [];
      const point = mapPoint(x, y);
      return [[Number(point.x.toFixed(4)), Number(point.y.toFixed(4)), count]];
    });
  });
}

function normalizePlayer(raw, match, metadata, abilitiesByKey) {
  const slot = getPlayerSlot(raw);
  const side = raw.isRadiant != null ? raw.isRadiant ? 'radiant' : 'dire' : slot < 128 ? 'radiant' : 'dire';
  const heroId = number(raw.hero_id);
  const hero = metadata.heroes[heroId];
  const accountId = parseAccountId(raw.account_id);
  const teamKills = number(side === 'radiant' ? match.radiant_score : match.dire_score);
  const kills = number(raw.kills);
  const assists = number(raw.assists);
  const purchases = list(raw.purchase_log).flatMap((purchase) => {
    const item = namedItem(purchase.key, metadata) ?? metadata.items[purchase.item_id];
    const time = number(purchase.time);
    return item && time != null && !item.key?.startsWith('recipe_') ? [{...item, time}] : [];
  }).sort(timeOrder);
  const inventory = slotGroup([raw.item_0, raw.item_1, raw.item_2, raw.item_3, raw.item_4, raw.item_5], metadata);
  const backpack = slotGroup([raw.backpack_0, raw.backpack_1, raw.backpack_2], metadata);
  const items = inventory?.filter(Boolean) ?? [];
  const neutral = inventorySlot(raw.item_neutral, metadata);
  const neutralEnhancement = inventorySlot(raw.item_neutral_enhancement, metadata);
  const neutralHistory = list(raw.neutral_item_history).flatMap((entry) => {
    const time = number(entry?.time);
    const item = inventorySlot(entry?.item_neutral, metadata);
    const enhancement = inventorySlot(entry?.item_neutral_enhancement, metadata);
    return time != null && (item || enhancement) ? [{time, item, enhancement}] : [];
  }).sort(timeOrder);
  const upgradeEvents = list(raw.ability_upgrades);
  const skills = (upgradeEvents.length ? upgradeEvents : list(raw.ability_upgrades_arr)).flatMap((entry) => {
    const value = entry?.ability ?? entry?.id ?? entry;
    if (typeof value !== 'number' && typeof value !== 'string') return [];
    const id = number(value);
    const ability = Object.hasOwn(metadata.abilities, value) ? metadata.abilities[value] : null;
    if (!ability && !(Number.isSafeInteger(id) && id > 0)) return [];
    return [{...(ability ?? {id, key: null, name: `Способность #${id}`, image: null}),
      level: number(entry?.level), time: number(entry?.time)}];
  });
  const firstDefensiveItem = purchases.find((item) => DEFENSIVE_ITEMS.has(item.key)) ?? null;
  const laneLength = Math.max(...[raw.lh_t, raw.dn_t, raw.net_worth_t, raw.gold_t, raw.xp_t].map((series) => list(series).length));
  const laneSeries = Array.from({length: laneLength}, (_, index) => ({
    time: number(raw.times?.[index]) ?? index * 60, lastHits: number(raw.lh_t?.[index]),
    denies: number(raw.dn_t?.[index]), netWorth: number(raw.net_worth_t?.[index]), gold: number(raw.gold_t?.[index]), xp: number(raw.xp_t?.[index]),
  }));
  return {
    slot, heroId, heroKey: hero?.key ?? safeKey(raw.hero_key), heroName: hero?.name || `Герой #${heroId ?? '—'}`,
    heroImage: hero?.image ?? null, accountId, name: raw.name || raw.personaname || null, side,
    role: POSITIONS[raw.position] ?? (number(raw.position_est) >= 1 && number(raw.position_est) <= 5 ? number(raw.position_est) : null),
    lane: LANES[raw.lane] ?? null, laneRole: LANE_ROLES[raw.lane_role] ?? null, kills, deaths: number(raw.deaths), assists,
    lastHits: number(raw.last_hits), denies: number(raw.denies), netWorth: number(raw.net_worth),
    level: number(raw.level), gpm: number(raw.gold_per_min), xpm: number(raw.xp_per_min),
    heroDamage: number(raw.hero_damage), towerDamage: number(raw.tower_damage), heroHealing: number(raw.hero_healing),
    observerWards: number(raw.obs_placed), sentryWards: number(raw.sen_placed), observerKills: number(raw.observer_kills),
    items, inventory, backpack, neutral, neutralEnhancement, neutralHistory,
    neutralKnown: raw.item_neutral != null,
    aghanim: aghanimStatus(raw, metadata, items, purchases),
    damageDealt: damageSources(raw.damage_inflictor, metadata, abilitiesByKey),
    damageReceived: damageSources(raw.damage_inflictor_received, metadata, abilitiesByKey),
    laneDensity: normalizeLaneDensity(raw.lane_pos),
    skills, purchases, earlyDeaths: null,
    killParticipation: teamKills > 0 && kills != null && assists != null ? Math.min(100, (kills + assists) / teamKills * 100) : null,
    firstDefensiveItem, laneSeries, purchasesAvailable: Array.isArray(raw.purchase_log),
  };
}

function heroFromUnit(unit, players) {
  const key = typeof unit === 'string' ? unit.replace('npc_dota_hero_', '') : null;
  return key ? players.find((player) => player.heroKey === key) : undefined;
}

function normalizeWards(rawPlayers, players) {
  return rawPlayers.flatMap((raw) => {
    const player = players.find((entry) => entry.slot === getPlayerSlot(raw));
    if (!player) return [];
    return [['observer', 'obs', 360], ['sentry', 'sen', 420]].flatMap(([type, prefix, lifetime]) => {
      const removals = list(raw[`${prefix}_left_log`]);
      return list(raw[`${prefix}_log`]).flatMap((entry, index) => {
        const time = number(entry.time);
        if (time == null) return [];
        const removed = removals.find((candidate) =>
          candidate.ehandle === entry.ehandle && entry.ehandle != null && number(candidate.time) >= time);
        const removedAt = number(removed?.time);
        const duration = removedAt != null ? removedAt - time : null;
        const attacker = heroFromUnit(removed?.attackername, players);
        const destroyed = duration != null && duration < lifetime - 2 && attacker?.side !== player.side ? attacker : null;
        return [{
          id: `${type}-${player.slot}-${entry.ehandle ?? index}`, type, time, playerSlot: player.slot,
          side: player.side, ...mapPoint(entry.x, entry.y), duration, removedAt,
          destroyedAt: destroyed ? removedAt : null, destroyedBySlot: destroyed?.slot ?? null,
          destroyedBy: destroyed?.heroName ?? null,
        }];
      });
    });
  }).sort(timeOrder);
}

function normalizeKills(rawPlayers, players) {
  const kills = rawPlayers.flatMap((raw) => {
    const killer = players.find((player) => player.slot === getPlayerSlot(raw));
    return list(raw.kills_log).flatMap((entry, index) => {
      const victim = heroFromUnit(entry.key, players);
      const time = number(entry.time);
      if (!killer || !victim || time == null) return [];
      return [{
        id: `kill-${killer.slot}-${time}-${index}`, time, type: 'kill', playerSlot: killer.slot,
        targetSlot: victim.slot, label: `${declineHero(killer)} убивает ${declineHero(victim)}`,
        ...mapPoint(entry.x, entry.y),
      }];
    });
  });
  for (const raw of rawPlayers) {
    const victim = players.find((player) => player.slot === getPlayerSlot(raw));
    if (!victim) continue;
    list(raw.deaths_log).forEach((entry, index) => {
      const time = number(entry.time);
      if (time == null || kills.some((kill) => kill.time === time && kill.targetSlot === victim.slot)) return;
      const killer = heroFromUnit(entry.key ?? entry.attackername, players);
      kills.push({id: `death-${victim.slot}-${time}-${index}`, time, type: 'kill',
        playerSlot: killer?.slot ?? null, targetSlot: victim.slot, label: `Гибнет ${victim.heroName}`,
        ...mapPoint(entry.x, entry.y)});
    });
    const playerDeaths = kills.filter((kill) => kill.targetSlot === victim.slot);
    if (Array.isArray(raw.deaths_log) || (Array.isArray(raw.kills_log) && playerDeaths.length === victim.deaths)) {
      victim.earlyDeaths = playerDeaths.filter((kill) => kill.time >= 0 && kill.time < 600).length;
    }
  }
  return kills.sort(timeOrder);
}

function deathPositions(positions) {
  return Object.entries(positions ?? {}).flatMap(([x, values]) =>
    Object.entries(values ?? {}).flatMap(([y, count]) =>
      number(count) > 0 ? [mapPoint(x, y)] : []));
}

function normalizeFights(raw, players, kills) {
  return list(raw.teamfights).flatMap((fight, index) => {
    const start = number(fight.start);
    const end = number(fight.end);
    if (start == null || end == null) return [];
    const participants = list(fight.players).flatMap((fightPlayer, fightSlot) => {
      const player = players.find((entry) => entry.slot === TEAM_SLOTS[fightSlot]);
      if (!player || !fightPlayer) return [];
      const deaths = number(fightPlayer.deaths);
      const damage = number(fightPlayer.damage);
      const healing = number(fightPlayer.healing);
      const usesAbility = Object.values(fightPlayer.ability_uses ?? {}).some((count) => count > 0);
      if (!(deaths || damage || healing || usesAbility || number(fightPlayer.buybacks))) return [];
      const playerKills = kills.filter((event) => event.targetSlot === player.slot &&
        event.time >= start && event.time <= end);
      const positions = deathPositions(fightPlayer.deaths_pos);
      if (playerKills.length === 1 && positions.length === 1 && playerKills[0].x == null) {
        Object.assign(playerKills[0], positions[0]);
      }
      const purchases = [...new Map(player.purchases
        .filter((item) => item.time <= start && (DEFENSIVE_ITEMS.has(item.key) || OTHER_FIGHT_ITEMS.has(item.key)))
        .map((item) => [item.key, item])).values()];
      return [{slot: player.slot, deaths, damage, healing, goldDelta: number(fightPlayer.gold_delta),
        deathTimes: playerKills.map((event) => event.time), purchases, positions}];
    });
    const points = participants.flatMap((player) => player.positions).filter((point) => point.x != null && point.y != null);
    const center = points.length ? {
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    } : {x: null, y: null};
    return [{id: `fight-${index}`, start, end, deaths: number(fight.deaths), ...center, players: participants}];
  });
}

function buildingName(key) {
  if (typeof key !== 'string') return 'Строение разрушено';
  const side = key.includes('goodguys') ? 'Radiant' : key.includes('badguys') ? 'Dire' : '';
  const tower = /tower(\d)_(top|mid|bot)/.exec(key);
  if (tower) return `Башня T${tower[1]} ${side} · ${{top: 'верх', mid: 'центр', bot: 'низ'}[tower[2]]}`;
  if (key.includes('rax')) return `Казармы ${side} разрушены`.trim();
  if (key.includes('fort')) return `Трон ${side} разрушен`.trim();
  return 'Строение разрушено';
}

function objectiveEvents(raw, players) {
  return list(raw.objectives).flatMap((entry, index) => {
    const time = number(entry.time);
    const label = entry.type === 'building_kill' ? buildingName(entry.key) : OBJECTIVE_NAMES[entry.type];
    if (time == null || !label) return [];
    const player = getLogPlayer(entry, players) || heroFromUnit(entry.unit, players);
    return [{id: `objective-${index}`, time, type: 'objective', playerSlot: player?.slot ?? null,
      targetSlot: null, label, ...mapPoint(entry.x, entry.y)}];
  });
}

function buybackEvents(rawPlayers, players) {
  return rawPlayers.flatMap((raw) => {
    const player = players.find((entry) => entry.slot === getPlayerSlot(raw));
    return list(raw.buyback_log).flatMap((entry) => {
      const time = number(entry.time);
      if (!player || time == null) return [];
      return [{id: `buyback-${player.slot}-${time}`, time, type: 'buyback', playerSlot: player.slot,
        targetSlot: null, label: `${player.heroName} выкупается`, x: null, y: null}];
    });
  });
}

function wardEvents(wards, players) {
  return wards.flatMap((ward) => {
    const player = players.find((entry) => entry.slot === ward.playerSlot);
    const wardName = ward.type === 'observer' ? 'Observer Ward' : 'Sentry Ward';
    const placement = {id: ward.id, time: ward.time, type: 'ward', playerSlot: ward.playerSlot,
      targetSlot: null, label: `${declineHero(player)} ставит ${wardName}`, x: ward.x, y: ward.y};
    if (ward.destroyedAt == null) return [placement];
    return [placement, {...placement, id: `${ward.id}-destroyed`, time: ward.destroyedAt,
      playerSlot: ward.destroyedBySlot, targetSlot: ward.playerSlot, label: `${ward.destroyedBy} снимает ${wardName}`}];
  });
}

function normalizeTimeline(raw) {
  return Array.from({length: Math.max(list(raw.radiant_gold_adv).length, list(raw.radiant_xp_adv).length)}, (_, index) => ({
    time: index * 60, gold: number(raw.radiant_gold_adv?.[index]), xp: number(raw.radiant_xp_adv?.[index]),
  }));
}

export function normalizeOpenDotaMatch(raw, metadata = DEFAULT_METADATA) {
  const id = parseMatchId(raw?.match_id);
  if (!id || !Array.isArray(raw.players) || !raw.players.length) throw new Error('Поставщик не вернул данные матча.');
  const abilitiesByKey = new Map(Object.values(metadata.abilities).map((ability) => [ability.key, ability]));
  const players = raw.players.map((player) => normalizePlayer(player, raw, metadata, abilitiesByKey))
    .filter((player) => player.slot != null).sort((a, b) => a.slot - b.slot);
  const kills = normalizeKills(raw.players, players);
  const wards = normalizeWards(raw.players, players);
  const fights = normalizeFights(raw, players, kills);
  const timeline = normalizeTimeline(raw);
  const patch = patchName(raw, metadata);
  const modeId = number(raw.game_mode);
  const lobby = number(raw.lobby_type);
  return {
    id, duration: number(raw.duration), startedAt: number(raw.start_time), radiantScore: number(raw.radiant_score),
    direScore: number(raw.dire_score), radiantWin: typeof raw.radiant_win === 'boolean' ? raw.radiant_win : null,
    radiantName: raw.radiant_name ?? raw.radiant_team?.name ?? null,
    direName: raw.dire_name ?? raw.dire_team?.name ?? null, mode: modeId, lobby, patch,
    rank: number(raw.average_rank ?? raw.avg_rank_tier), source: 'OpenDota',
    parsed: !!(number(raw.version) || timeline.length || wards.length || kills.length || fights.length),
    players, wards, fights, timeline, positions: [], mapImage: mapUrl(patch), events: [
      ...kills, ...objectiveEvents(raw, players), ...buybackEvents(raw.players, players), ...wardEvents(wards, players),
    ].sort(timeOrder),
  };
}

function stratzLaneCode(lane, side) {
  const value = STRATZ_LANES[lane];
  if (value === 'safe') return side === 'radiant' ? 1 : 3;
  if (value === 'off') return side === 'radiant' ? 3 : 1;
  if (value === 'mid') return 2;
  if (value === 'jungle') return 4;
  return null;
}

function stratzSlot(raw, players) {
  const explicit = number(raw.playerSlot);
  const matching = players.find((player) => number(player.hero_id) === number(raw.heroId));
  if (matching) return getPlayerSlot(matching);
  if (explicit == null) return null;
  if (raw.isRadiant === false && explicit < 5) return explicit + 128;
  return getPlayerSlot({player_slot: explicit});
}

export function normalizeStratzMatch(stratz, metadata = DEFAULT_METADATA, open = null) {
  if (!parseMatchId(stratz?.id) || !list(stratz.players).length) throw new Error('STRATZ не вернул составы команд.');
  const rawPlayers = list(open?.players);
  const mergedPlayers = new Map(rawPlayers.map((player) => [getPlayerSlot(player), player]));
  const totals = {radiant: {kills: 0, complete: true}, dire: {kills: 0, complete: true}};
  for (const raw of stratz.players) {
    const slot = stratzSlot(raw, rawPlayers);
    if (slot == null) continue;
    const radiant = raw.isRadiant ?? (slot < 128);
    const side = radiant ? 'radiant' : 'dire';
    const prior = mergedPlayers.get(slot) ?? {};
    const player = {
      ...prior, player_slot: slot, account_id: raw.steamAccountId || prior.account_id,
      isRadiant: radiant, hero_id: raw.heroId ?? prior.hero_id,
      position: raw.position, lane: stratzLaneCode(raw.lane, side) ?? prior.lane,
      kills: raw.kills ?? prior.kills, deaths: raw.deaths ?? prior.deaths, assists: raw.assists ?? prior.assists,
      last_hits: raw.numLastHits ?? prior.last_hits, denies: raw.numDenies ?? prior.denies,
      gold_per_min: raw.goldPerMinute ?? prior.gold_per_min, xp_per_min: raw.experiencePerMinute ?? prior.xp_per_min,
      net_worth: raw.networth ?? prior.net_worth,
    };
    for (let index = 0; index < 6; index++) player[`item_${index}`] = raw[`item${index}Id`] ?? prior[`item_${index}`];
    mergedPlayers.set(slot, player);
    totals[side].kills += number(player.kills) ?? 0;
    if (number(player.kills) == null) totals[side].complete = false;
  }
  const patch = open?.patch ?? metadata.patches.find((entry) => entry.name === stratz.gameVersion)?.id;
  const raw = {
    ...open, match_id: stratz.id, players: [...mergedPlayers.values()], patch,
    start_time: stratz.startDateTime ?? open?.start_time, duration: stratz.durationSeconds ?? open?.duration,
    radiant_win: stratz.didRadiantWin ?? open?.radiant_win,
    radiant_score: open?.radiant_score ?? stratz.radiantKills ?? (totals.radiant.complete ? totals.radiant.kills : null),
    dire_score: open?.dire_score ?? stratz.direKills ?? (totals.dire.complete ? totals.dire.kills : null),
    average_rank: stratz.averageRank ?? open?.average_rank,
  };
  const match = normalizeOpenDotaMatch(raw, metadata);
  return {...match, source: open ? 'STRATZ + OpenDota' : 'STRATZ'};
}

export function normalizeRecentMatch(raw, metadata = DEFAULT_METADATA) {
  const id = parseMatchId(raw.match_id);
  const slot = getPlayerSlot(raw);
  const side = slot == null ? null : slot < 128 ? 'radiant' : 'dire';
  const heroId = number(raw.hero_id);
  const hero = metadata.heroes[heroId];
  const kills = number(raw.kills);
  const assists = number(raw.assists);
  const teamKills = number(side === 'radiant' ? raw.radiant_score : side === 'dire' ? raw.dire_score : null);
  return {
    id, slot, side, heroId, heroName: hero?.name ?? `Герой #${heroId ?? '—'}`, heroImage: hero?.image ?? null,
    role: POSITIONS[raw.position] ?? number(raw.position_est) ?? (Number(raw.lane_role) === 2 ? 2 : null),
    lane: LANES[raw.lane] ?? null, laneRole: LANE_ROLES[raw.lane_role] ?? null,
    duration: number(raw.duration), startedAt: number(raw.start_time),
    win: side != null && typeof raw.radiant_win === 'boolean' ? (side === 'radiant') === raw.radiant_win : null,
    kills, deaths: number(raw.deaths), assists,
    gpm: number(raw.gold_per_min), xpm: number(raw.xp_per_min), heroDamage: number(raw.hero_damage),
    towerDamage: number(raw.tower_damage), lastHits: number(raw.last_hits),
    observerWards: number(raw.obs_placed), sentryWards: number(raw.sen_placed),
    killParticipation: teamKills > 0 && kills != null && assists != null ? Math.min(100, (kills + assists) / teamKills * 100) : null,
    mode: number(raw.game_mode), lobby: number(raw.lobby_type), matchMmr: null,
    patch: patchName(raw, metadata), rank: number(raw.average_rank), source: 'OpenDota',
  };
}

async function json(fetcher, url, options) {
  const response = await fetcher(url, options);
  if (!response.ok) {
    const message = response.status === 404 ? 'Запись не найдена у поставщика.'
      : response.status === 429 ? 'Поставщик ограничил число запросов. Повторите позже.'
        : `Поставщик данных недоступен (HTTP ${response.status}).`;
    throw Object.assign(new Error(message), {status: response.status});
  }
  return response.json();
}

export function createDotaProvider({
  fetcher = globalThis.fetch, apiBase = OPENDOTA, stratzEndpoint = null, snapshotUrl = null, metadataUrl = null,
} = {}) {
  let proxyCooldown = 0;
  const direct = (path) => json(fetcher, `${OPENDOTA}${path}`, {signal: AbortSignal.timeout(8500), credentials: 'omit'});
  async function read(path) {
    if (apiBase === OPENDOTA || Date.now() < proxyCooldown) return direct(path);
    try {
      return await json(fetcher, `${apiBase}${path}`, {signal: AbortSignal.timeout(9500), credentials: 'omit'});
    } catch (error) {
      if (error.status === 429) proxyCooldown = Date.now() + 60000;
      return direct(path).catch((directError) => { throw directError.status ? directError : error; });
    }
  }
  let metadataPromise;
  let snapshotPromise;
  const matchRequests = new Map();

  const getResource = (name) => json(fetcher, `${CONSTANTS}${name}.json`, {signal: AbortSignal.timeout(6000)})
    .catch(() => read(`/constants/${name}`)).catch(() => null);

  function getMetadata() {
    if (metadataPromise) return metadataPromise;
    const names = ['heroes', 'items', 'item_ids', 'abilities', 'ability_ids', 'patch', 'game_mode', 'lobby_type'];
    const upstream = () => Promise.all(names.map((name) => getResource(name)))
      .then((entries) => Object.fromEntries(names.map((name, index) => [name, entries[index]])));
    metadataPromise = (metadataUrl ? json(fetcher, metadataUrl).catch(upstream) : upstream())
      .then((raw) => raw?.patches ? {...raw, itemsByKey: Object.fromEntries(
        Object.values(raw.items ?? {}).map((item) => [item.key, item])),
      } : normalizeMetadata(raw));
    return metadataPromise;
  }

  function getSnapshot(id) {
    if (!snapshotUrl || typeof snapshotUrl === 'string' && id !== '7944311818') return Promise.reject(new Error('Снимок матча недоступен.'));
    if (typeof snapshotUrl === 'function') {
      const url = snapshotUrl(id);
      return url ? json(fetcher, url) : Promise.reject(new Error('Снимок матча недоступен.'));
    }
    snapshotPromise ??= json(fetcher, snapshotUrl).catch((error) => { snapshotPromise = null; throw error; });
    return snapshotPromise;
  }

  function getMatch(input) {
    const id = parseMatchId(input);
    if (!id) return Promise.reject(new Error('Укажите ID матча или ссылку Dotabuff, OpenDota или STRATZ.'));
    if (!matchRequests.has(id)) {
      const open = read(`/matches/${id}`);
      const stratz = stratzEndpoint ? json(fetcher, `${stratzEndpoint}/${id}`,
        {signal: AbortSignal.timeout(8500)}).catch(() => null) : Promise.resolve(null);
      const loading = Promise.all([open.catch(() => null), stratz, getMetadata()]).then(([raw, stratzMatch, metadata]) => {
        if (stratzMatch) {
          try { return normalizeStratzMatch(stratzMatch.match ?? stratzMatch, metadata, raw); } catch {}
        }
        if (raw) return normalizeOpenDotaMatch(raw, metadata);
        return getSnapshot(id).then((snapshot) => snapshot.match_id ? normalizeOpenDotaMatch(snapshot, metadata) : snapshot)
          .catch(() => open);
      }).finally(() => matchRequests.delete(id));
      matchRequests.set(id, loading);
    }
    return matchRequests.get(id);
  }

  async function getRecentMatches(input, limit = 20) {
    const id = parseAccountId(input);
    if (!id) throw new Error('Укажите числовой Steam ID или ссылку на профиль.');
    const count = Math.max(1, Math.min(50, Math.floor(limit) || 20));
    const fields = new URLSearchParams({limit: String(count), significant: '0'});
    for (const field of HISTORY_FIELDS) fields.append('project', field);
    const path = count === 20 ? `/players/${id}/recentMatches` : `/players/${id}/matches?${fields}`;
    const [raw, metadata] = await Promise.all([read(path), getMetadata()]);
    return list(raw).map((entry) => normalizeRecentMatch(entry, metadata)).filter((entry) => entry.id).slice(0, count);
  }

  async function getPlayer(input) {
    const id = parseAccountId(input);
    if (!id) throw new Error('Укажите числовой Steam ID или ссылку на профиль.');
    const raw = await read(`/players/${id}`);
    return {
      accountId: id, id, name: raw.profile?.personaname || raw.profile?.name || null,
      avatar: raw.profile?.avatarfull || raw.profile?.avatarmedium || null,
      rank: number(raw.rank_tier), leaderboardRank: number(raw.leaderboard_rank), source: 'OpenDota',
      matchHistoryUnavailable: raw.profile?.fh_unavailable === true,
    };
  }

  async function getPlayerMatches(accountId) {
    const id = parseAccountId(accountId);
    if (!id) throw new Error('Укажите числовой Steam ID или ссылку на профиль.');
    const query = new URLSearchParams({limit: '100', significant: '0'});
    for (const field of [...HISTORY_FIELDS, ...PLAYER_STATS_FIELDS]) query.append('project', field);
    const [raw, metadata] = await Promise.all([read(`/players/${id}/matches?${query}`), getMetadata()]);
    if (!Array.isArray(raw)) throw new Error('История OpenDota недоступна.');
    return raw.map((row) => normalizeRecentMatch(row, metadata)).filter((row) => row.id).slice(0, 100);
  }

  async function getPlayerWinLoss(accountId) {
    const id = parseAccountId(accountId);
    if (!id) throw new Error('Укажите числовой Steam ID или ссылку на профиль.');
    const raw = await read(`/players/${id}/wl?significant=0`);
    const wins = number(raw?.win);
    const losses = number(raw?.lose);
    return wins >= 0 && losses >= 0 && wins != null && losses != null ? {wins, losses} : null;
  }

  async function getPlayerRatings(accountId) {
    const id = parseAccountId(accountId);
    if (!id) throw new Error('Укажите числовой Steam ID или ссылку на профиль.');
    const raw = await read(`/players/${id}/ratings`);
    if (!Array.isArray(raw)) throw new Error('История ранга недоступна.');
    return raw.map(({time, rank_tier: rank}) => ({time, rank: number(rank)}));
  }

  async function getPlayerPeers(accountId) {
    const id = parseAccountId(accountId);
    if (!id) throw new Error('Укажите числовой Steam ID или ссылку на профиль.');
    const raw = await read(`/players/${id}/peers?limit=100&significant=0`);
    if (!Array.isArray(raw)) throw new Error('Статистика совместных игр недоступна.');
    return raw.slice(0, 200).flatMap((peer) => {
      const account = parseAccountId(peer.account_id);
      return account && account !== id ? [{id: account, name: peer.personaname || peer.name || null,
        withWins: number(peer.with_win), withGames: number(peer.with_games),
        againstWins: number(peer.against_win), againstGames: number(peer.against_games)}] : [];
    });
  }

  return {getMetadata, getMatch, getPlayer, getRecentMatches, getPlayerMatches, getPlayerWinLoss, getPlayerRatings, getPlayerPeers};
}
