const apiBase = document.querySelector('meta[name=api]').content;
const guides = apiBase.endsWith('/guides');
const collectionMode = guides ? '#channels' : '#series';
function collectionLabel(mode) {
  return {'#channels':'チャンネル', '#categories':'カテゴリ', '#characters':'キャラ', '#series':'シリーズ'}[mode];
}

function tableKey(mode) {
  return mode === '#characters' ? 'characters' : mode === '#categories' ? 'categories' : activeType;
}

function hasLists(mode) {
  return mode === '#characters' || mode === '#categories' || mode === '#channels' ||
    (mode === '#series' && ['video','short'].includes(activeType));
}
const $ = selector => document.querySelector(selector);
const search = $('input');
const results = $('section');
const statusLine = $('[role=status]');
const colors = ['#476fc4','#7655b2','#ce505b','#97701b','#317886','#4481ae',
                '#596582','#21836f','#a94866','#af5188','#5652be'];
const format = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'Asia/Tokyo', year:'numeric', month:'2-digit', day:'2-digit',
  hour:'2-digit', minute:'2-digit'
});
let feed = [];
const kinds = {video:'動画', short:'ショート', live:'ライブ', unknown:'未判定'};
let activeType = 'video';

const loaded = new Set(['video', 'unknown']);
const loading = new Set();

async function loadType(type) {
  if (loading.has(type)) return;
  loading.add(type);
  try {
    const {data:groups, revision} = await readData(type);
    if (revision !== null && revision !== versions[type]) {
      // An edit or a sync landed after this tab opened. Refresh the feed
      // before adding videos belonging to a different set of channels.
      loading.delete(type);
      return checkUpdates(true);
    }
    for (const c of feed) c.videos.push(...(groups[c.handle] || []));
    applyCatalog();
    loaded.add(type);
    if (type === activeType) render();
  } catch (error) {
    console.error(error);
    if (type === activeType) statusLine.textContent = '読み込めませんでした。種別をもう一度選んでください。';
  } finally {
    loading.delete(type);
  }
}

function setupTypes() {
  for (const [type, name] of Object.entries(kinds)) {
    if (type === 'unknown' && !feed.some(c => c.videos.some(v => v.type === type))) continue;
    const button = document.createElement('button');
    button.dataset.type = type;
    button.textContent = name;
    button.onclick = () => {
      if (type === activeType) {
        if (!loaded.has(type)) loadType(type);
        return;
      }
      openList(currentMode(), selected, type);
    };
    $('#types').append(button);
  }
}

function channelLink({name, channelId}) {
  const link = document.createElement('a');
  link.className = 'channel';
  link.href = 'https://www.youtube.com/channel/' + encodeURIComponent(channelId) + '/videos';
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = name;
  link.title = name + ' の動画一覧をYouTubeで開く';
  link.setAttribute('aria-label', link.title);
  return link;
}

function formatDuration(seconds) {
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return '--:--';
  const pad = n => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const prefix = hours ? hours + ':' + pad(minutes) : minutes;
  return prefix + ':' + pad(seconds % 60);
}

function card({channel, video}) {
  const {name, color} = channel;
  const tile = $('template').content.firstElementChild.cloneNode(true);
  const id = encodeURIComponent(video.id);
  const watch = tile.querySelector('.video');
  watch.href = 'https://www.youtube.com/watch?v=' + id;
  tile.style.setProperty('--color', color);
  tile.querySelector('strong').textContent = name;
  tile.querySelector('.duration').textContent = formatDuration(video.duration);
  const image = tile.querySelector('img');
  image.onerror = () => image.remove();
  if (video.thumbnail_url) image.src = video.thumbnail_url;
  else image.remove();
  const credit = tile.querySelector('b');
  if (guides) {
    credit.className = 'creator';
    credit.append(channelLink({name:video.creator, channelId:video.cid}));
  } else credit.append(channelLink(channel));
  watch.textContent = video.title;
  watch.title = [video.title, video.description_preview].filter(Boolean).join('\n');
  const time = tile.querySelector('time');
  if (video.date && !video.estimated) {
    time.dateTime = video.date;
    time.textContent = format.format(new Date(video.date)).replaceAll('-', '.');
    tile.querySelector('.recent').hidden = !isRecent(Date.parse(video.date), Date.now());
  } else if (video.day) {
    time.dateTime = video.day;
    time.textContent = video.day.replaceAll('-', '.') + '（米国太平洋時間）';
  } else {
    time.textContent = video.period ? video.period + '（推定）' : '公開日時不明';
  }
  return tile;
}

