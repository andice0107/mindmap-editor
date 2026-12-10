'use strict';
/* =========================================================
   追加功能：排版選擇、搜尋、備註、圖片貼上、語音朗讀、大綱模式、學生作答
   ========================================================= */

// 浮動列放進畫布區
['#search-bar', '#outline', '#read-bar'].forEach(s => { const el = $(s); if (el) $('#stage').appendChild(el); });

/* ---------- 排版選擇 ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-layout]'); if (b) setLayout(b.dataset.layout);
});

/* ---------- 全部方塊（不管收合）依順序 ---------- */
function allOrder() {
  const out = [], walk = id => { const n = N(id); if (!n) return; out.push(id); (n.children || []).forEach(walk); };
  walk(P.rootId);
  for (const id in P.nodes) if (isFree(P.nodes[id])) walk(id);
  return out;
}
function expandTo(id) {
  let n = N(id), changed = false;
  while (n && n.parentId) { const p = N(n.parentId); if (p && p.isCollapsed) { p.isCollapsed = false; changed = true; } n = p; }
  if (changed) { autoLayout(false); render(); commit(); }
}
function centerOn(id) {
  const n = N(id); if (!n) return;
  const r = stageRect();
  view.x = r.width / 2 - PX(n) * view.z; view.y = r.height / 2 - PY(n) * view.z; render();
}

/* ---------- 搜尋 ---------- */
const SRCH = { open: false, hits: [], i: 0 };
const normS = s => String(s || '').toLowerCase().replace(/\s+/g, '');
function openSearch() {
  if (presenting || ansMode) return;
  $('#search-bar').classList.remove('hidden'); SRCH.open = true;
  $('#btn-search').classList.add('on');
  const i = $('#search-in'); i.focus(); i.select(); runSearch(false);
}
function closeSearch() {
  $('#search-bar').classList.add('hidden'); SRCH.open = false; SRCH.hits = [];
  $('#btn-search').classList.remove('on'); render();
}
function runSearch(jump = true) {
  const q = normS($('#search-in').value);
  SRCH.hits = q ? allOrder().filter(id => { const n = N(id); return normS(n.text).includes(q) || normS(n.note).includes(q) || normS(n.emoji) === q; }) : [];
  SRCH.i = 0;
  if (SRCH.hits.length && jump) goHit(0); else { updCount(); render(); }
}
function updCount() { $('#search-count').textContent = SRCH.hits.length ? `${SRCH.i + 1} / ${SRCH.hits.length}` : ($('#search-in').value.trim() ? '找不到' : '0 / 0'); }
function goHit(k) {
  if (!SRCH.hits.length) return;
  SRCH.i = (k + SRCH.hits.length) % SRCH.hits.length;
  const id = SRCH.hits[SRCH.i];
  expandTo(id); centerOn(id); updCount();
}
function searchHL(vis, z) {
  if (!SRCH.open || !SRCH.hits.length) return '';
  let s = '';
  SRCH.hits.forEach((id, k) => {
    if (!vis.has(id)) return;
    const q = nodeRect(N(id)), cur = k === SRCH.i, pad = (cur ? 11 : 8) / z;
    s += `<rect x="${q.x - pad}" y="${q.y - pad}" width="${q.w + pad * 2}" height="${q.h + pad * 2}" rx="${14 / z}" fill="${cur ? '#fb923c33' : '#fde04722'}" stroke="${cur ? '#f97316' : '#eab308'}" stroke-width="${(cur ? 4 : 2.5) / z}" pointer-events="none"/>`;
  });
  return s;
}
let srchTimer = null;
$('#search-in').addEventListener('input', () => { clearTimeout(srchTimer); srchTimer = setTimeout(() => runSearch(true), 180); });
$('#search-in').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); goHit(SRCH.i + (e.shiftKey ? -1 : 1)); }
  else if (e.key === 'Escape') { e.preventDefault(); closeSearch(); }
});
Object.assign(ACTIONS, {
  search: () => SRCH.open ? closeSearch() : openSearch(),
  'search-prev': () => goHit(SRCH.i - 1), 'search-next': () => goHit(SRCH.i + 1), 'search-close': closeSearch,
  'search-selall': () => {
    if (!SRCH.hits.length) return;
    SRCH.hits.forEach(expandTo);
    selLinks.clear(); selLink = null; selNodes = new Set(SRCH.hits); render(); syncPanel();
    toast(`已選取找到的 ${SRCH.hits.length} 個方塊，可以一次改顏色或樣式`);
  }
});

