(function () {
'use strict';
const Lg = MimizuLogic, CFG = Lg.CFG, { clamp, lerp, smooth } = Lg;
const $ = id => document.getElementById(id);
const stage = $('stage'), cv = $('cv');
const g = Lg.create(() => Math.random());

// ============ 描画の土台 ============
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' }); }
catch (e) { $('err').style.display = 'flex'; return; }
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
const scene = new THREE.Scene();
const CAM_Z = 24, CAM_Y = -3.7, VIEW_H = 13.4;
const cam = new THREE.PerspectiveCamera(2 * Math.atan(VIEW_H / 2 / CAM_Z) * 180 / Math.PI, 9 / 16, 1, 120);
scene.add(new THREE.HemisphereLight(0xe2f6ec, 0x4a5236, 1.5));
const sun = new THREE.DirectionalLight(0xfff2d6, 2.5); sun.position.set(-5, 12, 9); scene.add(sun, sun.target);
const U = { uT: { value: 0 }, uProg: { value: 0 }, uX: { value: 0 } };

// 決まった見た目にするための乱数（ゲームの乱数とは別）
let sd = 7; const rr = (a = 0, b = 1) => { sd = (sd * 16807) % 2147483647; return a + (b - a) * (sd / 2147483647); };

const WATER = `
uniform float uT; uniform float uProg;
vec3 waterCol(float y){ float d=clamp(-y/10.,0.,1.);
  vec3 c=mix(vec3(.60,.83,.70),vec3(.24,.55,.50),smoothstep(0.,.42,d)); return mix(c,vec3(.075,.235,.235),smoothstep(.3,1.,d)); }
float caus(vec2 p){ p*=.95; float t=uT*.75; vec2 i=p; float c=0.; 
  for(int n=0;n<3;n++){ float f=t*(1.-.32/float(n+1)); i=p+vec2(cos(f-i.x)+sin(f+i.y),sin(f-i.y)+cos(f+i.x)); c+=1./length(vec2(p.x/(sin(i.x+f)*14.),p.y/(cos(i.y+f)*14.))+1e-4)*.02; }
  return clamp(pow(abs(c),1.0)*.16,0.,1.); }
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float ridge(vec2 p){ float t=uT*.35; float a=vn(p*1.3+vec2(t,-t*.7)),b=vn(p*2.1-vec2(t*.8,t)); return pow(1.-abs(a+b-1.),7.); }
float wave(float x,float z){ return .045*sin(x*1.7+uT*1.6+z*.6)+.03*sin(x*3.3-uT*2.1+z*1.3); }`;

// 標準マテリアルに「水中の色・深さの減衰・揺れる光の網」と、魚のくねり／水草の揺れを足す
const mats = [];
function wet(m, o = {}) {
  const fish = o.fish; if (fish) m.userData.fish = fish;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U); if (fish) Object.assign(s.uniforms, fish);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform float uT;' + (fish ? 'uniform float uPh; uniform float uAmp; uniform float uLen;' : ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' +
        (fish ? 'float fk=clamp(transformed.x/uLen,0.,1.3); transformed.z+=uAmp*(.12+fk*fk)*sin(fk*4.2-uPh); transformed.y+=uAmp*.12*fk*sin(fk*4.2-uPh);' : '') +
        (o.sway ? 'float sx=instanceMatrix[3][0]*1.9+instanceMatrix[3][2]; float hh=position.y*length(instanceMatrix[1].xyz); transformed.x+=(sin(uT*1.15+sx+hh*.9)*.10+sin(uT*.6+sx*.4)*.14)*hh*.55; transformed.z+=cos(uT*.9+sx+hh)*.06*hh;' : ''))
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wp0=vec4(transformed,1.);
        #ifdef USE_INSTANCING
        wp0=instanceMatrix*wp0;
        #endif
        vWP=(modelMatrix*wp0).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;' + WATER)
      .replace('#include <fog_fragment>', `
        if(vWP.y<0.02){
          float dp=clamp(-vWP.y/9.,0.,1.);
          float upn=clamp((viewMatrix*vec4(0.,1.,0.,0.)).y*normal.y*.8+.16,0.,1.);
          float cc=ridge(vec2(vWP.x+vWP.y*.35,vWP.z+vWP.y*.5));
          gl_FragColor.rgb*=mix(vec3(1.),vec3(.62,.80,.72),dp);
          gl_FragColor.rgb+=gl_FragColor.rgb*cc*upn*mix(1.5,.95,dp);
          float ff=smoothstep(-.5,-15.,vWP.z)*.88+.05;
          gl_FragColor.rgb=mix(gl_FragColor.rgb,waterCol(vWP.y),ff);
        }`);
  };
  m.customProgramCacheKey = () => (fish ? 'f' : '') + (o.sway ? 's' : '') + 'w';
  mats.push(m); return m;
}
const std = (p, o) => wet(new THREE.MeshStandardMaterial(Object.assign({ roughness: .6 }, p)), o);

// ============ 手続きテクスチャ ============
const hash = (x, y) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
function noise(x, y, px = 1e6, py = 1e6) {
  const m = (a, b) => ((a % b) + b) % b, xi = Math.floor(x), yi = Math.floor(y); let f = x - xi, h = y - yi; f = f * f * (3 - 2 * f); h = h * h * (3 - 2 * h);
  const a = hash(m(xi, px), m(yi, py)), b = hash(m(xi + 1, px), m(yi, py)), c = hash(m(xi, px), m(yi + 1, py)), d = hash(m(xi + 1, px), m(yi + 1, py));
  return a + (b - a) * f + (c - a) * h + (a - b - c + d) * f * h;
}
const mixc = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const ss = (a, b, x) => smooth((x - a) / (b - a));
// fn(u,v) → [r,g,b(0..1), 高さ(0..1), 不透明度]
function paint(w, h, fn, repeat) {
  const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const c1 = mk(), c2 = mk(), x1 = c1.getContext('2d'), x2 = c2.getContext('2d'), d1 = x1.createImageData(w, h), d2 = x2.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = fn((x + .5) / w, 1 - (y + .5) / h), i = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) { d1.data[i + k] = p[k] * 255; d2.data[i + k] = (p[3] === undefined ? .5 : p[3]) * 255; }
    d1.data[i + 3] = p[4] === undefined ? 255 : p[4] * 255; d2.data[i + 3] = 255;
  }
  x1.putImageData(d1, 0, 0); x2.putImageData(d2, 0, 0);
  const t = [c1, c2].map(c => { const q = new THREE.CanvasTexture(c); q.anisotropy = 4; if (repeat) q.wrapS = q.wrapT = THREE.RepeatWrapping; return q; });
  t[0].colorSpace = THREE.SRGBColorSpace; return { map: t[0], bumpMap: t[1] };
}
// うろこ：半円を互い違いに重ねる。戻り値は 0（縁）〜1（中央）
function scale(u, v, nu, nv) {
  const col = u * nu, row = v * nv; let best = 0;
  for (let k = 0; k < 2; k++) { const c = Math.floor(col) + k, off = (c & 1) * .5, dy = row + off - Math.floor(row + off) - .5, dx = col - c; const d = Math.hypot(dx * .8 + .1, dy * 1.05); if (d < .62) best = Math.max(best, 1 - d / .62 - k * .0); }
  return best;
}

// ============ 形づくり ============
// 断面を並べた胴体。sec: [x, 中心y, 半高, 半幅]
function loft(sec, nR = 24, nL = 44, sq = 1) {
  const cr = (a, b, c, d, t) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const at = f => { const s = f * (sec.length - 1), i = Math.min(sec.length - 2, Math.floor(s)), t = s - i, q = k => sec[clamp(k, 0, sec.length - 1)]; return [0, 1, 2, 3].map(j => cr(q(i - 1)[j], q(i)[j], q(i + 1)[j], q(i + 2)[j], t)); };
  const P = [], UV = [], I = [], x0 = sec[0][0], x1 = sec[sec.length - 1][0];
  for (let i = 0; i <= nL; i++) {
    const [x, yc, ry, rz] = at(i / nL);
    for (let j = 0; j <= nR; j++) { const a = -Math.PI / 2 + j / nR * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = v => Math.sign(v) * Math.pow(Math.abs(v), sq); P.push(x, yc + Math.max(0, ry) * e(s), Math.max(0, rz) * e(c)); UV.push((x - x0) / (x1 - x0), j / nR); }
  }
  for (let i = 0; i < nL; i++) for (let j = 0; j < nR; j++) { const a = i * (nR + 1) + j, b = a + nR + 1; I.push(a, a + 1, b, b, a + 1, b + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); geo.setIndex(I); geo.computeVertexNormals();
  const N = geo.attributes.normal; for (let i = 0; i <= nL; i++) { const a = i * (nR + 1), b = a + nR; const v = new THREE.Vector3(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z); }
  return geo;
}
// 輪郭から作る膜（ひれ・翼）。uv は外接矩形
function fin(pts, seg = 10) {
  const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); s.splineThru(pts.slice(1).map(p => new THREE.Vector2(p[0], p[1]))); s.closePath();
  const geo = new THREE.ShapeGeometry(s, seg); geo.computeBoundingBox(); const b = geo.boundingBox, p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - b.min.x) / (b.max.x - b.min.x), (p.getY(i) - b.min.y) / (b.max.y - b.min.y));
  return geo;
}
// 点の列に沿って毎フレーム作り直す管（ミミズ・亀と鴨の首）
class Tube {
  constructor(n, m, rad, mat) {
    this.n = n; this.m = m; this.rad = rad; const c = n * (m + 1), uv = new Float32Array(c * 2), I = [];
    for (let i = 0; i < n; i++) for (let j = 0; j <= m; j++) { uv[(i * (m + 1) + j) * 2] = i / (n - 1); uv[(i * (m + 1) + j) * 2 + 1] = j / m; }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
    const q = this.geo = new THREE.BufferGeometry(); this.P = new Float32Array(c * 3); this.N = new Float32Array(c * 3);
    q.setAttribute('position', new THREE.BufferAttribute(this.P, 3)); q.setAttribute('normal', new THREE.BufferAttribute(this.N, 3)); q.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); q.setIndex(I);
    this.mesh = new THREE.Mesh(q, mat); this.mesh.frustumCulled = false;
  }
  update(pts, zf, scale) {
    const { n, m, P, N } = this; let k = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], p = pts[i]; let tx = b.x - a.x, ty = b.y - a.y; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const r = this.rad(i / (n - 1)) * (scale ? scale(i / (n - 1), p) : 1), z = zf ? zf(i / (n - 1)) : 0;
      for (let j = 0; j <= m; j++) { const th = j / m * Math.PI * 2 - Math.PI / 2, c = Math.cos(th), s = Math.sin(th), nx = ty * s, ny = -tx * s; N[k] = nx; N[k + 1] = ny; N[k + 2] = c; P[k] = p.x + nx * r; P[k + 1] = p.y + ny * r; P[k + 2] = z + c * r; k += 3; }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true;
  }
}
const bez = (a, b, c, d, n) => Array.from({ length: n }, (_, i) => { const t = i / (n - 1), s = 1 - t; return { x: s * s * s * a.x + 3 * s * s * t * b.x + 3 * s * t * t * c.x + t * t * t * d.x, y: s * s * s * a.y + 3 * s * s * t * b.y + 3 * s * t * t * c.y + t * t * t * d.y }; });
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
const eyeGeo = new THREE.SphereGeometry(1, 16, 12);
function eyes(parent, x, y, z, r, iris, pupil = .62) {
  const mi = std({ color: iris, roughness: .25, metalness: .2 }), mp = std({ color: 0x050505, roughness: .06 });
  for (const s of [1, -1]) { const a = mesh(eyeGeo, mi, x, y, z * s); a.scale.set(r, r, r * .55); const b = mesh(eyeGeo, mp, x - r * .06, y, (z + r * .3) * s); b.scale.set(r * pupil, r * pupil, r * .42); const c = mesh(eyeGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), x - r * .28, y + r * .3, (z + r * .62) * s); c.scale.setScalar(r * .15); parent.add(a, b, c); }
}