const normalize = value => value.normalize('NFKC').toLowerCase().trim();
const modes = ['#latest', '#games', collectionMode, '#characters'];
if (guides) modes.push('#categories');
let selected = null;
let listView = false;

function badge(c) {
  const el = document.createElement('span');
  el.className = 'badge';
  el.style.backgroundColor = c.color;
  el.textContent = c.name.split('：').at(-1).slice(0, 2);
  if (c.icon) {
    const image = new Image();
    image.alt = '';
    image.onerror = () => image.remove();
    image.src = c.icon;
    el.append(image);
  }
  el.setAttribute('aria-hidden', 'true');
  return el;
}

function gameButton(c) {
  const button = document.createElement('button');
  if (c) button.append(badge(c));
  button.append(c ? c.name : '全ゲーム');
  button.onclick = () => {
    if (c !== selected) openList(currentMode(), c, activeType);
  };
  $('#filters').append(button);
}

function gameTitle(c) {
  const title = document.createElement('h2');
  title.className = 'game-title';
  title.append(badge(c), guides ? c.name : channelLink(c));
  return title;
}

// Keep the searchable index in memory, but create cards only near the viewport.
const upcoming = new IntersectionObserver(entries => {
  for (const entry of entries) {
    const target = entry.target;
    if (!entry.isIntersecting || !target.isConnected) continue;
    upcoming.unobserve(target);
    target.loadBatch();
  }
}, {rootMargin:'600px 0px'});

function grid(items, container = results) {
  const pending = container.querySelector('.more');
  if (pending) upcoming.unobserve(pending);
  container.replaceChildren();
  let offset = 0;
  function appendBatch() {
    const batch = items.slice(offset, offset + 32);
    offset += batch.length;
    container.append(...batch.map(card));
    if (offset < items.length) {
      const more = document.createElement('button');
      more.className = 'more';
      more.textContent = '続きを表示';
      more.onclick = more.loadBatch = () => {
        if (!more.isConnected) return;
        more.remove();
        appendBatch();
      };
      container.append(more);
      upcoming.observe(more);
    }
  }
  appendBatch();
}

let detail = null;
let alignDetail = false;
let returnSearch = '';
const order = $('#date-order');

function setOldestFirst(ascending) {
  order.setAttribute('aria-pressed', String(ascending));
  order.title = ascending ? '古い順（新しい順に切り替え）' : '新しい順（古い順に切り替え）';
}

function currentMode() {
  const mode = location.hash.split('?')[0];
  return modes.includes(mode) ? mode : modes[0];
}

function listURL(mode, channel, type) {
  const params = new URLSearchParams();
  if (channel) params.set('game', channel.handle);
  params.set('type', type);
  return mode + '?' + params;
}

function openList(mode, channel, type) {
  const url = listURL(mode, channel, type);
  if (location.hash === url) return;
  history.pushState(null, '', url);
  navigate();
}

function groupURL(mode, channel, name) {
  return listURL(mode, channel, activeType) + '&' + new URLSearchParams({name});
}

function exitDetail() {
  history.replaceState(null, '', listURL(detail.mode, selected, activeType));
  detail = null;
  alignDetail = false;
}

