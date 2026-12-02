// Map lighting, second stage, on the graphics card. lightPass (light.js) still casts the light; this pass
// takes the finished map picture, the light it cast and which squares are walls, and adds what a
// flat light map cannot show:
//   occlusion  floors darken into wall corners and along wall bases (the 2D stand-in for SSAO)
//   relief     the art's own shading read as surface bumps, lit from where each light really is, with a glint on hard surfaces
//   atmosphere light hangs in the air as haze, streams past pillars in shafts, shadows go cool and lights warm
// LFX.mode picks which (bit 1 occlusion, 2 relief, 4 atmosphere). Off falls back to the picture as it was.
'use strict';
const LFX = { mode: 7, gl: null, cv: null, ok: false, dead: false, u: {} };
try { const v = localStorage.getItem('lfx.mode'); if (v !== null) LFX.mode = +v || 0; } catch (e) {}
const LFX_VS = `#version 300 es
in vec2 p; out vec2 UV; void main(){ UV = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0.,1.); }`;
const LFX_FS = `#version 300 es
precision highp float;
in vec2 UV; out vec4 COLOR;
uniform sampler2D tex;      // the map as drawn
uniform sampler2D lmap;     // light cast: rgb = light added by sources /2, a = the room's own light
uniform sampler2D occ;      // per square: r = stops light, g = unknown
uniform sampler2D spr;      // what stands on the ground (creatures, items, numbers), drawn over it after the ground is lit
uniform vec2 view_size;     // canvas pixels
uniform vec4 grid;          // xy: canvas pixel of square (0,0) top-left, z: pixels per square, w: light samples per square
uniform vec2 grid_n;        // squares across, down
uniform int mode;
uniform float art;          // canvas pixels per art pixel
uniform float time;
uniform int n_lights;
uniform vec4 lights[12];    // xy square (grid space), z radius, w power
uniform vec3 light_col[12];
#define PX (1.0/view_size)
vec3 tx(vec2 uv){ return texture(tex, clamp(uv, PX*.5, 1.0-PX*.5)).rgb; }
float luma(vec3 c){ return dot(c, vec3(.299,.587,.114)); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
// squares are looked up whole: walls are walls to the edge
float wallAt(vec2 sq){ if (sq.x < 0. || sq.y < 0. || sq.x >= grid_n.x || sq.y >= grid_n.y) return 0.; return texelFetch(occ, ivec2(sq), 0).r; }
float unknownAt(vec2 sq){ if (sq.x < 0. || sq.y < 0. || sq.x >= grid_n.x || sq.y >= grid_n.y) return 1.; return texelFetch(occ, ivec2(sq), 0).g; }
vec4 lightAt(vec2 g){ return texture(lmap, g / grid_n); }
// distance from point p (square units) to the square whose corner is sq
float boxDist(vec2 p, vec2 sq){ vec2 d = max(max(sq - p, p - (sq + 1.)), 0.); return length(d); }
void main(){
  vec2 px = UV * view_size, g = (px - grid.xy) / grid.z, sq = floor(g);
  vec3 c = tx(UV);
  float wall = wallAt(sq), unk = unknownAt(sq);
  vec4 L = lightAt(g); vec3 dyn = L.rgb * 2.;
  bool open_ground = unk < .5;
  // ---- occlusion: floors darken toward the walls around them, most in corners; a wall's base throws a short shadow down
  if (open_ground && (mode & 1) != 0 && wall < .5) {
    float ao = 0.;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { if (i == 0 && j == 0) continue;
      vec2 n = sq + vec2(i, j); if (wallAt(n) > .5) { float d = boxDist(g, n); ao += exp(-d * 4.) * (i != 0 && j != 0 ? .55 : 1.); } }
    float base = wallAt(sq + vec2(0., -1.)) > .5 ? (1. - smoothstep(0., .42, fract(g.y))) : 0.;   // the wall above: its foot casts down onto this floor
    float occl = clamp(ao * .75 + base * .5, 0., .85);
    c *= 1. - occl;
  }
  // ---- relief: the art's shading as bumps, lit from each light's real direction, with a glint
  if (open_ground && (mode & 2) != 0) {
    vec2 s = PX * max(1., art);
    float hl = luma(tx(UV - vec2(s.x, 0.))), hr = luma(tx(UV + vec2(s.x, 0.))), hu = luma(tx(UV - vec2(0., s.y))), hd = luma(tx(UV + vec2(0., s.y)));
    vec3 N = normalize(vec3((hl - hr) * 7., (hu - hd) * 7., 1.));
    float diff = 0., wsum = 0.; vec3 spec = vec3(0.);
    for (int i = 0; i < 12; i++) { if (i >= n_lights) break;
      vec2 d = lights[i].xy - g; float r = lights[i].z, dist = length(d); if (dist > r) continue;
      float fall = 1. - dist * dist / (r * r); fall *= fall * lights[i].w;
      vec3 Ld = normalize(vec3(d, .9 + wall * .6));
      float ndl = max(dot(N, Ld), 0.);
      diff += ndl * fall; wsum += fall;
      vec3 H = normalize(Ld + vec3(0., 0., 1.));
      float gloss = (1. - smoothstep(.15, .5, length(c - vec3(luma(c))))) * smoothstep(.12, .5, luma(c));   // grey and bright: stone, metal, bone
      spec += light_col[i] * pow(max(dot(N, H), 0.), 28.) * fall * gloss;
    }
    if (wsum > .001) { float k = diff / wsum; c *= mix(1., .35 + 1. * k, clamp(wsum * 1.5, 0., 1.)); }
    c += spec * .9;
  }
  // ---- atmosphere: haze in the air, shafts streaming from your light past pillars, cool shadows and warm light
  vec4 sp = texture(spr, UV); c = mix(c, sp.rgb, sp.a);
  if (open_ground && (mode & 4) != 0) {
    vec3 haze = vec3(0.);
    for (int i = 0; i < 8; i++) { float a = float(i) * .785398 + .4; haze += lightAt(g + vec2(cos(a), sin(a)) * 1.6).rgb * 2.; }
    haze /= 8.;
    vec3 rays = vec3(0.);
    if (n_lights > 0) { vec2 src = lights[0].xy, step = (src - g) / 18.; vec2 q = g; float w = 1.;
      for (int i = 0; i < 18; i++) { q += step; float open = 1. - wallAt(floor(q)); rays += lightAt(q).rgb * 2. * open * w; w *= .93; }
      rays /= 18.; }
    c += haze * vec3(1., .78, .52) * .16 + rays * vec3(1., .82, .58) * .22;
    // grade: shadows lean blue-green, light leans amber, a gentle S-curve
    float l = luma(c), lit = clamp(luma(dyn) * 1.4, 0., 1.);
    c = mix(c, c * vec3(.82, .95, 1.12) + vec3(.004, .012, .02), (1. - smoothstep(.0, .35, l)) * (1. - lit));
    c = mix(c, c * vec3(1.08, 1., .86), lit * .6);
    c = c * c * (3. - 2. * c) * .35 + c * .65;
    // dust caught in the light
    vec2 cell = floor(px / (art * 6.)); float h = hash(cell), drift = fract(h * 7.3 + time * .05 * (.5 + h));
    vec2 mote = (cell + vec2(fract(h * 13.1 + time * .02), drift)) * art * 6.; float md = length(px - mote) / art;
    c += vec3(1., .9, .7) * (1. - smoothstep(.0, 1.2, md)) * step(.86, h) * clamp(luma(dyn), 0., 1.) * .5;
  }
  COLOR = vec4(clamp(c, 0., 1.), 1.);
}`;
function lfxInit(src) {
  if (LFX.cv && LFX.cv.isConnected) return LFX.ok;
  const cv = document.createElement('canvas'); cv.id = 'maplit'; cv.style.cssText = 'position:absolute;inset:0;pointer-events:none';
  src.parentNode.insertBefore(cv, src.nextSibling); LFX.cv = cv; LFX.ok = false;
  const gl = cv.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true }); if (!gl) { cv.remove(); LFX.dead = true; return false; }
  const sh = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  try {
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, LFX_VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, LFX_FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const mk = (unit, filter) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    LFX.t = [mk(0, gl.NEAREST), mk(1, gl.LINEAR), mk(2, gl.NEAREST), mk(3, gl.NEAREST)];
    gl.uniform1i(gl.getUniformLocation(pr, 'tex'), 0); gl.uniform1i(gl.getUniformLocation(pr, 'lmap'), 1); gl.uniform1i(gl.getUniformLocation(pr, 'occ'), 2); gl.uniform1i(gl.getUniformLocation(pr, 'spr'), 3);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    LFX.gl = gl; LFX.pr = pr; LFX.u = {}; LFX.ok = true;
    cv.addEventListener('webglcontextlost', () => { LFX.ok = false; cv.remove(); LFX.cv = null; src.style.opacity = ''; });
  } catch (e) { console.warn('lighting pass unavailable: ' + e.message); cv.remove(); LFX.cv = null; LFX.dead = true; return false; }
  return true;
}
// src: the finished map canvas; d: canvas pixels per CSS pixel. Returns the canvas the screen pass should read (this one, or src)
// Whether this frame goes through the pass: then the map is drawn in two layers, the ground into LFX.ground and
// everything standing on it into the map canvas, and lfxRender lights the ground and lays the rest over it in one go
function lfxReady(src) { return !!(LFX.mode && LIGHT.on && !LFX.dead && lfxInit(src)); }
function lfxGround(src) {
  const gc = LFX.ground || (LFX.ground = document.createElement('canvas'));
  if (gc.width !== src.width || gc.height !== src.height) { gc.width = src.width; gc.height = src.height; }
  const gg = gc.getContext('2d'); gg.globalCompositeOperation = 'copy'; gg.drawImage(src, 0, 0); gg.globalCompositeOperation = 'source-over';
  return gc;
}
// src: the map canvas (now only what stands on the ground). Returns the canvas the screen pass should read
function lfxRender(src, ox, oy, T, d) {
  if (!LIGHT.pack || !LFX.ground || !lfxReady(src)) {   // cannot run after all: put the ground back under the rest, as before
    if (LFX.ground) { const g2 = src.getContext('2d'); g2.save(); g2.setTransform(1, 0, 0, 1, 0, 0); g2.globalCompositeOperation = 'destination-over'; g2.drawImage(LFX.ground, 0, 0); g2.restore(); }
    if (LFX.cv) LFX.cv.style.display = 'none'; return src; }
  const gl = LFX.gl, cv = LFX.cv, P = LIGHT.pack;
  cv.style.display = ''; src.style.opacity = '0';
  if (cv.width !== src.width || cv.height !== src.height) { cv.width = src.width; cv.height = src.height; }
  gl.viewport(0, 0, cv.width, cv.height);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, LFX.t[0]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, LFX.ground);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, LFX.t[1]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, P.w, P.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, P.light);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, LFX.t[2]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, P.mw, P.mh, 0, gl.RGBA, gl.UNSIGNED_BYTE, P.occ);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, LFX.t[3]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  const U = n => LFX.u[n] || (LFX.u[n] = gl.getUniformLocation(LFX.pr, n));
  gl.uniform2f(U('view_size'), cv.width, cv.height); gl.uniform4f(U('grid'), ox * d, oy * d, T * d, LIGHT.ss); gl.uniform2f(U('grid_n'), P.mw, P.mh);
  gl.uniform1i(U('mode'), LFX.mode); gl.uniform1f(U('art'), Math.max(1, T * d / 64)); gl.uniform1f(U('time'), now() / 1000);
  const ls = P.src.slice(0, 12), lv = new Float32Array(48), lc = new Float32Array(36);
  ls.forEach(([x, y, r, c, p], i) => { lv.set([x, y, r, p], i * 4); lc.set(c, i * 3); });
  gl.uniform1i(U('n_lights'), ls.length); gl.uniform4fv(U('lights'), lv); gl.uniform3fv(U('light_col'), lc);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return cv;
}
// a creature's shadow on the floor, thrown away from your light (with occlusion on); you cast a small pool under your feet
function lfxShadow(g, x, y, T, dx, dy, al) {
  if (!(LFX.mode & 1) || !LIGHT.on || LFX.dead) return;
  const d = Math.hypot(dx, dy), cx = x + T / 2, fy = y + T * .9;
  g.save(); g.globalAlpha = .5 * (al == null ? 1 : al); g.fillStyle = '#000';
  if (!d) { g.globalAlpha *= .8; g.beginPath(); g.ellipse(cx, fy, T * .34, T * .11, 0, 0, 7); g.fill(); g.restore(); return; }
  const ux = dx / d, uy = dy / d, len = T * (.25 + Math.min(.55, .9 / d)), a = Math.atan2(uy, ux);
  const gr = g.createRadialGradient(cx, fy, 0, cx, fy, T * .5 + len); gr.addColorStop(0, 'rgba(0,0,0,.9)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.translate(cx + ux * len * .5, fy + uy * len * .35); g.rotate(a); g.beginPath(); g.ellipse(0, 0, T * .3 + len * .5, T * .16, 0, 0, 7); g.fill();
  g.restore();
}