// ============ 池 ============
const world = new THREE.Group(); scene.add(world);
const follow = new THREE.Group(); scene.add(follow); // カメラについてくる背景
const shaderMat = (fs, o = {}) => new THREE.ShaderMaterial(Object.assign({ uniforms: U, vertexShader: (o.vs || 'varying vec3 vP; varying vec2 vUv; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }'), fragmentShader: 'varying vec3 vP; varying vec2 vUv; uniform float uX;' + WATER + fs }, o.p || {}));
{
  const bk = mesh(new THREE.PlaneGeometry(46, 26), shaderMat(`void main(){ vec3 c=waterCol(vP.y*.72);
    float n=vn(vec2(vP.x*.35,vP.y*.13)); c*=.93+.14*n;
    float w=vn(vec2(vP.x*1.3,3.)); float wh=-9.5+w*5.2; c=mix(c,c*vec3(.72,.82,.78),smoothstep(wh+1.6,wh-1.,vP.y+.25*sin(uT*.5+vP.x))*.75);
    float near=smoothstep(.72,1.,uProg); float edge=uX+9.-near*9.; c=mix(c,vec3(.17,.25,.18),near*.65*smoothstep(edge-3.,edge+5.,vP.x+vP.y*.6));
    gl_FragColor=vec4(c,1.); }`), 0, -12.7, -17); follow.add(bk);
  const sky = mesh(new THREE.PlaneGeometry(70, 34), shaderMat(`
    float trees(float x,float s){ float a=abs(sin(x*1.1+s))*.55+abs(sin(x*2.3+s*2.+vn(vec2(x*.4,s))*3.))*.4; return vn(vec2(x*.45,s))*1.3+a+vn(vec2(x*7.,s+9.))*.16; }
    float leaf(vec2 p){ p=mat2(.8,.6,-.6,.8)*p; float a=vn(p*1.3); p=mat2(.8,.6,-.6,.8)*p; return a*.5+vn(p*3.1+7.)*.3+vn(p*7.3)*.2; }
    void main(){ float y=vP.y; vec3 c=mix(vec3(.93,.95,.86),vec3(.60,.80,.88),smoothstep(8.,17.,y));
    float cl=vn(vec2(vP.x*.12+uT*.02,y*.45))*.65+vn(vec2(vP.x*.33+uT*.03,y*1.1))*.35; c=mix(c,vec3(1.,.99,.95),smoothstep(.5,.75,cl)*.8);
    float hz=8.7+trees(vP.x*.35,2.)*1.1; c=mix(c,vec3(.66,.77,.76),smoothstep(hz+.12,hz-.12,y));
    float p=smoothstep(.45,1.,uProg); float r=(vP.x-uX)/14.; float h=7.4+trees(vP.x,7.)*(.35+p*1.1)+p*2.*smoothstep(-.9,1.,r);
    vec3 tc=mix(vec3(.50,.64,.55),vec3(.25,.42,.24)*(.72+.62*leaf(vP.xy)+.05*(vP.y-8.)),p); c=mix(c,tc,smoothstep(h+.1,h-.1,y));
    gl_FragColor=vec4(c,1.); }`), 0, 8, -45); follow.add(sky);
  // 水面（下から見上げた面）
  const vsW = 'varying vec3 vP; varying vec2 vUv;' + WATER + 'void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); w.y+=wave(w.x,w.z); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }';
  const sg = new THREE.PlaneGeometry(46, 17.7, 120, 8); sg.rotateX(-Math.PI / 2);
  follow.add(mesh(sg, shaderMat(`void main(){ float r=ridge(vP.xz*vec2(.8,.55)); float n=vn(vP.xz*vec2(.9,.35)+uT*.2);
    vec3 c=mix(waterCol(-1.2),vec3(.84,.95,.84),clamp(.25+n*.45+r*.9,0.,1.)); c=mix(c,waterCol(-.4),smoothstep(-6.,-17.,vP.z)); gl_FragColor=vec4(c,mix(1.,.12,smoothstep(-1.6,.1,vP.z))); }`, { vs: vsW, p: { side: THREE.DoubleSide, transparent: true, depthWrite: false } }), 0, 0, -8));
  const ln = new THREE.PlaneGeometry(46, .07, 160, 1);
  const line = mesh(ln, shaderMat(`void main(){ gl_FragColor=vec4(.96,1.,.94,.85*sin(vUv.y*3.14159)*smoothstep(${(CFG.startX - .1).toFixed(2)},${(CFG.startX + .15).toFixed(2)},vP.x)); }`, { vs: vsW, p: { transparent: true, depthWrite: false } }), 0, 0, .86); line.renderOrder = 5; follow.add(line);
  // 差し込む光
  const ray = shaderMat(`void main(){ float x=vP.x+vP.y*.42; float a=pow(vn(vec2(x*.75+uT*.05,uT*.12)),2.2)*pow(vn(vec2(x*2.3-uT*.07,5.)),1.2); float d=clamp(-vP.y/10.,0.,1.);
    a*=smoothstep(0.,.05,d)*(1.-smoothstep(.25,1.,d)); gl_FragColor=vec4(vec3(.93,1.,.80)*min(a*.4,.15),1.); }`, { p: { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } });
  for (const z of [-9, -3, .9]) { const r = mesh(new THREE.PlaneGeometry(40, 11), ray, 0, -5.5, z); r.renderOrder = 3; follow.add(r); }
}
const X0 = CFG.goal * CFG.unit + CFG.shoreX, XA = -14, XB = X0 + 14, XW = CFG.startX + 3.1; // XW より右が、水草を植えられる池底
const bumpY = (x, z) => (noise(x * .5 + 40, z * .5 + 40) - .5) * .5 * clamp(-z / 3, 0, 1) + (noise(x * 1.7, z * 1.7 + 9) - .5) * .12;
const gY = (x, z) => { const w = z < 0 ? Math.sin(z * .9) * .5 * clamp(-z / 3, 0, 1) : 0; return Lg.groundW(x < 20 ? x - w : x + w) + bumpY(x, z); };
const NL = 64, colX = (i, n) => i < NL ? lerp(XA, 0, i / NL) : lerp(0, XB, (i - NL) / (n - NL)); // 出発側の岸は形が急なので、列を細かくする
{ // 池底と岸
  const grav = paint(256, 256, (u, v) => { // 砂利：近い点までの距離で小石を敷き詰める
    let a = 9, id = 0; const n = 15, x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y); let b = 9;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const cx = ((xi + i) % n + n) % n, cy = ((yi + j) % n + n) % n, d = Math.hypot(xi + i + hash(cx, cy) - x, yi + j + hash(cx + 50, cy) - y); if (d < a) { b = a; a = d; id = hash(cx, cy + 90); } else if (d < b) b = d; }
    const e = ss(0, .22, b - a), c = mixc([.36, .33, .26], [.74, .69, .56], id), k = (.45 + .55 * e) * (.85 + .3 * noise(u * 60, v * 60)); return [c[0] * k, c[1] * k, c[2] * k, e * (.8 - a * .4)];
  }, true);
  const soil = paint(256, 256, (u, v) => { const n = noise(u * 8, v * 8, 8, 8) * .4 + noise(u * 31, v * 31, 31, 31) * .35 + noise(u * 90, v * 90, 90, 90) * .25; let c = mixc([.62, .54, .44], [1, .95, .86], n), h = n * .5;
    const x = u * 7, y = v * 7, xi = Math.floor(x), yi = Math.floor(y); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const cx = (xi + i + 7) % 7, cy = (yi + j + 7) % 7, id = hash(cx + 3, cy + 11); if (id < .5) continue; const d = Math.hypot((xi + i + hash(cx, cy) - x) * .75, yi + j + hash(cx + 50, cy) - y), R = .1 + (id - .5) * .32, k = ss(R, R * .75, d); c = mixc(c, mixc([.75, .72, .65], [1.0, .97, .88], hash(cx, cy + 5)), k); h = lerp(h, 1 - d / R * .4, k); } return [...c.map(q => Math.min(1, q)), h]; }, true);
  const nx = 380, nz = 14, P = [], C = [], UV = [], I = []; let arc = 0;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    if (j === 0 && i) { const a = colX(i - 1, nx), b = colX(i, nx); arc += Math.hypot(b - a, Lg.groundW(b) - Lg.groundW(a)); }
    const x = colX(i, nx), z = lerp(.8, -17.5, Math.pow(j / nz, 1.3)), y = gY(x, z); P.push(x, y, z); UV.push(arc / 3, z / 3);
    const k = ss(-3, .2, y), gr = ss(.1, .42, y + noise(x * 3, z * 3) * .2); let c = mixc([1, 1, 1], [.62, .48, .34], k); c = mixc(c, [.42, .62, .24], gr); const m = .85 + .3 * noise(x * .8, z * .8 + 30); C.push(c[0] * m, c[1] * m, c[2] * m);
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const a = i * (nz + 1) + j, b = a + nz + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); geo.setIndex(I); geo.computeVertexNormals();
  world.add(mesh(geo, std({ map: grav.map, bumpMap: grav.bumpMap, bumpScale: 3, vertexColors: true, roughness: .95 })));
  // 断面（手前の切り口）
  const P2 = [], C2 = [], U2 = [], I2 = [];
  for (let i = 0; i <= nx; i++) { const x = colX(i, nx), y = gY(x, .8); [[y, .95], [y - .45, .7], [y - 1.4, .42], [Math.min(y - 2, -14), .26]].forEach(([yy, c], j) => { P2.push(x, yy, .8); C2.push(c * .92, c * .72, c * .52); U2.push(x / 3.2, yy / 3.2); if (i < nx && j < 3) { const a = i * 4 + j, b = a + 4; I2.push(a, a + 1, b, b, a + 1, b + 1); } }); }
  const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(P2, 3)); g2.setAttribute('color', new THREE.Float32BufferAttribute(C2, 3)); g2.setAttribute('uv', new THREE.Float32BufferAttribute(U2, 2)); g2.setIndex(I2); g2.computeVertexNormals();
  world.add(mesh(g2, std({ map: soil.map, bumpMap: soil.bumpMap, bumpScale: 1.5, vertexColors: true, roughness: 1 })));

  const O = new THREE.Object3D(), col = new THREE.Color();
  const inst = (geo, mat, n, f) => { const m = new THREE.InstancedMesh(geo, mat, n); for (let i = 0; i < n; i++) { O.rotation.set(0, 0, 0); O.scale.set(1, 1, 1); col.set(0xffffff); f(i); O.updateMatrix(); m.setMatrixAt(i, O.matrix); m.setColorAt(i, col); } m.frustumCulled = false; world.add(m); return m; };
  const rock = (seed, det) => { const q = new THREE.IcosahedronGeometry(1, det), p = q.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = .72 + .5 * noise(x * 1.5 + seed + 9, y * 1.5 + z * 1.1 + 9) + .12 * noise(x * 5 + 20, y * 5 + z * 4 + 20); p.setXYZ(i, x * k, y * k, z * k); } q.computeVertexNormals();
    const N = q.attributes.normal, M = new Map(), key = i => [p.getX(i), p.getY(i), p.getZ(i)].map(v => v.toFixed(3)).join(); for (let i = 0; i < p.count; i++) { const k = key(i), v = M.get(k) || new THREE.Vector3(); v.x += N.getX(i); v.y += N.getY(i); v.z += N.getZ(i); M.set(k, v); } for (const v of M.values()) v.normalize(); for (let i = 0; i < p.count; i++) { const v = M.get(key(i)); N.setXYZ(i, v.x, v.y, v.z); } return q; };
  const stone = paint(128, 128, (u, v) => { const n = noise(u * 6, v * 6, 6, 6) * .5 + noise(u * 22, v * 22, 22, 22) * .3 + noise(u * 60, v * 60, 60, 60) * .2; const moss = ss(.5, .68, noise(u * 4 + 7, v * 4 + 3)); const c = mixc([.35 + n * .45, .35 + n * .43, .32 + n * .38], [.25 + n * .2, .36 + n * .22, .18], moss * .7); return [...c, n]; }, true);
  const rm = std({ map: stone.map, bumpMap: stone.bumpMap, bumpScale: 4, roughness: .9 });
  for (let k = 0; k < 3; k++) inst(rock(k * 13, 2), rm, 26, i => { const x = XW + (i + rr()) * (X0 - 8 - XW) / 26, z = i % 4 === 0 ? rr(-1.4, -.7) : rr(-12, -1.6), s = z > -1.6 ? rr(.22, .4) : rr(.35, 1.25); O.position.set(x, gY(x, z) + s * .15, z); O.scale.set(s * rr(1, 1.5), s * rr(.6, .95), s); O.rotation.set(0, rr(0, 6), rr(-.2, .2)); col.setHSL(.12, rr(.02, .16), rr(.5, .85)); });
  inst(rock(3, 0), std({ roughness: .85 }), 900, i => { const x = rr(XA, X0 - .6), z = rr(-7, .7), s = rr(.04, .13); O.position.set(x, gY(x, z) + s * .3, z); O.scale.set(s * 1.4, s * .8, s); O.rotation.y = rr(0, 6); col.setHSL(rr(.07, .14), rr(.05, .28), rr(.32, .72)); });
  // 水草：リボン状（セキショウモ風）と、葉を互い違いにつけた茎
  const rib = new THREE.PlaneGeometry(.17, 1, 2, 12); rib.translate(0, .5, 0); { const p = rib.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * (1 - Math.pow(y, 5)) * (.75 + .5 * Math.sin(y * 2.6))); p.setZ(i, Math.abs(p.getX(i)) * .4); } rib.computeVertexNormals(); }
  const wm = std({ side: THREE.DoubleSide, roughness: .55 }, { sway: true }); let cx = XA, cz = -3, ch = 2;
  inst(rib, wm, 1183, i => { if (i % 13 === 0) { cx = rr(XW + .6, X0 - 6.5); cz = i % 52 === 0 ? rr(-1.6, -.8) : rr(-13, -2); ch = cz > -1.7 ? rr(.7, 1.5) : rr(1.6, 5.4); } const x = cx + rr(-.55, .55), z = cz + rr(-.4, .4); O.position.set(x, gY(x, z) - .05, z); O.scale.set(1, ch * rr(.55, 1), 1); O.rotation.y = rr(-.9, .9); col.setHSL(rr(.22, .32), rr(.45, .7), rr(.22, .42)); });
  const L = []; for (let i = 0; i < 17; i++) { const y = .06 + i * .055, r = .34 * (1 - i / 24), a = i * 2.4; for (let s = 0; s < 3; s++) { const b = a + s * 2.09, dx = Math.cos(b), dz = Math.sin(b); L.push(0, y, 0, dx * r * .55 - dz * .05, y + .022, dz * r * .55 + dx * .05, dx * r, y + .03, dz * r, 0, y, 0, dx * r, y + .03, dz * r, dx * r * .55 + dz * .05, y + .022, dz * r * .55 - dx * .05); } L.push(-.012, y - .06, 0, .012, y - .06, 0, 0, y + .06, 0); }
  const leaf = new THREE.BufferGeometry(); leaf.setAttribute('position', new THREE.Float32BufferAttribute(L, 3)); leaf.computeVertexNormals();
  inst(leaf, wm, 235, i => { if (i % 5 === 0) { cx = rr(XW + .8, X0 - 6.5); cz = rr(-9, -1.3); } const x = cx + rr(-.8, .8), z = cz + rr(-.5, .5); O.position.set(x, gY(x, z), z); O.scale.set(1.1, rr(1, 3.2), 1.1); O.rotation.y = rr(0, 6); col.setHSL(rr(.2, .3), rr(.4, .65), rr(.2, .36)); });
  // 睡蓮の葉と茎
  const pad = new THREE.CircleGeometry(1, 26, .16, Math.PI * 2 - .32); pad.rotateX(-Math.PI / 2); const pos = [];
  inst(pad, std({ side: THREE.DoubleSide, roughness: .5 }), 46, i => { const x = rr(CFG.startX + 1.6, X0 - 1), z = rr(-13, -2.6), s = rr(.5, 1.15); pos.push([x, z]); O.position.set(x, -.1, z); O.scale.set(s, 1, s); O.rotation.y = rr(0, 6); col.setHSL(rr(.24, .3), rr(.4, .6), rr(.24, .36)); });
  const stem = new THREE.CylinderGeometry(.018, .026, 1, 5, 14); stem.translate(0, .5, 0); { const p = stem.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + Math.sin(y * Math.PI) * .55 + Math.sin(y * 6.283) * .22); } stem.computeVertexNormals(); }
  inst(stem, std({ color: 0x6f7a3c }), 46, i => { const [x, z] = pos[i], y = gY(x, z); O.position.set(x, y, z); O.scale.set(1, Math.max(.1, -.1 - y), 1); O.rotation.y = i % 2 ? rr(-.8, .8) : Math.PI + rr(-.8, .8); });
  // 岸のヨシと草
  inst(rib, std({ side: THREE.DoubleSide, roughness: .7 }, { sway: true }), 737, i => { const L = i >= 620, x = L ? CFG.startX - rr(.5, 7.5) : X0 + rr(-.5, 12), z = L ? rr(-10, -.9) : rr(-14, -.7); O.position.set(x, gY(x, z) - .05, z); O.scale.set(.5, (i % 3 ? rr(.35, .9) : rr(1.6, 3.2)) * (z > -1.6 ? .5 : 1), 1); O.rotation.y = rr(-1, 1); O.rotation.z = rr(-.2, .2); col.setHSL(rr(.17, .28), rr(.4, .65), rr(.24, .45)); });
}
// 水中のちり・泡
const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), q = x.createRadialGradient(16, 16, 0, 16, 16, 16); q.addColorStop(0, '#fff'); q.addColorStop(.4, '#fff9'); q.addColorStop(1, '#fff0'); x.fillStyle = q; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
const bubTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 48; const x = c.getContext('2d'), q = x.createRadialGradient(24, 24, 9, 24, 24, 22); q.addColorStop(0, '#ffffff18'); q.addColorStop(.75, '#ffffff55'); q.addColorStop(.93, '#fffffff0'); q.addColorStop(1, '#fff0'); x.fillStyle = q; x.fillRect(0, 0, 48, 48); x.fillStyle = '#fff'; x.beginPath(); x.arc(17, 16, 3.6, 0, 7); x.fill(); return new THREE.CanvasTexture(c); })();
class Motes {
  constructor(n, tex, size, col) { this.n = n; this.p = new Float32Array(n * 3).fill(99); this.v = Array.from({ length: n }, () => ({ l: 0 })); this.i = 0; const q = new THREE.BufferGeometry(); q.setAttribute('position', this.a = new THREE.BufferAttribute(this.p, 3)); this.o = new THREE.Points(q, new THREE.PointsMaterial({ map: tex, size, color: col, transparent: true, depthWrite: false })); this.o.frustumCulled = false; this.o.renderOrder = 6; }
  add(x, y, z, vx, vy, l, gr = 0) { const i = this.i = (this.i + 1) % this.n; this.p.set([x, y, z], i * 3); this.v[i] = { vx, vy, l, gr }; }
  step(dt) { for (let i = 0; i < this.n; i++) { const v = this.v[i]; if (v.l <= 0) continue; v.l -= dt; v.vy += v.gr * dt; const j = i * 3; this.p[j] += v.vx * dt; this.p[j + 1] += v.vy * dt; if (v.l <= 0 || (v.gr >= 0 && this.p[j + 1] > -.08)) { v.l = 0; this.p[j + 1] = 99; } } this.a.needsUpdate = true; }
}
const silt = new Motes(150, dot, .055, 0xf2f3cf), bub = new Motes(90, bubTex, .2, 0xffffff), drops = new Motes(110, dot, .13, 0xf4fff6), suck = new Motes(60, dot, .1, 0xf4ffe6);
scene.add(silt.o, bub.o, drops.o, suck.o);
const siltP = Array.from({ length: 150 }, () => [rr(0, 14), rr(-8.9, -.3), rr(-5, 2), rr(0, 6)]);