/* ---------- 備註 ---------- */
let noteFor = null;
function showNote(id, pinned = true) {
  const n = N(id); if (!n || !n.note) return;
  const tip = $('#note-tip'), r = stageRect();
  tip.innerHTML = `<b>📝 備註</b>${esc(n.note)}`;
  tip.classList.remove('hidden');
  const sx = r.left + view.x + (PX(n) - n.width / 2) * view.z, sy = r.top + view.y + (PY(n) + n.height / 2) * view.z + 8;
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = clamp(sx, 8, innerWidth - tw - 8) + 'px';
  tip.style.top = (sy + th > innerHeight - 8 ? Math.max(8, sy - n.height * view.z - th - 16) : sy) + 'px';
  noteFor = { id, pinned };
}
function hideNote() { $('#note-tip').classList.add('hidden'); noteFor = null; }
svg.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse') return;
  const t = e.target.closest('[data-note]'); if (t && (!noteFor || !noteFor.pinned)) showNote(t.dataset.note, false);
});
svg.addEventListener('pointerout', e => {
  const t = e.target.closest('[data-note]'); if (t && noteFor && !noteFor.pinned) hideNote();
});
document.addEventListener('pointerdown', e => { if (noteFor && !e.target.closest('#note-tip') && !e.target.closest('[data-note]')) hideNote(); }, true);
svg.addEventListener('wheel', () => noteFor && hideNote(), { passive: true });

/* ---------- 圖片：貼上／拖進來變成圖片方塊 ---------- */
function loadImageFile(f, cb) {
  const rd = new FileReader();
  rd.onload = () => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 480 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height);
      const png = /png|gif|webp|svg/.test(f.type);
      let src = png ? c.toDataURL('image/png') : '';
      if (!png || src.length > 400000) { const c2 = document.createElement('canvas'); c2.width = c.width; c2.height = c.height; const g2 = c2.getContext('2d'); g2.fillStyle = '#fff'; g2.fillRect(0, 0, c.width, c.height); g2.drawImage(c, 0, 0); src = c2.toDataURL('image/jpeg', 0.85); }
      cb({ src, w: c.width, h: c.height });
    };
    img.onerror = () => toast('這張圖片打不開', 'warn');
    img.src = rd.result;
  };
  rd.readAsDataURL(f);
}
function addImageNode(im, at) {
  if (!at) { const r = stageRect(); at = toWorld(r.left + r.width / 2, r.top + r.height / 2); }
  const n = makeNode('', null, 'free', 1);
  Object.assign(n, { x: at.x, y: at.y, shape: 'rect', text: '', image: im, borderColor: '#cbd5e1', borderWidth: 1, fillColor: '#ffffff', lineColor: '#0ea5e9', fontColor: textCol() });
  P.nodes[n.id] = n; nodeBox(n);
  selLinks.clear(); selLink = null; selNodes = new Set([n.id]);
  render(); commit(); syncPanel();
  return n;
}
function addImageFiles(files, at) {
  let k = 0;
  files.forEach((f, i) => loadImageFile(f, im => {
    addImageNode(im, at ? { x: at.x + i * 30, y: at.y + i * 30 } : null);
    if (++k === files.length) toast(files.length > 1 ? `已加入 ${files.length} 張圖片` : '已加入圖片方塊（要放進某個方塊裡，請用方塊設定的「加入圖片」）');
  }));
}
document.addEventListener('paste', e => {
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable || presenting || ansMode || $('.modal-back')) return;
  const items = [...(e.clipboardData ? e.clipboardData.items : [])];
  const imgs = items.filter(it => it.kind === 'file' && /^image\//.test(it.type)).map(it => it.getAsFile()).filter(Boolean);
  if (imgs.length) {
    e.preventDefault(); const q = PASTE.pending; PASTE.pending = null;
    addImageFiles(imgs, q && !q.one ? q.at : lastPointerWorld);
    return;
  }
  if (PASTE.pending) { e.preventDefault(); const q = PASTE.pending; PASTE.pending = null; pasteClip(q.one, q.one ? null : q.at); }
});

