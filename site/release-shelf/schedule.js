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
const params = new URLSearchParams(location.search)
let game = Object.hasOwn(games,params.get('game')) ? params.get('game') : ''
let kind = '', account = '', chart = params.get('view')==='timeline'
let manage = params.get('view')==='manage'
let progress='未クリア'
let today = now(), focusDay = monday(today), month = iso(today).slice(0,7)
let records = [], snapshot = null, icons = new Map()
const search = $('input[type=search]')
const results = $('#results')

const dialog = $('#editor')
const fields = $('#editor form').elements
const api=new URL('/schedules.json',$('meta[name=api]').content)
const sessionKey='data-gazer.reel-shelf.editor.v1'
const legacyKey='data-gazer.release-shelf.schedule.v1'
const auth=$('#authorize')
let reading=false, saving=false
function session() {
  try {
    const saved=JSON.parse(localStorage.getItem(sessionKey))
    if (/^rs1_[0-9a-f]{64}$/.test(saved?.token) && saved.expires*1000>Date.now()) return saved.token
  } catch {}
}
function credentials() {
  const token=session()
  if (token) return {token,remember:false}
  return new Promise(resolve=>{
    auth.onclose=()=>{
      $('#authorize form').reset()
      resolve(null)
    }
    $('#cancel-auth').onclick=()=>auth.close()
    $('#authorize form').onsubmit=e=>{
      e.preventDefault()
      resolve({token:$('#secret').value,remember:$('#remember').checked})
      auth.close()
    }
    auth.showModal()
  })
}
$('#forget').onclick=async()=>{
  const token=session()
  try {
    if (token && !(await fetch(new URL('/session',api),{
      method:'DELETE',headers:{Authorization:'Bearer '+token}
    })).ok) throw Error()
    if (session()===token) localStorage.removeItem(sessionKey)
    $('#forget').hidden=true
  } catch { alert('解除できませんでした。再試行してください。') }
}
function install(data) {
  snapshot=data.sha
  records=data.items
  $('#forget').hidden=!session()
  render()
}
async function read(manual=false) {
  if (changes.size || reading || saving || $('dialog[open]')) return
  const previous=snapshot
  reading=true
  $('#sync').disabled=true
  try {
    const res=await fetch(api)
    if (!res.ok) throw Error()
    const data=await res.json()
    if (changes.size || previous!==snapshot || saving || $('dialog[open]')) return
    if (snapshot!==data.sha) {
      install(data)
      $('#sync-note').textContent=manual?'更新しました':''
    } else if (manual) $('#sync-note').textContent='最新版です'
  } catch {
    $('#sync-note').textContent='読み込みに失敗しました。「更新」で再試行してください。'
    if (!snapshot) results.replaceChildren()
  }
  finally { reading=false; $('#sync').disabled=false }
}
function clean(r) {
  return Object.fromEntries(properties.map(k=>[k,r[k]]))
}
async function save(action,items,id) {
  if (saving || !snapshot) return false
  saving=true
  const batch=action==='batch'
  if (batch) {
    $('main').inert=true
    batchStatus('保存中…')
  }
  const base=snapshot
  const modal=dialog.open ? dialog : preview.open ? preview : null
  if (modal) modal.inert=true
  try {
    const authData=await credentials()
    if (!authData) return false
    const {token,remember}=authData
    $('#sync-note').textContent='保存中…'
    const res=await fetch(api,{
      method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({sha:base,data:batch?{action,changes:items}:{action,items:items.map(clean),id},remember})
    })
    if (!res.ok) {
      if (res.status===403 && session()===token) localStorage.removeItem(sessionKey)
      const error={403:'編集キーが無効か、編集セッションが期限切れです。',
        409:'他の端末で更新されました。画面を閉じて「更新」で最新の内容をご確認ください。',
        413:'一度に登録する件数を減らしてください。',422:'登録済みの予定と重複しています。'}
      const report=batch?batchStatus:alert
      report(error[res.status] || '保存できませんでした。入力内容をご確認ください。')
      $('#sync-note').textContent='保存できませんでした'
      return false
    }
    const saved=await res.json()
    if (remember && saved.session) {
      try { localStorage.setItem(sessionKey,JSON.stringify(saved.session)) } catch {}
    }
    if (batch) changes.clear()
    install(saved)
    $('#sync-note').textContent='保存しました'
    return true
  } catch {
    $('#sync-note').textContent='通信エラー'
    const report=batch?batchStatus:alert
    report('保存結果を確認できません。「更新」で公開内容をご確認ください。')
    return false
  } finally {
    saving=false
    if (batch) {
      $('main').inert=false
      const note=$('#batch-note').textContent
      batchStatus(note==='保存中…'?'':note)
    }
    if (modal) modal.inert=false
  }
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
  return [r.cleared?'クリア済み':'',r.forecast?'予想':'',r.account,r.kind,r.sub,r.term===terms[0]?'':r.term].filter(Boolean).join(' · ')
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
  const active=rows.filter(r=>playable(r,today)).sort((a,b)=>(a.end || 'z').localeCompare(b.end || 'z'))
  results.append(el('h2','現在プレイ可能なコンテンツ一覧　'+active.length+' 件','all-title'))
  const live=el('div','','cards live')
  for (const r of active) live.append(entry(r,dates(r)))
  if (!active.length) live.append(el('div','該当するコンテンツはありません。','none'))
  results.append(live)
  if (rows.length) results.append(el('h2','予定一覧','all-title'))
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
  for (const id of ['add','import','legacy']) $('#'+id).disabled=!snapshot
  if (!snapshot) {
    results.replaceChildren(el('div','公開スケジュールを読み込んでいます…','none'))
    return
  }
  visible=records.filter(r=>(progress==='すべて' || r.cleared===(progress==='クリア済み')) &&
    (!game || game===r.game) && (!kind || kind===r.kind) &&
    (!account || account===r.account) && words.every(w=>norm([games[r.game],info(r),r.title].join(' ')).includes(w)))
  if (manage) visible.unshift(...[...changes.values()].filter(r=>r.id<0).reverse())
  const order=r=>r.start || r.end || 'z'
  if (!manage) visible.sort((a,b)=>accounts.indexOf(a.account)-accounts.indexOf(b.account) || order(a).localeCompare(order(b)))
  $('#count').textContent=visible.length+' 件'
  $('#summary').setAttribute('aria-pressed',!chart && !manage)
  $('#manage').setAttribute('aria-pressed',manage)
  $('#timeline').setAttribute('aria-pressed',chart)
  $('#dates').hidden=!chart
  $('#add').textContent=manage?'＋ 行を追加':'＋ 予定を登録'
  batchStatus()
  $('#forget').hidden=!session()
  $('.shelf-tabs a').search=game?'?game='+game:''
  const state=new URLSearchParams()
  if (game) state.set('game',game)
  if (manage) state.set('view','manage')
  if (chart) state.set('view','timeline')
  history.replaceState(null,'',location.pathname+(state.size?'?'+state:''))
  const scrollTop = track?.scrollTop || 0
  const tableTop = $('#results .grid-scroll')?.scrollTop || 0
  results.replaceChildren()
  if (chart) {
    timeline()
    if (track) track.scrollTop=scrollTop
  }
  else if (manage) {
    results.append(table(visible))
    $('#results .grid-scroll').scrollTop=tableTop
  }
  else overview(visible)
  if (!visible.length && records.length) results.append(el('div','条件に合う予定はありません。','empty'))
}
let draft, editing, last
function edit(row) {
  if (saving) return
  editing=row
  draft=row?{...row}:{
    game:game || last?.game || Object.keys(games)[0],kind:kind || last?.kind || kinds[0],
    account:account || last?.account || accounts[0],term:terms[0],forecast:false,
    title:'',sub:'',start:last?.start ?? iso(today),end:last?.end ?? ''
  }
  draft.account ||= accounts[0]
  $('#caption').textContent=row?'予定を編集':'予定を登録'
  $('#remove').hidden=!row || preview.open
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
  fields.cleared.checked=!!draft.cleared
  $('output').textContent=''
  dialog.showModal()
  dialog.scrollTop=0
}
$('#editor form').onsubmit=async e=>{
  e.preventDefault()
  const r={...draft,account:draft.game===star?draft.account:'',forecast:fields.forecast.checked}
  for (const name of ['title','sub','start','end']) r[name]=fields[name].value.trim()
  r.cleared=fields.cleared.checked
  if (!valid(r,games)) {
    $('output').textContent=!r.title?'名前を入力してください':'日付の順序を確認してください'
    return
  }
  if (preview.open) {
    pending[pending.indexOf(editing)]=r
    dialog.close()
    review()
    return
  }
  if (!await save(editing?'edit':'add',[r],editing?.id)) return
  fields.cleared.checked=false
  if (editing) return dialog.close()
  last=r
  fields.title.value=fields.sub.value=''
  fields.title.focus()
  $('output').textContent='登録しました（全'+records.length+'件）'
}
$('#remove').onclick=async()=>{
  if (confirm('「'+editing.title+'」を削除しますか？') && await save('delete',[],editing.id)) dialog.close()
}
$('#close').onclick=()=>dialog.close()
$('#add').onclick=()=>manage?addRow():edit()
// Keep published rows immutable so filters and refreshes never replace a draft.
const changes=new Map()
let nextId=-1
function warnExit(e) {
  e.preventDefault()
  e.returnValue=true
}
function batchStatus(message='') {
  const count=changes.size
  const deleted=[...changes.values()].filter(r=>r.removed).length
  const hidden=count-visible.filter(r=>changes.has(r.id)).length
  $('#batch').hidden=!manage
  $('#dirty-count').textContent=count?'未保存 '+count+' 件'+(deleted?'（削除 '+deleted+' 件）':'')+(hidden>0?' ・ 表示外 '+hidden+' 件':''):'各項目を直接編集できます'
  $('#batch-note').textContent=message
  $('#discard').disabled=$('#commit').disabled=!count || saving
  if (count) window.addEventListener('beforeunload',warnExit)
  else window.removeEventListener('beforeunload',warnExit)
}
function discard() {
  if (saving || (changes.size && !confirm('未保存の変更をすべて破棄しますか？'))) return false
  changes.clear()
  batchStatus()
  return true
}
function stage(rows) {
  for (const item of rows) {
    const id=nextId--
    changes.set(id,{...item,id})
  }
  render()
  $('#results .grid-scroll').scrollTop=0
}
function addRow() {
  const previous=changes.get(nextId+1)
  const title=game || previous?.game || Object.keys(games)[0]
  stage([{game:title,account:title===star?(account || previous?.account || accounts[0]):'',
    kind:kind || previous?.kind || kinds[0],title:'',sub:'',start:previous?.start ?? iso(today),
    end:previous?.end ?? '',term:terms[0],forecast:false,cleared:false}])
  $('#results [name=title]').focus()
}
function reason(r) {
  if (r.removed) return ''
  if (r.badDate) return '日付を確認してください'
  if (valid(r,games)) return ''
  return r.title.trim()?'日付を確認してください':'名前を入力してください'
}
function inlineRow(row,base) {
  const r={...(changes.get(base.id) || base)}
  const added=row.insertCell()
  added.append(el('div',r.id<0?'新規':iso(Math.floor((r.added+32400)/86400))))
  const note=el('small')
  added.append(note)
  const controls=[]
  function field(key,label,values) {
    const node=el(values?'select':'input')
    node.name=key
    node.setAttribute('aria-label',label)
    if (values) {
      for (const v of values) node.append(new Option(key==='game'?games[v]:v,v))
    } else if (key==='start' || key==='end') {
      node.type='date'
      node.min='0001-01-01'
      node.max='9999-12-31'
    } else {
      node.placeholder=label
      node.maxLength=key==='title'?150:80
    }
    node.value=r[key]
    node.oninput=()=>{
      r[key]=node.value
      if (node.type==='date') {
        r[key+'Invalid']=!node.validity.valid
        r.badDate=r.startInvalid || r.endInvalid
      }
      if (key==='game') {
        r.account=r.game===star?(base.account || accounts[0]):''
        owner.value=r.account
        owner.hidden=r.game!==star
        icon.replaceWith(icon=badge(r.game))
      }
      update()
    }
    controls.push(node)
    return node
  }
  function toggle(key,on,off) {
    const b=button('',()=>{ r[key]=!r[key]; sync(); update() })
    function sync() {
      b.textContent=r[key]?on:off
      b.setAttribute('aria-pressed',r[key])
    }
    sync()
    controls.push(b)
    return b
  }
  const gameCell=row.insertCell()
  const gameBox=el('div','','pair-line')
  let icon=badge(r.game)
  gameBox.append(icon,field('game','ゲーム',Object.keys(games)))
  const owner=field('account','アカウント',accounts)
  owner.hidden=r.game!==star
  const classBox=el('div','','pair-line')
  classBox.append(field('kind','カテゴリ',kinds),owner)
  gameCell.append(gameBox,classBox)
  const name=row.insertCell()
  name.append(field('sub','サブカテゴリ'),field('title','スケジュール名'))
  const period=row.insertCell()
  for (const [key,label] of [['start','開始'],['end','終了']]) {
    const line=el('div','','pair-line')
    line.append(el('span',label),field(key,label+'日'))
    period.append(line)
  }
  const state=row.insertCell()
  const flags=el('div','','pair-line')
  flags.append(field('term','期間区分',terms),toggle('forecast','予想','通常'))
  state.append(flags,toggle('cleared','クリア済み','未クリア'))
  const actions=row.insertCell()
  const undo=button('元に戻す',()=>{
    changes.delete(r.id)
    render()
  })
  const remove=button('',()=>{
    if (r.id<0) {
      changes.delete(r.id)
      render()
    } else {
      r.removed=!r.removed
      update()
    }
  })
  actions.append(undo,remove)
  function update(initial=false) {
    const dirty=r.id<0 || r.removed || r.badDate || properties.some(k=>r[k]!==base[k])
    if (dirty) changes.set(r.id,r)
    else changes.delete(r.id)
    row.classList.toggle('changed',!!dirty)
    row.classList.toggle('removed',!!r.removed)
    note.textContent=r.removed?'削除予定':reason(r) || (dirty?'未保存':'')
    undo.disabled=!dirty || r.id<0
    remove.textContent=r.removed?'削除を取消':r.id<0?'取り消す':'削除'
    for (const node of controls) node.disabled=!!r.removed
    if (!initial) batchStatus()
  }
  update(true)
}
$('#discard').onclick=()=>{if (discard()) render()}
$('#commit').onclick=async()=>{
  if (saving || !changes.size) return
  const payload=[]
  const seen=new Set(records.filter(r=>!changes.has(r.id)).map(signature))
  for (const r of changes.values()) {
    const error=reason(r)
    if (error) {
      batchStatus(games[r.game]+' '+(r.title || '新規予定')+'　'+error)
      return
    }
    if (!r.removed) {
      if (seen.has(signature(r))) {
        batchStatus(games[r.game]+'「'+r.title+'」が重複しています。')
        return
      }
      seen.add(signature(r))
    }
    payload.push({id:r.id<0?null:r.id,item:r.removed?null:clean(r)})
  }
  await save('batch',payload)
}

