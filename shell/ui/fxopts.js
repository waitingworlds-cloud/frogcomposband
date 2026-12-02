// F10, or "Effects" in the game menu and on the options pages: every look and feel effect on one page, each on or off.
// The old hotkeys (F6 sound, F7 light, Shift+F7 living map, F8 retro moments, F9 screen style) still work and show here.
// Keys: arrows move, Enter or Space or left/right change, Esc or F10 closes.
'use strict';
const FXO_ROWS = [
  ['Screen', [
    { id: 'style', lab: 'Screen style', tip: 'The old-monitor look laid over the whole screen: CRT lines, glow, curve. Off shows the plain picture.', key: 'F9' },
    { id: 'moments', lab: 'Retro moments', tip: 'Brief old-film and old-screen flourishes on big events: a level, a unique falling, a hard hit.', key: 'F8' },
    { id: 'light', lab: 'Map lighting', tip: 'Light from torches and spells, with soft shadows from walls.', key: 'F7' },
    { id: 'lfx1', lab: 'Contact shadows', tip: 'Floors darken into corners and along the foot of walls, and creatures cast a shadow away from your light.' },
    { id: 'lfx2', lab: 'Surface relief', tip: 'Stone, brick and wood are lit from where the light really is, so their texture stands out, with a glint on hard surfaces.' },
    { id: 'lfx4', lab: 'Atmosphere', tip: 'Light hangs in the air as a warm haze and streams past openings; shadows turn cool.' },
    { id: 'amb', lab: 'Living map', tip: 'Water ripples, lava glows, creatures sway and sleepers breathe while you think.', key: 'Shift+F7' },
  ]],
  ['Combat', [
    { id: 'nums', lab: 'Floating numbers', tip: 'Damage dealt and taken, experience, gold and things picked up rise off the map.' },
    { id: 'parts', lab: 'Sparks, embers and smoke', tip: 'The particles thrown off by spells, hits and breaths. Bolts and arrows in flight still show without them.' },
    { id: 'shake', lab: 'Screen shake', tip: 'The map jolts when you are hit hard or something big dies.' },
    { id: 'pulse', lab: 'Red flash when hurt', tip: 'The edges of the screen flash red when you take damage and pulse when life is low.' },
  ]],
  ['Sound', [
    { id: 'snd', lab: 'Sound', tip: 'All sound, only the effects (no background air), or none.', key: 'F6' },
  ]],
];
const FXO_LIST = FXO_ROWS.flatMap(([, r]) => r);
let FXO_SEL = 0;
const fxoSave = () => { try { localStorage.setItem('fxo', JSON.stringify(FXO)); } catch (e) {} };
function fxoVal(id) {
  if (id === 'style') return POST_STYLES[POST.style] ? POST_STYLES[POST.style].name : 'Off';
  if (id === 'moments') return !!POST.moments;
  if (id === 'light') return !!LIGHT.on;
  if (id === 'amb') return !!AMB.on;
  if (/^lfx/.test(id)) return !!(LFX.mode & +id.slice(3));
  if (id === 'snd') return ['Off', 'All', 'Effects only'][SND.mode] || 'All';
  return !!FXO[id];
}
// change one setting by d (+1 or -1; a switch just flips), remember it, and redraw what it touches
function fxoStep(id, d) {
  const put = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  if (id === 'style') { POST.style = (POST.style + (d < 0 ? POST_STYLES.length - 1 : 1)) % POST_STYLES.length; put('post.style', POST.style); }
  else if (id === 'moments') { POST.moments = !POST.moments; put('post.moments', POST.moments ? '1' : '0'); }
  else if (id === 'light') { LIGHT.on = !LIGHT.on; put('light', LIGHT.on ? '1' : '0'); }
  else if (id === 'amb') { AMB.on = !AMB.on; put('amb', AMB.on ? '1' : '0'); }
  else if (/^lfx/.test(id)) { LFX.mode ^= +id.slice(3); put('lfx.mode', LFX.mode); }
  else if (id === 'snd') { SND.mode = (SND.mode + (d < 0 ? 2 : 1)) % 3; put('snd.mode', SND.mode); if (typeof sndBed === 'function') sndBed(); if (SND.mode && typeof sndPlay === 'function') sndPlay('bell'); }
  else { FXO[id] = !FXO[id]; fxoSave(); if (id === 'pulse' && !FXO.pulse) document.body.classList.remove('lowhp'); if (id === 'parts' && !FXO.parts) { FX.parts = []; FX.rings = []; } }
  if (S && S.map) drawMap();
  fxoPaint();
}
function fxoRow(r, i) {
  const v = fxoVal(r.id), sw = typeof v === 'boolean';
  const ctl = sw ? `<span class="osw ${v ? 'on' : ''}"><i></i></span>`
    : `<span class="oval"><b class="key kb" data-fxs="${r.id}" data-fxd="-1">&lsaquo;</b><span class="fxov">${esc(v)}</span><b class="key kb" data-fxs="${r.id}" data-fxd="1">&rsaquo;</b></span>`;
  return `<div class="orow fxor ${i === FXO_SEL ? 'sel' : ''}" data-fxr="${r.id}" data-tip="${esc(r.tip)}"><span class="olab">${esc(r.lab)}${r.key ? ` <span class="fxok">${esc(r.key)}</span>` : ''}</span>${ctl}</div>`;
}
function fxoPaint() {
  const el = document.getElementById('fxopts'); if (!el) return; let i = -1;
  el.querySelector('.orows').innerHTML = FXO_ROWS.map(([h, rows]) => `<div class="catr fxoh">${h}</div>` + rows.map(r => fxoRow(r, ++i)).join('')).join('');
}
function fxoToggle(force) {
  let el = document.getElementById('fxopts');
  if (el && force !== true) { el.remove(); return; }
  if (el) return;
  el = document.createElement('div'); el.id = 'fxopts'; el.className = 'ctlbg';
  el.innerHTML = `<div class="pane npanel fxop"><div class="tabs"><div class="on">Effects</div><span class="dir" style="margin-left:auto;align-self:center;font-size:15px">remembered between games</span></div>
    <div class="orows"></div>
    <div class="nfoot"><span class="sub">Click a setting to change it. Hover for what it does.</span><span class="grow"></span><span class="row" data-fxclose="1"><span class="key">F10</span>close</span></div></div>`;
  el.addEventListener('mousedown', e => {
    e.stopPropagation();
    const k = e.target.closest('[data-fxs]'); if (k) { FXO_SEL = FXO_LIST.findIndex(r => r.id === k.dataset.fxs); fxoStep(k.dataset.fxs, +k.dataset.fxd); return; }
    const r = e.target.closest('[data-fxr]'); if (r) { FXO_SEL = FXO_LIST.findIndex(x => x.id === r.dataset.fxr); fxoStep(r.dataset.fxr, 1); return; }
    if (e.target === el || e.target.closest('[data-fxclose]')) el.remove();
  });
  document.body.appendChild(el); fxoPaint();
}
function fxoKey(e) {
  const el = document.getElementById('fxopts');
  if (e.key === 'F10') { fxoToggle(); return true; }
  if (!el) return false;
  if (e.key === 'Escape') { el.remove(); return true; }
  const n = FXO_LIST.length;
  if (e.key === 'ArrowDown' || e.key === '2') { FXO_SEL = (FXO_SEL + 1) % n; fxoPaint(); return true; }
  if (e.key === 'ArrowUp' || e.key === '8') { FXO_SEL = (FXO_SEL + n - 1) % n; fxoPaint(); return true; }
  if (e.key === 'ArrowLeft' || e.key === '4') { fxoStep(FXO_LIST[FXO_SEL].id, -1); return true; }
  if (e.key === 'ArrowRight' || e.key === '6' || e.key === 'Enter' || e.key === ' ') { fxoStep(FXO_LIST[FXO_SEL].id, 1); return true; }
  if (/^F[6-9]$/.test(e.key)) { setTimeout(fxoPaint, 0); return false; }   // the old hotkeys still work, and the page follows them
  return true;   // the page is on top: other keys wait until it closes
}
document.addEventListener('click', ev => {
  const t = ev.target.closest && ev.target.closest('[data-fxopen]'); if (!t) return;
  ev.stopPropagation(); ev.preventDefault(); fxoToggle(true);
}, true);
