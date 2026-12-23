// Dates are integer calendar days. Only "today" depends on the clock.
const dayMs = 86400000
const day = iso => Date.parse(iso+'T00:00:00Z') / dayMs
const iso = d => new Date(d*dayMs).toISOString().slice(0,10)
const now = () => Math.floor((Date.now()+9*3600000)/dayMs)
const monday = d => d - ((d+3)%7+7)%7
const md = d => {
  const date = new Date(d*dayMs)
  return (date.getUTCMonth()+1)+'/'+date.getUTCDate()
}
const star = 'star-rail'
const kinds = ['ストーリー','ガチャ','イベント','コンテンツ','戦闘','探索','予告番組','その他']
const colors = ['#6952ce','#b04685','#087e74','#3166b2','#bd4f38','#547622','#975706','#656982']
const terms = ['指定なし','恒常','長期']
const accounts = ['メイン','サブ']
function valid(r) {
  const date = s => typeof s==='string' && (!s || (/^\d{4}-\d\d-\d\d$/.test(s) &&
    s>='0001-01-01' && Number.isFinite(day(s)) && iso(day(s))===s))
  return r && typeof r.game==='string' && Object.hasOwn(games,r.game) && kinds.includes(r.kind) &&
    (r.game===star ? accounts.includes(r.account) : r.account==='') &&
    typeof r.title==='string' && r.title.trim() && r.title.length<=150 &&
    typeof r.sub==='string' && r.sub.length<=80 && typeof r.forecast==='boolean' &&
    terms.includes(r.term) && date(r.start) && date(r.end) && !(r.end && r.start>r.end)
}
function summary(rows,today) {
  const week = monday(today)
  return [['今日',today,today],['今週',week,week+6],['来週',week+7,week+13]].map(([label,a,b])=>{
    const within = key => rows.filter(r=>r[key] && r[key]>=iso(a) && r[key]<=iso(b))
      .sort((x,y)=>x[key].localeCompare(y[key]))
    return {label,a,b,start:within('start'),end:within('end')}
  })
}

const $ = selector => document.querySelector(selector)
function el(tag,text,cls) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (cls) node.className = cls
  return node
}
function button(text,action,cls) {
  const node = el('button',text,cls)
  node.type = 'button'
  node.onclick = action
  return node
}
const key = 'data-gazer.release-shelf.schedule.v1'
const params = new URLSearchParams(location.search)
let game = Object.hasOwn(games,params.get('game')) ? params.get('game') : ''
let kind = '', account = '', chart = params.get('view')==='timeline'
let today = now(), focusDay = monday(today), month = iso(today).slice(0,7)
let records = [], snapshot = null, icons = new Map()
const search = $('input[type=search]')
const results = $('#results')

