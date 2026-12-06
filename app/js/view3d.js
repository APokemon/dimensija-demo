// 3D preview: the cornice swept along the top of the walls of a small room. The room shape
// (scene) is a wall outline on the floor plan: a single inner corner, two inner corners, a wall
// with a chimney-breast style protrusion (inner and outer corners) or a round room.
// Scene units are metres; the profile is given in millimetres.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { polyArea, raySeg } from './geometry.js';
import { ornamentMeshes } from './orn3d.js';

const MM = 0.001;
const ROOM_H = 2.7;       // ceiling height
const FOV = 38;           // camera lens (vertical, degrees)

export const WALL_COLORS = { white: '#f1eee8', sand: '#e6dccd', grey: '#c5c6c3', sage: '#b7c2ae', navy: '#36414f' };
export const LED_COLORS = { 2700: '#ffb873', 4000: '#ffdcb5', 6000: '#eef1ff' };

// ---------- scenes ----------
// path: wall outline in plan (x, z), walked so that the room is on the left-hand side
// (inward normal = (-dz, dx)). The cornice follows it, mitred at every corner.
// a wall that curves away from the room: a half-circle recess of radius r starting at x0 on the wall z = 0
const recess = (x0, r, n) => Array.from({ length: n + 1 }, (_, i) => { const a = Math.PI + (i / n) * Math.PI; return [x0 + r + r * Math.cos(a), r * Math.sin(a)]; });
const R_ROUND = 0.75, X_ROUND = 0.8;

export const SCENES = {
  corner: {
    path: [[0, 3.2], [0, 0], [3.2, 0]],
    box: [0, 0, 3.2, 3.2],
    sunDir: [2.75, -1.23, 0.65], fillDir: [1.05, -1.88, 2.45],
    azimuth: [0.06, Math.PI / 2 - 0.06], maxDist: 3.2,
    view: (k, t) => ({ target: [0.06 * k, t, 0.06 * k], cam: [0.06 * k + 0.44 * k, t - 0.2 * k, 0.06 * k + 0.52 * k] }),
  },
  two: {
    path: [[0, 3.2], [0, 0], [2.4, 0], [2.4, 3.2]],
    box: [0, 0, 2.4, 3.2],
    sunDir: [0.35, -0.55, 1], fillDir: [-0.8, -0.5, 0.7], fill: 0.95,
    maxDist: 3.2,
    // step back until both corners fit the screen width; on narrow screens use a wider lens
    view: (k, t, aspect) => {
      const half = 1.55, maxD = 2.3;
      const tanV = Math.tan((FOV / 2) * Math.PI / 180);
      let d = half / (tanV * aspect), fov = FOV;
      if (d > maxD) { d = maxD; fov = (2 * Math.atan(half / maxD / aspect) * 180) / Math.PI; }
      d = Math.max(1.6, d);
      return { target: [1.2, t - 0.22, 0], cam: [1.2, t - 0.22 - d * 0.3, d], fov };
    },
  },
  outer: {
    path: [[0, 3.2], [0, 0], [0.9, 0], [0.9, 0.42], [1.6, 0.42], [1.6, 0], [3.2, 0]],
    box: [0, 0, 3.2, 3.2],
    keepOut: [0.85, -1, 1.65, 0.5],
    sunDir: [0.7, -0.55, 1], fillDir: [-0.5, -0.7, 1],
    maxDist: 4.2,
    view: (k, t) => ({ target: [1.15, t - 0.05, 0.35], cam: [1.15 + 0.85 * k + 0.35, t - 0.42 * k - 0.1, 0.35 + 0.95 * k + 0.4] }),
  },
  // straight wall, a rounded recess (the wall curves away from the room), straight wall again
  round: {
    path: [[0, 3.2], [0, 0], ...recess(X_ROUND, R_ROUND, 72), [3.4, 0]], smooth: true,
    box: [0, -R_ROUND, 3.4, 3.2],
    sunDir: [0.6, -0.6, 1], fillDir: [-0.5, -0.7, 0.8],
    maxDist: 3.6,
    view: (k, t) => ({ target: [X_ROUND + R_ROUND, t - 0.25, -0.15], cam: [X_ROUND + R_ROUND + 0.2, t - 0.75 - 0.2 * k, 2.6] }),
  },
  // the two-corner room with a window in the middle wall; the curtain-rail cornice hangs curtains on it
  window: {
    path: [[0, 3.2], [0, 0], [2.4, 0], [2.4, 3.2]],
    box: [0, 0, 2.4, 3.2],
    window: { seg: 1, width: 1.2 },
    sunDir: [0.35, -0.55, 1], fillDir: [-0.8, -0.5, 0.7], fill: 0.95,
    maxDist: 3.2,
    view: (k, t, aspect) => {
      const half = 1.55, maxD = 2.6;
      const tanV = Math.tan((FOV / 2) * Math.PI / 180);
      let d = half / (tanV * aspect), fov = FOV;
      if (d > maxD) { d = maxD; fov = (2 * Math.atan(half / maxD / aspect) * 180) / Math.PI; }
      d = Math.max(1.9, d);
      // aim at the cornice (zooming goes to the product); the low camera still shows the window below
      return { target: [1.2, t - 0.15, 0], cam: [1.2, t - 0.15 - d * 0.42, d], fov };
    },
  },
};
export const SCENE_ORDER = ['outer', 'round', 'window'];

