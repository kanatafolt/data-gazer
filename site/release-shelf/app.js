const $ = selector => document.querySelector(selector)
const media = document.body.dataset.page==='media'
const categories = media ? {
  automaton:'AUTOMATON', famitsu:'ファミ通.com', dengeki:'電撃オンライン', gamer4:'4Gamer.net'
} : {
  patch:'バージョン更新', gacha:'ガチャ', event:'イベント',
  maintenance:'メンテナンス', update:'その他の更新', other:'お知らせ'
}
const results = $('section')
const statusLine = $('[role=status]')
const search = $('input')
const syncButton = $('#sync')
const order = $('#date-order')
const today = () => new Date(Date.now()+9*3600000).toISOString().slice(0,10)
const normalize = s => s.normalize('NFKC').toLowerCase().trim()
let feed = [], rows = [], signature, lastCheck = 0, noteTimer
let game, mode, kind, oldest, listView = false

function readState() {
  const query = new URLSearchParams(location.search)
  game = Object.hasOwn(games,query.get('game')) ? query.get('game') : ''
  kind = Object.hasOwn(categories,query.get('kind')) ? query.get('kind') : ''
  mode = query.get('mode')==='games' ? 'games' :
    query.get('mode')==='categories' ? 'categories' : 'latest'
  oldest = query.get('order')==='old'
  search.value = query.get('q') || ''
}

function params(changes={}) {
  const values = {game,mode:mode==='latest'?'':mode,kind,
    order:oldest?'old':'',q:search.value,...changes}
  const query = new URLSearchParams(Object.entries(values).filter(([,v])=>v))
  return query.size ? '?'+query : ''
}

function navigate(changes, replace=false) {
  history[replace?'replaceState':'pushState'](null,'',location.pathname+params(changes))
  readState()
  render()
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
  const label = media && !game && (mode==='latest' || (mode==='categories' && kind))
    ? row.games.map(id=>games[id]).join('・') : games[row.game]
  info.append(element('b',label),title,time)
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
  for (const key of keys) strip.append(categoryLink(c,key,categories[key] || (media?'全メディア':'全カテゴリ')))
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
  tabs.setAttribute('aria-label',games[c.game]+(media?'・メディア選択':'・カテゴリ選択'))
  const keys = Object.keys(categories).filter(k=>items.some(r=>r.kind===k))
  fillTabs(tabs,c,keys)
  group.append(gameTitle(c),tabs)
  for (const key of keys) group.append(shelf(c,items.filter(r=>r.kind===key),key))
  return group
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
  for (const a of document.querySelectorAll('#profiles a')) {
    if (a.dataset.game===game) a.setAttribute('aria-current','true')
    else a.removeAttribute('aria-current')
  }
  let items = rows.filter(r=>
    (!game || game===r.game) && (!kind || kind===r.kind) &&
    terms.every(t=>normalize(games[r.game]+' '+r.title+' '+categories[r.kind]).includes(t)))
  // Multi-title stories belong on each game's shelf but appear once in a flat list.
  if (media && !game && mode!=='games' && !grouped) {
    items = [...new Map(items.map(r=>[r.url,r])).values()]
  }
  if (oldest) items.reverse()
  for (const a of document.querySelectorAll('.shelf-tabs a')) {
    a.search = a.pathname!==location.pathname ? params({mode:'',kind:'',order:'',q:''}) : params({mode:'',kind})
  }
  mark('#filters',feed.indexOf(selected)+1)
  for (const b of $('#tabs').children) b.setAttribute('aria-pressed',mode===b.dataset.mode)
  $('#count').textContent = items.length+' 件'
  $('#views').hidden = mode!=='latest'
  mark('#views',Number(listView))
  const tabs = $('#mini-tabs')
  tabs.hidden = grouped
  if (!tabs.hidden) fillTabs(tabs,selected,['',...Object.keys(categories)])
  $('.back').hidden = !detail
  $('.back').href = location.pathname+params({kind:'',order:''})
  $('.series-heading').hidden = !detail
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
  results.className = grouped?'series':mode==='games'?'shelves':detail?'detail-grid':listView?'list':''
  if (mode==='games' || grouped) {
    for (const c of feed) {
      const subset = items.filter(r=>r.game===c.game)
      if (subset.length) results.append(grouped?collection(c,subset):shelf(c,subset))
    }
  } else grid(items)
  statusLine.textContent = !items.length?'該当する記事がありません。':''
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

const profiles = $('#profiles')
if (profiles) {
  profiles.ontoggle=()=>{
    if (profiles.open) profiles.querySelector('div').scrollIntoView({block:'nearest'})
  }
  document.addEventListener('click',e=>{if (!profiles.contains(e.target)) profiles.open=false})
  document.addEventListener('keydown',e=>{
    if (e.key==='Escape' && profiles.open) {
      profiles.open=false
      profiles.querySelector('summary').focus()
    }
  })
}
readState()
for (const button of $('#tabs').children) {
  button.onclick = () => navigate({mode:button.dataset.mode,kind:'',order:''})
}
Array.from($('#views').children).forEach((button,i)=>{
  button.onclick = () => { listView = Boolean(i); render() }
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
