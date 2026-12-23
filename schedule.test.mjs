import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source = readFileSync('site/release-shelf/schedule.js','utf8')
const games = JSON.parse(readFileSync('shared/games.json'))
const {day,monday,summary,valid} = runInNewContext(
  source.split('const $ =')[0]+'\n;({day,monday,summary,valid})',{games})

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
    start:'',end:'',term:'指定なし',forecast:true}
  assert.ok(valid(item))
  assert.ok(valid({...item,end:'2028-02-29'}))
  assert.ok(valid({...item,start:'2027-01-01'}))
  for (const invalid of [{end:'2027-02-29'},{account:''},{game:'nte'},
    {kind:'unknown'},{title:' '},{start:'2027-02-02',end:'2027-02-01'}])
    assert.ok(!valid({...item,...invalid}))
})