// Per-vertex frames of a wall outline: position, mitre vector (offset by d metres from the wall
// goes to p + m*d, which follows both walls at a corner) and smoothed normal.
function pathFrames(sc) {
  const P = sc.path, n = P.length, closed = !!sc.closed;
  const segN = [], segD = [];
  const nSeg = closed ? n : n - 1;
  for (let i = 0; i < nSeg; i++) {
    const a = P[i], b = P[(i + 1) % n];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    segD.push([dx / l, dz / l]);
    segN.push([-dz / l, dx / l]);
  }
  const verts = P.map((p, k) => {
    const prev = closed ? (k - 1 + n) % n : k - 1;
    const next = closed ? k % nSeg : k < nSeg ? k : -1;
    const n1 = prev >= 0 ? segN[prev] : null, n2 = next >= 0 ? segN[next] : null;
    let m, nv;
    if (n1 && n2) {
      const dot = n1[0] * n2[0] + n1[1] * n2[1];
      m = [(n1[0] + n2[0]) / (1 + dot), (n1[1] + n2[1]) / (1 + dot)];
      const l = Math.hypot(n1[0] + n2[0], n1[1] + n2[1]) || 1;
      nv = [(n1[0] + n2[0]) / l, (n1[1] + n2[1]) / l];
    } else { m = (n1 || n2).slice(); nv = m.slice(); }
    return { p, m, nv };
  });
  return { verts, segN, segD, nSeg, n, closed };
}

// Collects triangles with normals and vertex shade, fixing the winding to match the normal.
class MeshBuilder {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.idx = []; }
  tri(a, b, c, n, cs = [1, 1, 1]) {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    const dot = cr[0] * n[0][0] + cr[1] * n[0][1] + cr[2] * n[0][2];
    const base = this.pos.length / 3;
    const order = dot >= 0 ? [0, 1, 2] : [0, 2, 1];
    const v = [a, b, c];
    for (const k of order) { this.pos.push(...v[k]); this.nor.push(...n[k]); this.col.push(cs[k], cs[k], cs[k]); }
    this.idx.push(base, base + 1, base + 2);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    return g;
  }
}

export class View3D {
  constructor(host) {
    this.host = host;
    this.prefs = { led: true, evening: false, ledTemp: 2700, wall: 'sand', scene: 'outer' };
    this.sceneKey = 'corner';
    this.prof = null;
    this.ok = true;
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch (e) {
      this.ok = false;
      host.innerHTML = '<div class="no-webgl"></div>';
      return;
    }
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(r.domElement);
    r.domElement.classList.add('view3d-canvas');

    RectAreaLightUniformsLib.init();

    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color('#1c1a18');
    const pmrem = new THREE.PMREMGenerator(r);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = this.envTex;

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 20);
    this.controls = new OrbitControls(this.camera, r.domElement);
    const c = this.controls;
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.minDistance = 0.18;
    c.minPolarAngle = Math.PI / 2 - 0.35;
    c.maxPolarAngle = Math.PI - 0.12;
    c.enablePan = true;
    c.screenSpacePanning = true;
    c.addEventListener('change', () => { this.clampCamera(); this.dirty = true; });

