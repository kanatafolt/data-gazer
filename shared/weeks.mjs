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
        if (found.url===item.url) found.thumbnail=item.thumbnail
        continue
      }
      const week=monday(item.published.slice(0,10))
      if (!Number.isFinite(week)) continue
      const related=items.filter(a=>a.url!==item.url && (a.title.includes('「'+name+'」') ||
        (number && a.title.split('Ver.')[1]?.match(/^[\d.]+/)?.[0]===number)) &&
        !/メンテナンス|事前ダウンロード|不具合|予告番組/.test(a.title))
      list.push({game,number,name,week,estimated:true,url:item.url,thumbnail:item.thumbnail,
        summary:related.length?'関連する公式告知：'+related.slice(0,3).map(a=>a.title).join(' ／ '):'更新内容は公式記事でご確認ください。'})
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
function caption(r,show) {
  const version=r.number?'Ver.'+r.number:''
  if (show) return [version,'予告番組 (予想)'].filter(Boolean).join(' ')
  if (r.base) return (version || '更新')+' (予想)'
  return [version,r.name].filter(Boolean).join(' ')
}
function shiftMonth(month,delta) {
  const [year,m]=month.split('-').map(Number)
  return new Date(Date.UTC(year,m-1+delta,1)).toISOString().slice(0,7)
}
function calendar(list) {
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
  return events
}
export {monday,iso,versions,calendar,predict,caption,shiftMonth}