// ============ ミミズ ============
const wormTex = paint(1024, 64, (u, v) => {
  const seg = u * 92, f = seg - Math.floor(seg), groove = ss(0, .2, f) * ss(1, .8, f), cl = ss(.225, .235, u) * ss(.325, .315, u), back = .5 - .5 * Math.cos(v * Math.PI * 2);
  let c = mixc([.95, .66, .58], [.70, .33, .30], back); c = mixc(c, [.93, .62, .47], cl * .85); const ves = Math.exp(-Math.pow((back - 1) * 9, 2)) * .22, n = .92 + .16 * noise(u * 200, v * 14, 200, 14), k = (.82 + .18 * lerp(groove, 1, cl * .8)) * n * (1 - ves);
  return [c[0] * k, c[1] * k, c[2] * k, lerp(groove, .9, cl)];
});
wormTex.bumpMap.wrapT = wormTex.map.wrapT = THREE.RepeatWrapping;
const wormMat = std({ map: wormTex.map, bumpMap: wormTex.bumpMap, bumpScale: 2.2, roughness: .3, emissive: 0x5a2018, emissiveIntensity: .35 });
const WN = 64, worm = new Tube(WN, 14, u => { const h = Math.sqrt(clamp(u / .11, 0, 1)), t = Math.sqrt(clamp((1 - u) / .09, 0, 1)); return .152 * h * t * (1 - .2 * u) * (1 + .13 * ss(.205, .25, u) * ss(.345, .30, u)); }, wormMat);
scene.add(worm.mesh);

