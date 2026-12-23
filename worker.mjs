import games from './shared/games.json' with {type:'json'}
import {valid,signature,properties} from './shared/schedule.mjs'

const headers = {
  'Access-Control-Allow-Origin': 'https://kanatafolt.github.io',
  'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Cache-Control': 'private, no-store',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff'
}
const reply = (data, status=200) => new Response(data, {headers, status})
const active = 'full_check > unixepoch()-20*86400'
const version = "SELECT coalesce(group_concat(revision,''),'') AS revision FROM (SELECT revision FROM channels WHERE "+active+" ORDER BY position,game)"

// Only a digest of each random browser credential lives in D1.
async function sessionDigest(token) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
}

function sessionToken(request) {
  return /^Bearer (rs1_[0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '')?.[1]
}

async function issueSession(db, key) {
  const token = 'rs1_' + crypto.randomUUID().replaceAll('-','') + crypto.randomUUID().replaceAll('-','')
  const row = await db.prepare(`INSERT INTO editor_sessions(digest,expires)
    SELECT ?,unixepoch()+90*86400 FROM settings WHERE editor_key=? RETURNING expires`)
    .bind(await sessionDigest(token),key).first()
  return row && {token, expires:row.expires}
}

const guideVersion = `SELECT
  (SELECT group_concat(revision,'') FROM (SELECT revision FROM guide_games ORDER BY position,game))
  || coalesce((SELECT group_concat(revision,'') FROM
      (SELECT revision FROM guide_sources WHERE ${active} ORDER BY cid)), '') || (${version}) AS revision`

async function saveGuides(db, sha, data, channels) {
  const {results} = await db.prepare('SELECT game FROM guide_games').all()
  const changes = {}
  for (const {game} of results) {
    const entry = data?.[game]
    if (channels) {
      if (!Array.isArray(entry) || entry.some(t=>typeof t !== 'string' ||
          !/^(?:UC[\w-]{22}|@[\p{L}\p{M}\p{N}_.·-]{1,100})$/u.test(t)) ||
          new Set(entry.map(t=>t.startsWith('@') ? t.toLowerCase() : t)).size !== entry.length)
        return reply(null,422)
      changes[game] = entry
    } else {
      changes[game] = {}
      for (const kind of ['characters','categories']) {
        const t = entry?.[kind]
        if (!Array.isArray(t?.lists) || !t.overrides) return reply(null,422)
        const ids = new Map(t.lists)
        if (kind === 'categories' && ids.get('その他') !== 'その他') return reply(null,422)
        if (ids.size !== t.lists.length || Object.values(t.overrides).some(keys=>
            !Array.isArray(keys) || (kind === 'categories' && keys.length !== 1) ||
            keys.some(k=>!ids.has(k)))) return reply(null,422)
        for (const rule of Object.values(t.conditions || {}))
          if (!Array.isArray(rule.terms) || rule.terms.some(s=>typeof s !== 'string' || !s.trim()))
            return reply(null,422)
        changes[game][kind] = t
      }
    }
  }
  const column = channels ? 'targets' : 'catalog'
  const next = crypto.randomUUID().replaceAll('-','').slice(0,16)
  const result = await db.prepare(`UPDATE guide_games SET ${column}=(SELECT value FROM json_each(?) WHERE key=game),
    revision=? WHERE (${guideVersion})=?`).bind(JSON.stringify(changes),next,sha).run()
  if (!result.meta.changes) return reply(null,409)
  // Channel removal can also invalidate source revisions. The client reloads after it.
  return {sha:next.repeat(results.length)+sha.slice(results.length*16)}
}

async function guides(request, db, path) {
  const kind = /^\/(feed|short|live|versions)\.json$/.exec(path)?.[1]
  if (!kind) return reply(null,404)
  const validator = request.headers.get('If-None-Match')
  if (validator || kind === 'versions') {
    const id = await db.prepare(guideVersion).first('revision')
    if (kind === 'versions') return reply(JSON.stringify({feed:id,short:id,live:id,catalog:id}))
    const current = listHeaders(kind,id)
    if (validator === current.ETag) return new Response(null,{status:304,headers:current})
  }
  // Share only the current game artwork. Include its source revision in cache validation.
  const [games,sources,blocks,icons] = await db.batch([
    db.prepare('SELECT * FROM guide_games ORDER BY position,game'),
    db.prepare('SELECT cid,meta,revision FROM guide_sources WHERE '+active+' ORDER BY cid'),
    db.prepare(`SELECT game,payload FROM guide_blocks JOIN guide_sources USING(cid)
      WHERE kind=? AND ${active} ORDER BY game,cid,part`).bind(kind),
    db.prepare(`SELECT game,meta->>'icon' AS icon,revision FROM channels WHERE ${active} ORDER BY position,game`)
  ])
  const artwork = new Map(icons.results.map(row=>[row.game,row.icon]))
  const sha = [...games.results,...sources.results,...icons.results].map(row=>row.revision).join('')
  const creators = new Map(sources.results.map(({cid,meta})=>[cid,JSON.parse(meta)]))
  const groups = new Map(games.results.map(g=>[g.game,[]]))
  for (const {game,payload} of blocks.results) groups.get(game).push(payload.slice(1,-1))
  const feed = kind === 'feed'
  const items = games.results.map(({game,name,targets,catalog,rules})=>{
    const videos = '['+groups.get(game).join(',')+']'
    if (!feed) return JSON.stringify(game)+':'+videos
    const channels = JSON.parse(targets).map(id=>{
      const c = creators.get(id)
      return {id,name:c?.name || id,handle:c?.handle,pending:!c?.games.includes(game)}
    })
    const meta = JSON.stringify({name,handle:game,icon:artwork.get(game),channels,catalogSha:sha})
    return meta.slice(0,-1)+',"tables":'+catalog+',"rules":'+rules+',"videos":'+videos+'}'
  })
  return new Response(feed ? '['+items.join(',')+']' : '{'+items.join(',')+'}', {
    headers:listHeaders(kind,sha)
  })
}

async function schedules(db) {
  const [state,rows]=await db.batch([
    db.prepare('SELECT revision FROM schedule_state WHERE id=1'),
    db.prepare('SELECT id,item,added FROM schedules ORDER BY id DESC')
  ])
  return {sha:state.results[0].revision, items:rows.results.map(({id,item,added})=>({...JSON.parse(item),id,added}))}
}

// Validate the final set before writing. All three statements share a D1 transaction.
async function batchSchedules(db,sha,changes) {
  if (typeof sha!=='string' || !Array.isArray(changes) || !changes.length) return reply(null,400)
  const current=await schedules(db)
  if (current.sha!==sha) return reply(null,409)
  const remaining=new Map(current.items.map(r=>[r.id,r]))
  const edits=[], removals=[], additions=[]
  for (const change of changes) {
    const {id,item}=change || {}
    if (id!==null && !remaining.delete(id)) return reply(null,400)
    if (item===null && id!==null) {
      removals.push(id)
      continue
    }
    if (!valid(item,games) || !Object.keys(item).every(k=>properties.includes(k))) return reply(null,400)
    if (id===null) additions.push(item)
    else edits.push({id,item})
  }
  const seen=new Set([...remaining.values()].map(signature))
  for (const r of [...edits.map(e=>e.item),...additions]) {
    if (seen.has(signature(r))) return reply(null,422)
    seen.add(signature(r))
  }
  const revision=crypto.randomUUID()
  const [state]=await db.batch([
    db.prepare('UPDATE schedule_state SET revision=?, additions=? WHERE id=1 AND revision=? RETURNING revision')
      .bind(revision,additions.length?JSON.stringify(additions):null,sha),
    db.prepare(`UPDATE schedules SET item=j.value->'item' FROM json_each(?) AS j
      WHERE schedules.id=j.value->>'id' AND (SELECT revision FROM schedule_state WHERE id=1)=?`)
      .bind(JSON.stringify(edits),revision),
    db.prepare(`DELETE FROM schedules WHERE id IN (SELECT value FROM json_each(?))
      AND (SELECT revision FROM schedule_state WHERE id=1)=?`).bind(JSON.stringify(removals),revision)
  ])
  return state.results.length ? schedules(db) : reply(null,409)
}

async function saveSchedules(db,sha,data) {
  if (data?.action==='batch') return batchSchedules(db,sha,data.changes)
  const {action,id,items}=data || {}
  if (typeof sha!=='string' || !['add','edit','delete'].includes(action) ||
      !Array.isArray(items) || !items.every(r=>valid(r,games) && Object.keys(r).every(k=>properties.includes(k))))
    return reply(null,400)
  const revision=crypto.randomUUID()
  let updated
  if (action==='add') {
    if (!items.length) return reply(null,400)
    const existing=await db.prepare('SELECT item FROM schedules').all()
    const seen=new Set(existing.results.map(row=>signature(JSON.parse(row.item))))
    for (const r of items) {
      if (seen.has(signature(r))) return reply(null,422)
      seen.add(signature(r))
    }
    updated=await db.prepare('UPDATE schedule_state SET revision=?, additions=? WHERE id=1 AND revision=? RETURNING revision')
      .bind(revision,JSON.stringify(items),sha).first()
  } else {
    if (!Number.isSafeInteger(id) || items.length!==(action==='edit'?1:0)) return reply(null,400)
    // Both statements run in the same D1 transaction. Only the winner owns this UUID.
    const guard=' WHERE id=? AND (SELECT revision FROM schedule_state WHERE id=1)=?'
    const [state]=await db.batch([
      db.prepare('UPDATE schedule_state SET revision=? WHERE id=1 AND revision=? AND EXISTS(SELECT 1 FROM schedules WHERE id=?) RETURNING revision')
        .bind(revision,sha,id),
      action==='delete' ? db.prepare('DELETE FROM schedules'+guard).bind(id,revision)
        : db.prepare('UPDATE schedules SET item=?'+guard).bind(JSON.stringify(items[0]),id,revision)
    ])
    updated=state.results[0]
  }
  if (!updated) return reply(null,409)
  return schedules(db)
}

async function save(request, db, path) {
  const key = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') || '')?.[1]
  const token = sessionToken(request)
  if (token) {
    if (!await db.prepare('SELECT 1 FROM editor_sessions WHERE digest=? AND expires>unixepoch()')
        .bind(await sessionDigest(token)).first()) return reply(null,403)
  } else if (!key || !await db.prepare('SELECT 1 FROM settings WHERE editor_key=?').bind(key).first()) {
    return reply(null,403)
  }
  const text = await request.text()
  if (text.length > 250000) return reply(null,413)
  const {sha, data, remember} = JSON.parse(text)
  const saved = path === '/schedules.json' ? await saveSchedules(db,sha,data)
    : path === '/catalog' ? await saveOfficial(db,sha,data)
    : await saveGuides(db,sha,data,path === '/guides/channels')
  if (saved instanceof Response) return saved
  // A session failure must not report a committed edit as failed.
  if (key && remember === true) saved.session = await issueSession(db,key).catch(()=>null)
  return reply(JSON.stringify(saved))
}

async function saveOfficial(db,sha,data) {
  const {results} = await db.prepare("SELECT game,meta FROM channels WHERE "+active+" ORDER BY position,game").all()
  const changes = {}
  for (const {game, meta} of results) {
    const tables = data[JSON.parse(meta).handle]
    if (!tables) return reply(null,409)
    for (const name of ['characters','video','short']) {
      const t = tables[name]
      if (!Array.isArray(t?.lists) || !t.overrides) return reply(null,422)
      const ids = new Map(t.lists)
      if (ids.size !== t.lists.length || (name !== 'characters' && ids.get('その他') !== 'その他'))
        return reply(null,422)
      for (const keys of Object.values(t.overrides))
        if (!Array.isArray(keys) || keys.some(k=>!ids.has(k))) return reply(null,422)
      for (const rule of Object.values(t.conditions || {}))
        if (!Array.isArray(rule.terms) || rule.terms.some(s=>typeof s !== 'string' || !s.trim()))
          return reply(null,422)
    }
    changes[game] = tables
  }
  // The uncorrelated revision check and all edits run in one SQLite statement.
  const next = crypto.randomUUID().replaceAll('-','').slice(0,16)
  const result = await db.prepare(`UPDATE channels SET catalog=(SELECT value FROM json_each(?) WHERE key=game),
    revision=? WHERE ${active} AND (${version})=?`).bind(JSON.stringify(changes),next,sha).run()
  if (!result.meta.changes) return reply(null,409)
  return {sha:next.repeat(result.meta.changes)}
}

// A private browser cache may reuse the body only after checking D1.
// Include the format and response schema in the validator as well as the catalog.
function listHeaders(kind, revision) {
  return {
    ...headers,
    'Cache-Control': 'private, no-cache, must-revalidate',
    'ETag': `W/"v1-${kind}-${revision}"`,
    'X-Catalog-Revision': revision,
    'Access-Control-Expose-Headers': 'X-Catalog-Revision'
  }
}

async function serve(request, db) {
  const path = new URL(request.url).pathname
  if (request.method === 'OPTIONS') return reply(null,204)
  if (path === '/session' && request.method === 'DELETE') {
    const token = sessionToken(request)
    if (!token) return reply(null,403)
    await db.prepare('DELETE FROM editor_sessions WHERE digest=?').bind(await sessionDigest(token)).run()
    return reply(null,204)
  }
  if (['/catalog','/guides/catalog','/guides/channels','/schedules.json'].includes(path) && request.method === 'PUT')
    return save(request,db,path)
  if (request.method !== 'GET') return reply(null,405)
  if (path === '/schedules.json') return reply(JSON.stringify(await schedules(db)))
  if (path === '/icons.json') {
    const {results} = await db.prepare(`SELECT game,meta->>'icon' AS icon FROM channels
      WHERE ${active} ORDER BY position,game`).all()
    return reply(JSON.stringify(results))
  }
  if (path === '/releases.json') {
    const {results} = await db.prepare(`SELECT s.game, s.items, s.checked_at, c.meta->>'icon' AS icon
      FROM release_shelves s LEFT JOIN channels c ON c.game=s.game AND c.${active}
      ORDER BY c.position IS NULL,c.position,s.game`).all()
    return reply(JSON.stringify(results.map(row => ({...row, icon:row.icon || undefined, items:JSON.parse(row.items)}))))
  }
  if (path.startsWith('/guides/')) return guides(request,db,path.slice(7))
  if (path === '/versions.json') {
    const id = await db.prepare(version).first('revision')
    return reply(JSON.stringify({feed:id,short:id,live:id,catalog:id}))
  }
  const kind = /^\/(feed|short|live)\.json$/.exec(path)?.[1]
  if (!kind) return reply(null,404)
  const validator = request.headers.get('If-None-Match')
  if (validator) {
    const current = listHeaders(kind, await db.prepare(version).first('revision'))
    if (validator === current.ETag) return new Response(null, {status:304, headers:current})
  }
  const [channels, blocks] = await db.batch([
    db.prepare('SELECT game,meta,catalog,revision FROM channels WHERE '+active+' ORDER BY position,game'),
    db.prepare('SELECT game,payload FROM blocks JOIN channels USING(game) WHERE kind=? AND '+active+' ORDER BY game,part').bind(kind)
  ])
  // Avoid parsing thousands of video objects on the Free Worker.
  const sha = channels.results.map(c=>c.revision).join('')
  const groups = new Map(channels.results.map(c=>[c.game,[]]))
  for (const {game,payload} of blocks.results) groups.get(game).push(payload.slice(1,-1))
  const feed = kind === 'feed'
  const items = channels.results.map(({game,meta,catalog})=>{
    const videos = '['+groups.get(game).join(',')+']'
    return feed ? meta.slice(0,-1)+',"catalogSha":"'+sha+'","tables":'+catalog+',"videos":'+videos+'}'
                : JSON.stringify(JSON.parse(meta).handle)+':'+videos
  })
  return new Response(feed ? '['+items.join(',')+']' : '{'+items.join(',')+'}', {
    headers:listHeaders(kind, sha)
  })
}

export default {
  async scheduled(event, env) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM editor_sessions WHERE expires<=unixepoch()'),
      env.DB.prepare('DELETE FROM channels WHERE full_check<=unixepoch()-20*86400'),
      env.DB.prepare('DELETE FROM guide_sources WHERE full_check<=unixepoch()-20*86400'),
      env.DB.prepare('DELETE FROM pending WHERE created<=unixepoch()-7*86400'),
      env.DB.prepare('DELETE FROM staging WHERE created<=unixepoch()-3600')
    ])
  },
  async fetch(request, env) {
    try { return await serve(request,env.DB) }
    catch { return reply(null,500) }
  }
}