    this.wallMat = new THREE.MeshStandardMaterial({ color: WALL_COLORS.sand, roughness: 0.95, side: THREE.DoubleSide });
    this.ceilMat = new THREE.MeshStandardMaterial({ color: '#f6f5f2', roughness: 0.95 });
    this.floorMat = new THREE.MeshStandardMaterial({ color: '#a88a6a', roughness: 0.7 });
    this.corniceMat = new THREE.MeshStandardMaterial({ color: '#f6f5f2', roughness: 0.85, metalness: 0, vertexColors: true });
    this.stripMat = new THREE.MeshStandardMaterial({ color: '#222', emissive: '#ffb060', emissiveIntensity: 2 });
    this.ornMat = new THREE.MeshStandardMaterial({ color: '#f6f5f2', roughness: 0.85, metalness: 0 });
    this.railMat = new THREE.MeshStandardMaterial({ color: '#b9bcc0', roughness: 0.45, metalness: 0.6 });
    this.curtainMat = new THREE.MeshStandardMaterial({ color: '#d8ccbb', roughness: 1, metalness: 0, side: THREE.DoubleSide });
    this.frameMat = new THREE.MeshStandardMaterial({ color: '#f4f2ee', roughness: 0.6, metalness: 0 });
    this.glassMat = new THREE.MeshBasicMaterial({ color: '#e6f0f7' });
    this.room = new THREE.Group();
    this.cornice = new THREE.Group();
    this.leds = [];
    scene.add(this.room, this.cornice);
    this.buildLights();
    this.applyScene();

    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.dirty = true;
    const loop = () => {
      requestAnimationFrame(loop);
      if (!this.host.offsetParent && this.host.offsetWidth === 0) return; // hidden
      if (this.controls.update()) this.dirty = true;
      if (this.dirty) { this.renderer.render(this.scene, this.camera); this.dirty = false; }
    };
    loop();
  }

  get sc() { return SCENES[this.sceneKey]; }

  // A JPEG picture of the current 3D view at the given size (for the summary card).
  snapshot(w = 720, h = 440) {
    if (!this.ok) return null;
    const r = this.renderer, cam = this.camera;
    const size = r.getSize(new THREE.Vector2()), pr = r.getPixelRatio(), aspect = cam.aspect;
    r.setPixelRatio(1); r.setSize(w, h, false);
    cam.aspect = w / h; cam.updateProjectionMatrix();
    r.render(this.scene, cam);
    const url = r.domElement.toDataURL('image/jpeg', 0.86);
    r.setPixelRatio(pr); r.setSize(size.x, size.y, false);
    cam.aspect = aspect; cam.updateProjectionMatrix();
    this.dirty = true;
    return url;
  }

  // Walls, ceiling and floor for the current scene.
  buildRoom() {
    for (const ch of [...this.room.children]) { ch.geometry.dispose(); this.room.remove(ch); }
    const sc = this.sc, fr = pathFrames(sc);
    const mb = new MeshBuilder();
    for (let i = 0; i < fr.nSeg; i++) {
      const A = fr.verts[i], B = fr.verts[(i + 1) % fr.n];
      const na = sc.smooth ? A.nv : fr.segN[i], nb = sc.smooth ? B.nv : fr.segN[i];
      const NA = [na[0], 0, na[1]], NB = [nb[0], 0, nb[1]];
      const a0 = [A.p[0], 0, A.p[1]], a1 = [A.p[0], -ROOM_H, A.p[1]], b0 = [B.p[0], 0, B.p[1]], b1 = [B.p[0], -ROOM_H, B.p[1]];
      mb.tri(a0, b0, b1, [NA, NB, NB]);
      mb.tri(a0, b1, a1, [NA, NB, NA]);
    }
    const walls = new THREE.Mesh(mb.geometry(), this.wallMat);
    walls.geometry.deleteAttribute('color');
    const [x0, z0, x1, z1] = sc.box;
    const w = x1 - x0 + 0.4, d = z1 - z0 + 0.4, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this.ceilMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(cx, 0, cz);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(cx, -ROOM_H, cz);
    for (const m of [walls, ceil, floor]) { m.receiveShadow = true; this.room.add(m); }
  }

  buildLights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight('#fffaf2', '#8a7a68', 0.35);
    s.add(this.hemi);
    const sun = (this.sun = new THREE.DirectionalLight('#fff4e6', 2.2));
    sun.castShadow = true;
    // sharper shadows on computers; phones get a lighter shadow map
    const big = !matchMedia('(pointer: coarse)').matches;
    sun.shadow.mapSize.set(big ? 4096 : 2048, big ? 4096 : 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.0015;
    sun.shadow.radius = 3;
    s.add(sun, sun.target);
    // soft fill from the other side so shadows are not pitch black
    this.fill = new THREE.DirectionalLight('#eef2ff', 0.35);
    s.add(this.fill, this.fill.target);
  }

  // Switch room shape: rebuild the room, aim the lights, set camera limits.
  setScene(key) {
    if (!this.ok || !SCENES[key] || key === this.sceneKey) return;
    this.sceneKey = key;
    this.applyScene();
    this.rebuild();
    this.applyLighting();
    this.resetView();
  }

  applyScene() {
    const sc = this.sc;
    this.buildRoom();
    // Lights shine from inside the room, and the shadow area covers the whole room,
    // so no wall is lit from behind and shadows never stop at a hard edge.
    const [x0, z0, x1, z1] = sc.box;
    const center = new THREE.Vector3((x0 + x1) / 2, -0.6, (z0 + z1) / 2);
    const R = Math.hypot(x1 - x0, z1 - z0) / 2 + 0.4;
    const dir = (d) => new THREE.Vector3(...d).normalize();
    this.sun.target.position.copy(center);
    this.sun.position.copy(center).addScaledVector(dir(sc.sunDir), R + 2);
    const c = this.sun.shadow.camera;
    c.left = -R; c.right = R; c.top = R; c.bottom = -R; c.near = 0.1; c.far = 2 * R + 4;
    c.updateProjectionMatrix();
    this.fill.target.position.copy(center);
    this.fill.position.copy(center).addScaledVector(dir(sc.fillDir), 5);
    const ctl = this.controls;
    ctl.minAzimuthAngle = sc.azimuth ? sc.azimuth[0] : -Infinity;
    ctl.maxAzimuthAngle = sc.azimuth ? sc.azimuth[1] : Infinity;
    ctl.maxDistance = sc.maxDist;
    this.resetView();
  }

  resetView() {
    const p = this.prof;
    const size = p ? Math.max(p.H + p.gap, p.D, 40) : 100;
    const k = Math.min(2.6, Math.max(0.7, size / 100));
    const ty = -((p ? p.gap + p.H / 2 : 50) * MM);
    const v = this.sc.view(k, ty, this.camera.aspect || 1);
    this.camera.fov = v.fov || FOV;
    this.camera.updateProjectionMatrix();
    this.controls.target.set(...v.target);
    this.camera.position.set(...v.cam);
    this.controls.update();
    this.dirty = true;
  }

  clampCamera() {
    const sc = this.sc;
    const clampPt = (p, m) => {
      if (sc.radius) {
        const r = Math.hypot(p.x, p.z), max = sc.radius - m;
        if (r > max) { p.x *= max / r; p.z *= max / r; }
      } else {
        const [x0, z0, x1, z1] = sc.box;
        p.x = Math.min(x1 - m, Math.max(x0 + m, p.x));
        p.z = Math.min(z1 - m, Math.max(z0 + m, p.z));
        const ko = sc.keepOut;
        if (ko && p.x > ko[0] && p.x < ko[2] && p.z > ko[1] && p.z < ko[3]) p.z = ko[3];
      }
    };
    const cp = this.camera.position, t = this.controls.target;
    clampPt(cp, 0.04);
    cp.y = Math.min(-0.015, Math.max(-ROOM_H + 0.05, cp.y));
    clampPt(t, 0.0);
    t.y = Math.min(0, Math.max(-ROOM_H + 0.1, t.y));
  }

  resize() {
    if (!this.ok) return;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  setPrefs(prefs) {
    if (!this.ok) return;
    this.prefs = { ...this.prefs, ...prefs };
    const curtainsBefore = this._curtains;
    this._curtains = this.prefs.curtains !== false;
    if (this.prefs.scene && this.prefs.scene !== this.sceneKey && SCENES[this.prefs.scene]) this.setScene(this.prefs.scene);
    else if (curtainsBefore !== undefined && curtainsBefore !== this._curtains && this.prof) this.rebuild();
    this.applyLighting();
  }

  applyLighting() {
    const p = this.prefs;
    const ledActive = !!(this.prof && this.prof.led && p.led && this.prof.channelWidth > 0.5);
    this.wallMat.color.set(WALL_COLORS[p.wall] || WALL_COLORS.sand);
    if (p.evening) {
      this.scene.environmentIntensity = 0.07;
      this.hemi.intensity = 0.05;
      this.sun.intensity = 0;
      this.sun.castShadow = false;
      this.fill.intensity = 0.04;
      this.renderer.toneMappingExposure = 1.15;
    } else {
      this.scene.environmentIntensity = 0.3;
      this.hemi.intensity = 0.16;
      this.sun.intensity = 2.6;
      this.sun.castShadow = true;
      this.fill.intensity = this.sc.fill ?? 0.45;
      this.renderer.toneMappingExposure = 0.92;
    }
    const col = LED_COLORS[p.ledTemp] || LED_COLORS[2700];
    const ledI = ledActive ? (p.evening ? 11 : 3.5) : 0;
    // light bouncing back from the lit ceiling softly fills the room
    if (ledActive && p.evening) {
      this.hemi.color.set(col);
      this.hemi.groundColor.set(col).multiplyScalar(0.55);
      this.hemi.intensity = 0.22;
    } else {
      this.hemi.color.set('#fffaf2');
      this.hemi.groundColor.set('#8a7a68');
    }
    for (const l of this.leds) { l.color.set(col); l.intensity = ledI; }
    this.glassMat.color.set(p.evening ? '#1b2330' : '#e6f0f7');
    this.stripMat.emissive.set(col);
    this.stripMat.emissiveIntensity = ledActive ? 3 : 0;
    this.dirty = true;
  }

  setProfile(prof) {
    if (!this.ok) return;
    const first = !this.prof;
    this.prof = prof;
    this.rebuild();
    this.applyLighting();
    if (first) this.resetView();
  }

  rebuild() {
    const g = this.cornice;
    for (const ch of [...g.children]) { ch.geometry.dispose(); g.remove(ch); }
    for (const l of this.leds) { this.scene.remove(l); l.dispose && l.dispose(); }
    this.leds = [];
    const prof = this.prof;
    if (!prof || !prof.material.length) { this.dirty = true; return; }
    const sc = this.sc, fr = pathFrames(sc);
    const gap = prof.gap;
    // a curtain-rail cornice stands away from the wall, so the rails fit behind it
    const wo = prof.wallOff || 0;
    const rings = wo ? prof.material.map((r) => r.map((p) => ({ x: p.x + wo, y: p.y }))) : prof.material;
    const ao = computeAO(rings, gap);
    const m = new THREE.Mesh(sweep(rings, gap, fr, sc.smooth, ao), this.corniceMat);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
    // curtain rail type: two rails behind the cornice
    if (prof.curtain && this.prefs.curtains !== false) {
      for (const x of [Math.min(35, wo * 0.3), Math.min(80, wo * 0.68)]) {
        let rail = [{ x, y: 0 }, { x: x + 14, y: 0 }, { x: x + 14, y: 9 }, { x, y: 9 }];
        if (polyArea(rail) < 0) rail = rail.reverse();
        const rm = new THREE.Mesh(sweep([rail], 0, fr, sc.smooth, null), this.railMat);
        rm.geometry.deleteAttribute('color');
        g.add(rm);
      }
    }
    // window scene: a window in the middle wall; with the curtain-rail cornice, curtains drawn open
    if (sc.window) {
      const k = sc.window.seg, A = fr.verts[k], B = fr.verts[(k + 1) % fr.n], D = fr.segD[k];
      const len = Math.hypot(B.p[0] - A.p[0], B.p[1] - A.p[1]);
      const W = Math.min(sc.window.width, len * 0.6), tc = len / 2, top = -0.34, sill = -ROOM_H + 0.85;
      for (const m of windowMeshes(A.p, D, tc, W, top, sill, this.frameMat, this.glassMat)) g.add(m);
      if (prof.curtain && this.prefs.curtains !== false) {
        const xc = Math.min(87, wo * 0.72) * MM;
        for (const [t0, t1] of [[tc - W / 2 - 0.45, tc - W / 2 + 0.18], [tc + W / 2 - 0.18, tc + W / 2 + 0.45]]) {
          const cm = new THREE.Mesh(curtainGeometry(A.p, D, fr.segN[k], xc, Math.max(0, t0), Math.min(len, t1)), this.curtainMat);
          cm.castShadow = true; cm.receiveShadow = true;
          g.add(cm);
        }
      }
    }
    // ornament bands on the face
    for (const om of ornamentMeshes(prof, fr, sc.smooth, this.ornMat)) g.add(om);

    // LED strip + area lights at the channel opening
    if (prof.led && prof.channel && prof.channelWidth > 0.5) {
      const [c0, c1] = prof.channel;
      const y = -gap * MM + 0.002;
      const w = (c1 - c0) * MM;
      const mid = ((c0 + c1) / 2) * MM;
      // one light per straight wall; a round wall gets a light per arc piece
      // one light per run of wall pieces that keep about the same direction: a straight wall gets
      // one, a curve gets short ones (at most 15 degrees each) so the glow follows the cornice
      const runs = [];
      for (let i0 = 0, i = 1; i <= fr.nSeg; i++) {
        const d0 = fr.segD[i0], d1 = i < fr.nSeg ? fr.segD[i] : null;
        if (!d1 || d0[0] * d1[0] + d0[1] * d1[1] < Math.cos((15 * Math.PI) / 180)) { runs.push([i0, i]); i0 = i; }
      }
      for (const [i, j] of runs) {
        const A = fr.verts[i], B = fr.verts[j % fr.n];
        const a = [A.p[0] + A.m[0] * mid, A.p[1] + A.m[1] * mid], b = [B.p[0] + B.m[0] * mid, B.p[1] + B.m[1] * mid];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 0.02) continue;
        const l = new THREE.RectAreaLight('#ffac55', 0, len, w);
        l.position.set((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2);
        l.rotation.set(Math.PI / 2, -Math.atan2(b[1] - a[1], b[0] - a[0]), 0, 'YXZ');
        this.scene.add(l);
        this.leds.push(l);
      }
      if (prof.ledHolder) {
        // triangular aluminium holder on the wall, the glowing strip on its slanted face
        const hd = prof.ledHolder, [A, B, Cc] = hd.tri;
        let tri = [A, B, Cc];
        if (polyArea(tri) < 0) tri = tri.reverse();
        const holder = new THREE.Mesh(sweep([tri], gap, fr, sc.smooth, null), this.railMat);
        holder.geometry.deleteAttribute('color');
        g.add(holder);
        // strip: a thin band lying on the slanted face, from 20% to 80% of it
        const L = (u) => ({ x: A.x + (Cc.x - A.x) * u, y: A.y + (Cc.y - A.y) * u });
        const nx = Math.SQRT1_2, ny = -Math.SQRT1_2, th = 1.4; // outward normal of the slanted face
        const p0 = L(0.2), p1 = L(0.8);
        let ring = [p0, p1, { x: p1.x + nx * th, y: p1.y + ny * th }, { x: p0.x + nx * th, y: p0.y + ny * th }];
        if (polyArea(ring) < 0) ring = ring.reverse();
        const strip = new THREE.Mesh(sweep([ring], gap, fr, sc.smooth, null), this.stripMat);
        strip.geometry.deleteAttribute('color');
        g.add(strip);
      }
    }
    this.dirty = true;
  }
}

