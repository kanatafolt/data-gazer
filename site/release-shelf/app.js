const $ = selector => document.querySelector(selector)
const page = document.body.dataset.page
const calendar = page === 'calendar'
const categories = {
  patch:'バージョン更新', gacha:'ガチャ', event:'イベント',
  maintenance:'メンテナンス', update:'その他の更新', other:'お知らせ'
}
const colors = ['#476fc4','#7655b2','#ce505b','#97701b','#317886','#4481ae',
                '#596582','#21836f','#a94866','#af5188','#5652be']
const results = $('section')
const statusLine = $('[role=status]')
const search = $('input')
const syncButton = $('#sync')
const order = $('#date-order')
const today = () => new Date(Date.now()+9*3600000).toISOString().slice(0,10)
const normalize = s => s.normalize('NFKC').toLowerCase().trim()
let feed = [], rows = [], signature, lastCheck = 0, noteTimer
let game, mode, kind, oldest, month, listView = false

function readState() {
  const query = new URLSearchParams(location.search)
  game = Object.hasOwn(games,query.get('game')) ? query.get('game') : ''
  kind = page==='updates' ? 'patch' : Object.hasOwn(categories,query.get('kind')) ? query.get('kind') : ''
  mode = calendar ? 'latest' : query.get('mode')==='games' ? 'games' :
    page==='all' && query.get('mode')==='categories' ? 'categories' : 'latest'
  month = /^\d{4}-(0[1-9]|1[012])$/.test(query.get('month')) ? query.get('month') : today().slice(0,7)
  oldest = query.get('order')==='old'
  search.value = query.get('q') || ''
}

function params(changes={}) {
  const values = {game,mode:mode==='latest'?'':mode,kind:page==='updates'?'':kind,
    order:oldest?'old':'',q:search.value,month:calendar?month:'',...changes}
  const query = new URLSearchParams(Object.entries(values).filter(([,v])=>v))
  return query.size ? '?'+query : ''
}

function navigate(changes, replace=false) {
  history[replace?'replaceState':'pushState'](null,'',location.pathname+params(changes))
  readState()
  render()
}

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

function link(row) {
  const a = element('a')
  const url = new URL(row.url)
  // The same HoYoLAB post ID serves different translations by browser locale.
  if (url.hostname === 'www.hoyolab.com') url.searchParams.set('lang','ja-jp')
  a.href = url.href
  a.rel = 'noopener noreferrer'
  a.target = '_blank'
  a.title = games[row.game] + ' ｜ ' + row.title
  a.dataset.kind = row.kind
  return a
}

function image(src) {
  const img = new Image()
  img.alt = ''
  img.loading = 'lazy'
  img.onerror = () => img.remove()
  img.src = src
  return img
}

function badge(c) {
  const node = element('span',games[c.game].split('：').at(-1).slice(0,2),'badge')
  node.style.backgroundColor = c.color
  node.setAttribute('aria-hidden','true')
  if (c.icon) node.append(image(c.icon))
  return node
}

function install(data) {
  feed = data.filter(c=>Object.hasOwn(games,c.game))
  const buttons = [element('button','全ゲーム')]
  buttons[0].onclick = () => navigate({game:''})
  rows = []
  feed.forEach((c,i)=>{
    c.color = colors[i%colors.length]
    const button = element('button')
    button.append(badge(c),games[c.game])
    button.onclick = () => navigate({game:c.game})
    buttons.push(button)
    for (const item of c.items) {
      if (item.url.startsWith('https://')) rows.push({...item,game:c.game,color:c.color})
    }
  })
  rows.sort((a,b)=>b.published.localeCompare(a.published))
  $('#filters').replaceChildren(...buttons)
}

function recent(date) {
  const now = Date.now()
  const stamp = Date.parse(date)
  const day = 86400000, shift = 4*3600000
  return stamp <= now && stamp >= (Math.floor((now+shift)/day)-1)*day-shift
}

function card(row) {
  const tile = element('div','','card')
  tile.style.setProperty('--color',row.color)
  const art = element('div','','art')
  art.append(element('strong',games[row.game]))
  if (row.thumbnail?.startsWith('https://')) art.append(image(row.thumbnail))
  art.append(element('span',categories[row.kind],'duration'))
  const info = element('div','','info')
  const title = element('h2')
  const a = link(row)
  a.className = 'video'
  a.textContent = row.title
  const fresh = element('span','新着','recent')
  fresh.hidden = !recent(row.published)
  title.append(fresh,a)
  const time = element('time',row.published.slice(0,16).replaceAll('-','.').replace('T',' '))
  time.dateTime = row.published
  info.append(element('b',games[row.game]),title,time)
  tile.append(art,info)
  return tile
}