// ============ 魚（鯉・フナ） ============
function finTex(c1, c2, rays) { return paint(128, 64, (u, v) => { const r = .5 + .5 * Math.sin((v * rays + u * 2) * 6.283), k = .72 + .28 * r, c = mixc(c1, c2, u); return [c[0] * k, c[1] * k, c[2] * k, r, .96 - .42 * u * (1 - r * .55)]; }); }
const finMat = (t, fu) => std({ map: t.map, transparent: true, side: THREE.DoubleSide, roughness: .45, alphaTest: .05 }, fu ? { fish: fu } : undefined);
function makeFish(sp) {
  const q = new THREE.Group(), fu = { uPh: { value: 0 }, uAmp: { value: sp.amp }, uLen: { value: sp.len } };
  const bm = std({ map: sp.tex.map, bumpMap: sp.tex.bumpMap, bumpScale: 2.4, roughness: sp.rough, metalness: sp.metal }, { fish: fu });
  q.add(mesh(loft(sp.sec, 28, 60), bm)); const fm = finMat(sp.fin, fu);
  for (const f of sp.fins) q.add(mesh(fin(f), fm));
  const pf = finMat(sp.fin), pecs = [];
  for (const [x, y, z, s, a] of sp.pecs) for (const k of [1, -1]) { const m = mesh(fin([[0, .06], [.3, .12], [.62, -.02], [.6, -.2], [.3, -.2], [0, -.06]]), pf, x, y, z * k); m.scale.setScalar(s); m.userData = { k, a }; m.rotation.order = 'YZX'; pecs.push(m); q.add(m); }
  eyes(q, ...sp.eye);
  // 口：せり出す唇（輪）と、暗い口の中
  const mo = new THREE.Group(), lip = std({ color: sp.lip, roughness: .35 }), dark = std({ color: 0x1c0806, roughness: .9 });
  const ring = mesh(new THREE.TorusGeometry(1, .17, 10, 24), lip); ring.rotation.y = Math.PI / 2; const hole = mesh(new THREE.SphereGeometry(1, 16, 10), dark, .2); hole.scale.set(.3, .98, .98); const tubeM = mesh(new THREE.CylinderGeometry(1.08, .8, 1.5, 20, 1, true), lip, .75); tubeM.rotation.z = Math.PI / 2; tubeM.rotation.order = 'ZXY';
  mo.add(ring, hole, tubeM); mo.position.set(sp.mouth[0], sp.mouth[1], 0); q.add(mo);
  if (sp.barbel) for (const k of [1, -1]) for (const [y, l] of [[-.06, .2], [-.02, .12]]) { const b = mesh(new THREE.ConeGeometry(.014, l, 6), lip, .13, sp.mouth[1] + y - l * .35, .1 * k); b.rotation.z = Math.PI - .5; b.rotation.x = .4 * k; q.add(b); }
  q.rotation.order = 'ZYX';
  return { o: q, fu, pecs, mo, sp, ph: 0,
    pose(p, dt, spd) { this.ph += dt * spd; fu.uPh.value = this.ph; const r = lerp(sp.mr[0], sp.mr[1], p.open); mo.scale.set(lerp(.8, 1.3, p.open) * sp.mr[0] * 1.5, r, r * .82); mo.position.x = sp.mouth[0] - .1 * p.open * sp.len / 2.8; for (const m of pecs) m.rotation.set(0, -m.userData.k * (.55 + .35 * Math.sin(this.ph * .55 + m.userData.a)), -.45 + .25 * Math.sin(this.ph * .55)); q.rotation.y = -.2 + .05 * Math.sin(this.ph * .5); } };
}
const fishBody = (nu, nv, fn) => paint(512, 256, (u, v) => { const back = .5 - .5 * Math.cos(v * 6.2832), s = scale(u, v, nu, nv), head = 1 - ss(.20, .225, u + .03 * Math.cos((v - .25) * 12.56)); const e = lerp(ss(0, .38, s), 1, head); const c = fn(u, v, back, e, head, s), gill = 1 - .45 * Math.exp(-Math.pow((u - .212 - .02 * Math.cos((v * 2 - .5) * 6.283)) * 120, 2)) * ss(.05, .2, Math.min(v, 1 - v) * 2); return [c[0] * gill, c[1] * gill, c[2] * gill, lerp(.15 + s * .85, .75, head)]; });
const koiTex = [0, 1, 2].map(k => fishBody(34, 30, (u, v, back, e, head) => {
  const n = noise(u * 5 + 3 + k * 17, back * 2.4 + 5 + k * 9) + .28 * noise(u * 14 + 9, back * 7 + k * 5), n2 = noise(u * 6 + 41, back * 3 + 13); let c;
  if (k === 2) { c = mixc([.86, .72, .42], [.33, .26, .12], ss(.25, .85, back)); } // 真鯉
  else { c = [.96, .93, .87]; c = mixc(c, k ? [.88, .40, .10] : [.80, .16, .07], ss(.60, .66, n) * ss(.12, .3, back)); if (k === 1) c = mixc(c, [.09, .09, .11], ss(.66, .7, n2) * ss(.3, .45, back)); }
  const d = lerp(k === 2 ? .45 : .74, 1, e); return [c[0] * d, c[1] * d, c[2] * d]; }));
const koiFin = [finTex([.95, .82, .74], [.98, .95, .9], 13), finTex([.92, .62, .35], [.97, .9, .8], 13), finTex([.36, .27, .14], [.55, .42, .24], 13)];
const koiSpec = k => ({ tex: koiTex[k], fin: koiFin[k], len: 2.9, amp: .2, rough: .32, metal: .08, lip: k === 2 ? 0xa98650 : 0xeec3a4, mouth: [.02, -.05], mr: [.075, .225], barbel: true, eye: [.40, .11, .235, .062, 0xc9a13c],
  sec: [[0, -.05, .05, .06], [.13, -.02, .17, .15], [.4, .02, .31, .255], [.8, .05, .43, .325], [1.2, .05, .47, .33], [1.65, .03, .40, .27], [2.1, .01, .27, .17], [2.5, 0, .165, .085], [2.78, 0, .15, .03], [2.88, 0, .1, .005]],
  fins: [[[.98, .46], [1.08, .74], [1.3, .77], [1.7, .60], [2.12, .42], [2.2, .22], [1.6, .34]], [[2.68, .12], [3.0, .42], [3.42, .60], [3.32, .25], [3.16, 0], [3.32, -.25], [3.42, -.58], [3.0, -.40], [2.68, -.12]], [[1.95, -.24], [2.0, -.5], [2.22, -.62], [2.34, -.4], [2.25, -.17]]],
  pecs: [[.72, -.22, .27, .95, 0], [1.4, -.34, .16, .62, 1]] });
const funaTex = fishBody(27, 24, (u, v, back, e, head) => { let c = mixc([.90, .87, .72], [.62, .57, .36], ss(.15, .5, back)); c = mixc(c, [.24, .26, .15], ss(.55, .95, back)); const d = lerp(.55, 1.04, e) * (.92 + .16 * noise(u * 30, v * 30)); return [c[0] * d, c[1] * d, c[2] * d]; });
const funaSpec = { tex: funaTex, fin: finTex([.42, .41, .26], [.60, .57, .40], 12), len: 1.5, amp: .12, rough: .28, metal: .32, lip: 0x8e8558, mouth: [.015, -.01], mr: [.05, .15], eye: [.235, .075, .125, .05, 0xd8c27a],
  sec: [[0, -.01, .035, .035], [.09, .01, .12, .09], [.26, .03, .24, .145], [.5, .05, .345, .175], [.74, .04, .345, .165], [1.0, .02, .24, .115], [1.24, 0, .125, .055], [1.4, 0, .1, .025], [1.47, 0, .07, .005]],
  fins: [[[.46, .36], [.52, .56], [.66, .58], [.9, .46], [1.1, .32], [1.12, .16], [.8, .28]], [[1.36, .08], [1.55, .27], [1.82, .36], [1.75, .14], [1.68, 0], [1.75, -.14], [1.82, -.34], [1.55, -.25], [1.36, -.08]], [[.98, -.2], [1.0, -.4], [1.14, -.45], [1.22, -.28], [1.18, -.12]]],
  pecs: [[.42, -.14, .15, .5, 0], [.68, -.25, .08, .42, 1]] };

