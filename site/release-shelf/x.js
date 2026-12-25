const $ = s => document.querySelector(s)
const {accounts,categories} = xConfig
const labels = {art:'記念イラスト',patch:'バージョン更新',program:'予告番組',gacha:'ガチャ',
  character:'キャラクター',event:'イベント',maintenance:'運営情報'}
const search = $('input[type=search]')
const normalize = s => s.normalize('NFKC').toLowerCase().trim()
const profiles = Object.keys(accounts).map((game,i)=>({game,color:colors[i%colors.length],items:[]}))
let game, kind, oldest, stamp, failed = false

function restore() {
  const params = new URLSearchParams(location.search)
  game = Object.hasOwn(accounts,params.get('game')) ? params.get('game') : ''
  kind = Object.hasOwn(labels,params.get('kind')) ? params.get('kind') : ''
  oldest = params.get('order') === 'old'
  search.value = params.get('q') || ''
  render()
}
function url(changes) {
  const params = new URLSearchParams()
  for (const [key,v] of Object.entries({game,kind,q:search.value,order:oldest?'old':'',...changes}))
    if (v) params.set(key,v)
  return location.pathname+(params.size?'?'+params:'')
}
function go(changes,replace=false) {
  history[replace?'replaceState':'pushState'](null,'',url(changes))
  restore()
}
function xLink(text,href) {
  const a = element('a',text)
  a.href = href
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  return a
}
function searchUrl(ids, key) {
  const from = ids.map(id=>'from:'+accounts[id]).join(' OR ')
  const terms = key ? categories[key].slice(0,12) : ['アップデート','イベント','予告番組','イラスト','誕生日','メンテナンス','新キャラクター','祈願','跳躍','変調']
  const keywords = terms.map(t=>'"'+t+'"').join(' OR ')
  return 'https://x.com/search?'+new URLSearchParams({q:'('+from+') ('+keywords+') -filter:replies -filter:retweets',f:'live'})
}
function profile(c) {
  const item = element('div','','x-profile')
  const a = xLink('', 'https://x.com/'+accounts[c.game])
  const name = element('span',games[c.game])
  name.append(element('small','@'+accounts[c.game]))
  a.append(badge(c),name)
  item.append(a,xLink(kind?labels[kind]:'注目の投稿',searchUrl([c.game],kind)))
  return item
}
function post({id,kind,c}) {
  const card = element('div','','x-post')
  const top = element('div')
  top.append(badge(c),element('strong',games[c.game]),element('small',labels[kind]))
  const frame = element('iframe')
  frame.title = games[c.game]+' '+labels[kind]
  frame.loading = 'lazy'
  frame.src = 'https://platform.twitter.com/embed/Tweet.html?'+new URLSearchParams({
    id,lang:'ja',dnt:'true',theme:document.documentElement.dataset.theme,conversation:'none',frame:'tweet-'+id
  })
  frame.height=530
  frame.referrerPolicy='no-referrer'
  const date=new Date(Number((BigInt(id)>>22n)+1288834974657n))
  const day=date.toLocaleDateString('ja-JP',{timeZone:'Asia/Tokyo'})
  const a = xLink(day+'　Xで見る','https://x.com/'+accounts[c.game]+'/status/'+id)
  card.append(top,frame,a)
  return card
}
// Keep third-party scripts outside the shelf origin and its editor storage.
addEventListener('message',e=>{
  if (e.origin!=='https://platform.twitter.com') return
  const message=e.data?.['twttr.embed']
  const height=message?.params?.[0]?.height
  if (message?.method!=='twttr.private.resize' || !Number.isFinite(height)) return
  for (const frame of document.querySelectorAll('.x-post iframe')) {
    if (frame.contentWindow===e.source) frame.height=Math.min(1800,Math.max(70,Math.ceil(height)))
  }
})
function render() {
  for (const a of document.querySelectorAll('.shelf-tabs a')) a.search=game?'?game='+game:''
  const buttons = [element('button','全ゲーム'),...profiles.map(c=>{
    const b = element('button')
    b.append(badge(c),games[c.game])
    return b
  })]
  buttons.forEach((b,i)=>{
    const id = profiles[i-1]?.game || ''
    b.setAttribute('aria-pressed',id===game)
    b.onclick = ()=>go({game:id})
  })
  $('#filters').replaceChildren(...buttons)
  $('#topics div').replaceChildren(...Object.entries({'':'全カテゴリ',...labels}).map(([k,label])=>{
    const a=element('a',label)
    a.href=url({kind:k})
    if (kind===k) a.setAttribute('aria-current','page')
    a.onclick=e=>{
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      go({kind:k})
    }
    return a
  }))
  const terms=normalize(search.value).split(/\s+/)
  const matches=(c,k)=>terms.every(t=>normalize([games[c.game],'@'+accounts[c.game],labels[k],...(categories[k]||[])].join(' ')).includes(t))
  const selected=profiles.filter(c=>!game || game===c.game)
  const visible=selected.filter(c=>kind?matches(c,kind):Object.keys(labels).some(k=>matches(c,k)))
  const rows=selected.flatMap(c=>c.items.filter(r=>(!kind || r.kind===kind) && matches(c,r.kind)).map(r=>({...r,c})))
  rows.sort((a,b)=>(oldest?1:-1)*(a.id.length-b.id.length || a.id.localeCompare(b.id)))
  $('#date-order').hidden=rows.length<2
  $('#date-order').setAttribute('aria-pressed',oldest)
  $('#date-order').title=oldest?'新しい順に表示':'古い順に表示'
  $('#date-order').setAttribute('aria-label',$('#date-order').title)
  $('#x-title').textContent=rows.length?'注目の投稿（'+rows.length+'件）':'公式アカウント'
  $('#x-search').href=searchUrl(selected.map(c=>c.game),kind)
  $('#x-search').textContent='Xで'+(labels[kind] || '注目の投稿')+'を検索'
  $('#x-note').textContent=failed?'投稿を取得できませんでした。':!visible.length?'該当するアカウントがありません。':
    rows.length?'':!stamp?'読み込み中…':profiles.some(c=>c.items.length)?'該当する投稿がありません。':
    '収集開始前です。各ゲームの「'+(labels[kind] || '注目の投稿')+'」から、公式アカウントに絞ってXで検索できます。'
  $('#profiles').replaceChildren(...visible.map(profile))
  const posts=$('#posts')
  posts.replaceChildren()
  let offset=0
  function more() {
    posts.append(...rows.slice(offset,offset+9).map(post))
    offset+=9
    if (offset>=rows.length) return
    const b=element('button','続きを表示','more')
    b.onclick=()=>{b.remove();more()}
    posts.append(b)
  }
  more()
}
async function load(manual=false) {
  if ($('#sync').disabled) return
  $('#sync').disabled=true
  try {
    const res=await fetch($('meta[name=api]').content)
    if (!res.ok) throw Error()
    const data=await res.json()
    const next=JSON.stringify(data)
    if (manual) {
      $('#sync-note').textContent=stamp===next?'最新版です':'更新しました'
      setTimeout(()=>{ $('#sync-note').textContent='' },5000)
    }
    if (next===stamp && !failed) return
    for (const c of profiles) {
      const row=data.find(r=>r.game===c.game)
      c.icon=row?.icon
      c.items=(row?.items||[]).filter(r=>/^\d{17,20}$/.test(r.id) && Object.hasOwn(labels,r.kind))
    }
    stamp=next
    failed=false
    render()
  } catch {
    failed=true
    render()
  } finally { $('#sync').disabled=false }
}
$('#sync').onclick=()=>load(true)
$('#date-order').onclick=()=>go({order:oldest?'':'old'},true)
search.oninput=()=>go({},true)
window.onpopstate=restore
new MutationObserver(()=>render()).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']})
document.addEventListener('visibilitychange',()=>{if(!document.hidden) load()})
restore()
load()