/* ---------- 語音朗讀 ---------- */
const RATE_KEY = 'mindmap-editor-rate', VOICE_KEY = 'mindmap-editor-voice';
const RD = { rate: 1, voice: null, queue: [], idx: 0, utt: null, base: 0, charIdx: 0, t0: 0, gotB: false, paused: false, pausedAt: 0 };
try { RD.rate = clamp(+localStorage.getItem(RATE_KEY) || 1, 0.5, 2); } catch (e) { }
const hasTTS = 'speechSynthesis' in window;
function zhVoices() {
  if (!hasTTS) return [];
  const vs = speechSynthesis.getVoices();
  const tw = v => /zh[-_]TW/i.test(v.lang) || /國語|臺灣|台灣|Taiwan/i.test(v.name);
  const zh = vs.filter(v => /^zh|cmn/i.test(v.lang) || tw(v));
  return zh.sort((a, b) => (tw(b) - tw(a)) || (/Google/.test(b.name) - /Google/.test(a.name)));
}
function pickVoice() {
  const vs = zhVoices(); let saved = null; try { saved = localStorage.getItem(VOICE_KEY); } catch (e) { }
  return vs.find(v => v.name === saved) || vs.find(v => /Google/.test(v.name) && (/zh[-_]TW/i.test(v.lang) || /國語|臺灣|Taiwan/.test(v.name))) || vs.find(v => /zh[-_]TW/i.test(v.lang)) || vs[0] || null;
}
function fillVoices() {
  const sel = $('#read-voice'), vs = zhVoices(); RD.voice = pickVoice();
  sel.innerHTML = vs.length ? vs.map(v => `<option value="${esc(v.name)}" ${RD.voice && v.name === RD.voice.name ? 'selected' : ''}>${esc(v.name)}</option>`).join('') : '<option>（這台裝置沒有中文語音）</option>';
}
if (hasTTS) { speechSynthesis.addEventListener ? speechSynthesis.addEventListener('voiceschanged', fillVoices) : (speechSynthesis.onvoiceschanged = fillVoices); }
$('#read-voice').addEventListener('change', e => { try { localStorage.setItem(VOICE_KEY, e.target.value); } catch (x) { } RD.voice = pickVoice(); restartCur(); });
$('#read-rate').value = RD.rate; $('#read-rate-v').textContent = RD.rate.toFixed(1) + 'x';
$('#read-rate').addEventListener('input', e => {
  RD.rate = clamp(+e.target.value, 0.5, 2); $('#read-rate-v').textContent = RD.rate.toFixed(1) + 'x';
  try { localStorage.setItem(RATE_KEY, RD.rate); } catch (x) { }
  clearTimeout(RD.rt); RD.rt = setTimeout(restartCur, 250);
});
function speakText(n) {
  if (!n) return '';
  if (ansMode && n.blank && !ansMode.show) return '這一格，請你想一想。';
  if (presenting && pState && n.blank && !pState.revealed.has(n.id)) return '問號。';
  return String(n.text || '').replace(/\n/g, '，').replace(/\p{Extended_Pictographic}|️|‍/gu, '').trim();
}
function readNodes(ids) {
  if (!hasTTS) { toast('這個瀏覽器不能朗讀', 'warn'); return; }
  if (!readMode) openRead();
  RD.queue = ids.slice(); RD.idx = 0; speakCur(0);
}
function speakCur(from) {
  const id = RD.queue[RD.idx];
  if (!id) { readMode && (readMode.cur = null); RD.utt = null; setPauseBtn(); render(); return; }
  const full = speakText(N(id));
  if (!full) { RD.idx++; return speakCur(0); }
  from = clamp(from || 0, 0, Math.max(0, full.length - 1));
  const u = new SpeechSynthesisUtterance(full.slice(from));
  u.lang = 'zh-TW'; if (RD.voice) u.voice = RD.voice; u.rate = RD.rate;
  u.onboundary = ev => { if (u === RD.utt) { RD.gotB = true; RD.charIdx = from + (ev.charIndex || 0); } };
  u.onend = () => { if (u !== RD.utt || RD.paused) return; RD.idx++; speakCur(0); };
  RD.utt = u; RD.base = from; RD.charIdx = from; RD.full = full; RD.t0 = Date.now(); RD.gotB = false; RD.paused = false;
  speechSynthesis.cancel();
  setTimeout(() => { if (RD.utt === u) speechSynthesis.speak(u); }, 30);
  if (readMode) { readMode.cur = id; const n = N(id); if (n) ensureVisible(n); }
  setPauseBtn(); render();
}
function curPos() { // 目前唸到第幾個字（沒有字界事件的聲音，用時間估）
  if (RD.gotB) return RD.charIdx;
  const t = ((RD.paused ? RD.pausedAt : Date.now()) - RD.t0) / 1000;
  return RD.base + Math.max(0, Math.floor(t * 3.6 * RD.rate) - 1);
}
function restartCur() { if (!RD.utt || !RD.queue[RD.idx]) return; const p = curPos(); const wasPaused = RD.paused; RD.paused = false; speakCur(p); if (wasPaused) setTimeout(pauseRead, 60); }
function pauseRead() {
  if (!RD.utt) return;
  RD.paused = true; RD.pausedAt = Date.now();
  try { speechSynthesis.pause(); } catch (e) { }
  setPauseBtn();
}
function resumeRead() {
  if (!RD.utt) return;
  RD.paused = false;
  const shift = Date.now() - RD.pausedAt; RD.t0 += shift;
  try { speechSynthesis.resume(); } catch (e) { }
  setTimeout(() => { // 有些聲音按繼續沒反應：從暫停的那個字重新唸
    if (!RD.paused && RD.utt && (!speechSynthesis.speaking || speechSynthesis.paused)) { const p = curPos(); speakCur(p); }
  }, 350);
  setPauseBtn();
}
function stopRead() { RD.queue = []; RD.utt = null; RD.paused = false; try { speechSynthesis.cancel(); } catch (e) { } if (readMode) readMode.cur = null; setPauseBtn(); render(); }
function setPauseBtn() { const b = $('#read-pause'); if (b) b.textContent = RD.paused ? '▶ 繼續' : '⏸ 暫停'; }
function openRead() {
  readMode = { cur: null }; fillVoices();
  $('#read-bar').classList.remove('hidden'); $('#btn-read').classList.add('on');
  if (!hasTTS) toast('這個瀏覽器不能朗讀', 'warn');
  else toast('朗讀已打開：點方塊就會唸出來');
}
function closeRead() { stopRead(); readMode = null; $('#read-bar').classList.add('hidden'); $('#btn-read').classList.remove('on'); render(); }
function readOrder() {
  const vis = visibleSet(), out = [], walk = id => { const n = N(id); if (!n || !vis.has(id)) return; out.push(id); (n.children || []).forEach(walk); };
  const r = root(); const L = (r.children || []).filter(c => N(c) && N(c).side === 'left'), R = (r.children || []).filter(c => N(c) && N(c).side !== 'left');
  out.push(r.id); (layoutKind() === 'mind' ? [...R, ...L] : r.children).forEach(walk);
  for (const id in P.nodes) if (isFree(P.nodes[id])) walk(id);
  return out;
}
Object.assign(ACTIONS, {
  'read-mode': () => readMode ? closeRead() : openRead(),
  'read-all': () => readNodes(readOrder()),
  'read-pause': () => RD.paused ? resumeRead() : pauseRead(),
  'read-stop': stopRead
});