function navigate() {
  const mode = currentMode();
  const params = new URLSearchParams(location.hash.split('?')[1]);
  const game = params.get('game')?.toLowerCase();
  const type = params.get('type');
  const name = params.get('name');
  selected = feed.find(c => c.handle.toLowerCase() === game && (!guides || c.channels.length)) || null;
  activeType = [...$('#types').children].some(button => button.dataset.type === type) ? type : 'video';
  if (selected && name && hasLists(mode)) {
    if (!detail) returnSearch = search.value;
    detail = {channel:selected, name, mode};
    search.value = '';
    setOldestFirst(false);
  } else {
    if (detail && mode === detail.mode) search.value = returnSearch;
    detail = null;
  }
  alignDetail = Boolean(detail);
  render();
}

// Only filter the character view. A character's own voice message, a CV
// credit on a trailer, and names such as キャストリス are not cast interviews.
function inCharacterView(video) {
  const series = guides ? '' : video.series || '';
  if (/声優.*メッセージ|声優列車の旅|声優インタビュー|声優発表|キャスト(?:コメント|インタビュー)/.test(series)) return false;
  const title = normalize(video.title);
  return !/(?:声優|出演キャスト).*(?:メッセージ|お祝い|コメント|インタビュー)|キャスト(?:コメント|インタビュー)|周年記念インタビュー.*役|お祝いメッセージ.*cv[:：]/.test(title);
}

function characterNames(video) {
  return video.characters?.length ? video.characters : ['未分類'];
}

// The source key stays stable when a display name changes. A null name
// suppresses an automatic list even when the next archive adds matching videos.
function assignments(table, video, characters, preview) {
  const automatic = preview ?? (characters ? video.original.characters : [video.original.series]);
  const ids = Object.hasOwn(table.overrides, video.id) ? table.overrides[video.id] : automatic;
  const active = ids.filter(id => table.lists.some(([key, name]) => key === id && name));
  return active.length || characters ? active : ['その他'];
}

function applyCatalog() {
  for (const channel of feed) {
    if (guides) {
      const creators = new Map();
      for (const c of channel.channels) {
        c.label = channel.channels.some(other => other !== c && other.name === c.name)
          ? c.name + ' (' + c.id + ')' : c.name;
        creators.set(c.id, c);
      }
      channel.videos.sort((a,b) => b.order - a.order);
      for (const v of channel.videos) {
        const creator = creators.get(v.cid);
        v.creator = creator.label;
        v.creatorHandle = creator.handle;
      }
    }
    if (!channel.tables) continue;
    const maps = Object.fromEntries(Object.entries(channel.tables).map(([key, t]) => [key, new Map(t.lists)]));
    // Recompute with the latest D1 catalog, including newly loaded formats.
    const updates = new Map([...Object.keys(channel.tables)].map(kind =>
      [kind, compileRules(channel.rules[kind], channel.tables[kind], kind === 'characters')]));
    for (const v of channel.videos) {
      v.original ??= {series:v.series, characters:v.characters || []};
      if (updates.has('characters') && !v.fixedCharacters) v.original.characters = updates.get('characters')(v);
      const kind = guides ? 'categories' : v.type;
      if (updates.has(kind)) v.original.series = updates.get(kind)(v)[0];
      v.characters = assignments(channel.tables.characters, v, true).map(id => maps.characters.get(id));
      if (maps[kind]) v.series = maps[kind].get(assignments(channel.tables[kind], v, false)[0]);
    }
  }
}

function listNames(channel, mode, present) {
  // Feed order is newest first. The first occurrence is each character's latest post.
  if (mode === '#characters') return [...present].sort((a,b) => Number(a === '未分類') - Number(b === '未分類'));
  if (mode === '#channels') return channel.channels.map(c => c.label).filter(name => present.has(name));
  const rows = channel.tables?.[tableKey(mode)]?.lists;
  return rows ? rows.map(([, name]) => name).filter(name => present.has(name)) : [...present];
}

function videoLists(video, mode) {
  if (mode === '#characters') return characterNames(video);
  if (mode === '#channels') return [video.creator];
  return [video.series || 'その他'];
}

