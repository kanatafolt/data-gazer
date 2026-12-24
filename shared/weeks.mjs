// Use UTC day arithmetic on Japan's calendar dates, including across year boundaries.
const dayMs = 86400000
const iso = d => new Date(d*dayMs).toISOString().slice(0,10)
const today = () => iso(Math.floor((Date.now()+9*3600000)/dayMs))
function monday(date) {
  const d=Date.parse(date+'T00:00:00Z')/dayMs
  return d-((d+3)%7+7)%7
}
const patterns = {
  genshin: /^Ver\.([\d.]+)「(.+?)」正式リリース/,
  'star-rail': /^Ver\.([\d.]+)「(.+?)」アップデートについて/,
  'zenless-zone-zero': /^Ver\.([\d.]+)「(.+?)」アップデート詳細/,
  endfield: /^()「(.+?)」\s*バージョンアップデートについて/,
  nte: /^Ver\.([\d.]+)「(.+?)」アップデートのお知らせ/
}
function versions(records,feed) {
  const list=records.map(r=>({...r,week:monday(r.date)}))
  for (const {game,items} of feed) {
    if (!Object.hasOwn(patterns,game)) continue
    for (const item of items) {
      const match=patterns[game].exec(item.title)
      if (!match || !item.url.startsWith('https://')) continue
      const [,number,name]=match
      const found=list.find(r=>r.game===game && (r.url===item.url || (number?r.number===number:r.name===name)))
      if (found) {
        if (!found.url) found.url=item.url
        continue
      }
      const week=monday(item.published.slice(0,10))
      if (!Number.isFinite(week)) continue
      const related=items.filter(a=>a.url!==item.url && (a.title.includes('「'+name+'」') ||
        (number && a.title.split('Ver.')[1]?.match(/^[\d.]+/)?.[0]===number)) &&
        !/メンテナンス|事前ダウンロード|不具合|予告番組/.test(a.title))
      list.push({game,number,name,week,estimated:true,url:item.url,
        summary:related.length?'関連する公式告知：'+related.slice(0,3).map(a=>a.title).join(' ／ '):''})
    }
  }
  return list.sort((a,b)=>b.week-a.week)
}
// The last minor release may be followed by one extra update before the major change.
function predict(number,steps) {
  if (!/^\d+\.\d+$/.test(number)) return ''
  let options=[number]
  for (let i=0;i<steps;i++) {
    options=[...new Set(options.flatMap(value=>{
      const [major,minor]=value.split('.').map(Number)
      const limit=major===1?6:8
      const next=[]
      if (minor<=limit) next.push(major+'.'+(minor+1))
      if (minor>=limit) next.push((major+1)+'.0')
      return next
    }))]
  }
  return options.join('/')
}
function caption(r,show,program) {
  const version=r.number?'Ver.'+r.number:''
  if (show) return [version,program?'予告番組':'予告番組 (予想)'].filter(Boolean).join(' ')
  if (r.base) return (version || '更新')+' (予想)'
  return [version,r.name].filter(Boolean).join(' ')
}
function shiftMonth(month,delta) {
  const [year,m]=month.split('-').map(Number)
  return new Date(Date.UTC(year,m-1+delta,1)).toISOString().slice(0,7)
}
// Match only full Japanese update programs, not trailers or countdown streams.
function identify(video) {
  const t=video.title.normalize('NFKC').replace(/\s/g,'')
  if (/ハイライト|切り抜き|ダイジェスト|ベータ|テスト|直前|前夜祭|ミニ特番|同時視聴|振り返り/.test(t)) return
  const match=t.match(/Ver\.?(\d+\.\d+)/i)
  if (video.game==='star-rail' && t.includes('発車アナウンス情報解禁生放送')) return '1.0'
  if (video.game==='endfield') {
    if (t.endsWith('開発者日誌') && video.date.startsWith('2026-03-01')) return '1.1'
    if (!/予告(?:特別)?番組/.test(t)) return
    if (t.includes('リリース予告')) return '1.0'
    // Some programs tease another version as well. Use the named update or its time window.
    if (t.includes('バージョン')) return match?.[1] || '*'
  }
  if (video.game==='genshin') {
    const luna=t.match(/Luna(V?I{1,3}|IV|V)」予告番組/i)
    if (luna) return '6.'+['I','II','III','IV','V','VI','VII','VIII'].indexOf(luna[1].toUpperCase())
    if (t.includes('情報番組')) return match?.[1]
  }
  if (/リリース予告番組/.test(t)) return '1.0'
  if (t.includes('予告番組')) return match?.[1]
}

function attachPrograms(events,videos) {
  const shows=events.filter(e=>e.show)
  for (const v of videos) {
    if (!/^[\w-]{11}$/.test(v.id)) continue
    const date=v.actualStartTime || v.scheduledStartTime || v.date
    const day=Math.floor((Date.parse(date)+9*3600000)/dayMs)
    if (!Number.isFinite(day)) continue
    const key=identify({...v,date:iso(day)})
    if (!key) continue
    const candidates=shows.filter(({version:r})=>{
      if (v.game!==r.game) return false
      const delta=r.week-day
      if (delta < -6 || delta>35) return false
      if (key==='*') return r.base || !v.title.includes('「') || v.title.includes('「'+r.name+'」')
      return r.number.split('/').includes(key)
    })
    const event=candidates.sort((a,b)=>Math.abs(a.version.week-12-day)-Math.abs(b.version.week-12-day))[0]
    if (!event) continue
    // Prefer an actual livestream for the date. Use the corrected upload for interrupted streams.
    const score=v.actualStartTime?3:v.scheduledStartTime?1:2
    if (v.corrected) event.replay=v.id
    if (!event.program || score>event.program.score) {
      event.program={id:v.id,score,date:iso(day)}
      event.week=monday(iso(day))
      if (event.version.base && key!=='*') event.version.number=key
    }
  }
  return events.filter(e=>!e.show || e.program || e.version.base || e.version.week>=monday(today()))
}

function calendar(list,videos=[]) {
  const events=[]
  const latest=new Set()
  function add(version) {
    events.push({week:version.week,version,show:false},{week:version.week-14,version,show:true})
  }
  for (const r of list) {
    add(r)
    if (latest.has(r.game)) continue
    latest.add(r.game)
    for (let n=1;n<=3;n++) {
      add({game:r.game,week:r.week+42*n,base:r,n,number:predict(r.number,n),name:''})
    }
  }
  return attachPrograms(events,videos)
}
export {monday,iso,versions,calendar,predict,caption,shiftMonth}