/* ---------- 右鍵選單加項目 ---------- */
const _ctxItems = ctxItems;
ctxItems = function (hit) {
  const items = _ctxItems(hit);
  const SEP = { sep: true };
  if (hit.kind === 'node') {
    const id = hit.id;
    items.splice(items.length - 2, 0, SEP,
      { icon: '🔊', label: '唸這個方塊', fn: () => readNodes([id]) },
      { icon: '🔊', label: '從這裡唸整個分支', fn: () => readNodes([id, ...descendants(id).filter(d => visibleSet().has(d))]) });
  } else if (hit.kind !== 'link') {
    items.push(SEP, { icon: '🔊', label: '唸整張心智圖', fn: () => readNodes(readOrder()) }, { icon: '🔎', label: '搜尋文字', fn: openSearch, key: 'Ctrl+F' });
  }
  return items;
};

/* ---------- 大綱模式 ---------- */
const OL = { open: false, timer: null };
const OL_NL = '↵';
function treeToText() {
  const out = [], walk = (id, d) => { const n = N(id); if (!n) return; out.push('\t'.repeat(d) + String(n.text || '').replace(/\n/g, OL_NL)); (n.children || []).forEach(c => walk(c, d + 1)); };
  walk(P.rootId, 0);
  return out.join('\n');
}
function olRefresh(force) {
  if (!OL.open || !P) return;
  const ta = $('#outline-text');
  if (!force && document.activeElement === ta) return;
  ta.value = treeToText();
}
function toggleOutline() {
  OL.open = !OL.open;
  $('#outline').classList.toggle('hidden', !OL.open);
  document.body.classList.toggle('outline-open', OL.open);
  $('#btn-outline').classList.toggle('on', OL.open);
  if (OL.open) { olRefresh(true); setTimeout(() => $('#outline-text').focus(), 50); }
}
function parseOutline(txt) {
  const items = [];
  txt.split(/\r?\n/).forEach(line => {
    if (!line.trim()) return;
    const m = line.match(/^[\t ]*/)[0];
    let d = 0, sp = 0; for (const ch of m) { if (ch === '\t') { d++; sp = 0; } else if (++sp === 2) { d++; sp = 0; } }
    let t = line.slice(m.length).replace(/^([-*•‧・]|\d+[.、)])\s+/, '').trim();
    items.push({ d, t: t.split(OL_NL).map(x => x.trim()).join('\n') });
  });
  if (!items.length) return null;
  items[0].d = 0;
  let prev = 0;
  for (let i = 1; i < items.length; i++) { items[i].d = clamp(items[i].d, 1, prev + 1); prev = items[i].d; }
  return items;
}
function applyOutline() {
  const items = parseOutline($('#outline-text').value);
  if (!items) return;
  const r = root();
  const oldTree = new Set(allOrder().filter(id => !isFree(N(id)) && !freeAncestor(id)));
  oldTree.delete(r.id);
  const used = new Set([r.id]);
  const oldKids = {}; oldTree.forEach(id => { const n = N(id); oldKids[n.parentId] = oldKids[n.parentId] || []; });
  for (const id of [r.id, ...oldTree]) oldKids[id] = (N(id).children || []).filter(c => oldTree.has(c));
  r.text = items[0].t;
  const newKids = { [r.id]: [] }, stack = [r.id];
  for (let i = 1; i < items.length; i++) {
    const it = items[i];
    stack.length = it.d;
    const pid = stack[it.d - 1], p = N(pid), pos = newKids[pid].length;
    const cand = (oldKids[pid] || []).filter(c => !used.has(c));
    let nid = cand.find(c => N(c).text === it.t)
      || ((oldKids[pid] || [])[pos] && !used.has(oldKids[pid][pos]) && !items.slice(i + 1).some(x => x.t === N(oldKids[pid][pos]).text) ? oldKids[pid][pos] : null)
      || [...oldTree].find(c => !used.has(c) && N(c).text === it.t);
    let n;
    if (nid) { n = N(nid); n.text = it.t; }
    else {
      n = { ...makeNode(it.t, pid, p.side, 1), ...styleForNew(p) };
      P.nodes[n.id] = n; nid = n.id;
    }
    used.add(nid);
    if (n.parentId !== pid) {
      n.parentId = pid;
      if (pid === r.id) { if (n.side !== 'left' && n.side !== 'right') n.side = 'right'; }
      else n.side = p.side;
    }
    if (pid === r.id && !nid.startsWith('n') === false && !(oldKids[r.id] || []).includes(nid) && n.side !== 'left' && n.side !== 'right') n.side = 'right';
    newKids[pid].push(nid); newKids[nid] = newKids[nid] || [];
    stack[it.d] = nid;
  }
  // 新的第一層方塊：左右平均
  const rk = newKids[r.id];
  rk.forEach(id => { if (!(oldKids[r.id] || []).includes(id) && N(id).parentId === r.id && !N(id)._olSided) { const L = rk.filter(c => N(c).side === 'left' && c !== id).length, R = rk.filter(c => N(c).side !== 'left' && c !== id).length; N(id).side = L < R ? 'left' : 'right'; N(id)._olSided = true; } });
  rk.forEach(id => delete N(id)._olSided);
  // 套上新的上下層關係
  [r.id, ...used].forEach(id => { if (newKids[id]) N(id).children = newKids[id]; });
  // 大綱裡刪掉的方塊
  const gone = [...oldTree].filter(id => !used.has(id));
  gone.forEach(id => delete P.nodes[id]);
  if (gone.length) P.links.forEach(l => ['a', 'b'].forEach(k => { if (l[k].node && !P.nodes[l[k].node]) { l[k] = { node: null, x: l[k].x || 0, y: l[k].y || 0 }; } }));
  selNodes = new Set([...selNodes].filter(id => P.nodes[id]));
  LAY.clear(); autoLayout(false); render(); commit(); syncPanel(); renderTabs();
}
function freeAncestor(id) { let n = N(id); while (n && n.parentId) n = N(n.parentId); return n && isFree(n); }
const ta = $('#outline-text');
ta.addEventListener('input', () => { clearTimeout(OL.timer); OL.timer = setTimeout(applyOutline, 450); });
ta.addEventListener('blur', () => { clearTimeout(OL.timer); applyOutline(); olRefresh(true); });
ta.addEventListener('keydown', e => {
  if (e.isComposing) return;
  if (e.key === 'Tab') {
    e.preventDefault();
    const v = ta.value, s = ta.selectionStart, en = ta.selectionEnd;
    const ls = v.lastIndexOf('\n', s - 1) + 1, le = (() => { const k = v.indexOf('\n', Math.max(en - (en > s && v[en - 1] === '\n' ? 1 : 0), s)); return k < 0 ? v.length : k; })();
    const block = v.slice(ls, le).split('\n');
    let ds = 0, dt = 0;
    const nb = block.map((L, i) => {
      if (e.shiftKey) { const m = L.match(/^(\t| {1,2})/); if (!m) return L; if (i === 0) ds = -m[0].length; dt -= m[0].length; return L.slice(m[0].length); }
      if (i === 0) ds = 1; dt += 1; return '\t' + L;
    }).join('\n');
    ta.value = v.slice(0, ls) + nb + v.slice(le);
    ta.selectionStart = Math.max(ls, s + ds); ta.selectionEnd = en + dt;
    ta.dispatchEvent(new Event('input'));
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const v = ta.value, s = ta.selectionStart;
    const ls = v.lastIndexOf('\n', s - 1) + 1, ind = v.slice(ls).match(/^[\t ]*/)[0];
    ta.setRangeText('\n' + ind, s, ta.selectionEnd, 'end');
    ta.dispatchEvent(new Event('input'));
  }
});
const _commit = commit;
commit = function () { _commit(); olRefresh(); };
const _restore = restore;
restore = function (s) { _restore(s); olRefresh(true); };
const _switchProject = switchProject;
switchProject = function (id) { _switchProject(id); olRefresh(true); if (SRCH.open) runSearch(false); };
ACTIONS.outline = toggleOutline;

