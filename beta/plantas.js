/* Plantas de la beta (2026-12-22)
   -------------------------------
   Cada copa es un montón de ramitas planas con foto (la lámina de hojas-datos.js), repartidas en una bola irregular. La luz les
   llega como si la copa fuera redonda (normales hacia afuera), las de adentro van más oscuras y la hoja deja pasar el sol
   (HOJA en imagen.js). Toda la vegetación usa un solo material, así que bake la junta en pocas llamadas de dibujo.
   La lámina: 0 rama de hoja ancha, 1 rama de hoja menuda, 2 hoja grande suelta, 3 mata de zacate. */
window.crearPlantas = function (THREE, img, alCargar) {
  'use strict';
  const { Vector3, Quaternion } = THREE, A = 6.283185;
  const mapa = new THREE.DataTexture(new Uint8Array(4), 1, 1); mapa.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ map: mapa, vertexColors: true, alphaTest: .42, alphaToCoverage: true, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide, roughness: .62 });
  img.marca(mat, 'HOJA'); img.marca(mat, 'FLEX', '.022'); img.marca(mat, 'OSCURO', '1.');
  const foto = new Image();
  foto.onload = () => {
    const t = new THREE.Texture(foto); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true;
    mat.map = t; mat.needsUpdate = true; mapa.dispose(); alCargar();
  };
  if (window.HOJAS) foto.src = window.HOJAS;

  const azar = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const arma = () => ({ p: [], n: [], u: [], c: [], i: [] });
  const malla = g => { const o = new THREE.BufferGeometry(); [['position', g.p, 3], ['normal', g.n, 3], ['uv', g.u, 2], ['color', g.c, 3]].forEach(([k, a, s]) => o.setAttribute(k, new THREE.Float32BufferAttribute(a, s))); o.setIndex(g.i); return o; };
  const q = new Quaternion(), v = new Vector3(), Z = new Vector3(0, 0, 1);
  // Un plano de la lámina con centro o, mirando a d, girado a; no: normal con la que recibe la luz
  function plano(g, o, d, a, tam, cual, no, col) {
    q.setFromUnitVectors(Z, d); const b = g.p.length / 3, ca = Math.cos(a), sa = Math.sin(a), U = cual % 2 * .5, V = cual < 2 ? .5 : 0, m = .004;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y]) => {
      v.set((x * ca - y * sa) * tam / 2, (x * sa + y * ca) * tam / 2, 0).applyQuaternion(q); g.p.push(o.x + v.x, o.y + v.y, o.z + v.z);
      v.normalize().multiplyScalar(.45).add(no).normalize(); g.n.push(v.x, v.y, v.z);          // un poco abierta en las puntas: la copa no se ve lisa
      g.u.push(U + (x > 0 ? .5 - m : m), V + (y > 0 ? .5 - m : m)); g.c.push(...col);
    });
    g.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const P = { mat };
  /* Copa de radio rad: sirve para árboles, arbustos y matas de jardinera */
  P.copa = (rad, sem, o = {}) => {
    const r = azar(Math.round(sem * 1000) + 7), g = arma(), cual = o.cual ?? (r() < .5 ? 0 : 1), n = o.n || Math.round(26 + 34 * Math.min(1, rad)), tam = rad * (o.tam || .92);
    const tono = o.tono || [.86 + r() * .3, .9 + r() * .2, .8 + r() * .3], c = new Vector3(), d = new Vector3();
    for (let i = 0; i < n; i++) {
      const y = 1 - 2 * (i + .5) / n, h = Math.sqrt(1 - y * y), a = i * 2.399963 + r() * .5; d.set(Math.cos(a) * h, y, Math.sin(a) * h);
      const lob = 1 + .16 * Math.sin(d.x * 3.1 + sem) * Math.cos(d.y * 2.7 - sem * .6) + .1 * Math.sin(d.z * 4.3 + sem * 1.3), k = (i % 4 === 0 ? .45 + r() * .2 : .74 + r() * .2) * lob;
      c.copy(d).multiplyScalar(rad * k); const no = d.clone(); no.y += .25; no.normalize();
      const mira = d.clone().add(new Vector3(r() - .5, r() - .3, r() - .5).multiplyScalar(1.5)).normalize();
      const luz = (.34 + .66 * Math.min(1, Math.max(0, (k - .35) / .5))) * (.72 + .28 * Math.min(1, d.y + .75)) * (.88 + r() * .24);
      plano(g, c, mira, r() * A, tam * (.8 + r() * .4), cual, no, tono.map(t => t * luz));
    }
    return malla(g);
  };
  /* Mata de maceta: hojas grandes en arco que salen del centro. h: alto del follaje */
  P.mata = (h, sem, n = 15) => {
    const r = azar(sem * 131 + 3), g = arma(), T = 4;
    for (let i = 0; i < n; i++) {
      const a = i * 2.399963 + r() * .4, alto = h * (.55 + .45 * (1 - i / n)) * (.9 + r() * .2), fuera = h * (.28 + .5 * i / n) * (.85 + r() * .3), w = alto * (.34 + r() * .08), ca = Math.cos(a), sa = Math.sin(a), b = g.p.length / 3, l = .75 + r() * .4;
      for (let j = 0; j <= T; j++) {
        const t = j / T, x = fuera * t * t * 1.05, y = alto * (t * 1.25 - .42 * t * t * (1 + i / n)), nx = -.55 + 1.1 * t;
        [-1, 1].forEach(s => { const e = s * w / 2, cae = -Math.abs(e) * .22; g.p.push(ca * x - sa * e, y + cae, sa * x + ca * e); v.set(ca * -nx * .4 - sa * s * .3, 1, sa * -nx * .4 + ca * s * .3).normalize(); g.n.push(v.x, v.y, v.z); g.u.push(.25 + s * .245, .004 + t * .492); const o = l * (.35 + .65 * t); g.c.push(o * 1.9, o * 1.8, o * 1.4); });
        if (j < T) { const k = b + j * 2; g.i.push(k, k + 1, k + 3, k, k + 3, k + 2); }
      }
    }
    return malla(g);
  };
  // Mata de zacate: tres planos cruzados, con la luz del suelo
  P.zacate = (ancho, alto) => {
    const g = arma();
    for (let k = 0; k < 3; k++) { const a = k * A / 6, cx = Math.cos(a) * ancho / 2, cz = Math.sin(a) * ancho / 2, b = g.p.length / 3;
      g.p.push(-cx, 0, -cz, cx, 0, cz, cx, alto, cz, -cx, alto, -cz); g.u.push(.504, .004, .996, .004, .996, .49, .504, .49); g.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
      for (let j = 0; j < 4; j++) { g.n.push(0, 1, 0); const o = j < 2 ? .5 : 1.05; g.c.push(o, o, o); } }
    return malla(g);
  };
  return P;
};