const upcoming = new IntersectionObserver(entries=>{
  for (const {target,isIntersecting} of entries) {
    if (isIntersecting && target.isConnected) {
      upcoming.unobserve(target)
      target.loadBatch()
    }
  }
},{rootMargin:'600px 0px'})

function grid(items) {
  let offset = 0
  function batch() {
    results.append(...items.slice(offset,offset+32).map(card))
    offset += 32
    if (offset >= items.length) return
    const more = element('button','続きを表示','more')
    more.onclick = more.loadBatch = () => {
      upcoming.unobserve(more)
      more.remove()
      batch()
    }
    results.append(more)
    upcoming.observe(more)
  }
  batch()
}

function gameTitle(c) {
  const title = element('h2','','game-title')
  title.append(badge(c),games[c.game])
  return title
}

function categoryLink(c,key,label) {
  const a = element('a',label)
  const changes = {game:c?.game || game,kind:key,order:''}
  a.href = location.pathname+params(changes)
  a.onclick = e=>{
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(changes)
    if (mode==='categories') $('.tools').scrollIntoView({block:'start'})
  }
  if (kind===key) a.setAttribute('aria-current','page')
  return a
}

function fillTabs(tabs,c,keys) {
  const strip = element('div')
  for (const key of keys) strip.append(categoryLink(c,key,categories[key] || '全カテゴリ'))
  tabs.replaceChildren(strip)
}

const observer = new ResizeObserver(entries=>entries.forEach(e=>e.target.onscroll()))
function shelf(c,items,key) {
  const group = element('article')
  const title = key ? element('h3') : gameTitle(c)
  if (key) {
    const a = categoryLink(c,key,categories[key])
    a.className = 'series-link'
    a.append(element('small',items.length+' 件'))
    title.append(a)
  }
  const row = element('div','','row')
  row.tabIndex = 0
  const label = games[c.game]+(key?'・'+categories[key]:'')
  row.setAttribute('role','group')
  row.setAttribute('aria-label',label+'の記事')
  for (const item of items) {
    const slot = element('div','','slot')
    slot.loadBatch = () => slot.append(card(item))
    row.append(slot)
    upcoming.observe(slot)
  }
  const controls = element('div','','controls')
  for (const direction of [-1,1]) {
    const button = element('button',direction<0?'‹':'›')
    button.setAttribute('aria-label',label+(direction<0?'の前の記事':'の次の記事'))
    button.onclick = () => row.scrollBy({left:direction*row.clientWidth*.85})
    controls.append(button)
  }
  row.onscroll = () => {
    controls.hidden = row.scrollWidth<=row.clientWidth+1
    controls.firstChild.disabled = row.scrollLeft<1
    controls.lastChild.disabled = row.scrollLeft+row.clientWidth>=row.scrollWidth-1
  }
  controls.hidden = true
  observer.observe(row)
  group.append(title,controls,row)
  return group
}

function collection(c,items) {
  const group = element('div','','collection')
  const tabs = element('nav','','mini-tabs')
  tabs.setAttribute('aria-label',games[c.game]+'・カテゴリ選択')
  const keys = Object.keys(categories).filter(k=>items.some(r=>r.kind===k))
  fillTabs(tabs,c,keys)
  group.append(gameTitle(c),tabs)
  for (const key of keys) group.append(shelf(c,items.filter(r=>r.kind===key),key))
  return group
}
function monthView(items) {
  const grid = element('div','','calendar')
  const [y,m] = month.split('-').map(Number)
  $('#month strong').textContent = y + '年' + m + '月'
  for (const name of '日月火水木金土') grid.append(element('b',name))
  const days = new Date(y,m,0).getDate()
  for (let i=1;i<=days;i++) {
    const date = month+'-'+String(i).padStart(2,'0')
    const cell = element('div','','day')
    if (i===1) cell.style.gridColumnStart = new Date(y,m-1,1).getDay()+1
    const day = element('time',String(i))
    if (date===today()) day.setAttribute('aria-current','date')
    cell.append(day)
    const articles = items.filter(r=>r.published.startsWith(date))
    if (!articles.length) cell.classList.add('empty')
    for (const row of articles) {
      const a = link(row)
      a.append(element('strong',games[row.game]),element('span',row.title))
      cell.append(a)
    }
    grid.append(cell)
  }
  return grid
}

function mark(selector,index) {
  Array.from($(selector).children).forEach((button,i)=>button.setAttribute('aria-pressed',i===index))
}