/* ---------- 學生作答（互動學習單） ---------- */
function startAnswer() {
  if (!Object.values(P.nodes).some(n => n.blank)) { toast('這張畫布還沒有「挖空」的方塊。請先選方塊，在方塊設定（或右鍵選單）勾「挖空」。', 'warn'); return; }
  finishEdit(); toggleDraw(false); toggleBox(false); if (SRCH.open) closeSearch(); if (OL.open) toggleOutline();
  ansMode = { answers: {}, res: {}, checked: false, show: false, col: {} };
  for (const id in P.nodes) { ansMode.col[id] = P.nodes[id].isCollapsed; P.nodes[id].isCollapsed = false; }
  selNodes.clear(); selLinks.clear(); selLink = null;
  document.body.classList.add('answering');
  $('#ans-bar').classList.remove('hidden');
  autoLayout(false); render(); syncPanel(); fitView(true); ansInfo();
  try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => { }); } catch (e) { }
}
function exitAnswer() {
  if (!ansMode) return;
  for (const id in ansMode.col) if (P.nodes[id]) P.nodes[id].isCollapsed = ansMode.col[id];
  ansMode = null;
  document.body.classList.remove('answering');
  $('#ans-bar').classList.add('hidden');
  try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { }
  layoutAndRender(); fitView(false);
}
const normA = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
function isRight(n, a) { return String(n.text || '').split(/[|｜]/).some(t => normA(t) && normA(t) === normA(a)); }
function ansInfo() {
  const ids = Object.keys(P.nodes).filter(id => P.nodes[id].blank);
  const done = ids.filter(id => (ansMode.answers[id] || '').trim()).length;
  $('#ans-info').textContent = ansMode.checked ? `答對 ${ids.filter(id => ansMode.res[id]).length} / ${ids.length} 題` : `✍️ 已寫 ${done} / ${ids.length} 格（點有虛線的格子作答）`;
  $('[data-act="ans-show"]').textContent = ansMode.show ? '🙈 蓋起來' : '👀 看答案';
}
function ansNodeSVG(n, x, y, w, h, b, ty, fcol) {
  const a = ansMode.answers[n.id] || '', fs = Math.max(16, (n.fontSize || 16));
  let s = '';
  if (!ansMode.show) {
    s += `<rect x="${x - w / 2 + 6}" y="${y - h / 2 + 6}" width="${w - 12}" height="${h - 12}" rx="10" fill="#ffffffcc" stroke="#6366f1" stroke-width="2" stroke-dasharray="7,5" pointer-events="none"/>`;
    s += a ? `<text x="${x}" y="${y}" font-size="${fs}" font-weight="700" text-anchor="middle" dominant-baseline="central" fill="#1d4ed8" font-family='${FONT_STACK.sans}' pointer-events="none">${esc(a)}</text>`
      : `<text x="${x}" y="${y}" font-size="${Math.max(13, fs * 0.72)}" text-anchor="middle" dominant-baseline="central" fill="#94a3b8" font-family='${FONT_STACK.sans}' pointer-events="none">點這裡作答</text>`;
  } else if (a) {
    s += `<g pointer-events="none"><rect x="${x - w / 2}" y="${y - h / 2 - 30}" width="${w}" height="24" rx="12" fill="#e0e7ff"/><text x="${x}" y="${y - h / 2 - 18}" font-size="13" text-anchor="middle" dominant-baseline="central" fill="#1d4ed8" font-family='${FONT_STACK.sans}'>學生寫：${esc(a)}</text></g>`;
  }
  if (ansMode.checked && n.id in ansMode.res) {
    const ok = ansMode.res[n.id], bx = x + w / 2 - 4, by = y - h / 2 + 4;
    s += `<g pointer-events="none"><circle cx="${bx}" cy="${by}" r="15" fill="${ok ? '#10b981' : '#ef4444'}" stroke="#fff" stroke-width="2"/><text x="${bx}" y="${by + 1}" font-size="17" font-weight="700" text-anchor="middle" dominant-baseline="central" fill="#fff" font-family='${FONT_STACK.sans}'>${ok ? '✓' : '✗'}</text></g>`;
  }
  return s;
}
function ansTap(hit) {
  if (hit.kind !== 'node') return;
  const n = N(hit.id);
  if (readMode) readNodes([n.id]);
  if (!n.blank || ansMode.show) return;
  modal(`<h2>✍️ 寫下這一格的答案</h2><input id="ans-in" class="ans-input" autocomplete="off"><div class="actions"><button class="btn" data-x>取消</button><button class="btn primary" id="ans-ok">確定</button></div>`, m => {
    const i = $('#ans-in', m); i.value = ansMode.answers[n.id] || ''; setTimeout(() => { i.focus(); i.select(); }, 30);
    const go = () => { ansMode.answers[n.id] = i.value.trim(); delete ansMode.res[n.id]; if (ansMode.checked) ansMode.res[n.id] = isRight(n, ansMode.answers[n.id]); closeModal(); render(); ansInfo(); };
    $('#ans-ok', m).onclick = go; i.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) go(); };
  });
}
Object.assign(ACTIONS, {
  answer: startAnswer, 'ans-exit': exitAnswer,
  'ans-check': () => {
    const ids = Object.keys(P.nodes).filter(id => P.nodes[id].blank);
    ansMode.res = {}; ids.forEach(id => ansMode.res[id] = isRight(P.nodes[id], ansMode.answers[id]));
    ansMode.checked = true; render(); ansInfo();
    const ok = ids.filter(id => ansMode.res[id]).length;
    toast(ok === ids.length ? `🎉 全部答對！${ok} / ${ids.length}` : `答對 ${ok} / ${ids.length} 題，紅色 ✗ 的格子可以再點一下修改`);
  },
  'ans-retry': () => { ansMode.answers = {}; ansMode.res = {}; ansMode.checked = false; ansMode.show = false; render(); ansInfo(); },
  'ans-show': () => { ansMode.show = !ansMode.show; render(); ansInfo(); }
});