function fillTabs(tabs, channel, mode, names, name) {
  tabs.setAttribute('aria-label', channel.name + '・' + collectionLabel(mode) + '選択');
  const strip = document.createElement('div');
  for (const key of names) {
    const link = document.createElement('a');
    link.href = groupURL(mode, channel, key);
    link.textContent = key;
    if (key === name) link.setAttribute('aria-current', 'page');
    strip.append(link);
  }
  tabs.replaceChildren(strip);
}

function revealCurrent(tabs, left) {
  tabs.scrollLeft = left;
  const current = tabs.querySelector('[aria-current]');
  if (current && (current.offsetLeft < left || current.offsetLeft + current.offsetWidth > left + tabs.clientWidth)) {
    tabs.scrollLeft = current.offsetLeft - (tabs.clientWidth - current.offsetWidth) / 2;
  }
}

// Find the minimum strip width that fits the links in at most three rows.
// Wider viewports use normal wrapping, without reserving empty rows.
function sizeTabs(tabs) {
  const strip = tabs.firstElementChild;
  const gap = parseFloat(getComputedStyle(strip).columnGap);
  const widths = Array.from(strip.children, link => link.getBoundingClientRect().width);
  let low = Math.ceil(Math.max(0, ...widths));
  let high = Math.ceil(widths.reduce((sum, width) => sum + width + gap, 0));
  while (low < high) {
    const limit = Math.floor((low + high) / 2);
    let rows = 1, used = 0;
    for (const width of widths) {
      if (used + width > limit) {
        rows++;
        used = 0;
      }
      used += width + gap;
    }
    if (rows > 3) low = limit + 1;
    else high = limit;
  }
  strip.style.minWidth = low + 'px';
}

function showDetailTabs() {
  const {channel, name, mode} = detail;
  const byCharacter = mode === '#characters';
  const videos = channel.videos.filter(v => v.type === activeType && (!byCharacter || inCharacterView(v)));
  const names = listNames(channel, mode, new Set(videos.flatMap(v => videoLists(v, mode))));
  const label = collectionLabel(mode);
  $('.back').href = listURL(mode, channel, activeType);
  $('.back').textContent = '‹ ' + label + '一覧に戻る';
  const tabs = $('#mini-tabs');
  const left = tabs.scrollLeft;
  fillTabs(tabs, channel, mode, names, name);
  sizeTabs(tabs);
  revealCurrent(tabs, left);
  const title = document.createElement('span');
  title.textContent = channel.name + ' / ' + name;
  title.append(document.createElement('small'));
  $('#detail h2').replaceChildren(badge(channel), title);
}

function shelf(c, items, seriesName, mode) {
  const group = document.createElement('article');
  const title = seriesName ? document.createElement('h3') : gameTitle(c);
  const label = seriesName ? c.name + '・' + seriesName : c.name;
  const row = document.createElement('div');
  row.className = 'row';
  row.tabIndex = 0;
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', label + 'の動画、新着順');
  // All scroll-snap targets exist from the start. Only visible slots need cards.
  for (const item of items) {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.loadBatch = () => slot.append(card(item));
    row.append(slot);
    upcoming.observe(slot);
  }
  const controls = document.createElement('div');
  controls.className = 'controls';
  for (const direction of [-1, 1]) {
    const button = document.createElement('button');
    button.textContent = direction < 0 ? '‹' : '›';
    button.setAttribute('aria-label', label + (direction < 0 ? 'の前の動画' : 'の次の動画'));
    button.onclick = () => row.scrollBy({left: direction * row.clientWidth * .85});
    controls.append(button);
  }
  const update = () => {
    if (row.hidden) return;
    controls.hidden = row.scrollWidth <= row.clientWidth + 1;
    controls.firstChild.disabled = row.scrollLeft < 1;
    controls.lastChild.disabled = row.scrollLeft + row.clientWidth >= row.scrollWidth - 1;
  };
  row.onscroll = update;
  controls.hidden = true;
  observer.observe(row);
  group.append(title, controls, row);
  if (seriesName) {
    const link = document.createElement('a');
    link.className = 'series-link';
    link.href = groupURL(mode, c, seriesName);
    const count = document.createElement('small');
    count.textContent = items.length + ' 本';
    link.append(seriesName, count);
    title.append(link);
  }
  return group;
}

