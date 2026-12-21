// Live preview of catalog.py. Only built-in expressions are executable.
// User input is literal text, including regex punctuation.
function compileRules(defaults, table, characters) {
  const changes = table.conditions || {};
  const ids = new Set([...Object.keys(defaults), ...Object.keys(changes)]);
  for (const [id, name] of table.lists) if (name === null) ids.delete(id);
  const rules = Array.from(ids, id => {
    const base = defaults[id];
    const edit = changes[id] || base;
    const pattern = base?.pattern && edit.builtin !== false ? new RegExp(base.pattern, 'iu') : null;
    return {id, terms:edit.terms.map(normalize).filter(Boolean), pattern};
  });
  if (!characters) return video => {
    const title = normalize(video.title);
    const match = rules.find(r => r.pattern?.test(title) || r.terms.some(t => title.includes(t)));
    return [match?.id || 'その他'];
  };
  const aliases = new Map();
  for (const rule of rules) for (const name of rule.terms) aliases.set(name, rule.id);
  const names = [...aliases.keys()].sort((a,b) => b.length - a.length);
  const parts = names.map(name => {
    let pattern = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (/^[ァ-ヺー]+$/.test(name)) {
      const before = characterContext.before.join('|');
      const after = characterContext.after.join('|');
      pattern = `(?:(?<![ァ-ヺー])|(?<=${before}))${pattern}(?=[^ァ-ヺー]|$|${after})`;
    }
    if (Array.from(name).length === 1) pattern = '(?<![一-龥])' + pattern + '(?=[^一-龥]|$|生誕祭|役)';
    if (name === '空') pattern += '(?=$|[\\s」)・&、]|役|と蛍|生誕祭)';
    if (name === '照') pattern += '(?!ら|る|れ)';
    return pattern;
  });
  const matcher = new RegExp(parts.join('|') || '(?!)', 'gu');
  return video => video.fixedCharacters ? video.original.characters :
    [...new Set((normalize(video.title).match(matcher) || []).map(name => aliases.get(name)))];
}

// Store only an opt-in, expiring session, never the administrator key or drafts.
const sessionKey = 'data-gazer.reel-shelf.editor.v1';

function storedSession() {
  try {
    const session = JSON.parse(localStorage.getItem(sessionKey));
    if (/^rs1_[0-9a-f]{64}$/.test(session?.token) && session.expires * 1000 > Date.now()) {
      return session.token;
    }
    if (session) localStorage.removeItem(sessionKey);
  } catch { /* Browser storage may be disabled. */ }
  return null;
}

function updateSessionMenu() {
  $('#forget-session').hidden = !storedSession();
}

window.addEventListener('DOMContentLoaded', () => {
  const forget = $('#forget-session');
  updateSessionMenu();
  window.addEventListener('storage', updateSessionMenu);
  $('#menu-open').addEventListener('click', updateSessionMenu);
  forget.onclick = async () => {
    const token = storedSession();
    if (!token) return updateSessionMenu();
    forget.disabled = true;
    try {
      const response = await fetch(new URL('/session', apiBase), {
        method:'DELETE', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
        headers:{Authorization:'Bearer ' + token}
      });
      if (!response.ok) throw Error();
      if (storedSession() === token) localStorage.removeItem(sessionKey);
      updateSessionMenu();
    } catch {
      alert('編集認証を解除できませんでした。接続を確認して再試行してください。');
    } finally {
      forget.disabled = false;
    }
  };
});


