const $ = selector => document.querySelector(selector)
const page = document.body.dataset.page
const calendar = page === 'calendar'
const categories = {
  patch:'バージョン更新', gacha:'ガチャ', event:'イベント',
  maintenance:'メンテナンス', update:'その他の更新', other:'お知らせ'
}
const filters = {game:$('#game'), kind:$('#kind'), q:$('input'), order:$('#order')}
const params = new URLSearchParams(location.search)
const now = new Date(Date.now()+9*3600000).toISOString().slice(0,10)
let month = /^\d{4}-(0[1-9]|1[012])$/.test(params.get('month')) ? params.get('month') : now.slice(0,7)
let rows = [], limit = 36, loaded = false

for (const [id, name] of Object.entries(games)) filters.game.add(new Option(name,id))
for (const [id, name] of Object.entries(categories)) filters.kind.add(new Option(name,id))
filters.kind.hidden = page === 'updates'
filters.order.hidden = calendar
$('#month').hidden = !calendar
for (const [key, control] of Object.entries(filters)) {
  if (params.has(key) && !control.hidden) {
    const value = params.get(key)
    if (!control.options || [...control.options].some(o=>o.value===value)) control.value = value
  }
  control.oninput = () => { limit = 36; render() }
}

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

function link(row) {
  const a = element('a')
  a.href = row.url
  a.rel = 'noopener noreferrer'
  a.target = '_blank'
  a.title = games[row.game] + ' ｜ ' + row.title
  a.dataset.kind = row.kind
  return a
}

function card(row) {
  const a = link(row)
  const picture = element('div', games[row.game], 'picture')
  if (row.thumbnail?.startsWith('https://')) {
    const img = new Image()
    img.alt = ''
    img.loading = 'lazy'
    img.onerror = () => img.remove()
    img.src = row.thumbnail
    picture.append(img)
  }
  const meta = element('div', '', 'meta')
  meta.append(element('span',categories[row.kind],'category'),
              element('time',row.published.slice(0,10).replaceAll('-','/')))
  a.append(picture, meta, element('h2',row.title), element('small',games[row.game]))
  return a
}

function monthView(items) {
  const grid = element('div','','calendar')
  const [y,m] = month.split('-').map(Number)
  $('#month strong').textContent = y + '年' + m + '月'
  for (const name of '日月火水木金土') grid.append(element('b',name))
  const days = new Date(y,m,0).getDate()
  for (let i=1;i<=days;i++) {
    const date = month+'-'+String(i).padStart(2,'0')
    const cell = element('section')
    if (i===1) cell.style.gridColumnStart = new Date(y,m-1,1).getDay()+1
    const day = element('time',String(i))
    if (date===now) day.setAttribute('aria-current','date')
    cell.append(day)
    const articles = items.filter(r=>r.published.startsWith(date))
    if (!articles.length) cell.className = 'empty'
    for (const row of articles) {
      const a = link(row)
      a.append(element('strong',games[row.game]),element('span',row.title))
      cell.append(a)
    }
    grid.append(cell)
  }
  return grid
}

function render() {
  const query = new URLSearchParams()
  for (const [key, control] of Object.entries(filters)) {
    if (!control.hidden && control.value && control.value !== 'new') query.set(key,control.value)
  }
  for (const a of document.querySelectorAll('main nav a')) a.search = query.toString()
  if (calendar) query.set('month',month)
  history.replaceState(null,'',location.pathname + (query.size ? '?'+query : ''))
  if (!loaded) return
  const kind = page==='updates' ? 'patch' : filters.kind.value
  const normalize = s => s.normalize('NFKC').toLowerCase()
  const terms = normalize(filters.q.value).trim().split(/\s+/)
  const items = rows.filter(r=>
    (!filters.game.value || filters.game.value===r.game) &&
    (!kind || kind===r.kind) && (!calendar || r.published.startsWith(month)) &&
    terms.every(t=>normalize(games[r.game]+' '+r.title).includes(t)))
  if (filters.order.value==='old') items.reverse()
  $('#count').textContent = items.length+'件'
  $('#notice').textContent = !items.length ? '該当する記事はありません。' :
    calendar ? '記事の公開日を日本時間で表示しています。ゲーム内の開催期間は各記事でご確認ください。' : ''
  $('#more').hidden = calendar || limit >= items.length
  const results = $('#results')
  results.className = calendar ? '' : 'cards'
  if (calendar) results.replaceChildren(monthView(items))
  else results.replaceChildren(...items.slice(0,limit).map(card))
}

async function load() {
  $('#refresh').disabled = true
  try {
    const res = await fetch($('meta[name=api]').content)
    if (!res.ok) throw new Error()
    const data = await res.json()
    rows = data.flatMap(({game, items})=>items.map(r=>({...r,game})))
      .filter(r=>games[r.game] && r.url.startsWith('https://'))
      .sort((a,b)=>b.published.localeCompare(a.published))
    const latest = data.map(r=>r.checked_at).sort().at(-1)
    $('#sync').textContent = latest ? '最終取得 '+new Date(latest).toLocaleString('ja-JP',
      {timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+' JST' : ''
    loaded = true
    render()
  } catch {
    $('#notice').textContent = '記事を取得できませんでした。再読み込みをお試しください。'
  } finally {
    $('#refresh').disabled = false
  }
}

document.querySelectorAll('#month button').forEach((button,i) => {
  button.onclick = () => {
    const date = new Date(month+'-01T00:00:00Z')
    date.setUTCMonth(date.getUTCMonth()+(i ? 1 : -1))
    month = date.toISOString().slice(0,7)
    render()
  }
})
$('#more').onclick = () => { limit += 36; render() }
$('#refresh').onclick = load
render()
load()