const observer = new ResizeObserver(entries => entries.forEach(e => e.target.onscroll()));
function mark(id, index) {
  [...$(id).children].forEach((button, i) => button.setAttribute('aria-pressed', i === index));
}

// 05:00 JST is 20:00 UTC on the preceding calendar day.
function isRecent(published, now) {
  const day = 86400000;
  const shift = 4 * 3600000;
  const yesterday = (Math.floor((now + shift) / day) - 1) * day - shift;
  return published >= yesterday && published <= now;
}

function updateRecent() {
  const now = Date.now();
  for (const tile of results.querySelectorAll('.card')) {
    const stamp = tile.querySelector('time').dateTime;
    if (!stamp.includes('T')) continue;
    const date = Date.parse(stamp);
    tile.querySelector('.recent').hidden = !isRecent(date, now);
  }
}

function groupLists({c, items}, mode) {
  const categories = new Map();
  for (const item of items) {
    for (const name of videoLists(item.video, mode)) {
      if (!categories.has(name)) categories.set(name, []);
      categories.get(name).push(item);
    }
  }
  return {c, categories, names:listNames(c, mode, new Set(categories.keys()))};
}

function collection({c, categories, names}, mode) {
  const group = document.createElement('div');
  group.className = 'collection';
  group.append(gameTitle(c));
  const tabs = document.createElement('nav');
  tabs.className = 'mini-tabs';
  fillTabs(tabs, c, mode, names);
  group.append(tabs);
  for (const name of names) {
    group.append(shelf(c, categories.get(name), name, mode));
  }
  return group;
}

function render() {
  const mode = currentMode();
  const game = selected;
  const visibleGames = feed.filter(c => !guides || c.channels.length);
  const panel = $('#detail');
  panel.hidden = !detail;
  if (!detail) delete panel.dataset.route;
  document.title = detail ? detail.name + ' | ' + game.name + ' | Reel Shelf' : guides ? '攻略動画 | Reel Shelf' : '最新動画 | Reel Shelf';
  const byCharacter = mode === '#characters';
  const grouped = mode !== '#latest';
  const listsView = hasLists(mode);
  for (const button of $('#types').children) {
    button.setAttribute('aria-pressed', button.dataset.type === activeType);
  }
  const query = normalize(search.value);
  mark('#tabs', Math.max(0, modes.indexOf(mode)));
  mark('#filters', visibleGames.indexOf(game) + 1);
  mark('#views', Number(listView));
  $('#views').hidden = grouped;
  $('#edit').hidden = !listsView || !loaded.has(activeType) || !feed[0]?.rules;
  $('#edit').onclick = null;
  results.className = detail ? 'detail-grid' : listsView ? 'series' : grouped ? 'shelves' : listView ? 'list' : '';
  observer.disconnect();
  upcoming.disconnect();
  if (!loaded.has(activeType)) {
    results.replaceChildren();
    $('#count').textContent = '…';
    statusLine.textContent = '読み込み中…';
    panel.hidden = true;
    loadType(activeType);
    return;
  }
  const groups = feed.filter(c => !game || game === c).map(c => {
    const filtered = c.videos.filter(v => v.type === activeType && (!byCharacter || inCharacterView(v)) && (!detail ||
      videoLists(v, mode).includes(detail.name)))
      .filter(v => !query || normalize([
        c.name, c.handle, v.title, v.creator, v.creatorHandle,
        !guides || mode === '#categories' ? v.series : null,
        ...(byCharacter ? characterNames(v) : [])
      ].join(' ')).includes(query));
    const items = filtered.map(video => ({video, channel:c}));
    return {c, items};
  }).filter(group => group.items.length);
  let matches = groups.flatMap(group => group.items);
  if (guides && !grouped && !game) {
    // Multi-game posts have one card in the combined timeline, one per game elsewhere.
    const unique = new Map();
    for (const item of matches) {
      if (!unique.has(item.video.id)) unique.set(item.video.id, item);
    }
    matches = [...unique.values()];
  }
  const lists = !detail && listsView ? groups.map(g => groupLists(g, mode)) : [];
  // Use exactly the same game and list as the first visible shelf, including search results.
  const editGame = game || lists[0]?.c || visibleGames[0] || feed[0];
  const editName = detail?.name ?? lists[0]?.names[0];
  $('#edit').onclick = () => mode === '#channels' ? openChannels(editGame) : openEditor(editGame, byCharacter, editName);
  if (detail) {
    grid(order.ariaPressed === 'true' ? [...matches].reverse() : matches);
    if (panel.dataset.route !== location.hash) {
      panel.dataset.route = location.hash;
      showDetailTabs();
    }
    $('#detail h2 small').textContent = matches.length + ' 本';
    if (alignDetail) {
      alignDetail = false;
      const top = panel.querySelector('.series-heading').getBoundingClientRect().top;
      if (top < 0) window.scrollBy({top:top - 16, behavior:'instant'});
    }
  } else if (listsView) {
    results.replaceChildren(...lists.map(group => collection(group, mode)));
    results.querySelectorAll('.mini-tabs').forEach(sizeTabs);
  } else if (grouped) {
    results.replaceChildren(...groups.map(({c, items}) => shelf(c, items)));
  } else {
    matches.sort((a,b) => b.video.order - a.video.order);
    grid(matches);
  }
  updateRecent();
  $('#count').textContent = matches.length + ' 本';
  statusLine.textContent = matches.length ? '' : mode === '#channels' && !visibleGames.length
    ? '「編集」から攻略チャンネルを追加してください。' : '該当する動画がありません。';
}