// ============ 亀 ============
function makeTurtle() {
  const o = new THREE.Group();
  const sh = paint(512, 256, (u, v) => { // 甲羅：椎甲板・肋甲板・縁甲板と成長輪
    const b = .5 - .5 * Math.cos(v * 6.2832); let nx, off, lo, hi; if (b > .80) { nx = 5; off = 0; lo = .80; hi = 1.2; } else if (b > .27) { nx = 4; off = .5; lo = .27; hi = .80; } else { nx = 12; off = 0; lo = 0; hi = .27; }
    const x = u * nx + off, fx = Math.abs(x - Math.floor(x) - .5) * 2, fy = Math.abs((b - lo) / (hi - lo) - .5) * 2, wob = noise(u * 22, v * 22) * .08, m = Math.max(fx, fy) + wob, edge = ss(1.0, .9, m), ring = .5 + .5 * Math.sin(m * 26), id = hash(Math.floor(x), nx);
    let c = mixc([.50, .37, .19], [.72, .57, .30], ring * .5 + id * .4); c = mixc([.13, .09, .05], c, edge); const al = ss(.52, .7, noise(u * 7, v * 7)); c = mixc(c, [.27, .33, .13], al * .45); return [...c, edge * (.6 + .3 * ring)]; });
  const shell = mesh(loft([[-1.0, .5, .06, .1], [-.88, .54, .2, .42], [-.6, .60, .40, .66], [-.1, .63, .56, .78], [.4, .60, .52, .78], [.8, .52, .32, .6], [1.02, .44, .12, .3], [1.08, .42, .02, .05]], 36, 50), std({ map: sh.map, bumpMap: sh.bumpMap, bumpScale: 5, roughness: .55 }));
  const plas = mesh(loft([[-.92, .42, .05, .2], [-.6, .37, .12, .5], [.3, .36, .12, .55], [.85, .4, .08, .3], [.98, .42, .02, .1]], 20, 20), std({ color: 0xa88b4c, roughness: .7 }));
  const skin = paint(256, 128, (u, v) => { const n = noise(u * 46, v * 26, 46, 26), l = Math.sin((v + .03 * Math.sin(u * 9)) * 6.283 * 6); let c = mixc([.30, .34, .20], [.50, .52, .32], n); c = mixc(c, [.80, .74, .36], ss(.72, .92, l) * .8); return [...c, n]; }, true);
  const sm = std({ map: skin.map, bumpMap: skin.bumpMap, bumpScale: 4, roughness: .65 }), claw = std({ color: 0x2b2417, roughness: .4 });
  o.add(shell, plas); const legs = [];
  for (const [x, z, s, f] of [[-.62, .52, 1, 0], [-.62, -.52, 1, Math.PI], [.66, .5, 1.08, Math.PI], [.66, -.5, 1.08, 0]]) { const l = new THREE.Group(); const m = mesh(loft([[0, 0, .05, .05], [.08, 0, .15, .13], [.3, 0, .12, .11], [.46, 0, .09, .12], [.6, 0, .06, .15], [.66, 0, .02, .1]], 12, 16), sm); m.rotation.z = -Math.PI / 2; l.add(m); for (let i = 0; i < 4; i++) { const c = mesh(new THREE.ConeGeometry(.022, .12, 5), claw, -.02, -.69, (i - 1.5) * .06); c.rotation.x = Math.PI; l.add(c); } l.position.set(x, .5, z); l.scale.setScalar(s); l.userData = { f, s: x < 0 ? -1 : 1 }; legs.push(l); o.add(l); }
  const tail = mesh(loft([[0, 0, .08, .08], [.2, -.05, .05, .05], [.42, -.14, .01, .01]], 8, 10), sm, .95, .42, 0); o.add(tail);
  const head = new THREE.Group(); head.add(mesh(loft([[0, .035, .03, .035], [.07, .055, .085, .09], [.22, .07, .135, .14], [.42, .05, .155, .165], [.6, .02, .12, .13], [.72, 0, .08, .09]], 20, 26), sm));
  const jaw = new THREE.Group(); jaw.position.set(.42, -.02, 0); jaw.add(mesh(loft([[-.4, 0, .012, .03], [-.33, -.005, .035, .08], [-.18, -.01, .055, .125], [.02, 0, .06, .12], [.1, .01, .02, .05]], 16, 16), std({ color: 0x9a9257, roughness: .6 }))); const inn = mesh(eyeGeo, std({ color: 0x9c4a48, roughness: .5 }), .26, 0, 0); inn.scale.set(.2, .035, .09); head.add(jaw, inn); eyes(head, .17, .1, .115, .042, 0xcfc04e, .55);
  head.scale.setScalar(1.25); const neck = new Tube(20, 14, u => lerp(.2, .13, Math.pow(u, .6)), sm); scene.add(neck.mesh, head);
  return { o, head, neck, ph: 0, extra: [neck.mesh, head], pose(p, dt, sx) {
    this.ph += dt * (g.phase === 'play' || g.phase === 'title' ? 3 : .6); o.position.set(p.bx + sx, p.by - .02 + .03 * Math.abs(Math.sin(this.ph)), 0); o.rotation.z = Math.atan2(g.groundAt(p.bx + .8) - g.groundAt(p.bx - .8), 1.6); o.rotation.y = -.16;
    for (const l of legs) { l.rotation.z = l.userData.s * .55 + .4 * Math.sin(this.ph + l.userData.f); l.rotation.x = l.position.z > 0 ? -.35 : .35; }
    neckPose(this, p, sx, { x: p.rx + .25, y: p.ry }, .74, jaw, .75); } };
}
function neckPose(self, p, sx, root, back, jaw, jawMax) { // 首はつけ根から口のうしろへ。伸びきるほど直線になる
  const dx = p.mx - root.x, dy = p.my - root.y, d = Math.hypot(dx, dy) || 1, k = clamp(p.e, 0, 1); let ux = lerp(-1, dx / d, k), uy = lerp(0, dy / d, k); const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
  const ex = p.mx - ux * back, ey = p.my - uy * back, s = lerp(p.type === 'kamo' ? .55 : .3, d * .25, k);
  const c1 = p.type === 'kamo' ? { x: lerp(root.x - .3, root.x + dx * .3, k), y: lerp(root.y + .25, root.y + dy * .3, k) } : { x: root.x - s, y: root.y };
  const c2 = p.type === 'kamo' ? { x: lerp(ex + .28, ex - ux * s, k), y: lerp(ey - .35, ey - uy * s, k) } : { x: ex - ux * s, y: ey - uy * s };
  const pts = bez(root, c1, c2, { x: ex + ux * .12, y: ey + uy * .12 }, 20); for (const q of pts) q.x += sx; self.neck.update(pts);
  self.head.position.set(p.mx + sx, p.my, 0); self.head.rotation.set(0, 0, Math.atan2(-uy, -ux)); jaw.rotation.z = p.open * jawMax;
}

// ============ カモ（マガモの雄） ============
const feather = (nu, nv, fn) => paint(256, 256, (u, v) => { const s = scale(1 - u, v, nu, nv), b = .5 - .5 * Math.cos(v * 6.2832), c = fn(u, b, s, v), k = lerp(.8, 1.05, ss(0, .4, s)); return [c[0] * k, c[1] * k, c[2] * k, s]; });
function makeDuck() {
  const o = new THREE.Group();
  const bt = feather(16, 26, (u, b) => { const verm = .5 + .5 * Math.sin(u * 190 + 6 * noise(u * 30, b * 30)); let c = mixc([.80, .79, .75], [.60, .58, .54], verm * .7); c = mixc(c, [.44, .37, .30], ss(.62, .85, b)); c = mixc([.36, .17, .10], c, ss(.22, .29, u + .05 * noise(b * 12, 2))); c = mixc(c, [.06, .07, .07], ss(.80, .84, u)); return mixc(c, [.93, .93, .90], ss(.92, .94, u)); });
  const body = mesh(loft([[-.98, .36, .05, .06], [-.85, .36, .27, .26], [-.5, .28, .42, .44], [0, .24, .46, .52], [.5, .27, .40, .46], [.9, .38, .24, .28], [1.2, .52, .10, .15], [1.42, .60, .02, .08]], 28, 48), std({ map: bt.map, bumpMap: bt.bumpMap, bumpScale: 1.6, roughness: .75 }));
  const wt = feather(9, 12, (u, b, s, v) => { let c = mixc([.52, .46, .39], [.34, .28, .23], u); const sp = ss(.5, .54, u) * ss(.76, .72, u) * ss(.36, .42, b) * ss(.70, .64, b); c = mixc(c, [.10, .22, .62], sp); const wh = ss(.46, .5, u) * ss(.54, .5, u) + ss(.72, .76, u) * ss(.8, .76, u); return mixc(c, [.95, .95, .92], wh * ss(.36, .42, b) * ss(.70, .64, b)); });
  const wm = std({ map: wt.map, bumpMap: wt.bumpMap, bumpScale: 2, roughness: .65 });
  o.add(body); for (const k of [1, -1]) { const w = mesh(loft([[-.55, .42, .05, .03], [-.4, .42, .2, .07], [0, .42, .27, .1], [.5, .46, .22, .08], [.95, .56, .1, .05], [1.25, .64, .02, .02]], 18, 26), wm, 0, .02, .43 * k); w.rotation.y = .1 * k; w.rotation.x = -.25 * k; o.add(w); }
  const curl = mesh(new THREE.TorusGeometry(.09, .025, 8, 14, 4), std({ color: 0x0c1110 }), 1.2, .74, 0); o.add(curl);
  const om = std({ color: 0xe8742a, roughness: .5, side: THREE.DoubleSide }), legs = []; const web = fin([[0, .02], [-.16, .13], [-.34, .15], [-.32, .05], [-.40, 0], [-.32, -.05], [-.34, -.15], [-.16, -.13], [0, -.02]]);
  for (const k of [1, -1]) { const l = new THREE.Group(); l.position.set(.3, -.1, .2 * k); const s = mesh(new THREE.CylinderGeometry(.04, .032, .46, 8), om, 0, -.23, 0), f = mesh(web, om, 0, -.46, 0); f.rotation.x = -Math.PI / 2 + .5; f.scale.setScalar(1.15); l.add(s, f); l.userData.k = k; legs.push(l); o.add(l); }
  const green = (u, b) => mixc([.02, .20, .13], [.05, .42, .26], .5 + .5 * Math.sin(b * 5 + u * 4)); const ht = feather(22, 26, green);
  const hm = std({ map: ht.map, bumpMap: ht.bumpMap, bumpScale: 1, roughness: .28, metalness: .35 }), head = new THREE.Group();
  head.add(mesh(loft([[.36, .02, .07, .07], [.42, .05, .15, .13], [.56, .09, .225, .185], [.74, .09, .235, .19], [.9, .03, .18, .15], [1.0, -.02, .12, .11]], 22, 26), hm));
  const bm = std({ color: 0xd9b43a, roughness: .38 }); head.add(mesh(loft([[0, .0, .012, .05], [.05, .01, .025, .1], [.2, .02, .035, .1], [.36, .06, .075, .085], [.46, .09, .1, .075]], 16, 20), bm)); const nail = mesh(eyeGeo, std({ color: 0x1b1a14 }), .03, .012, 0); nail.scale.set(.035, .02, .035); head.add(nail);
  const jaw = new THREE.Group(); jaw.position.set(.42, 0, 0); jaw.add(mesh(loft([[-.40, -.01, .01, .05], [-.34, -.015, .02, .085], [-.12, -.02, .03, .08], [.04, 0, .04, .07]], 14, 14), std({ color: 0xb98f2c, roughness: .4 }))); head.add(jaw); eyes(head, .56, .13, .165, .038, 0x2a1408, .8);
  const nt = paint(128, 16, (u, v) => { let c = green(u, v); c = mixc([.94, .94, .91], c, ss(.33, .36, u)); c = mixc([.36, .17, .10], c, ss(.22, .25, u)); return [...c, .5]; });
  const neck = new Tube(20, 14, u => lerp(.24, .125, ss(0, .6, u)), std({ map: nt.map, roughness: .4, metalness: .15 })); scene.add(neck.mesh, head);
  return { o, head, neck, ph: 0, extra: [neck.mesh, head], pose(p, dt, sx) {
    this.ph += dt * 5; const dip = clamp(p.e, 0, 1); o.position.set(p.bx + sx, p.by + .03 * Math.sin(this.ph * .5) - .05 * dip, 0); o.rotation.set(0, -.14, .30 * dip + .02 * Math.sin(this.ph * .4));
    for (const l of legs) l.rotation.z = .25 + .65 * Math.sin(this.ph + (l.userData.k > 0 ? 0 : Math.PI));
    neckPose(this, p, sx, { x: p.rx + .16, y: p.ry - .05 - .22 * dip }, .78, jaw, .42); } };
}