function table(rows,preview=false) {
  const box=el('div','','grid-scroll')
  const grid=el('table', '', preview?'':'editable')
  const head=grid.createTHead().insertRow()
  for (const title of [preview?'行':'追加日 ↓','ゲーム','予定','期間','クリア状況','操作'])
    head.append(el('th',title))
  const body=grid.createTBody()
  for (const [i,r] of rows.entries()) {
    const row=body.insertRow()
    if (!preview) { inlineRow(row,r); continue }
    row.insertCell().textContent=i+1
    const gameCell=el('div','','line')
    gameCell.append(badge(r.game),games[r.game])
    row.insertCell().append(gameCell)
    const name=row.insertCell()
    name.append(el('small',info(r)),el('div',r.title))
    row.insertCell().textContent=dates(r)
    const toggle=button(r.cleared?'クリア済み':'未クリア',()=>{
      r.cleared=!r.cleared
      review()
    })
    toggle.setAttribute('aria-pressed',r.cleared)
    row.insertCell().append(toggle)
    const actions=row.insertCell()
    actions.append(button('編集',()=>edit(r)))
    actions.append(button('除外',()=>{pending.splice(i,1);review()}))
  }
  box.append(grid)
  return box
}
const preview=$('#review')
let pending=[], skipped=0
function importSignatures() {
  return new Set([...records.filter(r=>!changes.has(r.id)),...changes.values()]
    .filter(r=>!r.removed).map(signature))
}
function review() {
  const seen=importSignatures()
  let duplicates=0
  const grid=table(pending,true)
  pending.forEach((r,i)=>{
    if (seen.has(signature(r))) {
      duplicates++
      grid.querySelector('tbody').rows[i].classList.add('duplicate')
    }
    seen.add(signature(r))
  })
  $('#review-note').textContent='公開前に編集・除外できます。登録済み・重複の除外 '+skipped+' 件。'+
    (duplicates?'色付きの重複行を編集または除外してください。':'')
  const old=$('#preview .grid-scroll')
  const x=old?.scrollLeft || 0, y=old?.scrollTop || 0
  $('#preview').replaceChildren(grid)
  $('#preview-count').textContent=pending.length+' 件'
  $('#publish').textContent=manage?'管理表に追加':'まとめて公開'
  $('#publish').disabled=!pending.length || !!duplicates
  if (!preview.open) preview.showModal()
  grid.scrollLeft=x
  grid.scrollTop=y
}
function prepare(raw) {
  try {
    const list=JSON.parse(raw)
    if (!Array.isArray(list)) throw Error()
    const seen=importSignatures()
    pending=[]
    for (const [i,item] of list.entries()) {
      const r={cleared:false,...item}
      if (!valid(r,games) || !Object.keys(r).every(k=>properties.includes(k)))
        return alert((i+1)+'件目の項目・日付・カテゴリを確認してください。')
      if (seen.has(signature(r))) continue
      seen.add(signature(r))
      pending.push(r)
    }
    skipped=list.length-pending.length
    if (!pending.length) return alert('追加できる予定がありません。登録済みのクリア状況は維持されます。')
    review()
  } catch { alert('予定のJSON配列を確認してください。') }
}
for (const modal of [dialog,preview]) modal.oncancel=e=>{ if (saving) e.preventDefault() }
$('#cancel-review').onclick=()=>preview.close()
$('#publish').onclick=async()=>{
  if (manage) { preview.close(); stage(pending); return }
  if (await save('add',pending)) preview.close()
}
const file=$('input[type=file]')
$('#import').onclick=()=>file.click()
file.onchange=async()=>{
  const source=file.files[0]
  file.value=''
  if (source) prepare(await source.text())
}
try {
  $('#legacy').hidden=!localStorage.getItem(legacyKey)
  $('#legacy').onclick=()=>prepare(localStorage.getItem(legacyKey))
} catch {}

for (const tab of ['summary','timeline','manage']) {
  $('#'+tab).onclick=()=>{
    if (manage && tab!=='manage' && !discard()) return
    chart=tab==='timeline'
    manage=tab==='manage'
    render()
  }
}
choices('#progress',['未クリア','クリア済み','すべて'],progress,v=>{progress=v;render()})
search.oninput=render
$('#sync').onclick=()=>{
  if (changes.size) {
    if (!discard()) return
    render()
  }
  read(true)
}
document.addEventListener('visibilitychange',()=>{if (!document.hidden) read()})
window.addEventListener('pageshow',e=>{if (e.persisted) read()})
setInterval(()=>{
  if (!changes.size && today!==now()) { today=now(); render() }
  if (!document.hidden) read()
},60000)
filters()
render()
read()
fetch($('meta[name=api]').content).then(r=>r.json()).then(list=>{
  icons=new Map(list.map(r=>[r.game,r.icon]))
  filters()
  if (!changes.size) render()
}).catch(()=>{}) // The planner remains usable offline with text badges.
