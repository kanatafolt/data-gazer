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

test('program candidates include regular uploads and livestreams only while the official channel is current',async()=>{
  const {db,env}=setup()
  db.prepare("INSERT INTO channels VALUES('nte',1,'source','{}','{}',unixepoch(),unixepoch(),'a')").run()
  for (const [kind,type] of [['feed','video'],['live','live'],['short','short']]) {
    db.prepare("INSERT INTO blocks VALUES('nte',?,0,?)").run(kind,JSON.stringify([
      {type,id:kind,title:'Ver.1.2予告番組',date:'2026-01-01',actualStartTime:'2026-01-02'},
      {type,id:'other',title:'雑談'}
    ]))
  }
  const get=async()=> (await worker.fetch(new Request('https://example.org/programs.json'),env)).json()
  const list=await get()
  assert.deepEqual(list.map(v=>v.id).sort(),['feed','live'])
  assert.equal(list[0].actualStartTime,'2026-01-02')
  db.exec('UPDATE channels SET full_check=0')
  assert.deepEqual(await get(),[])
})

test('media articles appear for each matching game, separate from official feeds', async () => {
  const {db,env} = setup()
  for (const [i,game] of ['genshin','nte','endfield'].entries())
    db.prepare("INSERT INTO channels VALUES(?,?,?,'{}','{}',unixepoch(),unixepoch(),'rev')").run(game,i,game)
  const item={games:['genshin','nte'],kind:'famitsu',url:'https://www.famitsu.com/article/202612/97895'}
  db.prepare("INSERT INTO media_articles VALUES(?,?,?)").run(item.url,'2026-12-25',JSON.stringify(item))
  const result=await worker.fetch(new Request('https://example.org/media.json'),env)
  assert.deepEqual((await result.json()).map(r=>r.items),[[item],[item],[]])
  assert.equal((await worker.fetch(new Request('https://example.org/x.json'),env)).status,404)
})

test('latest merges sources by instant, respects game filters, deduplicates and expires videos',async()=>{
  const {db,env}=setup()
  db.exec(`CREATE TABLE release_shelves(game TEXT PRIMARY KEY, items TEXT, checked_at TEXT);
    INSERT INTO channels VALUES('nte',0,'c','{}','{}',unixepoch(),unixepoch(),'r');
    INSERT INTO guide_games VALUES('nte','NTE',0,'["g"]','{}','{}','r');
    INSERT INTO guide_sources VALUES('g','{"name":"Author"}',unixepoch(),'r');`)
  const get=async(q='')=>(await worker.fetch(new Request('https://example.org/latest.json'+q),env)).json()
  db.prepare("INSERT INTO blocks VALUES('nte','short',0,?)").run(JSON.stringify([
    {type:'short',id:'vid',title:'short',date:'2026-01-02T02:00:00Z'}]))
  db.prepare("INSERT INTO guide_blocks VALUES('g','nte','live',0,?)").run(JSON.stringify([
    {type:'live',id:'live',title:'live',date:'2026-01-02T01:00:00Z'}]))
  db.prepare("INSERT INTO release_shelves VALUES('nte',?,'today')").run(JSON.stringify([
    {title:'patch',url:'https://example.org/a',published:'2026-01-02T10:30:00+09:00'}]))
  const media={games:['genshin','nte'],title:'shared',url:'https://example.org/b',published:'2026-01-02T09:30:00+09:00'}
  db.prepare('INSERT INTO media_articles VALUES(?,?,?)').run(media.url,media.published,JSON.stringify(media))
  const {items}=await get()
  assert.deepEqual(items.map(r=>r.title),['short','patch','live','shared'])
  assert.equal(items[2].creator,'Author')
  assert.equal(items[2].creatorId,'g')
  assert.equal((await get()).channels[0].channelId,'c')
  assert.deepEqual(items.map(r=>r.category),['official-short','article','guide-live','media'])
  assert.deepEqual((await get('?game=nte&hide=official-short,guide-live')).items.map(r=>r.title),['patch','shared'])
  assert.equal((await get('?game=genshin')).items.length,1)
  db.exec('UPDATE channels SET full_check=0; UPDATE guide_sources SET full_check=0')
  assert.deepEqual((await get()).items.map(r=>r.title),['patch','shared'])
  const many=Array.from({length:60},(_,i)=>({...media,url:'https://example.org/'+i}))
  db.prepare("UPDATE release_shelves SET items=?").run(JSON.stringify(many))
  const onlyMedia=await get('?hide=article')
  assert.deepEqual(onlyMedia.items.map(r=>r.title),['shared'])
  assert.equal(onlyMedia.next,null)
  const first=await get()
  const second=await get('?'+new URLSearchParams(first.next))
  assert.equal(first.items.length,48)
  assert.equal(second.next,null)
  assert.equal(new Set([...first.items,...second.items].map(i=>i.url)).size,61)
})