/* ---------- 第一次看到新操作的提示 ---------- */
try {
  if (!localStorage.getItem('mindmap-editor-tip-marquee')) {
    localStorage.setItem('mindmap-editor-tip-marquee', '1');
    setTimeout(() => toast('新功能：用滑鼠在空白處拖曳可以「圈選」方塊和線；要移動畫布，請按住空白鍵（或滑鼠中間的滾輪鍵）再拖。'), 1200);
  }
} catch (e) { }

/* ---------- 圈選方式：矩形／自由（不規則）---------- */
function syncLassoBtn() { const b = $('#btn-lasso'); if (b) { b.textContent = lassoMode ? '〰️ 自由圈選' : '⬚ 矩形圈選'; b.title = '按一下切換圈選方式（目前：' + (lassoMode ? '自由畫圈' : '矩形') + '）'; } }
ACTIONS['lasso-mode'] = () => {
  lassoMode = !lassoMode; try { localStorage.setItem('mindmap-editor-lasso', lassoMode ? '1' : '0'); } catch (e) { }
  syncLassoBtn(); toast(lassoMode ? '已換成「自由圈選」：在空白處按住滑鼠畫一圈，圈到的就選起來' : '已換成「矩形圈選」：在空白處拖出一個方框來選');
};
syncLassoBtn();

