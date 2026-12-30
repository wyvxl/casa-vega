/* Taller de los personajes: esculpe cuerpos y ropa de una sola pieza y los amarra a los huesos, para que codos, rodillas,
   hombros y cuello doblen sin costuras. Cada forma se describe con una función de distancia (negativa adentro, en metros);
   red() la convierte en malla y tubo() la forra con anillos. Lo usa index.html al armar a cada niño */
window.TALLER = THREE => {
  const { hypot, min, max, abs } = Math;
  const lim = (v, a, b) => v < a ? a : v > b ? b : v;
  const ss = (a, b, x) => { const t = lim((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };    // sirve también con a > b
  const une = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * .25; };   // unión suave
  const resta = (a, b, k) => -une(-a, b, k);                                                          // a sin b, con el canto suave
  // Hueso cónico: de (ax,ay,az) con radio r1 a (bx,by,bz) con radio r2
  function cono(x, y, z, ax, ay, az, bx, by, bz, r1, r2) {
    const ux = bx - ax, uy = by - ay, uz = bz - az, t = lim(((x - ax) * ux + (y - ay) * uy + (z - az) * uz) / (ux * ux + uy * uy + uz * uz), 0, 1);
    return hypot(x - ax - ux * t, y - ay - uy * t, z - az - uz * t) - r1 - (r2 - r1) * t;
  }
  function elip(x, y, z, a, b, c) {
    const k = hypot(x / a, y / b, z / c), q = hypot(x / (a * a), y / (b * b), z / (c * c));
    return q < 1e-6 ? -min(a, b, c) : k * (k - 1) / q;
  }
  // Curva suave por puntos [y, valor], con y de menor a mayor
  const curva = pts => y => {
    if (y <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (y <= pts[i][0]) return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * ss(pts[i - 1][0], pts[i][0], y);
    return pts[pts.length - 1][1];
  };
  const normal = (f, x, y, z, e, o) => {
    const d = f(x, y, z), a = f(x + e, y, z) - d, b = f(x, y + e, z) - d, c = f(x, y, z + e) - d, l = hypot(a, b, c) || 1;
    o[0] = a / l; o[1] = b / l; o[2] = c / l; return d;
  };
  // Que todos los triángulos miren hacia afuera
  function acomoda({ pos, nor, idx }) {
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const d = (uy * vz - uz * vy) * (nor[a] + nor[b] + nor[c]) + (uz * vx - ux * vz) * (nor[a + 1] + nor[b + 1] + nor[c + 1]) + (ux * vy - uy * vx) * (nor[a + 2] + nor[b + 2] + nor[c + 2]);
      if (d < 0) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    }
    return { pos, nor, idx };
  }
  // Malla de una forma entre las esquinas a y b, con cuadros de h metros (redes de superficie). Se salta los bloques lejanos
  function red(f, a, b, h) {
    const N = [0, 1, 2].map(i => Math.ceil((b[i] - a[i]) / h) + 1), [nx, ny, nz] = N, V = new Float32Array(nx * ny * nz), B = 4, at = (i, j, k) => (k * ny + j) * nx + i;
    for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) {
      const m = (B - 1) / 2, d = f(a[0] + (i0 + m) * h, a[1] + (j0 + m) * h, a[2] + (k0 + m) * h), lejos = abs(d) > h * B * 1.1;
      for (let k = k0; k < min(nz, k0 + B); k++) for (let j = j0; j < min(ny, j0 + B); j++) for (let i = i0; i < min(nx, i0 + B); i++)
        V[at(i, j, k)] = lejos ? d : f(a[0] + i * h, a[1] + j * h, a[2] + k * h);
    }
    const cel = new Int32Array(V.length).fill(-1), pos = [], nor = [], idx = [], n = [0, 0, 0];
    const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], q = new Float32Array(8);
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let s = 0; for (let c = 0; c < 8; c++) { q[c] = V[at(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]; if (q[c] < 0) s++; }
      if (!s || s === 8) continue;
      let x = 0, y = 0, z = 0, m = 0;
      for (const [u, v] of E) if (q[u] < 0 !== q[v] < 0) {
        const t = q[u] / (q[u] - q[v]);
        x += (u & 1) + ((v & 1) - (u & 1)) * t; y += (u >> 1 & 1) + ((v >> 1 & 1) - (u >> 1 & 1)) * t; z += (u >> 2) + ((v >> 2) - (u >> 2)) * t; m++;
      }
      x = a[0] + (i + x / m) * h; y = a[1] + (j + y / m) * h; z = a[2] + (k + z / m) * h;
      const d = lim(normal(f, x, y, z, h * .35, n), -h * .5, h * .5);                       // y se acerca a la superficie exacta
      cel[at(i, j, k)] = pos.length / 3; pos.push(x - n[0] * d, y - n[1] * d, z - n[2] * d); nor.push(...n);
    }
    const cara = (p, q, r, s) => { if (min(p, q, r, s) >= 0) idx.push(p, q, r, p, r, s); };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const v = V[at(i, j, k)] < 0;
      if (v !== V[at(i + 1, j, k)] < 0) cara(cel[at(i, j - 1, k - 1)], cel[at(i, j, k - 1)], cel[at(i, j, k)], cel[at(i, j - 1, k)]);
      if (v !== V[at(i, j + 1, k)] < 0) cara(cel[at(i - 1, j, k - 1)], cel[at(i, j, k - 1)], cel[at(i, j, k)], cel[at(i - 1, j, k)]);
      if (v !== V[at(i, j, k + 1)] < 0) cara(cel[at(i - 1, j - 1, k)], cel[at(i, j - 1, k)], cel[at(i, j, k)], cel[at(i - 1, j, k)]);
    }
    return acomoda({ pos, nor, idx });
  }
  // Quita los triángulos que toquen la zona donde fuera(x, y, z) es cierto (la tapa que deja un corte)
  const poda = (m, fuera) => ({ ...m, idx: m.idx.filter((_, i, a) => { const t = i - i % 3; return ![0, 1, 2].some(k => { const v = a[t + k] * 3; return fuera(m.pos[v], m.pos[v + 1], m.pos[v + 2]); }); }) });
  // Forro de una forma alargada en Y: anillos en las alturas ys, desde el eje (0, y, ez(y)) hasta la superficie
  function tubo(f, ys, seg, ez = () => 0) {
    const pos = [], nor = [], idx = [], n = [0, 0, 0];
    ys.forEach((y, j) => {
      const z0 = ez(y);
      for (let i = 0; i < seg; i++) {
        const t = i / seg * Math.PI * 2, c = Math.sin(t), s = Math.cos(t); let a = 0, b = .2;
        for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (f(c * m, y, z0 + s * m) < 0) a = m; else b = m; }
        normal(f, c * a, y, z0 + s * a, .002, n); pos.push(c * a, y, z0 + s * a); nor.push(...n);
        if (j) { const p = (j - 1) * seg + i, q = (j - 1) * seg + (i + 1) % seg; idx.push(p, q, q + seg, p, q + seg, p + seg); }
      }
    });
    return acomoda({ pos, nor, idx });
  }
  /* De la malla a la geometría. Cada triángulo cae en una clase según hacia dónde mira (0 frente, 1 espalda, 2 lados, 3 arriba o
     abajo; clase la puede cambiar) y la tela se proyecta plana en esa dirección: uv la da la función uv (o 1 vuelta cada 10 cm) y
     uv1, siempre 1 vuelta cada 10 cm, es para la trama. pesos dice cuánto sigue cada punto a cada hueso: [[hueso, peso], …] */
  function geometria(m, { uv, clase, pesos, color } = {}) {
    const { pos, nor, idx } = m, P = [], N = [], U = [], T = [], K = [], SI = [], SW = [], I = [], mapa = new Map();
    for (let i = 0; i < idx.length; i += 3) {
      const t = [idx[i], idx[i + 1], idx[i + 2]], s = (r, c) => (r[t[0] * 3 + c] + r[t[1] * 3 + c] + r[t[2] * 3 + c]) / 3, x = s(nor, 0), y = s(nor, 1), z = s(nor, 2);
      let c = abs(y) > .8 ? 3 : abs(z) >= abs(x) * .8 ? (z > 0 ? 0 : 1) : 2;
      if (clase) c = clase(c, s(pos, 0), s(pos, 1), s(pos, 2), x, y, z);
      for (const v of t) {
        const key = v * 8 + c; let j = mapa.get(key);
        if (j === undefined) {
          j = P.length / 3; mapa.set(key, j); const px = pos[v * 3], py = pos[v * 3 + 1], pz = pos[v * 3 + 2];
          P.push(px, py, pz); N.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]);
          const w = [(c === 2 ? pz : px) * 10, (c === 3 ? pz : py) * 10]; T.push(...w); U.push(...(uv ? uv(c, px, py, pz) : w));
          if (color) K.push(...color(px, py, pz, nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]));
          if (pesos) { const q = pesos(px, py, pz).filter(e => e[1] > .001).sort((a, b) => b[1] - a[1]).slice(0, 4), tot = q.reduce((a, e) => a + e[1], 0) || 1;
            for (let e = 0; e < 4; e++) { SI.push(q[e] ? q[e][0] : 0); SW.push(q[e] ? q[e][1] / tot : 0); } }
        }
        I.push(j);
      }
    }
    const g = new THREE.BufferGeometry(), put = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    put('position', P, 3); put('normal', N, 3); put('uv', U, 2); put('uv1', T, 2); if (color) put('color', K, 3);
    if (pesos) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); put('skinWeight', SW, 4); }
    g.setIndex(I); return g;
  }
  // Cuelga la geometría de padre y la amarra a los huesos en la postura que tengan en este momento
  function amarra(padre, g, mat, huesos) {
    const o = new THREE.SkinnedMesh(g, mat); o.castShadow = true; o.frustumCulled = false; o.userData.noPick = true; padre.add(o);
    let r = padre; while (r.parent) r = r.parent; r.updateMatrixWorld(true);
    o.bind(new THREE.Skeleton(huesos)); return o;
  }
  /* Rulos: cada uno es una cinta en espiral que sale de la cabeza y cae. lista: { p, g (hacia dónde crece), l (largo), r (radio de
     la espiral), w (grueso), v (vueltas), a (giro), c (color) }; con eje(t, o) va por ese camino en vez de recto. Los mechones se marcan con franjas claras y oscuras a lo largo */
  function rizos(lista, seg = 17, rad = 4) {
    const P = [], N = [], K = [], I = [], V3 = THREE.Vector3, u = new V3(), v = new V3(), c = new V3(), c2 = new V3(), T = new V3(), n = new V3(), b = new V3();
    for (const q of lista) {
      const base = P.length / 3; u.set(q.g.y, q.g.z, -q.g.x).cross(q.g).normalize(); v.crossVectors(q.g, u);
      const en = (t, o) => { const a = q.a + t * q.v * Math.PI * 2, r = q.r * (.35 + .65 * ss(0, .3, t)) * (1 - .3 * t);
        n.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a)); if (q.eje) return q.eje(t, o).addScaledVector(n, r); o.copy(q.p).addScaledVector(q.g, q.l * t).addScaledVector(n, r); o.y -= q.l * .2 * t * t; return o; };   // la punta se dobla con su peso
      for (let i = 0; i <= seg; i++) {
        const t = i / seg; en(t + .02, c2); en(t, c); T.subVectors(c2, c).normalize(); n.addScaledVector(T, -n.dot(T)).normalize(); b.crossVectors(T, n);
        const w = q.w * (i === seg ? .15 : 1 - .45 * t * t);
        for (let j = 0; j < rad; j++) {
          const f = j / rad * Math.PI * 2, x = Math.cos(f), y = Math.sin(f), l = hypot(x, y * .6), k = (.8 + .36 * (j * 2 % rad) / rad) * (.62 + .6 * t);
          P.push(c.x + n.x * x * w * .7 + b.x * y * w * 1.3, c.y + n.y * x * w * .7 + b.y * y * w * 1.3, c.z + n.z * x * w * .7 + b.z * y * w * 1.3);
          N.push((n.x * x + b.x * y * .6) / l, (n.y * x + b.y * y * .6) / l, (n.z * x + b.z * y * .6) / l); K.push(q.c.r * k, q.c.g * k, q.c.b * k);
          if (i) { const p = base + (i - 1) * rad + j, s = base + (i - 1) * rad + (j + 1) % rad; I.push(p, s, s + rad, p, s + rad, p + rad); }
        }
      }
    }
    acomoda({ pos: P, nor: N, idx: I });
    const g = new THREE.BufferGeometry(); [['position', P], ['normal', N], ['color', K]].forEach(([m, a]) => g.setAttribute(m, new THREE.Float32BufferAttribute(a, 3))); g.setIndex(I); return g;
  }
  return { ss, lim, une, resta, cono, elip, curva, red, poda, tubo, geometria, amarra, rizos };
};
