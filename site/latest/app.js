const $ = selector=>document.querySelector(selector)
const results = $('section')
const more = $('.more')
const statusLine = $('[role=status]')
const sync = $('#sync')
const note = $('#sync-note')
const dateFormat = new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'
})
const sources = {official:'公式',guide:'攻略',article:'公式記事',media:'メディア記事'}
const media = {automaton:'AUTOMATON',famitsu:'ファミ通.com',dengeki:'電撃オンライン',gamer4:'4Gamer.net'}
const types = {video:'動画',short:'ショート',live:'ライブ',unknown:'動画'}
const channels = Object.keys(games).map((game,i)=>({game,color:colors[i%colors.length]}))
let game, next, request, signature, lastCheck=0, timer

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

function card(row) {
  const ids=row.games.split(',').filter(id=>Object.hasOwn(games,id))
  const name=ids.map(id=>games[id]).join('・')
  const tile=element('div','','card')
  const video=row.source==='official' || row.source==='guide'
  const label=sources[row.source]+(video?(types[row.type] || '動画'):'')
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
  credit.append(element('b',name),row.creator || media[row.kind] || '')
  credit.title=credit.textContent
  const heading=element('h2')
  const a=link({...row,game:ids[0]})
  a.title=name+' ｜ '+row.title
  a.className='video'
  a.textContent=row.title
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
    const rows=data.items.filter(row=>row.url?.startsWith('https://'))
    if (!cursor) {
      lastCheck=Date.now()
      const stamp=JSON.stringify(data)
      if (manual) {
        note.textContent=signature===stamp?'最新版です':'更新しました'
        timer=setTimeout(()=>{note.textContent=''},5000)
      }
      if (stamp===signature) return
      for (const c of channels) c.icon=data.channels.find(r=>r.game===c.game)?.icon
      filters()
      results.replaceChildren(...rows.map(card))
      signature=stamp
    } else results.append(...rows.map(card))
    next=data.next
    more.hidden=!next
    statusLine.textContent=results.childElementCount?'':'該当する動画・記事がありません。'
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
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden && !sync.disabled && Date.now()-lastCheck>60000 && window.scrollY<100) load()
})
navigate()
