import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import worker from './worker.mjs'

test('D1 read, authenticated edit, stale revision and independent expiration', async () => {
  const {db,env} = setup()
  const tables = {video:{lists:[['その他','その他']],overrides:{}},
                  short:{lists:[['その他','その他']],overrides:{}},characters:{lists:[],overrides:{}}}
  for (let i=0;i<2;i++) {
    db.prepare("INSERT INTO channels VALUES(?,?,?,?,?,unixepoch(),unixepoch(),?)")
      .run('game'+i,i,'source'+i,JSON.stringify({handle:'example'+i}),JSON.stringify(tables),'1'.repeat(16))
    db.prepare("INSERT INTO blocks VALUES(?,'feed',0,?)").run('game'+i,'[{"id":"example"}]')
  }
  const get = async path => (await worker.fetch(new Request('https://example.org/'+path+'.json'),env)).json()
  assert.deepEqual(await get('icons'),[{game:'game0',icon:null},{game:'game1',icon:null}])
  const {catalog:sha} = await get('versions')
  const conditional = (path, tag) => worker.fetch(new Request('https://example.org/'+path+'.json',
    {headers:tag ? {'If-None-Match':tag} : {}}),env)
  const original = await conditional('feed')
  const tag = original.headers.get('ETag')
  assert.ok(tag)
  assert.equal(original.headers.get('Cache-Control'),'private, no-cache, must-revalidate')
  assert.equal(original.headers.get('X-Catalog-Revision'),sha)
  const cached = await conditional('feed',tag)
  assert.equal(cached.status,304)
  assert.equal(await cached.text(),'')
  assert.equal((await conditional('short',tag)).status,200)
  const versions = await conditional('versions',tag)
  assert.equal(versions.headers.get('Cache-Control'),'private, no-store')
  assert.equal(versions.status,200)
  const feed=await original.json()
  assert.equal(feed[0].videos[0].id,'example')
  assert.equal(feed[0].catalogSha,sha)
  assert.deepEqual(await get('short'),{example0:[],example1:[]})
  const data={example0:structuredClone(tables),example1:tables}
  data.example0.characters.lists.push(['key','name'])
  const put = (key,revision=sha,remember=false)=>worker.fetch(new Request('https://example.org/catalog',{
    method:'PUT',headers:{Authorization:'Bearer '+key},body:JSON.stringify({data,sha:revision,remember})
  }),env)
  assert.equal((await put('0'.repeat(64))).status,403)
  const key=db.prepare('SELECT editor_key FROM settings').get().editor_key
  const response=await put(key)
  assert.equal(response.status,200)
  const saved = await response.json()
  assert.equal(saved.sha,(await get('versions')).catalog)
  assert.equal(saved.session,undefined)
  assert.equal(response.headers.get('Cache-Control'),'private, no-store')
  const updated = await conditional('feed',tag)
  assert.equal(updated.status,200)
  assert.notEqual(updated.headers.get('ETag'),tag)
  assert.equal(updated.headers.get('X-Catalog-Revision'),saved.sha)
  assert.equal((await put(key)).status,409)
  assert.deepEqual((await get('feed')).map(c=>c.tables),Object.values(data))
  const issue = async () => {
    const res = await put(key,(await get('versions')).catalog,true)
    assert.equal(res.status,200)
    const {session} = await res.json()
    assert.match(session.token,/^rs1_[0-9a-f]{64}$/)
    assert.notEqual(session.token.slice(4),key)
    assert.ok(Math.abs(session.expires-Date.now()/1000-90*86400)<5)
    return session.token
  }
  const session = await issue()
  assert.equal((await put(session,(await get('versions')).catalog)).status,200)
  assert.equal((await put('rs1_'+'0'.repeat(64))).status,403)
  const revoke = await worker.fetch(new Request('https://example.org/session',{
    method:'DELETE',headers:{Authorization:'Bearer '+session}
  }),env)
  assert.equal(revoke.status,204)
  assert.equal((await put(session)).status,403)
  const expired = await issue()
  db.exec('UPDATE editor_sessions SET expires=unixepoch()')
  assert.equal((await put(expired)).status,403)
  await worker.scheduled({},env)
  assert.equal(db.prepare('SELECT count(*) AS n FROM editor_sessions').get().n,0)
  const revoked = await issue()
  db.exec("UPDATE settings SET editor_key=lower(hex(randomblob(32)))")
  assert.equal((await put(revoked)).status,403)
  assert.equal((await put(key)).status,403)
  const lastTag = (await conditional('feed')).headers.get('ETag')
  db.exec('UPDATE channels SET full_check=unixepoch()-20*86400')
  const expiredFeed = await conditional('feed',lastTag)
  assert.equal(expiredFeed.status,200)
  assert.deepEqual(await expiredFeed.json(),[])
  assert.deepEqual(await get('feed'),[])
  await worker.scheduled({},env)
  assert.equal(db.prepare('SELECT count(*) AS n FROM blocks').get().n,0)
})

