import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {valid as check,summary,day,monday,playable} from './shared/schedule.mjs'

const games = JSON.parse(readFileSync('shared/games.json'))
const valid=r=>check(r,games)

test('Sunday belongs to the ending week, and next week can span New Year',()=>{
  const today=day('2026-12-27')
  assert.equal(monday(today),day('2026-12-21'))
  assert.equal(monday(today+1),today+1)
  const [daily,week,next]=summary([
    {start:'2026-12-21',end:'2026-12-27'},
    {start:'2026-12-27',end:'2027-01-03'},
    {start:'2026-12-28',end:'2027-01-04'},
    {start:'',end:''}
  ],today)
  assert.equal(daily.start.length,1)
  assert.equal(daily.end.length,1)
  assert.equal(week.start.length,2)
  assert.equal(week.end.length,1)
  assert.equal(next.start.length,1)
  assert.equal(next.end.length,1)
})

test('undated, one-sided and predicted schedules preserve account boundaries',()=>{
  const item={game:'star-rail',kind:'予告番組',account:'サブ',sub:'',title:'予定',
    start:'',end:'',term:'指定なし',forecast:true,cleared:false}
  assert.ok(valid(item))
  assert.ok(valid({...item,end:'2028-02-29'}))
  assert.ok(valid({...item,start:'2027-01-01'}))
  for (const invalid of [{end:'2027-02-29'},{account:''},{game:'nte'},
    {kind:'unknown'},{title:' '},{start:'2027-02-02',end:'2027-02-01'}])
    assert.ok(!valid({...item,...invalid}))
})

test('playability includes the last day, ongoing and deadline-only items but excludes forecasts',()=>{
  const date=day('2027-01-01')
  const row={start:'',end:'',term:'指定なし',kind:'イベント',forecast:false}
  for (const patch of [{end:'2027-01-01'},{start:'2027-01-01'},{term:'長期'},{term:'恒常'}])
    assert.equal(playable({...row,...patch},date),true)
  for (const patch of [{},{end:'2026-12-31'},{start:'2027-01-02'},{term:'恒常',forecast:true},
    {start:'2027-01-01',kind:'予告番組'}])
    assert.equal(playable({...row,...patch},date),false)
})

test('ChatGPT examples, schema and initial records match the importer',()=>{
  const doc=readFileSync('docs/schedule-import.md','utf8')
  const examples=JSON.parse(doc.split('```json')[1].split('```')[0])
  const schema=JSON.parse(readFileSync('docs/schedule-import.schema.json'))
  assert.deepEqual(schema.items.properties.game.enum,Object.keys(games))
  for (const row of examples.concat(JSON.parse(readFileSync('shared/schedule-initial.json')))) {
    assert.ok(valid(row))
    assert.deepEqual(Object.keys(row).sort(),schema.items.required.toSorted())
  }
})
