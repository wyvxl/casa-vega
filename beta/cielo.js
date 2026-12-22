/* Cielo físico de la beta (2026-12-22)
   ------------------------------------
   El color del cielo no está escogido a mano: sale de cómo la atmósfera reparte la luz del sol (dispersión de Rayleigh y de Mie y
   el ozono, el método de Nishita). Se calcula en la CPU a una tabla chica cada vez que cambia la hora (unos milisegundos) y el
   shader solo la lee. De la misma cuenta sale el color del sol: por eso al atardecer todo se pone naranja junto.
   Encima van las nubes, los cerros del fondo, las estrellas y la luna. Con el cielo de esa hora se arma el mapa de entorno, que
   es lo que alumbra la escena y lo que reflejan los vidrios y el piso.

   Unidades: la luz del sol fuera de la atmósfera vale E0. Todo lo demás guarda la proporción real con ella, menos la noche y las
   lámparas, que se suben para que se puedan ver. */
window.crearCielo = function (THREE, renderer, G) {
  'use strict';
  const { Vector3, Color } = THREE, E0 = 10;

  /* ---------- ruido que se repite sin costura (nubes, cerros, manchas de los materiales) ---------- */
  G.uRuido.value = (() => {
    const S = 256, out = new Uint8Array(S * S * 4);
    const h = (x, y, k) => { let n = Math.imul(x * 374761393 + y * 668265263 + k * 1274126177, 1103515245); n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
    [[4, 5], [8, 5], [16, 4], [32, 3]].forEach(([base, oct], c) => {
      const v = new Float32Array(S * S); let lo = 9, hi = -9;
      for (let o = 0, f = base, a = 1; o < oct; o++, f *= 2, a *= .5) {
        const g = new Float32Array(f * f); for (let i = 0; i < f * f; i++) g[i] = h(i % f, i / f | 0, c * 10 + o);
        for (let y = 0; y < S; y++) {
          const fy = y / S * f, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), r0 = y0 * f, r1 = (y0 + 1) % f * f;
          for (let x = 0; x < S; x++) {
            const fx = x / S * f, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % f;
            const p = g[r0 + x0], q = g[r0 + x1], r = g[r1 + x0], s = g[r1 + x1];
            v[y * S + x] += a * (p + (q - p) * sx + (r - p + (p - q - r + s) * sx) * sy);
          }
        }
      }
      for (const x of v) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
      for (let i = 0; i < S * S; i++) out[i * 4 + c] = (v[i] - lo) / (hi - lo) * 255;
    });
    const t = new THREE.DataTexture(out, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.needsUpdate = true; return t;
  })();

  /* ---------- atmósfera ---------- */
  const Re = 6360e3, Ra = 6420e3, HR = 7994, HM = 1200, bR = [5.8e-6, 13.5e-6, 33.1e-6], bM = 5e-6, bO = [.65e-6, 1.88e-6, .085e-6];
  const salida = (h, mu) => { const r = Re + h, b = r * mu; return -b + Math.sqrt(Math.max(0, b * b - r * r + Ra * Ra)); };
  const suelo = (h, mu) => { const r = Re + h, b = r * mu, d = b * b - r * r + Re * Re; return mu < 0 && d > 0; };
  const ozono = h => Math.max(0, 1 - Math.abs(h - 25000) / 15000);
  // Lo que queda de la luz después de cruzar la atmósfera desde la altura h en la dirección mu
  function pasa(h, mu, out, n = 8) {
    if (suelo(h, mu)) { out[0] = out[1] = out[2] = 0; return out; }
    const L = salida(h, mu), ds = L / n; let dR = 0, dM = 0, dO = 0;
    for (let i = 0; i < n; i++) {
      const s = (i + .5) * ds, r = Math.sqrt((Re + h) ** 2 + s * s + 2 * (Re + h) * s * mu), hh = r - Re;
      dR += Math.exp(-hh / HR) * ds; dM += Math.exp(-hh / HM) * ds; dO += ozono(hh) * ds;
    }
    for (let c = 0; c < 3; c++) out[c] = Math.exp(-(bR[c] * dR + bM * 1.1 * dM + bO[c] * dO)); return out;
  }
  const NA = 32, NE = 28, half = THREE.DataUtils.toHalfFloat;
  const tabla = () => { const t = new THREE.DataTexture(new Uint16Array(NA * NE * 4), NA, NE, THREE.RGBAFormat, THREE.HalfFloatType); t.magFilter = t.minFilter = THREE.LinearFilter; return t; };
  const tR = tabla(), tM = tabla(), T = [0, 0, 0], hor = new Color(), cen = new Color(), solC = new Color();
  // Llena las dos tablas (Rayleigh con su fase, Mie sin ella) para el sol a la altura el: ancho, acimut desde el sol; alto, raíz de la altura
  function integra(el, lluvia) {
    const ss = Math.sin(el), cs = Math.cos(el), N = 14; hor.setRGB(0, 0, 0); cen.setRGB(0, 0, 0);
    for (let j = 0; j < NE; j++) {
      const v = j / (NE - 1), e = Math.max(.002, v * v * Math.PI / 2), se = Math.sin(e), ce = Math.cos(e), L = salida(300, se), ds0 = L / N;
      const P = [];                                            // la luz del sol que llega a cada tramo depende también del acimut
      for (let i = 0; i < NA; i++) {
        const a = i / (NA - 1) * Math.PI, mu = se * ss + ce * cs * Math.cos(a), fR = .0596831 * (1 + mu * mu);
        let oR = 0, oM = 0, oO = 0; const R = [0, 0, 0], Mi = [0, 0, 0];
        for (let k = 0; k < N; k++) {
          const t0 = (k / N) ** 2 * L, t1 = ((k + 1) / N) ** 2 * L, s = (t0 + t1) / 2, ds = t1 - t0;
          const x = s * ce, y = Re + 300 + s * se, r = Math.hypot(x, y), h = r - Re, dR = Math.exp(-h / HR) * ds, dM = Math.exp(-h / HM) * ds;
          oR += dR / 2; oM += dM / 2; oO += ozono(h) * ds;
          const nx = x / r, ny = y / r; pasa(h, nx * Math.cos(a) * cs + ny * ss, T, 6);
          const difusa = .1 * Math.max(0, Math.min(1, (el + .12) * 3));   // lo que ya rebotó varias veces en el aire: casi parejo
          for (let c = 0; c < 3; c++) {
            const tr = Math.exp(-(bR[c] * oR + bM * 1.1 * oM + bO[c] * oO));
            R[c] += tr * bR[c] * dR * (T[c] * fR * 1.25 + difusa * (.95 - .12 * c) * (.45 + .55 * se)); Mi[c] += tr * bM * dM * T[c];
          }
          oR += dR / 2; oM += dM / 2;
        }
        const o = (j * NA + i) * 4, gris = R[0] * .25 + R[1] * .5 + R[2] * .25;
        for (let c = 0; c < 3; c++) {
          R[c] += (gris * .75 * [.93, 1, 1.07][c] - R[c]) * lluvia * .9; Mi[c] *= 1 - lluvia * .92;
          tR.image.data[o + c] = half(R[c] * E0); tM.image.data[o + c] = half(Mi[c] * E0);
        }
        if (j === 5) { hor.r += R[0] * E0 / NA; hor.g += R[1] * E0 / NA; hor.b += R[2] * E0 / NA; }
        if (j === NE - 5) { cen.r += R[0] * E0 / NA; cen.g += R[1] * E0 / NA; cen.b += R[2] * E0 / NA; }
      }
    }
    tR.needsUpdate = tM.needsUpdate = true;
    pasa(300, Math.max(ss, -.02), T, 24); solC.setRGB(T[0], T[1], T[2]).multiplyScalar(E0);
  }

  /* ---------- dibujo ---------- */
  const U = {
    tR: { value: tR }, tM: { value: tM }, uRuido: G.uRuido, uSolD: { value: new Vector3(0, 1, 0) }, uSolC: { value: solC }, uLunaD: { value: new Vector3(-.45, .62, .64).normalize() },
    uNoche: { value: 0 }, uNubes: { value: .72 }, uLluvia: { value: 0 }, uDisco: { value: 1 }, uTierra: { value: new Color() }, uCenit: { value: cen }, uHoriz: { value: hor }, uT: { value: 0 }
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: U, side: THREE.BackSide, depthWrite: false, toneMapped: false, fog: false,
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=vec4(p.xy,p.w*.99999,p.w); }',
    fragmentShader: `
      uniform sampler2D tR, tM, uRuido; uniform vec3 uSolD, uSolC, uLunaD, uTierra, uCenit, uHoriz; uniform float uNoche, uNubes, uLluvia, uDisco, uT; varying vec3 vD;
      vec3 atm(vec3 d, float mie){
        vec2 a=normalize(d.xz+1e-5), s=normalize(uSolD.xz+1e-5); float e=asin(clamp(d.y,0.,1.)), mu=dot(d,uSolD);
        vec2 q=vec2(acos(clamp(dot(a,s),-1.,1.))/3.14159265,sqrt(e/1.5707963)); q=q*vec2(${NA - 1}.,${NE - 1}.)/vec2(${NA}.,${NE}.)+.5/vec2(${NA}.,${NE}.);
        float g=.76, f=.1193662*(1.-g*g)*(1.+mu*mu)/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
        return texture2D(tR,q).rgb+texture2D(tM,q).rgb*f*mie;
      }
      float nube(vec2 p){ return texture2D(uRuido,p).r*.62+texture2D(uRuido,p*2.7+.31).g*.27+texture2D(uRuido,p*7.3).b*.11; }
      void main(){
        vec3 d=normalize(vD); float mu=dot(d,uSolD); vec3 az=vec3(d.x,max(d.y,.0),d.z);
        vec3 c=atm(normalize(az+vec3(0.,.004,0.)),1.);
        vec3 noche=mix(vec3(.012,.016,.028),vec3(.003,.0055,.013),smoothstep(0.,.5,d.y))*uNoche*.55; c+=noche;
        if(d.y>0.){
          // Estrellas: una por celda, de tamaño y brillo al azar
          if(uNoche>.05 && uDisco>.5){ vec3 g=d*90., k=floor(g), f=fract(g)-.5; vec3 h=fract(sin(vec3(dot(k,vec3(127.1,311.7,74.7)),dot(k,vec3(269.5,183.3,246.1)),dot(k,vec3(113.5,271.9,124.6))))*43758.5453);
            float b=step(.955,h.x)*smoothstep(.13,.0,length(f-(h-.5)*.6)); c+=b*mix(vec3(1.,.82,.62),vec3(.7,.84,1.),h.y)*(.08+.5*h.z*h.z*h.z)*uNoche*smoothstep(.02,.25,d.y)*(1.-uLluvia); }
          float ml=dot(d,uLunaD); if(uDisco>.5) c+=uNoche*(1.-uLluvia)*(vec3(.95,.93,.85)*smoothstep(.99985,.9999,ml)*(1.4+.8*texture2D(uRuido,d.xy*9.).g)+vec3(.05,.06,.08)*pow(max(ml,0.),400.));
          // Nubes en una capa plana; se aclaran del lado del sol
          vec2 p=d.xz/(d.y+.11)*.055+vec2(uT*.0006,0.); float cob=mix(.62,.25,max(uNubes,uLluvia)), n=nube(p), den=smoothstep(cob,cob+.26,n);
          float n2=nube(p+uSolD.xz*.012/(abs(uSolD.y)+.35)), luz=exp(-max(0.,n2-cob)*mix(4.2,6.,uLluvia));
          vec3 sol=uSolC*smoothstep(-.03,.12,uSolD.y);
          vec3 cn=sol*luz*(.13+.5*pow(max(mu,0.),12.)*(1.-den*.6))*(1.-uLluvia*.8)+uCenit*(.75-.3*uLluvia)+uHoriz*.55+vec3(.006,.008,.013)*uNoche;
          c=mix(c,cn,den*smoothstep(.0,.16,d.y)*.93);
        }
        c+=uDisco*uSolC*smoothstep(.99997,.999985,mu)*90.*step(0.,d.y)*(1.-uLluvia)*(1.-uNoche);
        // Cerros: tres filas, cada una más clara y azul con la distancia
        float u=atan(d.z,d.x)/6.2831853; vec3 lej=atm(normalize(vec3(d.x,.03,d.z)),.35)+noche;
        vec3 verde=vec3(.045,.075,.03)*(uSolC*max(uSolD.y,.0)*.6+uCenit*2.2)*.32;
        for(int i=0;i<3;i++){ float fi=float(i), al=.115-.028*fi, m=al*(.35+.95*texture2D(uRuido,vec2(u*(1.+fi)+fi*.23,.13+fi*.31)).r)+.006*texture2D(uRuido,vec2(u*(9.+fi*4.),.7)).g;
          float so=.75+.5*texture2D(uRuido,vec2(u*14.,d.y*9.+fi*.2)).b;
          c=mix(c,mix(verde*so,lej,.72-.2*fi+uLluvia*.2),smoothstep(m+.0014,m-.0014,d.y)); }
        if(d.y<.012) c=mix(c,uTierra,smoothstep(.012,-.05,d.y));
        gl_FragColor=vec4(max(c,vec3(0.)),1.);
      }`
  });
  const bola = new THREE.SphereGeometry(1, 48, 24);
  const malla = new THREE.Mesh(bola, mat); malla.frustumCulled = false; malla.renderOrder = -10; malla.userData.noPick = true;
  // La copia para el mapa de entorno: sin el disco del sol (esa luz ya la pone el sol) ni las estrellas
  const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(bola, mat)); envScene.children[0].frustumCulled = false;
  const pm = new THREE.PMREMGenerator(renderer);
  let rt = null, sucio = true, elA = 9, llA = 9;

  const C = { malla, U, E0, sol: solC, horizonte: new Color(), cenit: cen, tierra: U.uTierra.value };
  /* d: dirección del sol; lluvia de 0 a 1; noche de 0 a 1 */
  C.poner = (d, lluvia, noche) => {
    const el = Math.asin(Math.max(-1, Math.min(1, d.y)));
    U.uSolD.value.copy(d); U.uLluvia.value = lluvia; U.uNoche.value = noche;
    if (Math.abs(el - elA) > .002 || Math.abs(lluvia - llA) > .02) { integra(el, lluvia); elA = el; llA = lluvia; }
    // La tierra devuelve la luz que le cae: es el reflejo que alumbra por debajo aleros y cielos rasos
    const s = Math.max(0, d.y) * (1 - .8 * lluvia);
    C.tierra.setRGB(.105 * (solC.r * s + cen.r * 3.2) / 3.14 + .0022 * noche, .1 * (solC.g * s + cen.g * 3.2) / 3.14 + .0026 * noche, .075 * (solC.b * s + cen.b * 3.2) / 3.14 + .004 * noche);
    C.horizonte.copy(hor).lerp(cen, .25); C.horizonte.r += .006 * noche; C.horizonte.g += .008 * noche; C.horizonte.b += .014 * noche;
    sucio = true;
  };
  // Mapa de entorno de la hora. Se rehace solo si algo cambió; devuelve la textura
  C.entorno = () => {
    if (!sucio && rt) return rt.texture;
    sucio = false; const sm = renderer.shadowMap.needsUpdate; renderer.shadowMap.needsUpdate = false;
    U.uDisco.value = 0; const nuevo = pm.fromScene(envScene, 0, .1, 10, { size: 128 }); U.uDisco.value = 1;
    renderer.shadowMap.needsUpdate = sm; if (rt) rt.dispose(); rt = nuevo; return rt.texture;
  };
  return C;
};
