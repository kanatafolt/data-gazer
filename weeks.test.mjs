import {test} from 'node:test'
import assert from 'node:assert/strict'
import {calendar,versions,iso,monday} from './shared/weeks.mjs'
import records from './shared/versions.json' with {type:'json'}
import games from './shared/games.json' with {type:'json'}

test('week boundaries and two-week previews across year and month boundaries',()=>{
  assert.equal(iso(monday('2027-01-03')),'2026-12-28')
  const list=versions(records,[]).filter(r=>r.game==='zenless-zone-zero')
  const events=calendar(list)
  const forecast=events.filter(e=>e.version.base && !e.show)
  assert.deepEqual(forecast.map(e=>iso(e.week)),['2027-01-11','2027-02-22','2027-04-05'])
  for (const r of events.filter(e=>!e.show))
    assert.ok(events.some(e=>e.show && e.week===r.week-14 && e.version===r.version))
})
test('curated records have official sources and no duplicate version keys',()=>{
  assert.equal(new Set(records.map(r=>r.game+(r.number||r.name))).size,records.length)
  for (const r of records) {
    assert.ok(games[r.game] && r.summary && r.name && Number.isFinite(monday(r.date)))
    assert.match(r.url,/^https:\/\//)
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