// A gathered curtain panel hanging from the rail (x metres from the wall) to just above the floor,
// between t0 and t1 metres along the wall from point P (direction D, N into the room).
function curtainGeometry(P, D, N, x, t0, t1) {
  const top = -0.012, bottom = -ROOM_H + 0.015;
  const cols = Math.max(2, Math.ceil((t1 - t0) / 0.006)), pos = [], idx = [];
  for (let i = 0; i <= cols; i++) {
    const t = t0 + ((t1 - t0) * i) / cols;
    const off = x + 0.022 * Math.sin(((t - t0) / 0.07) * Math.PI * 2);
    const px = P[0] + D[0] * t + N[0] * off, pz = P[1] + D[1] * t + N[1] * off;
    pos.push(px, top, pz, px, bottom, pz);
    if (i < cols) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// A window on the wall: glass, frame with a middle bar, and a sill. tc is the centre along the wall,
// W the width, top and sill the heights (y, metres, ceiling at 0).
function windowMeshes(P, D, tc, W, top, sill, frameMat, glassMat) {
  const rotY = -Math.atan2(D[1], D[0]), N = [-D[1], D[0]];
  const at = (t, y, n) => new THREE.Vector3(P[0] + D[0] * t + N[0] * n, y, P[1] + D[1] * t + N[1] * n);
  const box = (w, h, d, t, y, n, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.copy(at(t, y, n)); m.rotation.y = rotY;
    m.castShadow = true; m.receiveShadow = true;
    return m;
  };
  const H = top - sill, f = 0.06, d = 0.05, yc = (top + sill) / 2;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(W, H), glassMat);
  glass.position.copy(at(tc, yc, 0.003)); glass.rotation.y = rotY;
  return [
    glass,
    box(W + 2 * f, f, d, tc, top + f / 2, d / 2, frameMat),
    box(W + 2 * f, f, d, tc, sill - f / 2, d / 2, frameMat),
    box(f, H, d, tc - W / 2 - f / 2, yc, d / 2, frameMat),
    box(f, H, d, tc + W / 2 + f / 2, yc, d / 2, frameMat),
    box(f * 0.7, H, d * 0.8, tc, yc, d * 0.4, frameMat),
    box(W + 0.2, 0.03, 0.2, tc, sill - f - 0.015, 0.1, frameMat),
  ];
}

// Edge normals of a ring plus a smoothed vertex normal (curves smooth, corners sharp).
function ringFrames(r) {
  const n = r.length, en = [];
  for (let i = 0; i < n; i++) {
    const a = r[i], b = r[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    en.push([dy / l, -dx / l]);
  }
  const smooth = (i, k) => { // normal at vertex k of edge i (k = i or i+1)
    const other = k === i ? (i - 1 + n) % n : (i + 1) % n;
    const a = en[i], b = en[other];
    if (a[0] * b[0] + a[1] * b[1] > 0.8) { const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y); return [x / l, y / l]; }
    return a;
  };
  return { en, smooth };
}

// Ambient occlusion baked in 2D: the cornice is the same along its length, so how open
// each point of the cross-section is (to the room, past the wall and ceiling) gives
// convincing soft shading in coves, steps and the corner. Returns per ring, per edge [aoStart, aoEnd].
function computeAO(rings, gapMm) {
  const R = 70, N = 15;
  const segs = [];
  for (const r of rings) for (let i = 0; i < r.length; i++) segs.push([r[i], r[(i + 1) % r.length]]);
  segs.push([{ x: 0, y: -gapMm - 3000 }, { x: 0, y: 3000 }]);
  segs.push([{ x: 0, y: -gapMm }, { x: 3000, y: -gapMm }]);
  const near = (p) => segs.filter(([a, b]) =>
    Math.min(a.x, b.x) - R < p.x && Math.max(a.x, b.x) + R > p.x && Math.min(a.y, b.y) - R < p.y && Math.max(a.y, b.y) + R > p.y);
  const cache = new Map();
  const aoAt = (p, nrm) => {
    const key = `${p.x.toFixed(3)},${p.y.toFixed(3)},${nrm[0].toFixed(2)},${nrm[1].toFixed(2)}`;
    if (cache.has(key)) return cache.get(key);
    const o = { x: p.x + nrm[0] * 0.05, y: p.y + nrm[1] * 0.05 };
    const cand = near(p);
    let acc = 0, wsum = 0;
    for (let k = 0; k < N; k++) {
      const th = -Math.PI / 2 + (Math.PI * (k + 0.5)) / N;
      const c = Math.cos(th), s = Math.sin(th);
      const d = { x: nrm[0] * c - nrm[1] * s, y: nrm[0] * s + nrm[1] * c };
      let best = R;
      for (const [a, b] of cand) { const h = raySeg(o, d, a, b); if (h < best) best = h; }
      acc += c * Math.sqrt(best / R); wsum += c;
    }
    const v = acc / wsum;
    cache.set(key, v);
    return v;
  };
  return rings.map((r) => {
    const { smooth } = ringFrames(r);
    return r.map((p, i) => [aoAt(p, smooth(i, i)), aoAt(r[(i + 1) % r.length], smooth(i, i + 1))]);
  });
}

const shade = (ao) => 0.42 + 0.58 * ao;

// Sweep the profile rings along the wall outline. Profile x (mm from the wall) goes along the
// mitre vector of each outline vertex, profile y (mm down from the ceiling) goes down.
function sweep(rings, gapMm, fr, smoothPath, ao) {
  const mb = new MeshBuilder();
  const at = (V, p) => [V.p[0] + V.m[0] * p.x * MM, -(p.y + gapMm) * MM, V.p[1] + V.m[1] * p.x * MM];
  const nrm = (dir, n2) => [dir[0] * n2[0], -n2[1], dir[1] * n2[0]];

  rings.forEach((r, ri) => {
    const n = r.length;
    const { smooth } = ringFrames(r);
    for (let i = 0; i < n; i++) {
      const a = r[i], b = r[(i + 1) % n];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-4) continue;
      const pa = smooth(i, i), pb = smooth(i, i + 1);
      const sa = ao ? shade(ao[ri][i][0]) : 1, sb = ao ? shade(ao[ri][i][1]) : 1;
      for (let s = 0; s < fr.nSeg; s++) {
        const V0 = fr.verts[s], V1 = fr.verts[(s + 1) % fr.n];
        const d0 = smoothPath ? V0.nv : fr.segN[s], d1 = smoothPath ? V1.nv : fr.segN[s];
        const a0 = at(V0, a), b0 = at(V0, b), a1 = at(V1, a), b1 = at(V1, b);
        const na0 = nrm(d0, pa), nb0 = nrm(d0, pb), na1 = nrm(d1, pa), nb1 = nrm(d1, pb);
        mb.tri(a0, b0, b1, [na0, nb0, nb1], [sa, sb, sb]);
        mb.tri(a0, b1, a1, [na0, nb1, na1], [sa, sb, sa]);
      }
    }
  });
  // End caps where the outline stops (open outlines only).
  if (!fr.closed) {
    const outers = rings.filter((r) => polyArea(r) > 0), holes = rings.filter((r) => polyArea(r) <= 0);
    const ends = [[fr.verts[0], fr.segD[0].map((v) => -v)], [fr.verts[fr.n - 1], fr.segD[fr.nSeg - 1]]];
    for (const [V, dir] of ends) {
      const capN = [dir[0], 0, dir[1]];
      for (const o of outers) {
        const contour = o.map((p) => new THREE.Vector2(p.x, p.y));
        const hs = holes.filter((h) => pointInRing(h[0], o)).map((h) => h.map((p) => new THREE.Vector2(p.x, p.y)));
        const all = [...contour, ...hs.flat()];
        const tris = THREE.ShapeUtils.triangulateShape(contour, hs);
        for (const [i, j, k] of tris) mb.tri(at(V, all[i]), at(V, all[j]), at(V, all[k]), [capN, capN, capN]);
      }
    }
  }
  return mb.geometry();
}

function pointInRing(p, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