// ============ カワセミ ============
function makeKingfisher() {
  const o = new THREE.Group(), inn = new THREE.Group(); o.add(inn);
  const bt = feather(16, 24, (u, b, s, v) => { let c = mixc([.90, .47, .14], [.03, .42, .60], ss(.44, .52, b)); c = mixc(c, [.13, .78, .88], ss(.90, .97, b) * ss(.32, .4, u)); const spot = ss(.5, .7, s) * ss(.55, .65, b) * ss(.4, .3, u); c = mixc(c, [.45, .88, .95], spot * .7); const ch = Math.exp(-Math.pow((u - .27) * 22, 2)) * Math.exp(-Math.pow((b - .42) * 7, 2)); c = mixc(c, [.97, .96, .92], ch); const th = ss(.3, .1, u) * ss(.24, .16, b); return mixc(c, [.97, .95, .9], th); });
  const x0 = .78; inn.add(mesh(loft([[x0 - .06, 0, .05, .045], [x0, .02, .13, .11], [x0 + .2, .05, .215, .18], [x0 + .4, .03, .205, .18], [x0 + .62, -.02, .235, .20], [x0 + .9, -.03, .22, .18], [x0 + 1.15, 0, .12, .1], [x0 + 1.32, .02, .04, .05]], 26, 44), std({ map: bt.map, bumpMap: bt.bumpMap, bumpScale: 1.4, roughness: .42, metalness: .08 })));
  const bk = std({ color: 0x14161a, roughness: .28 }), up = mesh(loft([[0, 0, .008, .008], [.3, .012, .03, .028], [.78, .03, .062, .055], [.86, .03, .05, .05]], 12, 14), bk), jaw = new THREE.Group(); jaw.position.set(.8, 0, 0); jaw.add(mesh(loft([[-.79, -.005, .008, .008], [-.45, -.012, .024, .024], [0, -.02, .045, .05]], 10, 12), std({ color: 0x2a1c18, roughness: .35 }))); inn.add(up, jaw);
  eyes(inn, x0 + .12, .065, .128, .042, 0x1a0d08, .8);
  const ft = paint(256, 128, (u, v) => { const f = .5 + .5 * Math.sin((u * 13 + v * 1.4) * 6.283), k = .72 + .32 * f; let c = mixc([.03, .33, .50], [.06, .55, .68], ss(.35, .95, v)); const d = ss(.35, .7, scale(u, v, 12, 9)) * ss(.55, .75, v); c = mixc(c, [.5, .9, .97], d * .6); return [c[0] * k, c[1] * k, c[2] * k, f]; });
  const wm = std({ map: ft.map, side: THREE.DoubleSide, roughness: .45 }), wings = [];
  for (const k of [1, -1]) { const w = new THREE.Group(); const m = mesh(fin([[0, .02], [-.18, .42], [-.10, .95], [.16, 1.36], [.32, 1.12], [.46, .72], [.56, .3], [.5, 0]], 14), wm); w.add(m); w.position.set(x0 + .5, .1, .12 * k); w.userData.k = k; wings.push(w); inn.add(w); }
  const tail = mesh(fin([[0, .05], [.42, .1], [.44, -.1], [0, -.05]]), wm, x0 + 1.2, .02, 0); tail.rotation.x = -Math.PI / 2 + .2; inn.add(tail);
  return { o, ph: 0, extra: [], pose(p, dt, sx) {
    this.ph += dt; let dx = p.dx, dy = p.dy, fold = 0; const s = p.dx < 0 ? 1 : -1; let y = p.my, x = p.mx;
    if (p.st === 'wait') y += 6; else if (p.st === 'warn') { const k = smooth(p.st_t / (p.warn * .5)); y += 4 * (1 - k); const a = smooth((p.st_t / p.warn - .7) / .3); dx = lerp(-s * .85, p.dx, a); dy = lerp(-.35, p.dy, a); fold = a; } else if (p.st === 'dive') fold = 1; else { const l = Math.hypot(p.vx, p.vy) || 1; dx = p.vx / l; dy = p.vy / l; fold = p.my < 0 ? .75 : .1; if (g.eater && g.eater.p === p) { dx = -s * .8; dy = .35; } }
    o.position.set(x + sx, y, 0); o.scale.set(s * .84, .84, .84); o.rotation.z = s > 0 ? Math.atan2(-dy, -dx) : Math.atan2(dy, dx);
    const fl = Math.sin(this.ph * 38) * .95; for (const w of wings) { const k = w.userData.k; w.rotation.set(0, 0, 0); w.rotation.order = 'ZXY'; w.rotation.x = k * lerp(.45 + fl * .9, 1.45, fold); w.rotation.z = lerp(0, -1.25, fold); w.scale.y = lerp(1, .72, fold); }
    jaw.rotation.z = p.open * .3; } };
}

// 使い回し（作り直さない）
const pools = { koi: [0, 1, 2].map(k => { const a = []; a.mk = () => makeFish(koiSpec(k)); return a; }), funa: [], kame: [], kamo: [], kawasemi: [] };
pools.funa.mk = () => makeFish(funaSpec); pools.kame.mk = makeTurtle; pools.kamo.mk = makeDuck; pools.kawasemi.mk = makeKingfisher;
const poolOf = p => p.type === 'koi' ? pools.koi[p.kind] : pools[p.type], views = new Map();
const show = (m, v) => { m.o.visible = v; (m.extra || []).forEach(e => e.visible = v); };
function build(pool) { const m = pool.mk(); scene.add(m.o); show(m, false); pool.push(m); return m; }
for (const k of pools.koi) build(k); for (let i = 0; i < 4; i++) build(pools.funa); build(pools.kame); build(pools.kamo); build(pools.kawasemi);

// 予告：「！」と、カワセミの影・軌道
const bang = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 128; const x = c.getContext('2d'); x.lineJoin = 'round'; x.lineWidth = 14; x.strokeStyle = '#5a1208'; x.fillStyle = '#ffdf5a'; const d = () => { x.beginPath(); x.moveTo(18, 14); x.lineTo(46, 14); x.lineTo(38, 78); x.lineTo(26, 78); x.closePath(); }; const e = () => { x.beginPath(); x.arc(32, 102, 11, 0, 7); }; d(); x.stroke(); e(); x.stroke(); d(); x.fill(); e(); x.fill(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const bangs = Array.from({ length: 5 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: bang, transparent: true, depthTest: false, toneMapped: false })); s.renderOrder = 20; s.visible = false; scene.add(s); return s; });
const tele = { uK: { value: 0 }, uL: { value: 5 }, uT: U.uT };
const beam = mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: tele, transparent: true, depthWrite: false, depthTest: false, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: 'varying vec2 vUv; uniform float uK,uL,uT; void main(){ float x=vUv.x*uL; float e=abs(vUv.y-.5)*2.; float a=.20*smoothstep(1.,.75,e); float d=smoothstep(.42,.5,abs(fract(x*1.5-uT*2.6)-.5)+.12)*step(e,.22); a=max(a,d*.95); a=max(a,.6*smoothstep(.78,.9,e)*smoothstep(1.,.92,e)); a*=step(vUv.x,uK*1.02); gl_FragColor=vec4(mix(vec3(1.,.36,.22),vec3(1.,.86,.42),d),a); }' }));
beam.renderOrder = 15; beam.visible = false; scene.add(beam);
const shadow = mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshBasicMaterial({ color: 0x06201f, transparent: true, opacity: .6, depthWrite: false })); shadow.renderOrder = 4; shadow.visible = false; scene.add(shadow);

