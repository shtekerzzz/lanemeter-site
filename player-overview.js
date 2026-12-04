import {rankFor, LEGEND_MMR} from './journal-store.js?v=19';

export function checkpointFromLink(hash) {
  const values = new URLSearchParams(hash.replace(/^#/, ''));
  const rating = values.get('mmr'), date = values.get('on'), at = Number(values.get('at')), goal = values.get('goal');
  if (!/^\d{1,5}$/.test(rating ?? '') || Number(rating) > 30000 || !Number.isSafeInteger(at) || at <= 0) return null;
  const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
  if (!validDate(date) || Math.abs(Date.parse(date) - at) > 2 * 86400000) return null;
  return {value: Number(rating), date, at, goal: validDate(goal) ? goal : null};
}
const pool = [['Jakiro','jakiro',64],['Disruptor','disruptor',87],['Ringmaster','ringmaster',131],['Lion','lion',26],['Windranger','windrunner',21],['Hoodwink','hoodwink',123]];
const number = new Intl.NumberFormat('ru-RU');
const day = new Intl.DateTimeFormat('ru-RU',{day:'numeric', month:'short', timeZone:'UTC'});
const fmt = value => value == null ? '—' : number.format(value);
function dateLabel(date) { return date ? day.format(new Date(date + 'T12:00:00Z')) : ''; }
function chart(history) {
  const values = new Map(history.filter(([date, value]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(value)));
  const points = [...values].sort(([a],[b]) => a.localeCompare(b)).slice(-30);
  if (!points.length) return '<div class="rating-empty">Здесь появятся твои подтверждённые отметки MMR.</div>';
  const dates = points.map(([d]) => Date.parse(d)), ratings = points.map(([,v])=>v);
  const lo = Math.min(...ratings), hi = Math.max(...ratings);
  const xy = points.map(([,v],i)=>[6 + 308 * (dates[i]-dates[0]) / (dates.at(-1)-dates[0] || 1), 44 - 33 * (v-lo) / (hi-lo || 1)]);
  const path = xy.map(([x,y],i) => (i ? 'L' : 'M') + x.toFixed(1)+' '+y.toFixed(1)).join(' ');
  return `<figure class="rank-chart"><figcaption>Подтверждённый MMR</figcaption><svg viewBox="0 0 320 56" role="img" aria-label="Динамика рейтинга от ${fmt(ratings[0])} до ${fmt(ratings.at(-1))} MMR">
    <path d="M0 13H320 M0 30H320 M0 47H320" class="rank-grid"/><path d="${path}" class="rank-line"/>
    ${xy.map(([x,y],i)=>`<g tabindex="0" aria-label="${dateLabel(points[i][0])}, ${ratings[i]} MMR"><title>${dateLabel(points[i][0])} · ${fmt(ratings[i])} MMR</title><circle cx="${x}" cy="${y}" r="8" fill="transparent"/><circle cx="${x}" cy="${y}" r="2.6"/></g>`).join('')}</svg>
    <div><span>${dateLabel(points[0][0])}</span><span>${points.length > 1 ? dateLabel(points.at(-1)[0]) : ''}</span></div></figure>`;
}
export function ratingPanel({journal, progress, apiRank, claim}) {
  const total = progress.currentMmr;
  const ranks = rankFor(total, apiRank);
  const next = ranks?.next;
  const targetDate = progress.goalDate;
  const personalHistory = globalThis.WardlogRating.ledger(journal).filter(g=>Number.isFinite(g.delta)&&Number.isFinite(g.mmr)).map(g=>[g.date,g.mmr]);
  for (const point of journal.ratingCheckpoints || []) {
    const after = journal.games.some(g => g.date === point.date && (g.startTime ? g.startTime * 1000 > point.at : !point.through.includes(String(g.id))));
    if (!after) personalHistory.push([point.date, point.value]);
  }
  const history = personalHistory;
  const percentage = total == null ? 0 : Math.min(100, Math.max(0, total/LEGEND_MMR*100));
  const recent = journal.ratingCheckpoints?.at(-1)?.date;
  return `<section class="player-rank wl-panel"><header><span class="over-label">Рейтинговый прогресс</span><a class="table-open" href="journal.html?rating=1">${total == null ? 'Указать MMR' : 'Изменить MMR'}</a></header>
   <div class="rank-main">${ranks ? `<img src="./img/rank${ranks.group}.png" width="70" height="70" alt="">` : ''}<div><p class="rank-big">${fmt(total)} <small>MMR</small></p><b>${ranks?.name ?? 'Звание пока неизвестно'}</b></div></div>
   <div class="rank-next"><div><small>Следующее звание</small><strong>${next != null ? rankFor(next).name : '—'}</strong><span>${next != null ? 'ещё '+fmt(Math.max(0,next-total))+' MMR' : ''}</span></div>
    <div><small>До Легенды I</small><strong>${total == null ? '—' : fmt(Math.max(0,LEGEND_MMR-total))} <small>MMR</small></strong><span>${targetDate ? 'цель на '+dateLabel(targetDate) : 'цель · 3 080 MMR'}</span></div></div>
    <div class="rank-meter" role="meter" aria-label="До Легенды I" aria-valuenow="${Math.round(percentage)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${percentage}%"></i></div>
    ${chart(history)}<footer><span>${recent ? 'Отметка за '+dateLabel(recent) : 'Личный журнал'}</span>${claim ? `<button data-claim-rating type="button" class="table-open">Сохранить ${fmt(claim.value)} MMR</button>` : '<a class="table-open" href="?view=progress" data-route>Динамика ↗</a>'}</footer></section>`;
}
export function poolPanel(heroUrl) {
  return `<section class="player-pool wl-panel"><header><h2>Пул пятой позиции</h2><a data-route class="table-open" href="?view=draft&tab=lane">Кого взять? ↗</a></header><div>${pool.map(([name,slug,id])=>`<a data-route href="${heroUrl(id)}"><img src="./img/${slug}.png" alt="" width="90" height="50"><b>${name}</b></a>`).join('')}</div></section>`;
}