/* ---------- 設定欄自動收合：滑鼠離開 1 秒後收起，移到左邊「⚙️ 設定」就打開 ---------- */
(function () {
  const PIN_KEY = 'mindmap-editor-panel-pin';
  const mqHover = window.matchMedia('(hover: hover) and (pointer: fine)');
  const panel = $('#panel'), handle = $('#panel-handle');
  let pinned = false, over = false, timer = null;
  try { pinned = localStorage.getItem(PIN_KEY) === '1'; } catch (e) { }
  const canAuto = () => mqHover.matches && window.innerWidth >= 900;
  const isAuto = () => document.body.classList.contains('panel-auto');
  function apply() {
    const was = isAuto(), on = canAuto() && !pinned;
    document.body.classList.toggle('panel-auto', on);
    if (on) document.body.classList.remove('panel-closed');
    if (!on) document.body.classList.remove('panel-peek');
    const b = $('#btn-panel'); if (b) { b.textContent = on ? '📌 固定設定欄' : '⚙️ 設定'; b.classList.toggle('on', canAuto() && pinned); b.title = on ? '讓設定欄一直開著，不自動收起' : (canAuto() ? '改回自動收合（滑鼠離開 1 秒就收起）' : '打開／收起設定面板'); }
    if (was !== on) render();
  }
  const peek = () => { clearTimeout(timer); if (isAuto()) document.body.classList.add('panel-peek'); };
  const busy = () => {
    const a = document.activeElement;
    if (a && panel.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(range|checkbox|radio|button)$/.test(a.type)) return true;
    return false;
  };
  function later() {
    clearTimeout(timer);
    timer = setTimeout(function tick() {
      if (!isAuto()) return;
      if (over || busy()) { timer = setTimeout(tick, 600); return; }
      document.body.classList.remove('panel-peek');
    }, 1000);
  }
  handle.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { over = true; peek(); } });
  handle.addEventListener('pointerleave', () => { over = false; later(); });
  handle.addEventListener('click', () => { document.body.classList.contains('panel-peek') ? later() : peek(); });
  panel.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { over = true; clearTimeout(timer); } });
  panel.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { over = false; if (isAuto()) later(); } });
  panel.addEventListener('focusout', () => { if (isAuto() && !over) later(); });
  ACTIONS['toggle-panel'] = () => {
    if (!canAuto()) { document.body.classList.toggle('panel-closed'); return; }
    pinned = !pinned; try { localStorage.setItem(PIN_KEY, pinned ? '1' : '0'); } catch (e) { }
    apply();
    toast(pinned ? '設定欄已固定，會一直開著。再按一次「⚙️ 設定」就改回自動收合。' : '設定欄改回自動收合：滑鼠移到最左邊的「⚙️ 設定」就打開，離開 1 秒後收起。');
  };
  const _openPanelTo = openPanelTo;
  openPanelTo = function (sel) { peek(); _openPanelTo(sel); };
  window.addEventListener('resize', apply);
  if (mqHover.addEventListener) mqHover.addEventListener('change', apply);
  apply();
})();
