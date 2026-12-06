// 3D ornament bands: one repeat of the front-view outline is extruded by the band's depth,
// then placed again and again along every wall (an instanced mesh), sitting on its face of
// the swept cornice. Profile units are millimetres, scene units metres.

import * as THREE from 'three';
import { ornPattern } from './ornaments.js';
import { polyArea } from './geometry.js';

const MM = 0.001;

function inside(p, r) {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) ins = !ins;
  }
  return ins;
}

// One repeat as a solid: local x = along the cornice, y = across the band, z = out of the face.
function tileGeometry(rings, depth) {
  const depthOf = rings.map((r, i) => rings.filter((o, j) => j !== i && inside(r[0], o)).length);
  const shapes = [];
  rings.forEach((r, i) => {
    if (depthOf[i] % 2) return;
    const sh = new THREE.Shape(r.map((p) => new THREE.Vector2(p.x, p.y)));
    rings.forEach((hr, j) => {
      if (depthOf[j] === depthOf[i] + 1 && inside(hr[0], r)) sh.holes.push(new THREE.Path(hr.map((p) => new THREE.Vector2(p.x, p.y))));
    });
    shapes.push(sh);
  });
  return new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: false, curveSegments: 1 });
}

// Matrix that puts a repeat on the cornice. W: point on the wall line (plan x, z), T: along the
// wall, N: into the room (both unit, in plan), pl: the band placement, gap: LED gap in mm.
function tileMatrix(W, T, N, pl, gapMm, P, wallOff = 0) {
  const { dir, n, A } = pl;
  let c0 = [T[0] * MM, 0, T[1] * MM];
  const c1 = [N[0] * dir.x * MM, -dir.y * MM, N[1] * dir.x * MM];
  const c2 = [N[0] * n.x * MM, -n.y * MM, N[1] * n.x * MM];
  let o = [W[0] + N[0] * (A.x + wallOff) * MM, -(A.y + gapMm) * MM, W[1] + N[1] * (A.x + wallOff) * MM];
  const det = c0[0] * (c1[1] * c2[2] - c1[2] * c2[1]) - c0[1] * (c1[0] * c2[2] - c1[2] * c2[0]) + c0[2] * (c1[0] * c2[1] - c1[1] * c2[0]);
  if (det < 0) { // keep the solid right-handed: mirror the repeat along the wall instead
    c0 = c0.map((v) => -v);
    o = [o[0] + T[0] * P * MM, o[1], o[2] + T[1] * P * MM];
  }
  return new THREE.Matrix4().set(
    c0[0], c1[0], c2[0], o[0],
    c0[1], c1[1], c2[1], o[1],
    c0[2], c1[2], c2[2], o[2],
    0, 0, 0, 1,
  );
}

// fr: wall outline frames from view3d (verts with p, m; segN; segD; nSeg; n; closed).
export function ornamentMeshes(prof, fr, smoothPath, material) {
  const meshes = [];
  for (const pl of prof.ornaments || []) {
    if (!pl.ok) continue;
    const pat = ornPattern(pl.o, pl.h);
    if (!pat.rings.length || !(pat.P > 0.5)) continue;
    const P = pat.P, Pm = P * MM;
    const xs = pl.quad.map((q) => q.x);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const mats = [];

    if (smoothPath && fr.closed) {
      // round room: spread the repeats evenly along the line the band follows
      const xc = ((x0 + x1) / 2) * MM;
      const Q = fr.verts.map((V) => [V.p[0] + V.m[0] * xc, V.p[1] + V.m[1] * xc]);
      const lens = [];
      let tot = 0;
      for (let j = 0; j < fr.n; j++) { const a = Q[j], b = Q[(j + 1) % fr.n]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); lens.push(l); tot += l; }
      const count = Math.floor(tot / Pm);
      if (count < 1) continue;
      const step = tot / count;
      let j = 0, acc = 0;
      for (let k = 0; k < count; k++) {
        const s = k * step;
        while (j < fr.n - 1 && acc + lens[j] < s) { acc += lens[j]; j++; }
        const a = Q[j], b = Q[(j + 1) % fr.n], tt = lens[j] ? (s - acc) / lens[j] : 0;
        const q = [a[0] + (b[0] - a[0]) * tt, a[1] + (b[1] - a[1]) * tt];
        const T = [(b[0] - a[0]) / (lens[j] || 1), (b[1] - a[1]) / (lens[j] || 1)];
        const N = fr.segN[j];
        mats.push(tileMatrix([q[0] - N[0] * xc, q[1] - N[1] * xc], T, N, pl, prof.gap, P, prof.wallOff || 0));
      }
    } else {
      // straight walls: whole repeats between the mitres at both ends, centred on the wall
      for (let i = 0; i < fr.nSeg; i++) {
        const A = fr.verts[i], B = fr.verts[(i + 1) % fr.n];
        const T = fr.segD[i], N = fr.segN[i];
        const L = Math.hypot(B.p[0] - A.p[0], B.p[1] - A.p[1]);
        const kA = A.m[0] * T[0] + A.m[1] * T[1], kB = B.m[0] * T[0] + B.m[1] * T[1];
        const s0 = Math.max(kA * x0, kA * x1) * MM;
        const s1 = L + Math.min(kB * x0, kB * x1) * MM;
        const count = Math.floor((s1 - s0) / Pm + 1e-6);
        if (count < 1) continue;
        const start = s0 + (s1 - s0 - count * Pm) / 2;
        for (let k = 0; k < count; k++) {
          const s = start + k * Pm;
          mats.push(tileMatrix([A.p[0] + T[0] * s, A.p[1] + T[1] * s], T, N, pl, prof.gap, P, prof.wallOff || 0));
        }
      }
    }
    if (!mats.length) continue;
    const geo = tileGeometry(pat.rings.map((r) => (polyArea(r) < 0 ? r.slice().reverse() : r)), pl.d);
    const mesh = new THREE.InstancedMesh(geo, material, mats.length);
    mats.forEach((m, k) => mesh.setMatrixAt(k, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = true; mesh.receiveShadow = true;
    meshes.push(mesh);
  }
  return meshes;
}
