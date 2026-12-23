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
function valid(r,games) {
  const date = s => typeof s==='string' && (!s || (/^\d{4}-\d\d-\d\d$/.test(s) &&
    s>='0001-01-01' && Number.isFinite(day(s)) && iso(day(s))===s))
  return r && typeof r.cleared==='boolean' && typeof r.game==='string' && Object.hasOwn(games,r.game) && kinds.includes(r.kind) &&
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


function playable(r,d) {
  const date=iso(d)
  return !r.forecast && r.kind!=='予告番組' &&
    Boolean(r.start || r.end || r.term!=='指定なし') &&
    (!r.start || r.start<=date) && (!r.end || r.end>=date)
}
function signature(r) {
  return JSON.stringify([r.game,r.account,r.kind,r.sub,r.title,r.start,r.end,r.term,r.forecast])
}
const properties=['game','account','kind','sub','title','start','end','term','forecast','cleared']
export {valid,summary,playable,signature,properties,day,monday,iso}