// ダイブの波紋：水面に広がる輪を2つだけ使い回す
const rings = [0, .16].map(dl => { const m = mesh(new THREE.RingGeometry(.86, 1, 40), new THREE.MeshBasicMaterial({ color: 0xf6fff4, transparent: true, depthWrite: false, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.renderOrder = 6; m.visible = false; m.userData = { dl, t: 9 }; scene.add(m); return m; });
function ripple(x) { for (const m of rings) { m.userData.t = -m.userData.dl; m.position.set(x + g.scroll(), .05, .5); } }
function stepRings(dt) { for (const m of rings) { const t = m.userData.t += dt, k = t / .9; m.visible = k > 0 && k < 1; if (m.visible) { m.scale.setScalar(.2 + 1.9 * Math.sqrt(k)); m.material.opacity = .85 * (1 - k); } } }

// ============ 音（すべて合成。鳴らす時刻と出力先は引数） ============
let nbuf = null;
function noiseBuf(c) { if (nbuf && nbuf.sampleRate === c.sampleRate) return nbuf; const b = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0); let s = 1; for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823 - 1; } return nbuf = b; }
function renderSfx(c, name, args, t, out) {
  out = out || c.destination;
  const tone = (ty, f0, f1, v, d, dl = 0) => { const o = c.createOscillator(), q = c.createGain(); o.type = ty; o.frequency.setValueAtTime(f0, t + dl); o.frequency.exponentialRampToValueAtTime(f1, t + dl + d); q.gain.setValueAtTime(.0001, t + dl); q.gain.exponentialRampToValueAtTime(v, t + dl + .008); q.gain.exponentialRampToValueAtTime(.0001, t + dl + d); o.connect(q).connect(out); o.start(t + dl); o.stop(t + dl + d + .02); };
  const ns = (ty, f0, f1, v, d, dl = 0, Q = 1) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), q = c.createGain(); s.buffer = noiseBuf(c); s.loop = true; f.type = ty; f.Q.value = Q; f.frequency.setValueAtTime(f0, t + dl); f.frequency.exponentialRampToValueAtTime(f1, t + dl + d); q.gain.setValueAtTime(.0001, t + dl); q.gain.exponentialRampToValueAtTime(v, t + dl + .015); q.gain.exponentialRampToValueAtTime(.0001, t + dl + d); s.connect(f).connect(q).connect(out); s.start(t + dl); s.stop(t + dl + d + .02); };
  switch (name) {
    case 'start': ns('lowpass', 1800, 300, .4, .5); tone('sine', 300, 760, .15, .14); tone('sine', 420, 980, .12, .12, .12); break;
    case 'pluck': tone('triangle', args[0], args[0] * .995, args[1], .55); tone('sine', args[0] * 2, args[0] * 2, args[1] * .3, .2); break;
    case 'bass': tone('sine', args[0], args[0] * .98, .13, .5); break;
    case 'bub': tone('sine', args[0], args[0] * 1.9, .05, .07); break;
    case 'warn': if (args[0] === 'kawasemi') { tone('sine', 3300, 3900, .14, .09); tone('sine', 3400, 4000, .14, .09, .13); tone('sine', 3300, 3900, .12, .09, .26); } else if (args[0] === 'kamo') { tone('sawtooth', 340, 210, .11, .12); tone('sawtooth', 320, 200, .1, .12, .16); } else if (args[0] === 'kame') { tone('square', 120, 95, .1, .14); tone('square', 150, 110, .09, .14, .16); } else { tone('triangle', 190, 270, .24, .14); tone('triangle', 190, 270, .24, .14, .2); } break;
    case 'rush': ns('bandpass', 300, 1100, .55, .4, 0, .8); tone('sine', 90, 50, .4, .35); break;
    case 'suck': ns('bandpass', 260, 900, .22, .5, 0, 3); break;
    case 'bite': ns('bandpass', 700, 200, .5, .2); tone('square', 180, 70, .14, .09, .16); break;
    case 'dive': ns('highpass', 900, 3500, .22, .22); break;
    case 'splash': ns('lowpass', 5200, 420, .55, .5); break;
    case 'dodge': tone('sine', 620, 940, .16, .09); tone('sine', 930, 1400, .12, .12, .07); break;
    case 'eaten': ns('lowpass', 900, 120, .8, .3); tone('sine', 220, 42, .6, .45); tone('sine', 240, 620, .3, .1, .75); tone('sine', 190, 480, .25, .1, .95); break;
    case 'over': [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f * .98, .2, .4, i * .19)); break;
    case 'clear': [523, 659, 784, 1047, 1319].forEach((f, i) => tone('triangle', f, f, .22, .5, i * .11)); break;
    case 'result': [523, 659, 784, 1047].forEach(f => tone('triangle', f, f, .12, 1.3)); break;
  }
}
let actx = null, master = null, amb = null, sound = true, capture = false, queue = [];
function unlock() {
  try {
    if (!actx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; actx = new A(); master = actx.createGain(); master.gain.value = sound ? .8 : 0; const cp = actx.createDynamicsCompressor(); master.connect(cp).connect(actx.destination); const s = actx.createBufferSource(), f = actx.createBiquadFilter(); amb = actx.createGain(); s.buffer = noiseBuf(actx); s.loop = true; f.type = 'lowpass'; f.frequency.value = 230; amb.gain.value = .16; s.connect(f).connect(amb).connect(master); s.start(); }
    if (actx.state !== 'running') actx.resume();
  } catch (e) { actx = null; }
}
function sfx(name, ...args) { if (capture) { queue.push({ name, args }); return; } if (!actx || actx.state !== 'running') return; renderSfx(actx, name, args, actx.currentTime + .005, master); }
// BGM：ゲーム内の時間で刻む静かな五音音階。進むほど速くなる
let beatT = 0, beat = 0; const SC = [294, 330, 392, 440, 494, 587, 659, 784], ML = [0, 2, 4, -1, 3, -1, 2, 1, 4, -1, 5, 4, 2, -1, 1, -1], BS = [147, 147, 110, 98];
function music(dt) { if (g.phase !== 'play') return; beatT -= dt; if (beatT > 0) return; beatT += lerp(.27, .19, g.level()); const i = beat++, n = ML[i % 16]; if (n >= 0) sfx('pluck', SC[(n + (Math.floor(i / 16) % 2 ? 1 : 0)) % 8], .055); if (i % 4 === 0) sfx('bass', BS[Math.floor(i / 4) % 4]); if (Math.random() < .08) sfx('bub', 380 + Math.random() * 500); }