function render() {
  if (!signature) return
  const selected = feed.find(c=>c.game===game)
  const grouped = mode==='categories' && !kind
  const detail = mode==='categories' && Boolean(kind)
  const terms = normalize(search.value).split(/\s+/)
  const items = rows.filter(r=>
    (!game || game===r.game) && (!kind || kind===r.kind) &&
    (!calendar || r.published.startsWith(month)) &&
    terms.every(t=>normalize(games[r.game]+' '+r.title+' '+categories[r.kind]).includes(t)))
  if (oldest) items.reverse()
  for (const a of document.querySelectorAll('.shelf-tabs a')) {
    a.search = params({mode:'',month:'',kind:a.pathname.endsWith('/updates/') || page==='updates' ? '' : kind})
  }
  mark('#filters',feed.indexOf(selected)+1)
  for (const b of $('#tabs').children) b.setAttribute('aria-pressed',mode===b.dataset.mode)
  $('#count').textContent = items.length+' 件'
  $('#views').hidden = calendar || mode!=='latest'
  mark('#views',Number(listView))
  const tabs = $('#mini-tabs')
  tabs.hidden = page==='updates' || grouped
  if (!tabs.hidden) fillTabs(tabs,selected,['',...Object.keys(categories)])
  $('.back').hidden = !detail
  $('.back').href = location.pathname+params({kind:'',order:''})
  $('.series-heading').hidden = !detail
  order.hidden = calendar
  if (detail) $('.series-heading').append(order)
  else $('.tools').insertBefore(order,$('#views'))
  const heading = $('.series-heading h2')
  heading.replaceChildren()
  if (detail) {
    if (selected) heading.append(badge(selected))
    const name = element('span',(game?games[game]+' / ':'')+categories[kind])
    name.append(element('small',items.length+' 件'))
    heading.append(name)
  }
  order.setAttribute('aria-pressed',oldest)
  order.title = oldest?'古い順（新しい順に切り替え）':'新しい順（古い順に切り替え）'
  order.setAttribute('aria-label',oldest?'公開日時を新しい順に表示':'公開日時を古い順に表示')
  observer.disconnect()
  upcoming.disconnect()
  results.replaceChildren()
  results.className = calendar?'month-view':grouped?'series':mode==='games'?'shelves':detail?'detail-grid':listView?'list':''
  if (calendar) results.append(monthView(items))
  else if (mode==='games' || grouped) {
    for (const c of feed) {
      const subset = items.filter(r=>r.game===c.game)
      if (subset.length) results.append(grouped?collection(c,subset):shelf(c,subset))
    }
  } else grid(items)
  statusLine.textContent = !items.length?'該当する記事がありません。':calendar?'記事の公開日を日本時間で表示しています。ゲーム内の開催期間は各記事でご確認ください。':''
}

function announce(message) {
  clearTimeout(noteTimer)
  $('#sync-note').textContent = message
  noteTimer = setTimeout(()=>{ $('#sync-note').textContent = '' },5000)
}

async function load(manual=false) {
  if (syncButton.disabled || (!manual && Date.now()-lastCheck<60000)) return
  syncButton.disabled = true
  lastCheck = Date.now()
  try {
    const res = await fetch($('meta[name=api]').content)
    if (!res.ok) throw Error()
    const data = await res.json()
    const next = JSON.stringify(data.map(({game,icon,items})=>[game,icon,items]))
    if (signature===next) {
      if (manual) announce('最新版です')
      return
    }
    if (signature) announce('更新しました')
    install(data)
    signature = next
    render()
  } catch {
    if (signature) announce('更新確認に失敗')
    else statusLine.textContent = '記事一覧を読み込めませんでした。「更新」で再試行してください。'
  } finally {
    syncButton.disabled = false
  }
}

readState()
$('#tabs').hidden = calendar
$('#month').hidden = !calendar
$('[data-mode=categories]').hidden = page!=='all'
for (const button of $('#tabs').children) {
  button.onclick = () => navigate({mode:button.dataset.mode,kind:'',order:''})
}
Array.from($('#views').children).forEach((button,i)=>{
  button.onclick = () => { listView = Boolean(i); render() }
})
document.querySelectorAll('#month button').forEach((button,i)=>{
  button.onclick = () => {
    const date = new Date(month+'-01T00:00:00Z')
    date.setUTCMonth(date.getUTCMonth()+(i?1:-1))
    navigate({month:date.toISOString().slice(0,7)})
  }
})
order.onclick = () => navigate({order:oldest?'':'old'},true)
search.oninput = () => {
  history.replaceState(null,'',location.pathname+params())
  render()
}
window.onpopstate = () => { readState(); render() }
syncButton.onclick = () => load(true)
document.addEventListener('visibilitychange',()=>{ if (!document.hidden) load() })
window.addEventListener('pageshow',e=>{ if (e.persisted) load() })
setInterval(()=>{
  for (const tile of document.querySelectorAll('.card'))
    tile.querySelector('.recent').hidden = !recent(tile.querySelector('time').dateTime)
},30000)
load()