const syncButton = $('#sync');
const note = $('#sync-note');
let versions, lastCheck = 0, noteTimer;

async function readVersions() {
  const response = await fetch(apiBase + '/versions.json', {cache:'no-store', credentials:'omit'});
  if (!response.ok) throw Error(response.status);
  const data = await response.json();
  if (!['feed','short','live'].every(key => /^(?:[a-f0-9]{16})*$/.test(data[key]))) throw Error('Invalid versions');
  return data;
}

async function readData(key, expected) {
  // Stable URLs let the browser send If-None-Match, including after reload.
  // Default credentials mode matches the anonymous cross-origin preload.
  const response = await fetch(apiBase + '/' + key + '.json');
  if (!response.ok) throw Error(response.status);
  const revision = response.headers.get('X-Catalog-Revision');
  if (expected && revision !== null && revision !== expected[key]) throw Error('Publication in progress');
  return {data:await response.json(), revision};
}

async function initialFeed() {
  const type = new URLSearchParams(location.hash.split('?')[1]).get('type');
  const extra = type === 'short' || type === 'live';
  // All formats share one D1 revision. Fetch the selected format alongside
  // the feed and apply the catalog just once, even on a direct Shorts link.
  for (let attempt = 0; attempt < 2; attempt++) {
    const [main, groups] = await Promise.all([
      readData('feed').catch(error => {
        if (attempt) throw error;
        return null;
      }),
      extra ? readData(type).catch(() => null) : null
    ]);
    if (!main) continue;
    const id = main.data[0]?.catalogSha || '';
    if (groups && groups.revision !== null && groups.revision !== id) continue;
    versions = {feed:id, short:id, live:id, catalog:id};
    if (groups) {
      for (const c of main.data) c.videos.push(...(groups.data[c.handle] || []));
      loaded.add(type);
    }
    return main.data;
  }
  throw Error('Publication in progress');
}

