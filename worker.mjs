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

async function save(request, db) {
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
  const saved = {sha:next.repeat(result.meta.changes)}
  // A session failure must not report a committed edit as failed.
  if (key && remember === true) saved.session = await issueSession(db,key).catch(()=>null)
  return reply(JSON.stringify(saved))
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
  if (path === '/catalog' && request.method === 'PUT') return save(request,db)
  if (request.method !== 'GET') return reply(null,405)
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
      env.DB.prepare('DELETE FROM pending WHERE created<=unixepoch()-7*86400'),
      env.DB.prepare('DELETE FROM staging WHERE created<=unixepoch()-3600')
    ])
  },
  async fetch(request, env) {
    try { return await serve(request,env.DB) }
    catch { return reply(null,500) }
  }
}