function openEditor(initial, characters, initialName) {
  const editor = $('#editor');
  $('#channel-pane').hidden = true;
  $('#edit-switch').hidden = $('#edit-game').disabled = false;
  const game = $('#edit-game'), list = $('#edit-list');
  const entries = $('#entries'), find = $('#find'), scope = $('#scope');
  const key = tableKey(currentMode());
  const label = collectionLabel(currentMode());
  const original = Object.fromEntries(feed.map(c => [c.handle, c.tables]));
  const draft = structuredClone(original);
  const history = [];
  let table, videos, visible;
  const dirty = () => history.length > 0;
  const warn = e => { if (dirty()) e.preventDefault(); };
  window.addEventListener('beforeunload', warn);
  editor.onclose = () => window.removeEventListener('beforeunload', warn);
  editor.oncancel = e => { e.preventDefault(); $('#dismiss').click(); };
  $('#dismiss').onclick = () => {
    if (!dirty() || confirm('未保存の変更をすべて破棄して閉じますか？')) editor.close();
  };
  $('#editor-title').textContent = label + '別の編集 ・ ' + kinds[activeType];
  const guide = characters
    ? 'チェックで複数のキャラに登録できます。名前と削除は全種別に反映されます。'
    : 'チェックで選択中の' + label + 'へ移動し、外すと「その他」に戻ります。';
  $('#rules-pane').hidden = $('#create').hidden = true;
  $('#video-pane').hidden = false;
  $('#assign-tab').setAttribute('aria-pressed', true);
  $('#rules-tab').setAttribute('aria-pressed', false);
  $('#rules-list').replaceChildren();
  game.replaceChildren(...feed.map(c => new Option(c.name, c.handle)));
  game.value = initial.handle;

  // The unclassified character shelf has no writable character ID.
  const initialId = characters && initialName === '未分類' ? ''
    : initial.tables[key].lists.find(([,name]) => name === initialName)?.[0];

  function selectGame(id = game.value === initial.handle ? initialId : null) {
    table = draft[game.value][key];
    const channel = feed.find(c => c.handle === game.value);
    definitions = channel.rules?.[key] || {};
    videos = channel.videos.filter(v => v.type === activeType && (!characters || inCharacterView(v)));
    find.value = '';
    scope.value = 'none';
    refresh(id);
  }

  function record() {
    lastField = null;
    history.push({handle:game.value, id:list.value, before:structuredClone(table)});
  }

  function refresh(id = list.value, keepPosition = false) {
    visible = table.lists.filter(([,name]) => name !== null);
    recount(false);
    validate();
    list.replaceChildren(...visible.map(([k,name]) => new Option(name + '（' + (summaries.get(k)?.count || 0) + ' 本）', k)));
    if (characters && id === '') {
      const placeholder = new Option('未分類（振り分け先を選択）', '');
      placeholder.disabled = true;
      list.prepend(placeholder);
      list.value = '';
    } else {
      // Counts follow newest-first video order. Series follow the manual display order.
      const first = characters ? summaries.keys().next().value : visible.find(([k]) => summaries.has(k))?.[0];
      list.value = visible.some(([k]) => k === id) ? id : first ?? visible[0]?.[0] ?? '';
    }
    if (inRules()) drawRules(keepPosition);
    else drawVideos(keepPosition);
  }

  function drawVideos(keepPosition = false) {
    $('#guide').textContent = characters && !list.value
      ? (visible.length ? '振り分け先のキャラを選択してください。' : '「分類の編集」でキャラを追加してください。')
      : guide;
    const scroll = keepPosition ? entries.scrollTop : 0;
    const query = normalize(find.value);
    const names = new Map(visible);
    const fragment = document.createDocumentFragment();
    const results = [];
    for (const v of videos) {
      if (query && !normalize(v.title + ' ' + v.id).includes(query)) continue;
      const ids = effective(v);
      const member = list.value ? ids.includes(list.value) : characters && !ids.length;
      const manual = Object.hasOwn(table.overrides, v.id);
      if (scope.value === 'in' && !member || scope.value === 'manual' && !manual ||
          scope.value === 'none' && (characters ? ids.length : ids[0] !== 'その他')) continue;
      results.push({v, ids, member, manual});
    }
    if (!results.length) fragment.append('該当する動画がありません。');
    function more() {
      for (const {v, ids, member, manual} of results.splice(0, 80)) {
        const row = document.createElement('div');
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = member;
        checkbox.disabled = !list.value || (member && list.value === 'その他');
        checkbox.onchange = () => {
          record();
          const next = characters ? (member ? ids.filter(k => k !== list.value) : [...ids, list.value])
                                  : [member ? 'その他' : list.value];
          Object.defineProperty(table.overrides, v.id, {value:next, enumerable:true, configurable:true});
          refresh(list.value, true);
        };
        const text = document.createElement('span');
        const sub = document.createElement('small');
        sub.textContent = (v.day || v.date?.slice(0,10) || '') + '  ' +
          (ids.map(id => names.get(id)).join('・') || '未分類');
        text.append(v.title, sub);
        const thumb = new Image();
        thumb.alt = '';
        thumb.loading = 'lazy';
        thumb.decoding = 'async';
        thumb.onerror = () => { thumb.style.visibility = 'hidden'; };
        if (v.thumbnail_url) thumb.src = v.thumbnail_url;
        label.append(checkbox, thumb, text);
        row.append(label);
        if (manual) {
          const reset = document.createElement('button');
          reset.textContent = '自動に戻す';
          reset.onclick = () => {
            record();
            delete table.overrides[v.id];
            refresh(list.value, true);
          };
          row.append(reset);
        }
        const watch = document.createElement('a');
        watch.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(v.id);
        watch.target = '_blank';
        watch.rel = 'noopener';
        watch.textContent = '再生';
        row.append(watch);
        fragment.append(row);
      }
    }
    more();
    entries.replaceChildren(fragment);
    function append() {
      more();
      entries.append(fragment);
    }
    while (results.length && entries.scrollHeight < scroll + entries.clientHeight + 200) append();
    entries.scrollTop = scroll;
    entries.onscroll = () => {
      if (results.length && entries.scrollTop + entries.clientHeight > entries.scrollHeight - 300) append();
    };
  }

  game.onchange = () => selectGame();
  list.onchange = () => drawVideos(true);
  find.oninput = scope.onchange = () => drawVideos();
  $('#undo').onclick = () => {
    const {handle, id, before} = history.pop();
    draft[handle][key] = before;
    game.value = handle;
    const scroll = panel.scrollTop;
    selectGame(id);
    panel.scrollTop = scroll;
    if (game.disabled) switchPane(true);
  };

  const panel = $('#rules-list');
  const inRules = () => !$('#rules-pane').hidden;
  let definitions, match, summaries, lastField;
  function effective(video) {
    return assignments(table, video, characters, match(video));
  }

  function recount(updateRows = true) {
    match = compileRules(definitions, table, characters);
    summaries = new Map();
    // Videos are newest first, including when the detail page is sorted oldest first.
    for (const v of videos) {
      for (const id of effective(v)) {
        if (!summaries.has(id)) summaries.set(id, {count:0, latest:v});
        summaries.get(id).count++;
      }
    }
    if (updateRows) for (const row of panel.children) updatePreview(row);
  }

  function updatePreview(row) {
    const summary = summaries.get(row.dataset.key);
    row.querySelector('small').textContent = (summary?.count || 0) + ' 本';
    const preview = row.querySelector('.rule-preview');
    const url = summary?.latest.thumbnail_url || '';
    if (preview.dataset.url === url) return;
    preview.dataset.url = url;
    preview.replaceChildren();
    if (!url) return;
    const image = new Image();
    image.alt = summary.latest.title;
    image.draggable = false;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.onerror = () => image.remove();
    preview.append(image);
    image.src = url;
  }

  function validate() {
    const names = new Set();
    let issue = '';
    for (const [id, value] of visible) {
      const name = normalize(value);
      if (!name || names.has(name) || name === '未分類' || (name === 'その他' && id !== 'その他')) {
        issue = '空欄・重複・予約名を避けて名前を入力してください。';
        break;
      }
      names.add(name);
    }
    $('#rule-error').textContent = issue;
    $('#assign-tab').disabled = game.disabled = !!issue;
    $('#undo').disabled = !dirty();
    $('#publish').disabled = !dirty() || !!issue;
    $('#changes').textContent = dirty() ? '未保存 ' + history.length + ' 件' : '変更なし';
  }

  function switchPane(rules) {
    $('#assign-tab').setAttribute('aria-pressed', !rules);
    $('#rules-tab').setAttribute('aria-pressed', rules);
    $('#rules-pane').hidden = $('#create').hidden = !rules;
    $('#video-pane').hidden = rules;
    refresh(list.value, true);
    if (rules && list.value) {
      const current = [...panel.children].find(row => row.dataset.key === list.value);
      current?.scrollIntoView({block:'nearest'});
    }
  }
  $('#assign-tab').onclick = () => switchPane(false);
  $('#rules-tab').onclick = () => switchPane(true);
  $('#rules-guide').textContent = '新規追加時は名前が最初の条件になります。カンマ区切りのどれかに一致すると登録します。空欄は手動のみ。' +
    (characters || guides ? '全種別に適用し、件数は選択中の種別のみです。' : '') +
    (characters ? '' : '左の取っ手で表示順を変更できます。判定順は変わりません。');

  function bindMove(grip, row, index) {
    function move(target) {
      if (target === index || !visible[target]) return;
      record();
      const dest = table.lists.indexOf(visible[target]);
      const item = visible[index];
      table.lists.splice(table.lists.indexOf(item), 1);
      table.lists.splice(dest, 0, item);
      refresh(detail && game.value === initial.handle ? list.value : null, true);
      panel.children[target].querySelector('.grip').focus({preventScroll:true});
    }
    grip.onkeydown = e => {
      if (!['ArrowDown','ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      move(index + (e.key === 'ArrowDown' ? 1 : -1));
    };
    grip.onpointerdown = e => {
      if (e.button !== 0 || !e.isPrimary) return;
      grip.setPointerCapture(e.pointerId);
      row.classList.add('dragging');
      let target = index, y = e.clientY, frame;
      const bounds = panel.getBoundingClientRect();
      function track() {
        const step = y < bounds.top + 30 ? -9 : y > bounds.bottom - 30 ? 9 : 0;
        if (step) panel.scrollTop += step;
        const over = document.elementFromPoint(bounds.left + 8,
          Math.max(bounds.top + 2, Math.min(bounds.bottom - 2, y)))?.closest('.rule-row');
        if (over && over !== panel.children[target]) {
          panel.children[target].classList.remove('drop-above','drop-below');
          target = Array.from(panel.children).indexOf(over);
          if (target !== index) over.classList.add(target < index ? 'drop-above' : 'drop-below');
        }
        if (step) frame = requestAnimationFrame(track);
      }
      grip.onpointermove = event => {
        y = event.clientY;
        cancelAnimationFrame(frame);
        track();
      };
      grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = event => {
        cancelAnimationFrame(frame);
        row.classList.remove('dragging');
        panel.children[target].classList.remove('drop-above','drop-below');
        grip.onpointermove = grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = null;
        if (event.type === 'pointerup') move(target);
      };
    };
  }

  function parseTerms(value) {
    return [...new Set(value.split(/[,，、]/).map(s => s.trim()).filter(Boolean))];
  }

  function drawRules(keepPosition) {
    const top = keepPosition ? panel.scrollTop : 0;
    panel.replaceChildren();
    visible.forEach(([id, name], index) => {
      const row = document.createElement('div');
      row.className = 'rule-row';
      row.dataset.key = id;
      if (!characters) {
        const grip = document.createElement('button');
        grip.className = 'grip';
        grip.textContent = '⠿';
        grip.title = 'ドラッグまたは上下キーで移動';
        grip.setAttribute('aria-label', name + 'の表示順を変更');
        bindMove(grip, row, index);
        row.append(grip);
      }
      const fields = document.createElement('div');
      fields.className = 'rule-fields';
      const title = document.createElement('input');
      title.setAttribute('aria-label', '分類名');
      title.className = 'rule-name';
      title.maxLength = 80;
      title.value = name;
      title.disabled = id === 'その他';
      const summary = document.createElement('div');
      summary.className = 'rule-summary';
      const preview = document.createElement('div');
      preview.className = 'rule-preview';
      summary.append(preview, document.createElement('small'));
      fields.append(title);
      row.append(summary, fields);
      updatePreview(row);
      panel.append(row);
      if (id === 'その他') {
        const hint = document.createElement('span');
        hint.textContent = 'どの条件にも一致しない動画';
        fields.append(hint);
        return;
      }
      const base = definitions[id] || {terms:[]};
      const config = table.conditions?.[id] || base;
      const terms = document.createElement('input');
      terms.className = 'rule-terms';
      terms.setAttribute('aria-label', '振り分け条件');
      terms.placeholder = base.pattern ? '追加の条件（カンマ区切り）' : '条件をカンマ区切りで入力';
      terms.value = config.terms.join(', ');
      fields.append(terms);
      const builtin = document.createElement('input');
      if (base.pattern) {
        builtin.type = 'checkbox';
        builtin.checked = config.builtin !== false;
        const label = document.createElement('label');
        label.title = base.pattern;
        label.append(builtin, '標準条件も使用（' + (base.hint || id + 'の表記ゆれ') + '）');
        fields.append(label);
      }
      function edit(field) {
        if (lastField !== field) record();
        lastField = field;
      }
      title.oninput = () => {
        edit(title);
        visible[index][1] = title.value.trim();
        validate();
      };
      title.onblur = terms.onblur = () => { lastField = null; };
      function changeTerms() {
        edit(terms);
        const rule = {terms:parseTerms(terms.value)};
        if (base.pattern) rule.builtin = builtin.checked;
        table.conditions ??= {};
        table.conditions[id] = rule;
        recount();
        validate();
      }
      terms.oninput = changeTerms;
      builtin.onchange = () => { changeTerms(); lastField = null; };
      const remove = document.createElement('button');
      remove.className = 'delete-rule';
      remove.textContent = '削除';
      remove.onclick = () => {
        const message = characters ? '全種別からこのキャラの登録を外します。' : '自動分類の動画は残りの条件で再判定し、一致しない動画は「その他」に移動します。';
        if (!confirm('「' + (visible[index][1] || name || '名称未設定') + '」を削除しますか？ ' + message)) return;
        record();
        visible[index][1] = null;
        refresh(list.value, true);
      };
      row.append(remove);
    });
    panel.scrollTop = top;
  }

  $('#create').onclick = () => {
    record();
    const id = crypto.randomUUID();
    table.lists.push([id, '']);
    table.conditions ??= {};
    table.conditions[id] = {terms:[]};
    refresh(id, true);
    const row = panel.lastElementChild;
    const name = row.querySelector('.rule-name');
    const terms = row.querySelector('.rule-terms');
    const onName = name.oninput;
    name.oninput = () => {
      onName();
      if (!terms.dataset.custom) {
        terms.value = name.value;
        table.conditions[id].terms = parseTerms(name.value);
        recount();
      }
    };
    terms.addEventListener('input', () => { terms.dataset.custom = 'true'; });
    name.placeholder = '新しい' + label + '名';
    name.focus();
    row.scrollIntoView({block:'nearest'});
  };

  bindPublish(draft, '/catalog', saved => {
    for (const c of feed) {
      c.tables = draft[c.handle];
      c.catalogSha = saved.sha;
    }
    applyCatalog();
    if (detail) {
      const id = original[detail.channel.handle][key].lists.find(([,n]) => n === detail.name)?.[0];
      const name = detail.channel.tables[key].lists.find(([k]) => k === id)?.[1];
      if (name) {
        detail.name = name;
        window.history.replaceState(null, '', groupURL(detail.mode, detail.channel, name));
      } else if (id) exitDetail();
      delete $('#detail').dataset.route;
    }
    history.length = 0;
  });
  editor.showModal();
  selectGame();
}

function channelTarget(text) {
  let value = text.trim();
  if (/^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\//i.test(value)) {
    try {
      const url = new URL(value.replace(/^(?!https?:\/\/)/i, 'https://'));
      const [,first,second] = url.pathname.split('/');
      value = decodeURIComponent(first === 'channel' ? second || '' : first);
    } catch { return ''; }
  }
  return /^(?:UC[\w-]{22}|@[\p{L}\p{M}\p{N}_.·-]{1,100})$/u.test(value) ? value : '';
}

function openChannels(initial) {
  const editor = $('#editor'), game = $('#edit-game'), input = $('#channel-input');
  const draft = Object.fromEntries(feed.map(c => [c.handle, c.channels.map(t => t.id)]));
  const sources = new Map(feed.flatMap(c => c.channels.map(t => [t.id,t])));
  const history = [];
  const warn = e => { if (history.length) e.preventDefault(); };
  window.addEventListener('beforeunload', warn);
  editor.onclose = () => window.removeEventListener('beforeunload', warn);
  editor.oncancel = e => { e.preventDefault(); $('#dismiss').click(); };
  $('#dismiss').onclick = () => {
    if (!history.length || confirm('未保存の変更をすべて破棄して閉じますか？')) editor.close();
  };
  $('#editor-title').textContent = '攻略チャンネルの編集';
  $('#edit-switch').hidden = $('#video-pane').hidden = $('#rules-pane').hidden = $('#create').hidden = true;
  $('#channel-pane').hidden = game.disabled = false;
  game.replaceChildren(...feed.map(c => new Option(c.name, c.handle)));
  game.value = initial.handle;
  function change(next) {
    history.push([game.value,draft[game.value]]);
    draft[game.value] = next;
    draw();
  }
  function draw() {
    const current = feed.find(c => c.handle === game.value);
    const ids = draft[game.value];
    $('#channel-error').textContent = input.value = '';
    $('#changes').textContent = history.length ? '未保存 ' + history.length + ' 件' : '変更なし';
    $('#undo').disabled = $('#publish').disabled = !history.length;
    $('#channel-list').replaceChildren(...ids.map((id,i) => {
      const row = document.createElement('div');
      row.className = 'edit-line';
      const label = document.createElement('div');
      const source = current.channels.find(c => c.id === id);
      const creator = sources.get(id);
      const name = creator?.name || id;
      label.textContent = name;
      const info = document.createElement('small');
      const count = current.videos.filter(v => v.cid === id && v.type === activeType).length;
      info.textContent = (creator?.handle || id) + ' ・ ' + (!source || source.pending
        ? '収集待ち' : kinds[activeType] + ' ' + count + ' 本');
      label.append(info);
      row.append(label);
      for (const [text,delta] of [['↑',-1],['↓',1],['削除',0]]) {
        const button = document.createElement('button');
        button.textContent = text;
        button.setAttribute('aria-label', name + (delta ? delta < 0 ? 'を上へ' : 'を下へ' : 'を削除'));
        button.disabled = !ids[i+delta];
        button.onclick = () => {
          if (!delta && !confirm(current.name + 'から「' + name + '」と掲載動画を外しますか？')) return;
          const next = ids.slice();
          next.splice(i,1);
          if (delta) next.splice(i+delta,0,id);
          change(next);
          $('#channel-list').children[i+delta]?.scrollIntoView({block:'nearest'});
        };
        row.append(button);
      }
      return row;
    }));
  }
  game.onchange = draw;
  $('#undo').onclick = () => {
    const [key,before] = history.pop();
    game.value = key;
    draft[key] = before;
    draw();
  };
  $('#channel-form').onsubmit = e => {
    e.preventDefault();
    const target = channelTarget(input.value);
    const error = $('#channel-error');
    if (!target) {
      error.textContent = 'チャンネルのURL、@ハンドル、UCで始まるIDを入力してください。';
      return;
    }
    const id = target.startsWith('@') ? [...sources.values()].find(c =>
      normalize(c.handle || c.id) === normalize(target))?.id || target : target;
    const ids = draft[game.value];
    if (ids.some(t => t === id || (t.startsWith('@') && normalize(t) === normalize(id)))) {
      error.textContent = 'このゲームには登録済みです。';
      return;
    }
    change([...ids,id]);
    $('#channel-list').lastElementChild.scrollIntoView({block:'nearest'});
  };
  bindPublish(draft, '/channels', () => {
    history.length = 0;
    location.replace(listURL(collectionMode, draft[game.value].length ? {handle:game.value} : null, activeType));
    location.reload();
  });
  draw();
  editor.showModal();
}

function bindPublish(draft, path, apply) {
  const editor = $('#editor'), auth = $('#auth');
  let session;
  function showCredential(token) {
    session = token;
    $('#key-entry').hidden = !!session;
    $('#session-info').hidden = !session;
    $('#remember').checked = false;
  }
  $('#publish').onclick = () => {
    showCredential(storedSession());
    $('#save-status').textContent = '';
    auth.showModal();
  };
  $('#cancel').onclick = () => auth.close();
  auth.onclose = () => { $('#token').value = ''; session = null; };
  auth.oncancel = e => { if ($('#commit').disabled) e.preventDefault(); };
  $('#commit').onclick = async () => {
    const token = session || $('#token').value.trim();
    const remember = !session && $('#remember').checked;
    $('#token').value = '';
    const status = $('#save-status');
    if (!session && !/^[0-9a-f]{64}$/.test(token)) {
      status.textContent = '編集キーを入力してください。';
      return;
    }
    $('#remember').disabled = $('#commit').disabled = $('#cancel').disabled = true;
    status.textContent = '保存中…';
    let saved;
    let message = 'D1 に保存し、公開しました。';
    try {
      saved = await saveCatalog(path, draft, feed[0].catalogSha, token, remember);
    } catch (error) {
      if (error.status === 403 && session) {
        try {
          if (storedSession() === session) localStorage.removeItem(sessionKey);
        } catch { /* Manual entry still works. */ }
        showCredential(null);
        updateSessionMenu();
        $('#token').focus();
        status.textContent = '認証が失効しました。編集キーを再入力してください。';
        return;
      }
      status.textContent = error.message;
      return;
    } finally {
      $('#remember').disabled = $('#commit').disabled = $('#cancel').disabled = false;
    }
    if (remember) {
      try {
        if (!saved.session) throw Error();
        localStorage.setItem(sessionKey, JSON.stringify(saved.session));
        updateSessionMenu();
      } catch {
        message += ' このブラウザには認証情報を保存できませんでした。';
      }
    }
    apply(saved);
    auth.close();
    editor.close();
    render();
    statusLine.textContent = message;
  };
}

async function saveCatalog(path, data, sha, token, remember) {
  const response = await fetch(apiBase + path, {
    method:'PUT', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
    headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
    body:JSON.stringify({data, sha, remember})
  }).catch(() => { throw Error('通信に失敗しました。保存状況を確認してください。'); });
  if (response.status === 403) throw Object.assign(Error('編集キーが正しくありません。'), {status:403});
  if (response.status === 409) throw Error('他の更新がありました。再読み込みして編集し直してください。');
  if (!response.ok) throw Error('保存失敗（' + response.status + '）。編集キーと入力内容を確認してください。');
  return response.json();
}
