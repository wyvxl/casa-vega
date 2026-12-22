/* Volumen de luz de la casa: en una cuadrícula de 15 cm, cuánto cielo se ve desde cada punto (con los rebotes en paredes, piso y
   muebles) y cuánto llega de cada lámpara, directo y rebotado. Sigue rayos por la casa de verdad (three-mesh-bvh).
   Uso:  node hornear.mjs casa.json ../../beta/luz-datos.js     (casa.json: lo que devuelve extraer.js)
   Hay que correrlo otra vez si cambian paredes, ventanas, techo o lámparas. Con otra distribución de muebles casi no cambia. */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync } from 'node:fs'; import { deflateSync } from 'node:zlib'; import os from 'node:os'; import { pathToFileURL, fileURLToPath } from 'node:url';
const MIN = [-3.9, 0.02, -4.75], N = [52, 18, 63], P = .15, LL = 8, CAL = +(process.env.CALIDAD || 1), RC = Math.max(64, 256 * CAL | 0);   // CALIDAD=0.2 para probar
const [NX, NY, NZ] = N, TOT = NX * NY * NZ;
if (isMainThread) {
  const [, , entra, sale] = process.argv, d = JSON.parse(readFileSync(entra)), nW = Math.max(1, Math.min(6, os.cpus().length - 2)), t0 = Date.now();
  const F = 4 + LL * 2, out = new Float32Array(new SharedArrayBuffer(TOT * F * 4)), malo = new Uint8Array(new SharedArrayBuffer(TOT)), sig = new Int32Array(new SharedArrayBuffer(12));
  await Promise.all(Array.from({ length: nW }, () => new Promise((ok, no) => new Worker(fileURLToPath(import.meta.url), { workerData: { d, out, malo, sig, nW } }).on('exit', ok).on('error', no))));
  // Los puntos que cayeron dentro de una pared toman el promedio de sus vecinos buenos
  for (let vuelta = 0; vuelta < 3; vuelta++) { const era = malo.slice();
    for (let y = 0, i = 0; y < NY; y++) for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++, i++) { if (!era[i]) continue; let n = 0; const s = new Float32Array(F);
      for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const X = x + a, Y = y + b, Z = z + c; if (X < 0 || Y < 0 || Z < 0 || X >= NX || Y >= NY || Z >= NZ) continue; const j = X + NX * (Z + NZ * Y); if (era[j]) continue; n++; for (let k = 0; k < F; k++) s[k] += out[j * F + k]; }
      if (n) { for (let k = 0; k < F; k++) out[i * F + k] = s[k] / n; malo[i] = 0; } } }
  // Quita el grano: promedia cada punto con los vecinos que tienen una luz parecida (los del otro lado de una pared no)
  for (let vuelta = 0; vuelta < 2; vuelta++) { const era = out.slice(), canales = [[0, 4], ...Array.from({ length: LL }, (_, l) => [4 + LL + l, 1])];
    for (let y = 0, i = 0; y < NY; y++) for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++, i++) for (const [c, n] of canales) { const v0 = Math.log(era[i * F + c] + .004); let w = 0; const s = [0, 0, 0, 0];
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let g = -1; g < 2; g++) { const X = x + a, Y = y + b, Z = z + g; if (X < 0 || Y < 0 || Z < 0 || X >= NX || Y >= NY || Z >= NZ) continue;
        const j = (X + NX * (Z + NZ * Y)) * F + c, k = Math.exp(-(((Math.log(era[j] + .004) - v0) / .7) ** 2)) / (1 + Math.abs(a) + Math.abs(b) + Math.abs(g)); w += k; for (let m = 0; m < n; m++) s[m] += k * era[j + m]; }
      for (let m = 0; m < n; m++) out[i * F + c + m] = s[m] / w; } }
  const by = new Uint8Array(TOT * 20), c8 = v => Math.max(0, Math.min(255, Math.round(v * 255))), q = (v, p) => Math.round(v / p) * p;
  for (let i = 0; i < TOT; i++) { const o = i * F, a = out[o];
    by[i] = c8(Math.sqrt(a)); for (let k = 0; k < 3; k++) by[TOT * (1 + k) + i] = Math.min(255, q(c8(a > 1e-4 ? out[o + 1 + k] / (2 * a) * .5 + .5 : .5), 4));
    for (let k = 0; k < LL; k++) { by[TOT * (4 + k) + i] = Math.min(255, q(c8(out[o + 4 + k]), 16)); by[TOT * (12 + k) + i] = Math.min(255, q(c8(Math.sqrt(out[o + 4 + LL + k])), 3)); } }
  for (let i = by.length - 1; i > 0; i--) if (i % NX) by[i] = by[i] - by[i - 1] & 255;     // diferencias: comprime mejor
  const z = deflateSync(by, { level: 9 });
  writeFileSync(sale, `/* Volumen de luz de la casa. Lo genera herramientas/luz/hornear.mjs; no se edita a mano */\nwindow.LUZ_CASA=${JSON.stringify({ min: MIN, n: N, p: P })};\nLUZ_CASA.b64="${z.toString('base64')}";\n`);
  console.log(`malos ${malo.reduce((a, b) => a + b, 0)}, ${Math.round(z.length / 1024)} KB, ${Math.round((Date.now() - t0) / 1000)} s con ${nW} hilos`);
} else {
  const raiz = pathToFileURL(fileURLToPath(new URL('../motor/', import.meta.url))).href;
  const T = await import(raiz + 'node_modules/three/build/three.module.js'), { MeshBVH, SAH } = await import(raiz + 'node_modules/three-mesh-bvh/build/index.module.js');
  const { d, out, malo, sig, nW } = workerData, f32 = s => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(f32(d.pos), 3)); const alb = f32(d.alb), bvh = new MeshBVH(geo, { strategy: SAH, indirect: true });
  const F = 4 + LL * 2, ray = new T.Ray(), A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(); let sem = 1;
  const rnd = () => { sem = sem + 0x6D2B79F5 | 0; let t = Math.imul(sem ^ sem >>> 15, 1 | sem); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const pega = far => bvh.raycastFirst(ray, T.DoubleSide, 1e-4, far);
  const esfera = v => { const z = rnd() * 2 - 1, a = rnd() * 6.283185, r = Math.sqrt(1 - z * z); return v.set(Math.cos(a) * r, z, Math.sin(a) * r); };
  const n = new T.Vector3(), w = new T.Vector3(), o = new T.Vector3();
  // Deja el rayo rebotado en la superficie que tocó; devuelve true si la vio por detrás
  const rebota = h => { n.copy(h.face.normal); const atras = n.dot(ray.direction) > 0; if (atras) n.negate(); ray.origin.copy(h.point).addScaledVector(n, 1e-3); return atras; };
  const coseno = () => { esfera(w).add(n); ray.direction.copy(w.lengthSq() < 1e-6 ? n : w.normalize()); };
  const sombra = (px, L, soft) => { w.set(L[0] + (rnd() - .5) * soft, L[1] + (rnd() - .5) * soft, L[2] + (rnd() - .5) * soft).sub(px); const r = w.length(); ray.origin.copy(px); ray.direction.copy(w).divideScalar(r); return !pega(r - .02); };
  const p0 = new T.Vector3(), d0 = new T.Vector3(), px = new T.Vector3(), nn = new T.Vector3();
  const punto = i => { sem = i * 7919 + 17; const x = i % NX, z = (i / NX | 0) % NZ, y = i / (NX * NZ) | 0; p0.set(MIN[0] + (x + .5) * P, MIN[1] + (y + .5) * P, MIN[2] + (z + .5) * P); };
  // Primera vuelta: qué lámparas se ven desde cada punto. La segunda la lee para los rebotes, así no repite esos rayos
  for (let i; (i = Atomics.add(sig, 0, 1)) < TOT;) { punto(i);
    for (let l = 0; l < LL; l++) { let v = 0, m = 0; for (; m < 10; m++) { if (sombra(p0, d.lamparas[l], .22)) v++; if (m === 3 && (v === 0 || v === 4)) { m = 4; break; } } out[i * F + 4 + l] = v / m; } }
  if (Atomics.add(sig, 1, 1) === nW - 1) { Atomics.store(sig, 2, 1); Atomics.notify(sig, 2); Atomics.store(sig, 0, 0); Atomics.store(sig, 2, 2); Atomics.notify(sig, 2); } else while (Atomics.load(sig, 2) < 2) Atomics.wait(sig, 2, Atomics.load(sig, 2), 50);
  const celda = (v, k) => Math.floor((v - MIN[k]) / P), dim = [NX, NY, NZ];
  for (let i; (i = Atomics.add(sig, 0, 1)) < TOT;) { punto(i); const reb = new Float64Array(LL);
    let s = 0, sx = 0, sy = 0, sz = 0, tras = 0;
    for (let k = 0; k < RC; k++) {
      esfera(d0); ray.origin.copy(p0); ray.direction.copy(d0); let t = 1, L = 0;
      for (let b = 0; b < 6; b++) { const h = pega(200); if (!h) { L = ray.direction.y > 0 ? t : t * .22; break; } if (rebota(h) && !b) tras++; t *= alb[h.faceIndex]; if (t < .02) break;
        if (b < 3) { const q = ray.origin, a = celda(q.x + n.x * .09, 0), c = celda(q.y + n.y * .09, 1), e = celda(q.z + n.z * .09, 2);
          if (a >= 0 && c >= 0 && e >= 0 && a < dim[0] && c < dim[1] && e < dim[2]) { const g = (a + NX * (e + NZ * c)) * F + 4;
            for (let l = 0; l < LL; l++) { const v = out[g + l]; if (!v) continue; const Q = d.lamparas[l]; A.set(Q[0], Q[1], Q[2]).sub(q); const r2 = A.lengthSq(), co = A.dot(n) / Math.sqrt(r2); if (co > 0) reb[l] += v * t * Math.min(12, co / (r2 + .06)); } } }
        coseno(); }
      s += L; sx += L * d0.x; sy += L * d0.y; sz += L * d0.z;
      if (k === 47 && tras > 26) break;
    }
    if (tras > 26 && tras > RC * .4 || (tras > 26 && s === 0)) { malo[i] = 1; continue; }
    const q = i * F; out[q] = s / RC; out[q + 1] = 2 * sx / RC; out[q + 2] = 2 * sy / RC; out[q + 3] = 2 * sz / RC;
    for (let l = 0; l < LL; l++) out[q + 4 + LL + l] = reb[l] / RC;
  }
}
