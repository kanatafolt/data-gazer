const headers = {
  'Access-Control-Allow-Origin': 'https://kanatafolt.github.io',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Cache-Control': 'private, no-store',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff'
}
const reply = (data, status=200) => new Response(data, {headers, status})
const active = 'full_check > unixepoch()-20*86400'
const version = "SELECT coalesce(group_concat(revision,''),'') AS revision FROM (SELECT revision FROM channels WHERE "+active+" ORDER BY position,game)"

async function save(request, db) {
  const key = request.headers.get('Authorization') || ''
  if (!/^Bearer [a-f0-9]{64}$/.test(key) ||
      !await db.prepare('SELECT 1 FROM settings WHERE editor_key=?').bind(key.slice(7)).first())
    return reply(null,403)
  const text = await request.text()
  if (text.length > 250000) return reply(null,413)
  const {sha, data} = JSON.parse(text)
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
  return reply(JSON.stringify({sha:next.repeat(result.meta.changes)}))
}

async function serve(request, db) {
  const path = new URL(request.url).pathname
  if (request.method === 'OPTIONS') return reply(null,204)
  if (path === '/catalog' && request.method === 'PUT') return save(request,db)
  if (request.method !== 'GET') return reply(null,405)
  if (path === '/versions.json') {
    const id = await db.prepare(version).first('revision')
    return reply(JSON.stringify({feed:id,short:id,live:id,catalog:id}))
  }
  const kind = /^\/(feed|short|live)\.json$/.exec(path)?.[1]
  if (!kind) return reply(null,404)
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
  return reply(feed ? '['+items.join(',')+']' : '{'+items.join(',')+'}')
}

export default {
  async scheduled(event, env) {
    await env.DB.batch([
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