const dialog = $('#editor')
const fields = $('#editor form').elements
function decode(raw) {
  const list = JSON.parse(raw)
  if (!Array.isArray(list) || !list.every(valid)) throw Error()
  return list
}
function read() {
  try {
    const raw = localStorage.getItem(key)
    records = decode(raw ?? '[]')
    snapshot = raw
    render()
    return true
  } catch {
    $('#sync-note').textContent = '予定を読み込めません。ブラウザの保存設定をご確認ください。'
    return false
  }
}
function save(list) {
  try {
    if (localStorage.getItem(key)!==snapshot) {
      alert('別のタブで変更されました。「更新」で読み直してください。')
      return false
    }
    const raw = JSON.stringify(list)
    localStorage.setItem(key,raw)
    snapshot = raw
    records = list
  } catch {
    alert('保存できません。ブラウザの空き容量と保存設定をご確認ください。')
    return false
  }
  render()
  return true
}
function badge(id) {
  const node = el('span',games[id].split('：').at(-1).slice(0,2),'badge')
  node.setAttribute('aria-hidden','true')
  if (icons.get(id)) {
    const img = new Image()
    img.alt = ''
    img.onerror = ()=>img.remove()
    img.src = icons.get(id)
    node.append(img)
  }
  return node
}
function choices(selector,values,current,change,withIcons=false) {
  const box = $(selector)
  box.replaceChildren(...values.map(v=>{
    const b = button(withIcons ? games[v] || '全ゲーム' : v,()=>{
      for (const other of box.children) other.setAttribute('aria-pressed',other===b)
      change(v)
    })
    if (withIcons && v) b.prepend(badge(v))
    b.setAttribute('aria-pressed',v===current)
    return b
  }))
}
function filters() {
  choices('#filters',['',...Object.keys(games)],game,v=>{
    game=v
    account=''
    filters()
    render()
  },true)
  $('#accounts').hidden = game!==star
  choices('#accounts',['両アカウント',...accounts],account || '両アカウント',v=>{
    account=accounts.includes(v)?v:''
    render()
  })
  $('#categories').replaceChildren(...['',...kinds].map(k=>{
    const a = el('a',k || '全カテゴリ')
    a.href = '#'
    if (kind===k) a.setAttribute('aria-current','page')
    a.onclick = e=>{ e.preventDefault(); kind=k; filters(); render() }
    return a
  }))
}
function info(r) {
  return [r.forecast?'予想':'',r.account,r.kind,r.sub,r.term===terms[0]?'':r.term].filter(Boolean).join(' · ')
}
function dates(r) {
  const fmt = s => s.startsWith(iso(today).slice(0,4)) ? md(day(s)) : s.replaceAll('-','/')
  if (r.start && r.end) return fmt(r.start)+(r.start===r.end?'':' 〜 '+fmt(r.end))
  return r.start ? fmt(r.start)+' 開始' : r.end ? fmt(r.end)+' 終了' : r.term===terms[0]?'日付未定':r.term
}
function entry(r,date,showIcon=true) {
  const b = button('',()=>edit(r),'entry')
  b.style.setProperty('--tone',colors[kinds.indexOf(r.kind)])
  b.title = [games[r.game],info(r),r.title,dates(r)].join(' ｜ ')
  const text = el('span')
  text.append(el('small',info(r)),el('span',r.title))
  if (showIcon) {
    b.append(badge(r.game))
    b.setAttribute('aria-label',b.title)
  }
  b.append(text)
  if (date) b.append(el('time',date))
  return b
}
function overview(rows) {
  const box = el('div','','overview')
  for (const period of summary(rows,today)) {
    const panel = el('div','','period')
    const h = el('h2',period.label)
    h.append(el('time',md(period.a)+(period.a===period.b?'':' 〜 '+md(period.b))))
    panel.append(h)
    for (const [key,label] of [['start','開始'],['end','終了']]) {
      const list = period[key]
      const head = el('div',label,key)
      head.append(el('span',list.length+' 件'))
      panel.append(head)
      if (!list.length) panel.append(el('div','予定はありません','none'))
      for (const r of list) panel.append(entry(r,md(day(r[key]))))
    }
    box.append(panel)
  }
  results.append(box)
  if (rows.length) results.append(el('h2','すべての予定','all-title'))
  groups(rows,results,(group,list)=>{
    const cards = el('div','','cards')
    for (const r of list) cards.append(entry(r,dates(r),false))
    group.append(cards)
  })
}
function groups(rows,box,draw) {
  for (const id of Object.keys(games)) {
    const list = rows.filter(r=>r.game===id)
    if (!list.length) continue
    const group = el('div','','group')
    const h = el('h2')
    h.append(badge(id),games[id],el('small',list.length+' 件'))
    group.append(h)
    draw(group,list)
    box.append(group)
  }
}

