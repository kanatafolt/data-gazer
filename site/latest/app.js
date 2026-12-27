const $ = selector=>document.querySelector(selector)
const results = $('section')
const more = $('.more')
const statusLine = $('[role=status]')
const sync = $('#sync')
const note = $('#sync-note')
const dateFormat = new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'
})
const categories = {
  'official-video':'公式動画','official-short':'公式ショート','official-live':'公式ライブ',
  'guide-video':'攻略動画','guide-short':'攻略ショート','guide-live':'攻略ライブ',
  article:'公式記事',media:'メディア記事'
}
const storageKey='data-gazer.latest.hidden'
const hidden=new Set()
try {
  const saved=JSON.parse(localStorage.getItem(storageKey))
  if (Array.isArray(saved)) for (const key of saved) if (Object.hasOwn(categories,key)) hidden.add(key)
} catch {}
const media = {automaton:'AUTOMATON',famitsu:'ファミ通.com',dengeki:'電撃オンライン',gamer4:'4Gamer.net'}
const channels = Object.keys(games).map((game,i)=>({game,color:colors[i%colors.length]}))
let game, next, request, signature, lastCheck=0, timer

function updateCategories() {
  for (const button of $('#categories').children) {
    button.setAttribute('aria-pressed',button.value ? !hidden.has(button.value) : !hidden.size)
  }
}
for (const [key,label] of [['','全て表示'],...Object.entries(categories)]) {
  const button=element('button',label)
  button.value=key
  button.onclick=()=>{
    if (!key) hidden.clear()
    else if (!hidden.delete(key)) hidden.add(key)
    try { localStorage.setItem(storageKey,JSON.stringify([...hidden])) } catch {}
    updateCategories()
    navigate()
  }
  $('#categories').append(button)
}
updateCategories()

function filters() {
  const buttons = [{game:''},...channels].map(c=>{
    const button=element('button')
    if (c.game) button.append(badge(c),games[c.game])
    else button.textContent='全ゲーム'
    button.setAttribute('aria-pressed',game===c.game)
    button.onclick=()=>{
      if (game===c.game) return
      history.pushState(null,'',location.pathname+(c.game?'?game='+c.game:''))
      navigate()
    }
    return button
  })
  $('#filters').replaceChildren(...buttons)
}

function creditLink(name,href) {
  const a=element('a',name,'channel')
  a.href=href
  if (href.startsWith('https://')) {
    a.target='_blank'
    a.rel='noopener noreferrer'
  }
  return a
}
function youtube(id) {
  return 'https://www.youtube.com/channel/'+encodeURIComponent(id)+'/videos'
}

function updateRecent() {
  const day=86400000, shift=4*3600000, now=Date.now()
  const yesterday=(Math.floor((now+shift)/day)-1)*day-shift
  for (const tag of results.querySelectorAll('.recent')) {
    const stamp=Number(tag.dataset.stamp)
    tag.hidden=stamp<yesterday || stamp>now
  }
}

function card(row) {
  const ids=row.games.split(',').filter(id=>Object.hasOwn(games,id))
  const name=ids.map(id=>games[id]).join('・')
  const tile=element('div','','card')
  const video=row.source==='official' || row.source==='guide'
  const label=categories[row.category]
  tile.style.setProperty('--color',channels.find(c=>c.game===ids[0])?.color || colors[0])
  const art=element('div','','art')
  art.append(element('strong',name))
  if (row.thumbnail?.startsWith('https://')) art.append(image(row.thumbnail))
  const tag=element('span',label,'source')
  tag.dataset.source=row.source
  art.append(tag)
  if (video && row.duration>0) {
    const minutes=Math.floor(row.duration/60)
    const pad=n=>String(n).padStart(2,'0')
    const duration=(minutes>=60?Math.floor(minutes/60)+':'+pad(minutes%60):minutes)+':'+pad(row.duration%60)
    art.append(element('span',duration,'duration'))
  }
  const info=element('div','','info')
  const credit=element('div','','credit')
  const titles=element('b')
  for (const id of ids) {
    if (titles.childNodes.length) titles.append('・')
    const cid=channels.find(c=>c.game===id)?.channelId
    const shelf=row.source==='media'?'media':'all'
    const href=video ? (cid ? youtube(cid) : '../reel-shelf/official/?game='+id)
                     : '../release-shelf/'+shelf+'/?game='+id
    titles.append(creditLink(games[id],href))
  }
  credit.append(titles)
  if (row.creator && row.creatorId) credit.append(creditLink(row.creator,youtube(row.creatorId)))
  if (media[row.kind]) credit.append(creditLink(media[row.kind],new URL(row.url).origin))
  const heading=element('h2')
  const a=link({...row,game:ids[0]})
  a.title=name+' ｜ '+row.title
  a.className='video'
  a.textContent=row.title
  if (!row.estimated) {
    const recent=element('span','新着','recent')
    recent.dataset.stamp=row.stamp*1000
    heading.append(recent)
  }
  heading.append(a)
  const time=element('time',dateFormat.format(row.stamp*1000).replaceAll('-','.'))
  time.dateTime=new Date(row.stamp*1000).toISOString()
  info.append(credit,heading,time)
  tile.append(art,info)
  return tile
}

async function load(cursor=null,manual=false) {
  request?.abort()
  const controller=request=new AbortController()
  const url=new URL($('meta[name=api]').content)
  if (game) url.searchParams.set('game',game)
  if (hidden.size) url.searchParams.set('hide',[...hidden].join(','))
  if (cursor) for (const [key,val] of Object.entries(cursor)) url.searchParams.set(key,val)
  sync.disabled=true
  more.disabled=true
  clearTimeout(timer)
  note.textContent=''
  try {
    const res=await fetch(url,{signal:controller.signal})
    if (!res.ok) throw Error()
    const data=await res.json()
    if (controller!==request) return
    const rows=data.items.filter(row=>row.url?.startsWith('https://') && !hidden.has(row.category))
    if (!cursor) {
      lastCheck=Date.now()
      const stamp=JSON.stringify(data)
      if (manual) {
        note.textContent=signature===stamp?'最新版です':'更新しました'
        timer=setTimeout(()=>{note.textContent=''},5000)
      }
      if (stamp===signature) return
      for (const c of channels) Object.assign(c,data.channels.find(r=>r.game===c.game))
      filters()
      results.replaceChildren(...rows.map(card))
      signature=stamp
    } else results.append(...rows.map(card))
    updateRecent()
    next=data.next
    more.hidden=!next
    statusLine.textContent=results.childElementCount?'':hidden.size===Object.keys(categories).length
      ? '表示するカテゴリを選択してください。' : '該当する動画・記事がありません。'
  } catch {
    if (controller!==request) return
    if (results.childElementCount) note.textContent='読み込みに失敗しました'
    else statusLine.textContent='読み込めませんでした。「更新」で再試行してください。'
  } finally {
    if (controller===request) more.disabled=sync.disabled=false
  }
}

function navigate() {
  const key=new URLSearchParams(location.search).get('game')
  game=Object.hasOwn(games,key)?key:''
  signature=next=null
  results.replaceChildren()
  more.hidden=true
  statusLine.textContent='読み込み中…'
  filters()
  load()
}
more.onclick=()=>load(next)
sync.onclick=()=>load(null,true)
window.onpopstate=navigate
setInterval(updateRecent,30000)
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden) updateRecent()
  if (!document.hidden && !sync.disabled && Date.now()-lastCheck>60000 && window.scrollY<100) load()
})
navigate()
