import {test} from 'node:test'
import assert from 'node:assert/strict'
import {calendar,versions,iso,monday,predict,caption,shiftMonth} from './shared/weeks.mjs'
import records from './shared/versions.json' with {type:'json'}
import games from './shared/games.json' with {type:'json'}

test('week boundaries and two-week previews across year and month boundaries',()=>{
  assert.equal(iso(monday('2027-01-03')),'2026-12-28')
  const list=versions(records,[]).filter(r=>r.game==='zenless-zone-zero')
  const events=calendar(list)
  const forecast=events.filter(e=>e.version.base && !e.show)
  assert.deepEqual(forecast.map(e=>iso(e.week)),['2027-01-11','2027-02-22','2027-04-05'])
  for (const r of forecast)
    assert.ok(events.some(e=>e.show && e.week===r.week-14 && e.version===r.version))
})
test('curated records have official sources and no duplicate version keys',()=>{
  assert.equal(new Set(records.map(r=>r.game+(r.number||r.name))).size,records.length)
  for (const r of records) {
    assert.ok(games[r.game] && r.name && Number.isFinite(monday(r.date)))
    if (r.url) assert.match(r.url,/^https:\/\//)
  }
})
test('new patch replaces the old projection and does not duplicate confirmed weeks',()=>{
  const item={title:'Ver.1.6「緋き願いの終曲」アップデートのお知らせ',published:'2026-12-21',url:'https://example.com/old'}
  const next={...item,title:'Ver.1.7「仮」アップデートのお知らせ',published:'2027-02-09',url:'https://example.com/new'}
  const list=versions(records,[{game:'nte',items:[item,next,{...next,title:'Ver.1.8「仮」事前ダウンロード開始'}]}]).filter(r=>r.game==='nte')
  assert.equal(list[1].date,'2026-12-23')
  assert.equal(list[0].estimated,true)
  assert.equal(list.length,records.filter(r=>r.game==='nte').length+1)
  const forecast=calendar(list).filter(e=>e.version.base && !e.show)
  assert.equal(iso(forecast[0].week),'2027-03-22')
  assert.equal(forecast.length,3)
})

test('version thresholds and rollover alternatives follow official numbers',()=>{
  assert.equal(predict('1.5',1),'1.6')
  assert.equal(predict('1.6',1),'1.7/2.0')
  assert.equal(predict('1.7',1),'2.0')
  assert.equal(predict('2.7',1),'2.8')
  assert.equal(predict('2.7',2),'2.9/3.0')
  assert.equal(predict('2.7',3),'3.0/3.1')
  assert.equal(predict('2.9',1),'3.0')
  assert.equal(predict('',1),'')
  const base={number:'2.8',name:'名前',week:100,game:'example'}
  const events=calendar([base]).filter(e=>e.version.base)
  assert.equal(caption(base,false),'Ver.2.8 名前')
  assert.equal(caption(base,true),'Ver.2.8 予告番組 (予想)')
  assert.equal(caption(events[0].version,false),'Ver.2.9/3.0 (予想)')
  assert.equal(caption(events[1].version,true),'Ver.2.9/3.0 予告番組 (予想)')
  assert.equal(caption({base,number:'5.0'},false),'Ver.5.0 (予想)')
  assert.equal(caption({base,number:''},true),'予告番組 (予想)')
})
test('month arrows use the Monday of the week containing the first',()=>{
  assert.equal(iso(monday(shiftMonth('2026-12',1)+'-01')),'2026-12-28')
  assert.equal(iso(monday(shiftMonth('2027-01',-1)+'-01')),'2026-11-30')
  assert.equal(iso(monday(shiftMonth('2027-01',1)+'-01')),'2027-02-01')
})

test('each historical series starts at launch and contains every intervening minor release',()=>{
  for (const [game,count] of Object.entries({genshin:55,'star-rail':33,'zenless-zone-zero':22,endfield:8,nte:7})) {
    const entries=records.filter(r=>r.game===game).sort((a,b)=>a.date.localeCompare(b.date))
    assert.ok(entries.length>=count)
    assert.equal(entries[0].number,'1.0')
    for (let i=1;i<entries.length;i++) {
      const [major,minor]=entries[i-1].number.split('.').map(Number)
      assert.ok([major+'.'+(minor+1),(major+1)+'.0'].includes(entries[i].number))
      assert.ok(monday(entries[i].date)>monday(entries[i-1].date))
    }
  }
})
test('programs use actual JST dates and exclude countdowns, unrelated titles and clips',()=>{
  const list=versions(records,[])
  const game='zenless-zone-zero'
  const v={game,title:'Ver.3.4「ついには長き、日の終わり」予告番組',id:'12345678901',date:'2026-11-20T10:00:00Z'}
  const videos=[v,{...v,title:'Ver.3.4直前生放送',actualStartTime:'2026-12-01T10:00:00Z'},
    {...v,title:v.title+'のハイライト',actualStartTime:'2026-11-30T10:00:00Z'},
    {...v,game:'endfield',title:'「丹青渡」バージョン予告特別番組',id:'11111111111',
      actualStartTime:'2026-10-04T16:00:00Z',scheduledStartTime:'2026-10-04T14:00:00Z'},
    {...v,game:'genshin',title:'【原神】「Luna Ⅶ」予告番組',date:'2026-05-08T10:00:00Z'},
    {...v,game:'nte',title:'Ver.1.6予告番組',scheduledStartTime:'2026-12-09T10:00:00Z'}]
  const shows=calendar(list,videos).filter(e=>e.program)
  assert.equal(shows.length,4)
  assert.equal(shows.find(e=>e.version.game===game).program.date,'2026-11-20')
  assert.equal(iso(shows.find(e=>e.version.game==='endfield').week),'2026-10-05')
  assert.equal(shows.find(e=>e.version.game==='genshin').version.number,'6.6')
  assert.equal(shows.find(e=>e.version.game==='nte').program.date,'2026-12-09')
  assert.equal(caption(videos[0],true,{}),'予告番組')
})

test('a corrected program upload links from the original broadcast week',()=>{
  const live={game:'endfield',title:'バージョン予告特別番組',id:'11111111111',actualStartTime:'2026-11-21T12:00:00Z'}
  const upload={...live,id:'22222222222',actualStartTime:null,date:'2026-11-23T03:00:00Z',corrected:1}
  for (const pair of [[live,upload],[upload,live]]) {
    const shows=calendar(versions(records,[]),pair).filter(e=>e.program)
    assert.equal(shows.length,1)
    assert.equal(iso(shows[0].week),'2026-11-16')
    assert.equal(shows[0].replay,upload.id)
  }
})