// ============ 画面 ============
const NAME = { koi: '鯉', funa: 'フナ', kame: '亀', kamo: 'カモ', kawasemi: 'カワセミ' };
const HINT = { funa: 'フナ：口で吸い寄せる。水深をずらせ', koi: '鯉：水深を合わせて突進。「！」のあとに逃げろ', kame: '亀：底から首が伸びる。底を離れろ', kamo: 'カモ：水面から首を突っ込む。深く潜れ', kawasemi: 'カワセミ：赤い線にそって急降下。線から離れろ' };
const WHY = { koi: '鯉は水深を合わせてから一直線に突進する。「！」が出たら上下へ大きく逃げよう。', funa: 'フナは口の前のものを吸い込む。早めに水深をずらそう。', kame: '亀の首は底から長く伸びる。近くでは底から離れよう。', kamo: 'カモは水面近くを狙う。真下を通るときは深く潜ろう。', kawasemi: 'カワセミは予告線の上だけを飛ぶ。線から体ごと離れよう。' };
let events = [], hintT = 0, shake = 0, W = 0, H = 0;
const ui = () => { $('title').classList.toggle('on', g.phase === 'title'); $('end').classList.toggle('on', g.phase === 'over' || g.phase === 'result'); $('hud').style.opacity = g.phase === 'play' || g.phase === 'clear' ? 1 : 0; $('snd').classList.toggle('on', g.phase === 'title' || g.phase === 'over' || g.phase === 'result'); };
function toScreen(x, y) { const v = new THREE.Vector3(x + g.scroll(), y, 0).project(cam); return [(v.x + 1) / 2 * 100, (1 - v.y) / 2 * 100]; }
function floatText(s, x, y) { const e = document.createElement('span'), [a, b] = toScreen(x, y); e.textContent = s; e.style.left = clamp(a, 12, 88) + '%'; e.style.top = b + '%'; e.addEventListener('animationend', () => e.remove()); $('float').append(e); }
function splash(x) { for (let i = 0; i < 26; i++) drops.add(x + g.scroll() + (Math.random() - .5) * .5, .1, .5, (Math.random() - .5) * 3.4, 1.5 + Math.random() * 3.6, .9, -10); for (let i = 0; i < 12; i++) bub.add(x + g.scroll() + (Math.random() - .5) * .7, -.4 - Math.random() * 1.6, .3, (Math.random() - .5), .8 + Math.random(), 2); }
function onEvent(e) {
  events.push(e);
  if (e.type === 'start') { sfx('start'); ui(); $('float').textContent = ''; hint('', 0); }
  if (e.type === 'leap') sfx('dive');
  if (e.type === 'plunge') { sfx('splash'); splash(e.x); ripple(e.x); shake = Math.max(shake, .08); }
  if (e.type === 'swim') { ui(); hint('向こう岸まで' + CFG.goal + 'm。ドラッグで泳げ', 2.4); beat = 0; beatT = .4; }
  if (e.type === 'first') hint(HINT[e.pred], 3);
  if (e.type === 'warn') sfx('warn', e.pred);
  if (e.type === 'suck') sfx('suck');
  if (e.type === 'rush') { sfx('rush'); shake = .1; }
  if (e.type === 'strike') { if (e.pred === 'kame' || e.pred === 'kamo') sfx('bite'); if (e.pred === 'kawasemi') sfx('dive'); if (e.pred === 'kamo') splash(e.x); }
  if (e.type === 'splash') { sfx('splash'); splash(e.x); shake = Math.max(shake, .12); }
  if (e.type === 'dodge') { sfx('dodge'); floatText('回避！', e.x, e.y + .5); const n = $('nv'); n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop'); }
  if (e.type === 'eaten') { ui(); sfx('eaten'); shake = .3; hint('', 0); for (let i = 0; i < 16; i++) bub.add(g.eater.p.mx + g.scroll() + (Math.random() - .5) * .6, g.eater.p.my + (Math.random() - .5) * .6, .5, (Math.random() - .5) * 2, Math.random() * 1.6, 2); }
  if (e.type === 'clear') { sfx('clear'); hint('', 0); }
  if (e.type === 'over' || e.type === 'result') {
    const c = e.type === 'result'; sfx(c ? 'result' : 'over'); $('end').classList.toggle('clear', c);
    $('eh').textContent = c ? '渡りきった！' : NAME[e.pred] + 'に食べられた'; $('ew').textContent = c ? '向こう岸の土は、やわらかい。' : WHY[e.pred];
    $('ed').textContent = g.distText(); $('en').textContent = g.dodges; $('bRetry').textContent = c ? 'もう一度渡る' : 'もう一度泳ぐ'; ui();
  }
}
function hint(s, t) { hintT = t; if (s) $('hint').textContent = s; $('hint').classList.toggle('on', t > 0); }
let slow = 1;
function update(dt) {
  // 食べられた瞬間は、どの口に触れたか見えるように一瞬だけスローにする
  slow = g.phase === 'eaten' && g.pt < .16 ? .28 : 1; const d = dt * slow;
  g.update(d); U.uT.value += d; music(d);
  const ev = g.events; g.events = []; ev.forEach(onEvent);
  if (hintT > 0 && (hintT -= dt) <= 0) $('hint').classList.remove('on');
  shake = Math.max(0, shake - dt * .8);
  const sx = g.scroll();
  for (const p of g.preds) {
    if (p.type === 'funa' && p.suck > 0 && g.phase === 'play' && Math.random() < dt * 60) { const a = Math.PI + (Math.random() - .5) * 1.5, r = .8 + Math.random() * 1.2, l = .4; suck.add(p.mx + sx + Math.cos(a) * r, p.my + Math.sin(a) * r, .2, -Math.cos(a) * r / l - p.spd * .5, -Math.sin(a) * r / l, l); }
    if (p.type === 'koi' && p.st === 'rush' && Math.random() < dt * 50) bub.add(p.mx + sx + .4 + Math.random() * 2, p.my + (Math.random() - .5) * .7, .3, 1, .8 + Math.random(), 1.4);
  }
  if (Math.random() < dt * 1.1) { const x = sx + (Math.random() - .5) * 8; bub.add(x, gY(x, -1) + .1, -1 + Math.random(), 0, 1.1 + Math.random() * .7, 12); }
  bub.step(d); drops.step(d); suck.step(d); stepRings(d);
  animate(d);
}
let zoom = 0; const fc = { x: 0, y: CAM_Y };
function animate(dt) {
  const sx = g.scroll();
  U.uProg.value = g.dist / CFG.goal; follow.position.x = sx; U.uX.value = sx;
  // カメラ：捕食シーンと上陸で寄る
  let tz = 0, fx = 0, fy = CAM_Y;
  if (g.eater && (g.phase === 'eaten' || g.phase === 'over')) { tz = .42; fx = clamp(g.eater.p.mx + (g.eater.p.type === 'koi' ? .9 : .4), -1.7, 1.7); fy = clamp(g.eater.p.my, -7.4, .4); }
  if (g.phase === 'clear' || g.phase === 'result') { tz = .34; fx = 2.3; fy = -.9; }
  // ダイブ：踏み切りで少しだけ寄り、着水までに戻す
  if (g.phase === 'dive') { const D = CFG.dive, b = smooth(g.pt / .4) * (1 - smooth((g.pt - D.leap) / .75)); tz = .3 * b; fx = -1.1 * b; fy = lerp(CAM_Y, -1.6, b); }
  const k = g.phase === 'play' && g.pt < .5 ? 1 - Math.exp(-dt * 12) : g.phase === 'play' || g.phase === 'title' || g.phase === 'dive' ? 1 : 1 - Math.exp(-dt * (g.phase === 'eaten' ? 7 : 2)); zoom = lerp(zoom, tz, k); fc.x = lerp(fc.x, fx, k); fc.y = lerp(fc.y, fy, k);
  const q = Math.sin(U.uT.value * 71) * shake * .4, q2 = Math.sin(U.uT.value * 57 + 1) * shake * .4;
  cam.position.set(sx + fc.x + q, fc.y + q2, CAM_Z * (1 - zoom)); sun.position.set(sx - 5, 12, 9); sun.target.position.set(sx, 0, 0);
  // ちり
  for (let i = 0; i < 150; i++) { const s = siltP[i]; silt.p[i * 3] = sx - 7 + ((((s[0] - sx * .9) % 14) + 14) % 14); silt.p[i * 3 + 1] = s[1] + .25 * Math.sin(U.uT.value * .5 + s[3]); silt.p[i * 3 + 2] = s[2]; } silt.a.needsUpdate = true;
  // ミミズ
  const pts = g.wormShape(WN), kf = g.eater && g.eater.p.type === 'kawasemi'; let any = false; for (const p of pts) { p.x += sx; if (!p.in) any = true; }
  const z = g.worm.out * 1.05; worm.mesh.visible = any && !(g.phase === 'over' && !kf);
  worm.update(pts, u => z + .1 * Math.sin(U.uT.value * 8 - u * 8) * (1 - g.worm.out), (u, p) => p.in ? .02 : 1 + .07 * Math.sin(U.uT.value * 11 - u * 24));
  // 捕食者
  const used = new Set(); let bi = 0; beam.visible = shadow.visible = false; bangs.forEach(b => b.visible = false);
  for (const p of g.preds) {
    let v = views.get(p); if (!v) { const pool = poolOf(p); v = pool.find(m => !m.busy) || build(pool); v.busy = true; views.set(p, v); } used.add(p); show(v, true);
    if (p.type === 'koi' || p.type === 'funa') { const rush = p.st === 'rush'; v.o.position.set(p.mx + sx, p.my, 0); v.pose(p, dt, p.type === 'koi' ? (rush ? 20 : 7) : 11); v.fu.uAmp.value = v.sp.amp * (rush ? 1.5 : 1); v.o.rotation.z = p.type === 'koi' && p.st === 'aim' ? clamp((g.worm.y - p.my) * -.18, -.25, .25) : 0; }
    else v.pose(p, dt, sx);
    if (g.phase === 'play' && ((p.type === 'koi' && (p.st === 'aim' || p.st === 'lock')) || ((p.type === 'kame' || p.type === 'kamo') && p.st === 'warn')) && bi < 5) { const b = bangs[bi++], s = .55 + .4 * Math.max(0, 1 - p.st_t * 6) + .05 * Math.sin(p.t * 22); b.visible = true; b.scale.set(s * .62, s * 1.24, 1); b.position.set(Math.min(3.3, p.mx + .45) + sx, p.my + (p.type === 'kamo' ? .75 : .95), 1); }
    if (p.type === 'kawasemi' && (p.st === 'warn' || p.st === 'dive') && g.phase === 'play') {
      const a = Math.atan2(p.dy, p.dx); beam.visible = true; beam.position.set((p.sx + p.ex) / 2 + sx, (p.sy + p.ey) / 2, .7); beam.scale.set(p.len, CFG.kawasemi.r * 2 + .1, 1); beam.rotation.z = a; tele.uL.value = p.len; tele.uK.value = p.st === 'warn' ? smooth(p.st_t / .3) : 1;
      shadow.visible = true; const kx = p.sx + p.dx * (p.sy / -p.dy), gk = p.st === 'warn' ? smooth(p.st_t / p.warn) : 1; shadow.position.set(kx + sx, -.12, .9); shadow.scale.set(lerp(1.3, .6, gk), lerp(.2, .13, gk), 1); shadow.material.opacity = lerp(.25, .75, gk);
    }
  }
  for (const [p, v] of views) if (!used.has(p)) { show(v, false); v.busy = false; views.delete(p); }
  const dt2 = g.distText(); if ($('dv').textContent !== dt2) { $('dv').textContent = dt2; $('fill').style.transform = `scaleX(${g.dist / CFG.goal})`; } const nd = String(g.dodges); if ($('nv').textContent !== nd) $('nv').textContent = nd;
}
function draw() { renderer.render(scene, cam); }
function resize() { const r = stage.getBoundingClientRect(); if (r.width === W && r.height === H || !r.width) return; W = r.width; H = r.height; renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
$('gv').textContent = `/ ${CFG.goal.toFixed(1)}m`;

// ============ 操作（ドラッグした分だけ動く。指でミミズを隠さない） ============
let last = null; const GAIN = 1.35;
// ダイブ中のタップ・ドラッグは演出を省く（開始ボタンの二度押しで省かれないよう、最初の一瞬は受けない）
function skipDive() { return g.phase === 'dive' && g.pt >= CFG.dive.skipFrom && g.skipDive(); }
function touchDown(x, y) { last = [x, y]; skipDive(); }
function touchMove(x, y) { if (!last) return; if (g.phase === 'dive') { if (Math.hypot(x - last[0], y - last[1]) < 6 || !skipDive()) return; } const s = VIEW_H / H * GAIN; g.drag((x - last[0]) * s, -(y - last[1]) * s); last = [x, y]; }
function touchUp() { last = null; }
let pid = null; const loc = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
stage.addEventListener('pointerdown', e => { unlock(); if (pid !== null || e.target.closest('button')) return; pid = e.pointerId; try { stage.setPointerCapture(pid); } catch (_) {} touchDown(...loc(e)); });
stage.addEventListener('pointermove', e => { if (e.pointerId === pid) touchMove(...loc(e)); });
for (const t of ['pointerup', 'pointercancel']) stage.addEventListener(t, e => { if (e.pointerId === pid) { pid = null; touchUp(); } });
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
document.addEventListener('contextmenu', e => e.preventDefault());
const keys = {}; const kd = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
addEventListener('keydown', e => { if (kd[e.key]) { if (!e.repeat) skipDive(); keys[e.key] = 1; e.preventDefault(); } }); addEventListener('keyup', e => { delete keys[e.key]; });
function start() { unlock(); last = null; g.start(); }
function toTitle() { g.toTitle(); ui(); }
$('bStart').onclick = start; $('bRetry').onclick = start; $('back').onclick = toTitle;
$('snd').onclick = () => { unlock(); sound = !sound; if (master) master.gain.value = sound ? .8 : 0; $('snd').textContent = sound ? '音 入' : '音 切'; $('snd').setAttribute('aria-pressed', sound); };
document.addEventListener('visibilitychange', () => { if (!actx) return; if (document.hidden) actx.suspend(); else actx.resume(); });

let manual = /[?&]hold/.test(location.search), prev = 0;
function tick(dt) { for (const k in keys) g.drag(kd[k][0] * dt * 6, kd[k][1] * dt * 6); update(dt); }
function loop(now) { const dt = Math.min(.05, (now - prev) / 1000 || 0); prev = now; if (!manual) { tick(dt); draw(); } requestAnimationFrame(loop); }
// 初回の出現で止まらないよう、全員のシェーダーとテクスチャを先に用意する
for (const m of [].concat(...pools.koi, pools.funa, pools.kame, pools.kamo, pools.kawasemi)) show(m, true); beam.visible = shadow.visible = bangs[0].visible = rings[0].visible = true; draw(); rings[0].visible = false;
for (const m of [].concat(...pools.koi, pools.funa, pools.kame, pools.kamo, pools.kawasemi)) show(m, false);
g.update(.4); ui(); update(1 / 60); draw(); requestAnimationFrame(loop);

if (/[?&](debug|promo)/.test(location.search)) window.__game = {
  manual(on) { manual = on; }, step(dt) { tick(dt); draw(); }, start, toTitle, skipDive: () => g.skipDive(), touchDown, touchMove, touchUp,
  state: () => ({ phase: g.phase, dist: g.dist, dodges: g.dodges, distText: g.distText(), worm: { x: g.worm.x, y: g.worm.y }, eater: g.eater && g.eater.p.type, preds: g.preds.map(p => ({ type: p.type, st: p.st, x: p.mx, y: p.my })) }),
  drainEvents() { const e = events; events = []; return e; },
  audio: { capture(on) { capture = on; }, drain() { const q = queue; queue = []; return q; }, render: renderSfx },
  skip(dt) { tick(dt); }, raw: g, info: () => renderer.info.render, glError: () => renderer.getContext().getError(),
};
})();
