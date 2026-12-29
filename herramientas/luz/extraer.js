/* Se corre DENTRO de la página de la beta (consola o navegador automatizado), donde `x` evalúa código con las variables de la
   página. Devuelve la casa como triángulos en sus propias coordenadas: posiciones (base64 de Float32) y qué tan clara es cada cara.
   Los armarios abiertos no van (window.SIN_ARMARIOS = true antes de cargar la página): la cuadrícula de 15 cm es muy gruesa para
   ellos y quedarían oscuros por dentro */
(x => {
  const THREE = window.THREE, inv = x('(house.updateMatrixWorld(true), house.matrixWorld.clone().invert())'), pos = [], alb = [];
  const fuera = new Set(x('[doorD1, doorD2, DOORS[4].leaf, ...roomLights.map(l => l.userData.fx), fridgeDoor]'));   // puertas de adentro abiertas; la refri, cerrada, la hace su caja
  const v = new THREE.Vector3(), m = new THREE.Matrix4();
  const camina = o => {
    if (!o.visible || fuera.has(o)) return;
    if (o.isMesh && !o.isInstancedMesh && !o.userData.noPick) {
      m.multiplyMatrices(inv, o.matrixWorld); const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, p = g.attributes.position, n = p.count;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      (Array.isArray(o.material) && g.groups.length ? g.groups : [{ start: 0, count: n, materialIndex: 0 }]).forEach(q => {
        const mat = ms[q.materialIndex]; if (!mat || mat.transparent || !mat.isMeshStandardMaterial || (mat.defines && 'HOJA' in mat.defines)) return;
        const c = mat.color, base = mat.map ? .8 : 1, a = Math.min(.85, (c.r + c.g + c.b) / 3 * base);
        for (let i = q.start; i < Math.min(n, q.start + q.count); i += 3) {
          for (let k = 0; k < 3; k++) { v.fromBufferAttribute(p, i + k).applyMatrix4(m); pos.push(v.x, v.y, v.z); }
          alb.push(a);
        }
      });
    }
    o.children.forEach(camina);
  };
  x('[house, roof, furn, site, neighbors, extra]').forEach(camina);
  const b64 = f => { const b = new Uint8Array(f.buffer); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  const lamparas = x('lamps').map(l => { const p = new THREE.Vector3().setFromMatrixPosition(l.matrixWorld).applyMatrix4(inv); return [p.x, p.y, p.z]; });
  return { pos: b64(new Float32Array(pos)), alb: b64(new Float32Array(alb)), lamparas };
})
