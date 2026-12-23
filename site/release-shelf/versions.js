const $=s=>document.querySelector(s)
const search=$('input[type=search]')
const dialog=$('#details')
const pageDays=56
const initial=()=>monday(today())-7
const short=d=>iso(d).slice(5).replace('-','/')
const span=d=>short(d)+' 〜 '+short(d+6)
const number=r=>r.number?'Ver.'+r.number:''
const normal=s=>s.normalize('NFKC').toLowerCase().trim()
const gamesList=Object.keys(games).map((game,i)=>({game,color:colors[i%colors.length]}))
const channel=id=>gamesList.find(c=>c.game===id)
let list=versions(records,[]), events=calendar(list)
let game,first,stamp='',now=today()
function readState() {
  const params=new URLSearchParams(location.search)
  game=channel(params.get('game'))?.game || ''
  search.value=params.get('q') || ''
  const date=params.get('week')
  first=/^20\d\d-\d\d-\d\d$/.test(date) && Number.isFinite(monday(date))?monday(date):initial()
}
function navigate(changes,replace=false) {
  if (changes.game!==undefined) game=changes.game
  first=changes.first ?? first
  const params=new URLSearchParams()
  if (game) params.set('game',game)
  if (first!==initial()) params.set('week',iso(first))
  if (search.value) params.set('q',search.value)
  history[replace?'replaceState':'pushState'](null,'',location.pathname+(params.size?'?'+params:''))
  render()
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
  const title=element('h2',[number(r),r.name].filter(Boolean).join('　'))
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
  const label=archive?(r.date?.replaceAll('-','/') || span(r.week)+' 推定'):
    show?'予告番組予想':r.base?'更新予想':r.estimated?'更新週・推定':'更新'
  const meta=element('small',games[r.game]+'　')
  meta.append(element('span',label))
  const title=r.base && show ? short(r.week)+' 週の更新分' :
    r.base && r.n===1 && r.base.number ? number(r.base)+' の次の更新' :
    [number(r),r.name].filter(Boolean).join(' ')
  text.append(meta,element('span',title))
  b.append(badge(channel(r.game)),text)
  b.onclick=()=>details(r,show)
  return b
}
function render() {
  const terms=normal(search.value).split(/\s+/)
  function matches(r) {
    return (!game || r.game===game) && terms.every(t=>normal([games[r.game],number(r),r.name,r.summary].join(' ')).includes(t))
  }
  for (const [i,b] of Array.from($('#filters').children).entries())
    b.setAttribute('aria-pressed',i===0?!game:gamesList[i-1].game===game)
  $('.shelf-tabs a').search=game?'?game='+game:''
  const end=first+pageDays-1
  const year=d=>iso(d).slice(0,4)+'年 '
  $('#range').replaceChildren(element('span',year(first)+short(first)+' 〜 '),
    element('span',(year(first)===year(end)?'':year(end))+short(end)))
  const selected=events.filter(e=>matches(e.version))
  const historyRows=list.filter(matches)
  $('#weeks').replaceChildren()
  const current=monday(today())
  for (let d=first;d<first+pageDays;d+=7) {
    const row=element('div','', 'week')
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
    $('#weeks').append(row)
  }
  const empty=$('#empty')
  empty.hidden=selected.some(e=>e.week>=first && e.week<first+pageDays)
  $('#weeks').hidden=!selected.length
  if (!empty.hidden) {
    empty.textContent=!selected.length?(search.value?'検索条件に合うバージョンはありません。':'更新週を特定できるバージョン情報がまだありません。'):'この期間に該当する情報はありません。'
    if (historyRows.length) {
      const jump=element('button','直近の更新週へ')
      jump.onclick=()=>navigate({first:historyRows[0].week})
      empty.append(jump)
    }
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
$('#prev').onclick=()=>navigate({first:first-pageDays})
$('#next').onclick=()=>navigate({first:first+pageDays})
$('#current').onclick=()=>navigate({first:initial()})
$('#sync').onclick=()=>load(true)
search.oninput=()=>navigate({},true)
window.onpopstate=()=>{readState();render()}
document.addEventListener('visibilitychange',()=>{if (!document.hidden) load()})
setInterval(()=>{
  if (now!==today()) {
    if (first===monday(now)-7) first=initial()
    now=today()
    render()
  }
},60000)
readState()
filters()
render()
load()
