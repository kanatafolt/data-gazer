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
  const saved = path === '/catalog' ? await saveOfficial(db,sha,data)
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

// Page by publication time and URL so a new post cannot shift earlier pages.
// Filter before grouping: a shared video or article belongs to each matching game.
async function latest(db, params) {
  const game = params.get('game') || ''
  const before = Number(params.get('before') || Number.MAX_SAFE_INTEGER)
  const after = params.get('after') || ''
  if (!Number.isSafeInteger(before) || game.length>80 || after.length>4096) return reply(null,400)
  const hide = params.get('hide') || ''
  if (hide.length>128) return reply(null,400)
  const hidden = hide.split(',').filter(Boolean)
  const limit = 48
  const [channels, page] = await db.batch([
    db.prepare(`SELECT game,cid AS channelId,meta->>'icon' AS icon FROM channels WHERE ${active} ORDER BY position`),
    db.prepare(`WITH posts AS (
      SELECT b.game,'official' AS source,v.value AS item,NULL AS creator,NULL AS creatorId
        FROM blocks b JOIN channels c USING(game),json_each(b.payload) v
        WHERE c.${active} AND (?1='' OR b.game=?1)
      UNION ALL
      SELECT b.game,'guide',v.value,s.meta->>'name',b.cid
        FROM guide_blocks b JOIN guide_sources s USING(cid),json_each(b.payload) v
        WHERE s.${active} AND (?1='' OR b.game=?1)
      UNION ALL
      SELECT s.game,'article',a.value,NULL,NULL
        FROM release_shelves s,json_each(s.items) a WHERE ?1='' OR s.game=?1
      UNION ALL
      SELECT g.value,'media',m.item,NULL,NULL
        FROM media_articles m,json_each(m.item,'$.games') g WHERE ?1='' OR g.value=?1
    ), dated AS (
      SELECT game,source,item,creator,creatorId,
        CASE WHEN source IN ('article','media') THEN source
             ELSE source||'-'||CASE item->>'type' WHEN 'short' THEN 'short' WHEN 'live' THEN 'live' ELSE 'video' END END AS category,
        CASE WHEN source IN ('article','media') THEN item->>'url'
             ELSE 'https://www.youtube.com/watch?v='||(item->>'id') END AS url,
        CASE WHEN source IN ('article','media') THEN unixepoch(item->>'published')
             ELSE coalesce(unixepoch(item->>'date'),item->>'order') END AS stamp
        FROM posts
    )
    SELECT url,stamp,group_concat(DISTINCT game) AS games,source,category,creator,creatorId,item->>'estimated' AS estimated,
      item->>'title' AS title,coalesce(item->>'thumbnail_url',item->>'thumbnail') AS thumbnail,
      item->>'type' AS type,item->>'duration' AS duration,item->>'kind' AS kind
    FROM dated WHERE (stamp<?2 OR (stamp=?2 AND url>?3))
      AND category NOT IN (SELECT value FROM json_each(?5))
    GROUP BY url ORDER BY stamp DESC,url LIMIT ?4`).bind(game,before,after,limit+1,JSON.stringify(hidden))
  ])
  const items = page.results.slice(0,limit)
  const last = items.at(-1)
  const next = page.results.length>limit ? {before:last.stamp,after:last.url} : null
  return reply(JSON.stringify({channels:channels.results,items,next}))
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
  if (['/catalog','/guides/catalog','/guides/channels'].includes(path) && request.method === 'PUT')
    return save(request,db,path)
  if (request.method !== 'GET') return reply(null,405)
  if (path === '/latest.json') return latest(db,new URL(request.url).searchParams)
  if (path === '/media.json') {
    const {results}=await db.prepare(`WITH ranked AS (
      SELECT j.value AS game,item,row_number() OVER (PARTITION BY j.value ORDER BY published DESC,url) AS pos
      FROM media_articles,json_each(item,'$.games') j
    )
    SELECT c.game, CASE WHEN c.${active} THEN c.meta->>'icon' END AS icon,
      json_group_array(json(r.item)) FILTER (WHERE r.item IS NOT NULL) AS items
    FROM channels c LEFT JOIN ranked r ON c.game=r.game AND r.pos<=300
    GROUP BY c.game ORDER BY c.position`).all()
    return reply(JSON.stringify(results.map(row=>({...row,items:JSON.parse(row.items)}))))
  }
  if (path === '/programs.json') {
    // Derive the small candidate list from the same expiring data as Reel Shelf.
    const {results}=await db.prepare(`SELECT game,video_id AS id,title,published AS date,
      metadata->>'actualStartTime' AS actualStartTime,metadata->>'scheduledStartTime' AS scheduledStartTime,
      description_preview LIKE '%技術的な問題%' AS corrected
      FROM official_videos WHERE video_type IN ('live','video')
      AND (title LIKE '%番組%' OR title LIKE '%開発者日誌%' OR title LIKE '%情報解禁生放送%')`).all()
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