function setup() {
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
  return {db,env}
}

test('guide lists share authentication but isolate edits, formats and revisions', async () => {
  const {db,env} = setup()
  const id = 'UC'+'a'.repeat(22)
  for (const game of ['one','two']) {
    db.prepare("INSERT INTO guide_games VALUES(?,1,?,?,'{}','{}',?)")
      .run(game,game,JSON.stringify([id]),'a'.repeat(16))
  }
  db.prepare("INSERT INTO guide_sources VALUES(?,?,unixepoch(),?)")
    .run(id,JSON.stringify({name:'creator',games:['one','two']}),'b'.repeat(16))
  for (const game of ['one','two'])
    db.prepare("INSERT INTO guide_blocks VALUES(?,?,'live',0,?)").run(id,game,'[{"id":"v"}]')
  const key=db.prepare('SELECT editor_key FROM settings').get().editor_key
  const get = async path => (await worker.fetch(new Request('https://example.org/guides/'+path+'.json'),env)).json()
  const before = (await get('versions')).catalog
  db.prepare("INSERT INTO channels VALUES('one',1,'official',?,'{}',unixepoch(),unixepoch(),?)")
    .run(JSON.stringify({icon:'https://example.org/icon.png',handle:'official'}),'c'.repeat(16))
  const sha = (await get('versions')).catalog
  assert.notEqual(before,sha)
  assert.equal((await get('feed'))[0].icon,'https://example.org/icon.png')
  assert.equal((await get('feed'))[1].icon,undefined)
  assert.equal((await get('feed'))[0].catalogSha,sha)
  assert.equal((await get('feed'))[0].channels[0].name,'creator')
  const put = (data,token=key,revision=sha,path='channels') =>
    worker.fetch(new Request('https://example.org/guides/'+path,{
      method:'PUT',headers:{Authorization:'Bearer '+token},body:JSON.stringify({data,sha:revision})
    }),env)
  const data = {one:[],two:['@テスト',id]}
  assert.equal((await put(data,'bad')).status,403)
  assert.equal((await put({...data,one:[id,id]})).status,422)
  assert.equal((await put(data)).status,200)
  assert.equal((await put(data)).status,409)
  assert.deepEqual(await get('live'),{one:[],two:[{id:'v'}]})
  const t = {characters:{lists:[['hero','主人公']],overrides:{v:['hero']}},
    categories:{lists:[['event','イベント'],['その他','その他']],overrides:{v:['event']},
      conditions:{event:{terms:['祭']}}}}
  const invalid = structuredClone(t)
  invalid.categories.overrides.v.push('その他')
  assert.equal((await put({one:t,two:invalid},key,(await get('versions')).catalog,'catalog')).status,422)
  const saved = await put({one:t,two:t},key,(await get('versions')).catalog,'catalog')
  assert.equal((await saved.json()).sha,(await get('versions')).catalog)
  assert.deepEqual((await get('feed'))[0].tables,t)
  assert.deepEqual((await get('feed'))[1].channels.map(c=>c.id),data.two)
  db.exec('UPDATE guide_sources SET full_check=0')
  assert.deepEqual(await get('live'),{one:[],two:[]})
  await worker.scheduled({},env)
  assert.equal(db.prepare('SELECT count(*) AS n FROM guide_blocks').get().n,0)
})