// Keep a rolling window of days around the viewport, even across year boundaries.
const radius = 126
let track, origin, unit, fraction=0
function navigation() {
  const first = day(month+'-01')
  const start = monday(first)
  const active = monday(focusDay)
  $('#month').textContent = month.slice(0,4)+'年'+Number(month.slice(5))+'月'
  const weeks = []
  for (let d=start; d===start || iso(d).startsWith(month); d+=7) {
    const b = button('第'+(weeks.length+1)+'週',()=>jump(d,month))
    b.title = md(d)+' 〜 '+md(d+6)
    b.setAttribute('aria-pressed',d===active)
    weeks.push(b)
  }
  $('#weeks').replaceChildren(...weeks)
}
function jump(d,selected=iso(d).slice(0,7)) {
  focusDay=d
  fraction=0
  month=selected
  navigation()
  if (!visible.length) return
  if (Math.abs(d-origin-radius)>radius-35) paint()
  else track.scrollLeft=(d-origin)*unit
}
function shiftMonth(n) {
  const date = new Date(month+'-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth()+n)
  jump(date.getTime()/dayMs)
}
$('#month').onclick = ()=>shiftMonth(0)
$('#today').onclick = ()=>jump(monday(today),iso(today).slice(0,7))
for (const [i,b] of document.querySelectorAll('#dates .controls > button:not(#month)').entries()) {
  const delta=i%2?1:-1
  b.onclick = ()=>i<2 ? shiftMonth(delta) : jump(monday(focusDay)+7*delta)
}
let visible = []
function paint() {
  origin=monday(focusDay)-radius
  const sheet=el('div','','sheet')
  sheet.style.setProperty('--unit',unit+'px')
  sheet.style.setProperty('--days',radius*2)
  sheet.style.setProperty('--today',today-origin)
  const axis=el('div','','axis')
  axis.append(el('span','予定 / 日付'))
  for (let i=0;i<radius*2;i++) {
    const d=origin+i
    const cell=el('time',md(d))
    cell.append(el('small','月火水木金土日'[i%7]))
    cell.dateTime=iso(d)
    if (d===today) cell.setAttribute('aria-current','date')
    axis.append(cell)
  }
  sheet.append(axis)
  groups(visible,sheet,(group,list)=>{
    for (const r of list) {
      const row=el('div','','lane')
      const label=entry(r,(r.start || r.end) ? dates(r) : '',false)
      row.append(label)
      if (r.start || r.end) {
        const a=day(r.start || r.end), b=day(r.end || r.start)
        const mark=button(r.start && r.end ? r.title : r.end?'終了':'開始',()=>edit(r),'mark')
        mark.title=label.title
        mark.setAttribute('aria-label',label.title)
        mark.style.setProperty('--tone',label.style.getPropertyValue('--tone'))
        mark.style.left='calc(var(--label) + '+((a-origin)*unit+2)+'px)'
        mark.style.width=((b-a+1)*unit-4)+'px'
        if (r.forecast) mark.classList.add('prediction')
        row.append(mark)
      } else row.append(el('span',dates(r),'undated'))
      group.append(row)
    }
  })
  track.replaceChildren(sheet)
  track.scrollLeft=(focusDay-origin+fraction)*unit
}
function timeline() {
  navigation()
  if (!visible.length) return
  unit=window.innerWidth<680?44:60
  track=el('div','','track')
  track.tabIndex=0
  track.setAttribute('aria-label','予定の期間表')
  results.append(track)
  paint()
  const current=track
  track.onscroll=()=>{
    if (current!==track || !chart) return
    const offset=track.scrollLeft/unit
    const d=origin+Math.floor(offset)
    fraction=offset-Math.floor(offset)
    if (focusDay===d) return
    focusDay=d
    month=iso(d).slice(0,7)
    navigation()
    if (offset<35 || offset>2*radius-35) paint()
  }
  let drag
  track.onpointerdown=e=>{
    if (e.pointerType==='mouse' && e.button===0) drag={x:e.clientX,moved:false}
  }
  track.onpointermove=e=>{
    if (!drag || !(e.buttons&1)) return
    const delta=drag.x-e.clientX
    if (!drag.moved && Math.abs(delta)<5) return
    drag.moved=true
    track.setPointerCapture(e.pointerId)
    track.classList.add('dragging')
    track.scrollLeft+=delta
    drag.x=e.clientX
  }
  track.onpointerup=track.onpointercancel=()=>{
    drag=null
    track.classList.remove('dragging')
  }
  track.onwheel=e=>{
    if (!e.deltaX && e.shiftKey && e.deltaY) {
      e.preventDefault()
      track.scrollLeft+=e.deltaY
    }
  }
}
function render() {
  const norm=s=>s.normalize('NFKC').toLowerCase()
  const words=norm(search.value.trim()).split(/\s+/)
  visible=records.filter(r=>(!game || game===r.game) && (!kind || kind===r.kind) &&
    (!account || account===r.account) && words.every(w=>norm([games[r.game],info(r),r.title].join(' ')).includes(w)))
  const order=r=>r.start || r.end || 'z'
  visible.sort((a,b)=>accounts.indexOf(a.account)-accounts.indexOf(b.account) || order(a).localeCompare(order(b)))
  $('#count').textContent=visible.length+' 件'
  $('#summary').setAttribute('aria-pressed',!chart)
  $('#timeline').setAttribute('aria-pressed',chart)
  $('#dates').hidden=!chart
  $('#export').disabled=!records.length
  $('.shelf-tabs a').search=game?'?game='+game:''
  const state=new URLSearchParams()
  if (game) state.set('game',game)
  if (chart) state.set('view','timeline')
  history.replaceState(null,'',location.pathname+(state.size?'?'+state:''))
  const scrollTop = track?.scrollTop || 0
  results.replaceChildren()
  if (chart) {
    timeline()
    if (track) track.scrollTop=scrollTop
  }
  else overview(visible)
  if (records.length) results.after($('#files'))
  else results.before($('#files'))
  if (!visible.length && records.length) results.append(el('div','条件に合う予定はありません。','empty'))
}
let draft, editing, last
function edit(row) {
  editing=row
  draft=row?{...row}:{
    game:game || last?.game || Object.keys(games)[0],kind:kind || last?.kind || kinds[0],
    account:account || last?.account || accounts[0],term:terms[0],forecast:false,
    title:'',sub:'',start:last?.start ?? iso(today),end:last?.end ?? ''
  }
  draft.account ||= accounts[0]
  $('#caption').textContent=row?'予定を編集':'予定を登録'
  $('#remove').hidden=!row
  $('#save').textContent=row?'保存':'登録して続ける'
  $('#rail').hidden=draft.game!==star
  choices('#titles',Object.keys(games),draft.game,v=>{
    draft.game=v
    $('#rail').hidden=v!==star
  },true)
  choices('#account',accounts,draft.account,v=>draft.account=v)
  choices('#kinds',kinds,draft.kind,v=>draft.kind=v)
  choices('#terms',terms,draft.term,v=>draft.term=v)
  for (const name of ['title','sub','start','end']) fields[name].value=draft[name]
  fields.forecast.checked=draft.forecast
  $('output').textContent=''
  dialog.showModal()
  dialog.scrollTop=0
}
$('#editor form').onsubmit=e=>{
  e.preventDefault()
  const r={...draft,account:draft.game===star?draft.account:'',forecast:fields.forecast.checked}
  for (const name of ['title','sub','start','end']) r[name]=fields[name].value.trim()
  if (!valid(r)) {
    $('output').textContent=!r.title?'名前を入力してください':'日付の順序を確認してください'
    return
  }
  if (!save(editing?records.map(v=>v===editing?r:v):[...records,r])) return
  if (editing) return dialog.close()
  last=r
  fields.title.value=fields.sub.value=''
  fields.title.focus()
  $('output').textContent='登録しました（全'+records.length+'件）'
}
$('#remove').onclick=()=>{
  if (confirm('「'+editing.title+'」を削除しますか？') && save(records.filter(v=>v!==editing))) dialog.close()
}
$('#close').onclick=()=>dialog.close()
$('#add').onclick=()=>edit()
$('#summary').onclick=()=>{chart=false; render()}
$('#timeline').onclick=()=>{chart=true; render()}
search.oninput=render
$('#sync').onclick=()=>{if (read()) $('#sync-note').textContent='読み込みました'}
$('#export').onclick=()=>{
  const a=el('a')
  a.download='schedule-'+iso(today)+'.json'
  a.href=URL.createObjectURL(new Blob([JSON.stringify(records,null,2)],{type:'application/json'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
const file=$('input[type=file]')
$('#import').onclick=()=>file.click()
file.onchange=async()=>{
  const source=file.files[0]
  file.value=''
  if (!source) return
  try {
    const list=decode(await source.text())
    const signature=r=>JSON.stringify(['game','account','kind','sub','title','start','end','term','forecast'].map(k=>r[k]))
    const seen=new Set(records.map(signature))
    const extra=list.filter(r=>{
      if (seen.has(signature(r))) return false
      seen.add(signature(r))
      return true
    })
    if (!extra.length) return alert('追加できる予定がありません。')
    if (confirm(extra.length+'件の予定を追加しますか？ 既存の予定は残ります。') && save([...records,...extra]))
      $('#sync-note').textContent=extra.length+' 件を追加しました'
  } catch { alert('予定のJSONファイルを確認してください。') }
}
window.addEventListener('storage',e=>{
  if ((e.key===key || e.key===null) && !dialog.open) read()
})
setInterval(()=>{ if (today!==now()) { today=now(); render() } },30000)
filters()
read()
fetch($('meta[name=api]').content).then(r=>r.json()).then(list=>{
  icons=new Map(list.map(r=>[r.game,r.icon]))
  filters()
  render()
}).catch(()=>{}) // The planner remains usable offline with text badges.
