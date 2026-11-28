const syncPeriod = 5 * 60 * 1000
const syncApiBase = document.querySelector('meta[name="lanemeter-api-base"]')?.content || '/wardlog-api'
let syncing = false
let syncMessage = ''
let attemptTime = 0

function parseProfile(input) {
  const value = input.trim()
  const match = value.match(/^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?dotabuff\.com\/players\/(\d+)(?:\/[^?#]*)?(?:[?#].*)?$/i)
  const digits = match ? match[1] : value
  if (!/^\d{1,10}$/.test(digits) || +digits < 1 || +digits >= 4294967295) return null
  return String(+digits)
}

function drawConnection() {
  const root = document.querySelector('#connection')
  if (page !== 0 && page !== 1) {root.innerHTML=''; return}
  const link = state.dotabuff
  const missing = state.games.filter(g=>g.delta===null).length
  const checked = link?.checked ? new Date(link.checked).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}) : ''
  root.innerHTML = '<div class="dbbar"><span class="dbicon">D2</span><div class="dbinfo"><strong>Профиль Dota 2</strong><small aria-live="polite">'+esc(syncMessage || (link ? 'Профиль '+link.account+(checked?' · Проверено '+checked:'') : 'Импорт рейтинговых матчей через OpenDota'))+'</small></div><div class="dbactions">'+(link?'<a class="textbtn" target="_blank" rel="noopener" href="https://www.dotabuff.com/players/'+link.account+'">Профиль на Dotabuff</a><button class="secondary" onclick="syncMatches()" '+(syncing?'disabled':'')+'>'+(syncing?'Загрузка…':'Обновить')+'</button><button class="edit" onclick="profileForm()" aria-label="Настроить профиль">'+icon(6)+'</button>':'<button class="secondary" onclick="profileForm()">Подключить профиль</button>')+'</div></div>'+(missing?'<p class="dbnote">Матчей без изменения MMR: '+missing+'. Рейтинг учитывает только внесённые изменения. <button class="textbtn" onclick="editPending()">Внести MMR</button></p>':'')
}
function editPending(){const g=state.games.find(g=>g.delta===null);if(g)matchForm(g.id)}
function profileForm() {
  const account = state.dotabuff?.account
  modal('Подключение профиля Dota 2',field('Ссылка на профиль или Friend ID','<input required name="profile" placeholder="https://www.dotabuff.com/players/…" value="'+(account?'https://www.dotabuff.com/players/'+account:'')+'">')+'<p class="dbhelp">В Dota 2 включи «Expose Public Match Data». Импорт через OpenDota загружает доступные игры за 30 дней при подключении. Фоновое обновление настраивается в разделе «Моя игра».</p>',f=>{
    const id=parseProfile(f.get('profile'))
    if(!id){const el=form.elements.profile;el.setCustomValidity('Вставь ссылку на страницу игрока Dotabuff или числовой Friend ID.');el.reportValidity();el.oninput=()=>el.setCustomValidity('');return false}
    if(account!==id){selectJournal(id);state.dotabuff={account:id,checked:state.dotabuff?.account===id?state.dotabuff.checked:0}}
    syncMessage='';setTimeout(syncMatches,0)
  },account?'<button type="button" class="textbtn" onclick="disconnectProfile()">Отключить</button>':'')
}
function disconnectProfile(){delete state.dotabuff;syncMessage='';save();dlg.close();render()}

function mergeMatch(row, account, seen) {
  const id=String(row.match_id)
  if(seen.has(id)||row.lobby_type!==7||!Number.isSafeInteger(row.match_id)||typeof row.radiant_win!=='boolean'||!Number.isInteger(row.player_slot)||!Number.isFinite(row.start_time))return 0
  const hero=catalog[row.hero_id]?.[0]||('Герой '+Number(row.hero_id))
  const result=(row.player_slot<128)===row.radiant_win?'Победа':'Поражение'
  const kda=[row.kills,row.deaths,row.assists]
  if(!kda.every(x=>Number.isInteger(x)&&x>=0))return 0
  const date=datekey(new Date(row.start_time*1000))
  const existing=state.games.find(g=>!g.externalId&&g.date===date&&g.hero===hero&&g.result===result&&g.kda.join('/')===kda.join('/'))
  const metadata={externalId:id,account,startTime:row.start_time,slot:row.player_slot,heroId:row.hero_id,
    duration:row.duration,lobby:row.lobby_type,gameMode:row.game_mode}
  if(existing)Object.assign(existing,metadata)
  else state.games.push({...metadata,id:'db-'+account+'-'+id,hero,result,date,kda,role:'Не указана',delta:null,reviews:[]})
  seen.add(id)
  return existing?0:1
}
async function syncMatches() {
  if(syncing||!state.dotabuff)return
  const link=state.dotabuff
  syncing=true;attemptTime=Date.now();syncMessage='Проверяю матчи…';drawConnection()
  const since=link.checked?link.checked-7*86400000:Date.now()-30*86400000
  const days=Math.max(1,Math.ceil((Date.now()-since)/86400000)+1)
  const rows=[]
  try {
    for(let offset=0;;offset+=100){
      const path='/players/'+link.account+'/matches?lobby_type=7&limit=100&date='+days+'&offset='+offset
      const options=()=>({credentials:'omit',signal:AbortSignal.timeout(10000)})
      let resp=await fetch(syncApiBase+path,options()).catch(()=>null)
      if(!resp||!resp.ok||!resp.headers.get('content-type')?.includes('json')){
        resp=await fetch('https://api.opendota.com/api'+path,options())
      }
      if(!resp.ok)throw Error(resp.status===429?'Лимит OpenDota. Попробуй позже.':'OpenDota временно недоступен.')
      const batch=await resp.json()
      if(!Array.isArray(batch))throw Error('Не удалось прочитать историю OpenDota.')
      rows.push(...batch.filter(r=>r.start_time*1000>=since));if(batch.length<100||batch.at(-1).start_time*1000<since)break
    }
    if(state.dotabuff!==link)return
    let latest
    try{latest=JSON.parse(localStorage.getItem(key))}catch{}
    if(latest?.dotabuff?.account!==link.account)return
    state={...latest,dotabuff:link}
    const seen=new Set([...(state.imported?.[link.account]||[]),...state.games.filter(g=>g.account===link.account).map(g=>g.externalId)])
    let added=0
    for(const row of rows.sort((a,b)=>a.start_time-b.start_time))added+=mergeMatch(row,link.account,seen)
    ;(state.imported||={})[link.account]=[...seen]
    link.checked=Date.now();save()
    syncMessage=added?'Новых матчей: '+added:rows.length?'История актуальна. Новых матчей нет.':'За период нет открытых рейтинговых матчей. Проверь Friend ID и доступ к истории.'
    if(!dlg.open && (page===0||page===1||page===2||page===4))render()
  } catch(e){if(state.dotabuff===link)syncMessage=e.message?.includes('OpenDota')?e.message:'Не удалось получить матчи. Проверь соединение и повтори обновление.'}
  finally{syncing=false;drawConnection();if(state.dotabuff&&state.dotabuff!==link)setTimeout(syncMatches,0)}
}
function autoSync(){if(localStorage.getItem('wardlog-profile-auto-sync')!=='off'&&state.dotabuff&&!document.hidden&&Date.now()-Math.max(attemptTime,state.dotabuff.checked||0)>=syncPeriod)syncMatches()}
document.addEventListener('visibilitychange',autoSync)
setInterval(autoSync,30000)
drawConnection();autoSync()
