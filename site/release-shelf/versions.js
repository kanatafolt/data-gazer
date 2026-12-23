const $=s=>document.querySelector(s)
const search=$('input[type=search]')
const dialog=$('#details')
const weeks=$('#weeks')
const initial=(date=today())=>Math.max(monday(date)-7,monday(date.slice(0,7)+'-01'))
const short=d=>iso(d).slice(5).replace('-','/')
const span=d=>short(d)+' 〜 '+short(d+6)
const number=r=>r.number?'Ver.'+r.number:''
const normal=s=>s.normalize('NFKC').toLowerCase().trim()
const gamesList=Object.keys(games).map((game,i)=>({game,color:colors[i%colors.length]}))
const channel=id=>gamesList.find(c=>c.game===id)
let list=versions(records,[]), events=calendar(list)
let game,first,month,earliest,latest,stamp='',now=today()
function readState() {
  const params=new URLSearchParams(location.search)
  game=channel(params.get('game'))?.game || ''
  search.value=params.get('q') || ''
  const date=params.get('week')
  first=/^20\d\d-\d\d-\d\d$/.test(date) && Number.isFinite(monday(date))?monday(date):initial()
}
function navigate(changes,replace=false) {
  if (changes.game!==undefined) game=changes.game
  saveUrl(replace)
  render()
}
function saveUrl(replace) {
  const params=new URLSearchParams()
  if (game) params.set('game',game)
  if (first!==initial()) params.set('week',iso(first))
  if (search.value) params.set('q',search.value)
  history[replace?'replaceState':'pushState'](null,'',location.pathname+(params.size?'?'+params:''))
}
function filters() {
  const all=element('button','全ゲーム')
  all.onclick=()=>navigate({game:''})
  $('#filters').replaceChildren(all,...gamesList.map(c=>{
    const b=element('button')
    b.append(badge(c),games[c.game])
    b.onclick=()=>navigate({game:c.game})
    return b
  }))
}
function details(r,show) {
  const source=r.base || r
  $('#detail-game').replaceChildren(badge(channel(r.game)),games[r.game])
  const body=$('#body')
  const title=element('h2',caption(r,r.base && show))
  title.id='detail-name'
  body.replaceChildren(title)
  if (!r.base && r.thumbnail?.startsWith('https://')) body.append(image(r.thumbnail))
  const dates=element('dl')
  for (const [label,week] of [[r.base?'更新予想':r.estimated?'更新週（推定）':'更新日',r.week],['予告番組予想',r.week-14]]) {
    const row=element('div')
    if (show===(week!==r.week)) row.className='selected'
    row.append(element('dt',label),element('dd',week===r.week && r.date?r.date.replaceAll('-','/'):iso(week).slice(0,4)+'年 '+span(week)))
    dates.append(row)
  }
  body.append(dates)
  if (r.base) {
    body.append(element('div',number(source)+'「'+source.name+'」の更新週から'+r.n*6+'週間後を予想しています。番号・名称・内容は未確認です。','description'))
  } else {
    body.append(element('div',r.summary,'description'))
    if (r.estimated) body.append(element('div','更新日は未確認のため、公式記事の公開週を表示しています。','hint'))
  }
  const article=link({...source,title:source.name,kind:'patch'})
  article.textContent=(r.base?'予想の基準にした公式記事':'公式の更新記事を読む')+' ↗'
  body.append(article)
  if (r.base) {
    const recent=element('button','基準のバージョン詳細を見る')
    recent.onclick=()=>details(source,false)
    body.append(recent)
  }
  if (!dialog.open) dialog.showModal()
}
function card(r,show,archive=false) {
  const b=element('button','', 'version-card '+(show?'show':r.base?'forecast':r.estimated?'estimate':'release'))
  const text=element('span')
  const meta=element('small',games[r.game])
  if (archive) meta.append('　'+(r.date?.replaceAll('-','/') || span(r.week)+' 推定'))
  text.append(meta,element('span',caption(r,show)))
  if (r.estimated && !show) b.title='公式記事の公開週から推定'
  b.append(badge(channel(r.game)),text)
  b.onclick=()=>details(r,show)
  return b
}
// A week spanning two months is the first week of the month containing Sunday.
function heading() {
  month=iso(first+6).slice(0,7)
  $('#range').textContent=month.slice(0,4)+'年'+Number(month.slice(5))+'月'
  $('#prev').disabled=month<=earliest
  $('#next').disabled=month>=latest
}
function jump(d,replace=false) {
  if (weeks.hidden) return
  const row=weeks.querySelector('[data-day="'+d+'"]')
  if (!row) return
  first=d
  weeks.scrollTop=row.offsetTop
  heading()
  saveUrl(replace)
}
function moveMonth(delta) {
  jump(monday(shiftMonth(month,delta)+'-01'))
}
weeks.onscroll=()=>{
  const rows=weeks.children
  if (!rows.length || weeks.hidden) return
  const row=Array.from(rows).find(r=>r.offsetTop+r.offsetHeight>weeks.scrollTop+1)
  if (!row || Number(row.dataset.day)===first) return
  first=Number(row.dataset.day)
  heading()
  saveUrl(true)
}
function render() {
  const terms=normal(search.value).split(/\s+/)
  function matches(r) {
    const alternatives=r.number.split('/').map(n=>'Ver.'+n)
    const text=normal([games[r.game],number(r),...alternatives,r.name,r.summary].join(' '))
    return (!game || r.game===game) && terms.every(t=>text.includes(t))
  }
  for (const [i,b] of Array.from($('#filters').children).entries())
    b.setAttribute('aria-pressed',i===0?!game:gamesList[i-1].game===game)
  $('.shelf-tabs a').search=game?'?game='+game:''
  const selected=events.filter(e=>matches(e.version))
  for (const id of ['prev','next','current']) $('#'+id).hidden=!selected.length
  const historyRows=list.filter(matches)
  const current=monday(today())
  const days=events.map(e=>e.week)
  earliest=iso(Math.min(initial(),...days)).slice(0,7)
  latest=iso(Math.max(current,...days)+6).slice(0,7)
  const start=monday(earliest+'-01')
  const end=monday(shiftMonth(latest,1)+'-01')
  if (first<start || first>=end) first=initial()
  const fragment=document.createDocumentFragment()
  for (let d=start;d<end;d+=7) {
    const row=element('div','', 'week')
    row.dataset.day=d
    const date=element('div',span(d),'week-date')
    if (current===d) {
      row.classList.add('current')
      date.prepend(element('small','今週'))
    }
    row.append(date)
    const slot=element('div','','slot')
    const entries=selected.filter(e=>e.week===d).sort((a,b)=>Number(a.show)-Number(b.show))
    for (const e of entries) slot.append(card(e.version,e.show))
    if (!entries.length) slot.append(element('span','—','blank'))
    row.append(slot)
    fragment.append(row)
  }
  weeks.replaceChildren(fragment)
  weeks.hidden=!selected.length
  const empty=$('#empty')
  empty.hidden=!!selected.length
  empty.textContent=search.value?'検索条件に合うバージョンはありません。':'更新週を特定できるバージョン情報がまだありません。'
  heading()
  $('#range').hidden=!selected.length
  if (selected.length) {
    // Leave room to position even the final month at the top of the viewport.
    const last=weeks.querySelector('[data-day="'+monday(latest+'-01')+'"]')
    weeks.style.paddingBottom='0'
    weeks.style.paddingBottom=Math.max(0,weeks.clientHeight-(weeks.scrollHeight-last.offsetTop))+'px'
    jump(first,true)
  }
  $('#history-title').hidden=!historyRows.length
  $('#history').replaceChildren(...historyRows.map(r=>card(r,false,true)))
}
async function load(manual=false) {
  const sync=$('#sync')
  if (sync.disabled) return
  sync.disabled=true
  try {
    const res=await fetch($('meta[name=api]').content)
    if (!res.ok) throw Error()
    const data=await res.json()
    for (const c of data) if (channel(c.game)) channel(c.game).icon=c.icon
    list=versions(records,data)
    events=calendar(list)
    const next=JSON.stringify(list)
    $('#sync-note').textContent=manual?(next===stamp?'最新版です':'更新しました'):''
    stamp=next
    filters()
    render()
  } catch {
    $('#sync-note').textContent='更新確認に失敗。保存済みの情報を表示しています'
  } finally { sync.disabled=false }
}
$('#close').onclick=()=>dialog.close()
$('#prev').onclick=()=>moveMonth(-1)
$('#next').onclick=()=>moveMonth(1)
$('#current').onclick=()=>jump(monday(today()))
$('#sync').onclick=()=>load(true)
search.oninput=()=>{
  navigate({},true)
  if (search.value && !weeks.hidden) {
    const cards=Array.from(weeks.querySelectorAll('.week:has(.version-card)'))
    const nearest=cards.sort((a,b)=>Math.abs(a.dataset.day-first)-Math.abs(b.dataset.day-first))[0]
    if (nearest) jump(Number(nearest.dataset.day),true)
  }
}
window.onpopstate=()=>{readState();render()}
let width=window.innerWidth
window.addEventListener('resize',()=>{
  if (width===window.innerWidth) return
  width=window.innerWidth
  render()
})
document.addEventListener('visibilitychange',()=>{if (!document.hidden) load()})
setInterval(()=>{
  if (now!==today()) {
    if (first===initial(now)) first=initial()
    now=today()
    render()
  }
},60000)
readState()
filters()
render()
load()
