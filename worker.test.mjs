import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import worker from './worker.mjs'

test('D1 read, authenticated edit, stale revision and independent expiration', async () => {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync('schema.sql','utf8'))
  const env = {DB:{
    prepare(sql) {
      const stmt = db.prepare(sql)
      let args = []
      return {
        bind(...a) { args=a; return this },
        first(k) { const row=stmt.get(...args); return k ? row[k] : row },
        run() { return {meta:stmt.run(...args)} },
        all() { return {results:stmt.all(...args)} }
      }
    },
    batch(statements) { return statements.map(s=>s.all()) }
  }}
  const tables = {video:{lists:[['その他','その他']],overrides:{}},
                  short:{lists:[['その他','その他']],overrides:{}},characters:{lists:[],overrides:{}}}
  for (let i=0;i<2;i++) {
    db.prepare("INSERT INTO channels VALUES(?,?,?,?,?,unixepoch(),unixepoch(),?)")
      .run('game'+i,i,'source'+i,JSON.stringify({handle:'example'+i}),JSON.stringify(tables),'1'.repeat(16))
    db.prepare("INSERT INTO blocks VALUES(?,'feed',0,?)").run('game'+i,'[{"id":"example"}]')
  }
  const get = async path => (await worker.fetch(new Request('https://example.org/'+path+'.json'),env)).json()
  const {catalog:sha} = await get('versions')
  const feed=await get('feed')
  assert.equal(feed[0].videos[0].id,'example')
  assert.equal(feed[0].catalogSha,sha)
  assert.deepEqual(await get('short'),{example0:[],example1:[]})
  const data={example0:structuredClone(tables),example1:tables}
  data.example0.characters.lists.push(['key','name'])
  const put = key=>worker.fetch(new Request('https://example.org/catalog',{
    method:'PUT',headers:{Authorization:'Bearer '+key},body:JSON.stringify({data,sha})
  }),env)
  assert.equal((await put('0'.repeat(64))).status,403)
  const key=db.prepare('SELECT editor_key FROM settings').get().editor_key
  const response=await put(key)
  assert.equal(response.status,200)
  assert.equal((await response.json()).sha,(await get('versions')).catalog)
  assert.equal((await put(key)).status,409)
  assert.deepEqual((await get('feed')).map(c=>c.tables),Object.values(data))
  db.exec('UPDATE channels SET full_check=unixepoch()-20*86400')
  assert.deepEqual(await get('feed'),[])
  await worker.scheduled({},env)
  assert.equal(db.prepare('SELECT count(*) AS n FROM blocks').get().n,0)
})