test('release metadata is read-only and independent of video storage', async () => {
  const {db,env} = setup()
  const url = 'https://example.org/releases.json'
  const get = () => worker.fetch(new Request(url),env)
  assert.equal((await get()).status,500)
  assert.equal((await worker.fetch(new Request('https://example.org/feed.json'),env)).status,200)
  db.exec('CREATE TABLE release_shelves(game TEXT PRIMARY KEY, items TEXT, checked_at TEXT)')
  db.prepare('INSERT INTO release_shelves VALUES(?,?,?)').run('nte','[{"title":"News"}]','today')
  db.prepare("INSERT INTO channels VALUES(?,?,?,?,?,unixepoch(),unixepoch(),?)")
    .run('nte',0,'source',JSON.stringify({icon:'https://example.org/icon'}),'{}','1'.repeat(16))
  assert.equal((await (await get()).json())[0].icon,'https://example.org/icon')
  db.exec('UPDATE channels SET full_check=0')
  assert.equal((await (await get()).json())[0].icon,undefined)
  await worker.scheduled({},env)
  assert.deepEqual(await (await get()).json(),[{game:'nte',items:[{title:'News'}],checked_at:'today'}])
  assert.equal((await worker.fetch(new Request(url,{method:'PUT'}),env)).status,405)
})

test('public schedule, authenticated mutation, atomic import, session and stale client',async()=>{
  const {db,env}=setup()
  const url='https://example.org/schedules.json'
  const get=()=>worker.fetch(new Request(url),env).then(r=>r.json())
  const key=db.prepare('SELECT editor_key FROM settings').get().editor_key
  const put=(token,sha,action,items,id)=>worker.fetch(new Request(url,{
    method:'PUT',headers:{Authorization:'Bearer '+token},body:JSON.stringify({sha,data:{action,items,id},remember:true})
  }),env)
  const seed=JSON.parse(readFileSync('shared/schedule-initial.json'))
  const {sha}=await get()
  assert.equal((await put('',sha,'add',seed)).status,403)
  assert.equal((await put(key,sha,'add',[seed[0],{...seed[1],cleared:'false'}])).status,400)
  assert.equal((await get()).items.length,0)
  const first=await (await put(key,sha,'add',seed)).json()
  assert.equal(first.items.length,34)
  const {id,added,...item}=first.items[0]
  assert.ok(added)
  assert.equal(item.cleared,false)
  const token=first.session.token
  assert.equal((await put(key,sha,'delete',[],id)).status,409)
  const edited=await (await put(token,first.sha,'edit',[{...item,cleared:true}],id)).json()
  const second=await get()
  assert.deepEqual(second,edited)
  assert.equal(second.items[0].cleared,true)
  assert.equal(second.items[0].added,added)
  assert.equal((await put(key,second.sha,'add',[item])).status,422)
  assert.equal((await put(token,first.sha,'edit',[item],id)).status,409)
  assert.equal((await get()).items[0].cleared,true)
  assert.equal((await put(key,second.sha,'delete',[],id)).status,200)
  db.exec(readFileSync('schema.sql','utf8'))
  db.prepare("UPDATE schedule_state SET additions=? WHERE revision='initial'").run(JSON.stringify(seed))
  assert.equal((await get()).items.length,33)
})

test('schedule batch validates all rows and commits edits, deletions and additions together',async()=>{
  const {db,env}=setup()
  const url='https://example.org/schedules.json'
  const get=()=>worker.fetch(new Request(url),env).then(r=>r.json())
  const key=db.prepare('SELECT editor_key FROM settings').get().editor_key
  const seed=JSON.parse(readFileSync('shared/schedule-initial.json')).slice(0,3)
  db.prepare('UPDATE schedule_state SET additions=?').run(JSON.stringify(seed))
  const initial=await get()
  const put=(changes,token=key)=>worker.fetch(new Request(url,{
    method:'PUT',headers:{Authorization:'Bearer '+token},
    body:JSON.stringify({sha:initial.sha,data:{action:'batch',changes}})
  }),env)
  const first={id:1,item:{...seed[0],cleared:true}}
  const edits=[first,{id:2,item:{...seed[1],title:'更新'}},{id:3,item:null},{id:null,item:{...seed[2],title:'追加'}}]
  assert.equal((await put(edits,'')).status,403)
  for (const bad of [first,{id:42,item:null},{id:2,item:{...seed[1],start:'2027-02-31'}}])
    assert.equal((await put([first,bad])).status,400)
  assert.equal((await put([first,{id:null,item:seed[0]}])).status,422)
  assert.deepEqual(await get(),initial)
  const saved=await (await put(edits)).json()
  assert.deepEqual(saved.items.map(r=>r.id),[4,2,1])
  assert.equal(saved.items[2].cleared,true)
  assert.equal(saved.items[1].title,'更新')
  assert.equal(saved.items[0].title,'追加')
  assert.equal((await put([{id:1,item:null}])).status,409)
  assert.deepEqual(await get(),saved)
})