function installFeed(data) {
  const previous = selected;
  feed = data;
  applyCatalog();
  selected = feed.find(c => c.handle === previous?.handle && (!guides || c.channels.length)) || null;
  if (detail) {
    const channel = feed.find(c => c.handle === detail.channel.handle);
    const key = tableKey(detail.mode);
    const id = detail.channel.tables[key]?.lists.find(([,n]) => n === detail.name)?.[0];
    const name = id ? channel?.tables[key]?.lists.find(([k]) => k === id)?.[1] : detail.name;
    if (!channel || !name || (guides && detail.mode === collectionMode &&
        !channel.channels.some(c => c.label === name))) exitDetail();
    else {
      detail = {channel, name, mode:detail.mode};
      history.replaceState(null, '', groupURL(detail.mode, channel, name));
    }
    delete $('#detail').dataset.route;
  }
  $('#filters').replaceChildren();
  $('#types').replaceChildren();
  setupTypes();
  gameButton(null);
  feed.forEach((c,i) => {
    c.color = colors[i % colors.length];
    if (!guides || c.channels.length) gameButton(c);
  });
}

function announce(message) {
  clearTimeout(noteTimer);
  note.textContent = message;
  noteTimer = setTimeout(() => { note.textContent = ''; }, 5000);
}

async function checkUpdates(manual = false) {
  if (syncButton.disabled || $('#editor').open) return;
  if (!manual && Date.now() - lastCheck < 60000) return;
  if (loading.size) return announce('読み込み中です');
  lastCheck = Date.now();
  syncButton.disabled = true;
  const sha = feed[0]?.catalogSha || '';
  const types = ['short','live'].filter(k => loaded.has(k));
  try {
    const next = await readVersions();
    const changed = key => next[key] !== versions?.[key];
    const extra = types.filter(changed);
    if (!changed('feed') && !extra.length) {
      versions = next;
      if (manual) announce('最新版です');
      return;
    }
    const [main, ...groups] = await Promise.all([
      changed('feed') ? readData('feed', next) : null,
      ...extra.map(k => readData(k, next))
    ]);
    const data = main?.data;
    if (data && (data[0]?.catalogSha || '') !== next.catalog) throw Error('Publication in progress');
    if ($('#editor').open || (feed[0]?.catalogSha || '') !== sha || loading.size ||
        ['short','live'].some(k => loaded.has(k) !== types.includes(k))) return;
    const old = new Map(feed.map(c => [c.handle,c]));
    const updated = data || feed.map(c => ({...c, videos:c.videos.filter(v => !types.includes(v.type))}));
    for (const c of updated) {
      for (const k of types) {
        const items = changed(k) ? groups[extra.indexOf(k)].data[c.handle]
                                 : old.get(c.handle)?.videos.filter(v => v.type === k);
        c.videos.push(...(items || []));
      }
    }
    installFeed(updated);
    versions = next;
    render();
    announce('更新しました');
  } catch (error) {
    console.warn(error);
    announce('更新確認に失敗');
  } finally {
    syncButton.disabled = false;
  }
}

async function init() {
  syncButton.disabled = true;
  installFeed(await initialFeed());
  lastCheck = Date.now();
  syncButton.disabled = false;
  syncButton.onclick = () => checkUpdates(true);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkUpdates();
  });
  window.addEventListener('pageshow', e => { if (e.persisted) checkUpdates(); });
  [...$('#tabs').children].forEach((button,i) => button.onclick = () => {
    if (detail || currentMode() !== modes[i]) openList(modes[i], selected, activeType);
  });
  [...$('#views').children].forEach((button,i) => button.onclick = () => {
    listView = i === 1;
    render();
  });
  setInterval(updateRecent, 30000);
  document.addEventListener('visibilitychange', updateRecent);
  window.onhashchange = navigate;
  order.onclick = () => {
    setOldestFirst(order.ariaPressed !== 'true');
    render();
  };
  search.oninput = render;
  navigate();
}
init().catch(error => {
  console.error(error);
  syncButton.disabled = false;
  syncButton.onclick = () => location.reload();
  statusLine.textContent = '動画一覧を読み込めませんでした。「更新」で再試行してください。';
});
