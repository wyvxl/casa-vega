/* Imagen realista de la beta (2026-12-22)
   ---------------------------------------
   Todo lo que convierte la escena en imagen vive aquí; la página arma la casa y llama a `crearImagen`.

   - Color físico: la luz se suma en lineal y sin tope (HDR). Una sola curva, al final, la pasa a la pantalla, como una cámara.
   - Luz: el sol con su sombra, el cielo (de cielo.js) que alumbra todo, y las lámparas de los cuartos. Cuánto cielo y cuánta
     lámpara llega a cada punto de la casa sale de un volumen calculado de antemano (luz-datos.js, ver herramientas/luz): por eso
     la luz entra por las ventanas y no atraviesa las paredes.
   - Oclusión ambiental: oscurece rincones y contactos. Se calcula a media resolución y solo toca la luz del cielo, no el sol.
   - Rayos de sol: con el sol bajo y a la vista, la luz pasa por los huecos del techo y de los árboles.
   - Vista quieta: en vez de dejar de dibujar de una vez, suma unos 60 cuadros con el sol, el cielo y la cámara apenas corridos.
     El promedio da sombras suaves de verdad y bordes limpios. Después no dibuja más, así que no gasta batería.

   Las piezas de Three.js que no hacen falta (luces en bucle, tone mapping por material) se cambian por las de aquí en
   ShaderChunk, antes de que se compile ningún material. */
window.crearImagen = function (THREE, renderer, scene, camera) {
  'use strict';
  const { ShaderChunk, Vector2, Vector3, Vector4, Matrix4 } = THREE;
  const LUCES = 8;

  /* ---------- uniformes compartidos por todos los materiales ---------- */
  const tex1 = (r, g, b) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.needsUpdate = true; return t; };
  const vol1 = new THREE.Data3DTexture(new Uint8Array([255, 128, 128, 128]), 1, 1, 1); vol1.needsUpdate = true;
  const G = {
    uAO: { value: tex1(255, 255, 255) }, uPx: { value: new Vector2(1, 1) },
    uCasa: { value: new Matrix4() }, uTecho: { value: 1 },
    uVol: { value: vol1 }, uVolMin: { value: new Vector3() }, uVolTam: { value: new Vector3(1, 1, 1) }, uVolN: { value: new Vector4(1, 1, 1, 0) },
    uCajaMin: { value: new Vector3() }, uCajaMax: { value: new Vector3() },
    uLuz: { value: Array.from({ length: LUCES }, () => new Vector4()) }, uLuzC: { value: Array.from({ length: LUCES }, () => new Vector3()) }, uLuzOn: { value: 0 },
    uSol: { value: 1 }, uDomo: { value: new Vector4(0, 1, 0, 0) }, uSuelo: { value: .3 },
    uRuido: { value: tex1(128, 128, 128) }, uMojado: { value: 0 }, uExpo: { value: 1 }, uViento: { value: new Vector4(1, 0, 0, 0) }
  };
  THREE.Material.prototype.onBeforeCompile = function (sh) { if (!this.isShaderMaterial) Object.assign(sh.uniforms, G); };

  /* ---------- curva de la película ----------
     ACES Filmic completo (el mismo de THREE.ACESFilmicToneMapping, ajuste de Stephen Hill), con sus dos matrices: los colores muy
     fuertes se van aclarando como en una película en vez de quedar planos. Se aplica una sola vez, al final. Tiene inversa: con
     ella las líneas de información (lindero, medidas) salen del color que dice el código, sin importar la exposición */
  const mat3G = m => { const e = m.elements; return `mat3(${Array.from(e, v => v.toFixed(7)).join(',')})`; };
  const ACES_A = new THREE.Matrix3().set(.59719, .35458, .04823, .07600, .90834, .01566, .02840, .13383, .83777);
  const ACES_B = new THREE.Matrix3().set(1.60475, -.53108, -.07367, -.10208, 1.10813, -.00605, -.00327, -.07276, 1.07602);
  const CURVA = `
    vec3 curva(vec3 x){ x=${mat3G(ACES_A)}*(x*CURVA_K); x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081); return clamp(${mat3G(ACES_B)}*x,0.,1.); }
    vec3 curvaInv(vec3 y){ y=clamp(${mat3G(ACES_B.clone().invert())}*min(y,vec3(.98)),0.,.985); vec3 a=.983729*y-1., b=.4329510*y-.0245786, c=.238081*y+.000090537;
      return max(${mat3G(ACES_A.clone().invert())}*((-b-sqrt(max(b*b-4.*a*c,0.)))/(2.*a)),0.)/CURVA_K; }`.replaceAll('CURVA_K', '1.3');

  /* ---------- cambios a los materiales ---------- */
  const DECL = `
    uniform highp sampler3D uVol; uniform sampler2D uAO, uRuido; uniform vec2 uPx; uniform mat4 uCasa; uniform float uTecho;
    uniform vec3 uVolMin, uVolTam, uCajaMin, uCajaMax; uniform vec4 uVolN; uniform vec4 uLuz[${LUCES}]; uniform vec3 uLuzC[${LUCES}];
    uniform float uLuzOn, uSol, uSuelo, uMojado; uniform vec4 uDomo;
    vec3 posMundo(vec3 pv){ return ((vec4(pv,1.)-viewMatrix[3])*viewMatrix).xyz; }
    // El volumen guarda 5 bloques apilados en z: cielo (promedio y dirección), lámparas directas 0-3 y 4-7, y su rebote
    vec4 bloque(vec3 q, float b){ float z=clamp(q.z*uVolN.z,.5,uVolN.z-.5); return texture(uVol,vec3(q.xy,(z+b*uVolN.z)/(uVolN.z*5.))); }
    float cajaDentro(vec3 p, vec3 a, vec3 b, float m){ vec3 d=min(p-a,b-p); return smoothstep(0.,m,min(d.x,min(d.y,d.z))); }
  `;
  ShaderChunk.lights_physical_pars_fragment += DECL;

  {
    const s = ShaderChunk.lights_fragment_begin, i = s.indexOf('IncidentLight directLight;'), j = s.indexOf('#if ( NUM_RECT_AREA_LIGHTS');
    ShaderChunk.lights_fragment_begin = s.slice(0, i) + `
    IncidentLight directLight;
    vec3 posM = posMundo(geometryPosition), norG = transformNormalByInverseViewMatrix(nonPerturbedNormal, viewMatrix), norM = transformNormalByInverseViewMatrix(geometryNormal, viewMatrix);
    #ifdef HOJA
      norG = norM;
    #endif
    // Punto en coordenadas de la casa, separado un poco de la superficie para no leer la luz del otro lado de la pared
    vec3 posC = (uCasa*vec4(posM,1.)).xyz + mat3(uCasa)*norG*.09, volQ = (posC-uVolMin)/uVolTam;
    float enVol = cajaDentro(volQ,vec3(0.),vec3(1.),.04)*uVolN.w*uTecho, enCasa = cajaDentro(posC,uCajaMin,uCajaMax,.12)*uTecho;
    vec3 rebote = vec3(0.);
    #if NUM_DIR_LIGHTS > 0
    if (uSol > 0.) {
      directLight.color = directionalLights[0].color; directLight.direction = directionalLights[0].direction; directLight.visible = true;
      float nl = dot(geometryNormal, directLight.direction);
      #ifdef HOJA
        // La hoja deja pasar luz: se ve más clara y amarilla cuando el sol le da por detrás
        float paso = smoothstep(-.1,1.,-dot(geometryViewDir,directLight.direction));
        nl = nl*.5+.5;
      #endif
      if (nl > 0.) {
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
          if (receiveShadow) { DirectionalLightShadow ds = directionalLightShadows[0];
            directLight.color *= getShadow(directionalShadowMap[0], ds.shadowMapSize, ds.shadowIntensity, ds.shadowBias, ds.shadowRadius, vDirectionalShadowCoord[0]); }
        #endif
        #ifdef HOJA
          reflectedLight.directDiffuse += directLight.color*BRDF_Lambert(material.diffuseContribution)*(nl*nl*.75 + vec3(1.15,1.1,.45)*(.18+.9*paso*paso));
        #else
          RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
        #endif
      }
    }
    #endif
    if (uLuzOn > 0.) {
      vec4 v0 = vec4(1.), v1 = vec4(1.);
      bool fuera = any(lessThan(volQ,vec3(0.))) || any(greaterThan(volQ,vec3(1.)));
      if (!fuera && uVolN.w > 0.) {
        v0 = bloque(volQ.xzy,1.); v1 = bloque(volQ.xzy,2.);
        vec4 r0 = bloque(volQ.xzy,3.), r1 = bloque(volQ.xzy,4.);
        r0 *= r0; r1 *= r1;
        for (int i=0;i<4;i++) { rebote += r0[i]*uLuzC[i]*uLuz[i].w + r1[i]*uLuzC[i+4]*uLuz[i+4].w; }
      }
      for (int i=0;i<${LUCES};i++) {
        vec4 l = uLuz[i]; if (l.w <= 0.) continue;
        vec3 d = l.xyz-posC; float r2 = dot(d,d); if (r2 > 90.) continue;
        vec3 dir = d*inversesqrt(r2);
        if (dot(mat3(uCasa)*norG,dir) <= 0.) continue;
        float ve = i < 4 ? v0[i] : v1[i-4];
        if (fuera && uVolN.w > 0.) {
          // Afuera no hay nada que tape: vale lo que se ve de la lámpara donde el rayo sale de la casa
          vec3 t = (vec3(greaterThan(volQ,vec3(1.)))-volQ)/(d/uVolTam); t = mix(vec3(0.),t,vec3(greaterThan(abs(volQ-.5),vec3(.5))));
          vec3 q = volQ+(d/uVolTam)*max(t.x,max(t.y,t.z))*1.02; vec4 v = bloque(clamp(q,0.,1.).xzy, i < 4 ? 1. : 2.); ve = v[i < 4 ? i : i-4];
        }
        ve = smoothstep(.04,.96,ve); if (ve <= 0.) continue;
        directLight.direction = normalize((viewMatrix*vec4(transpose(mat3(uCasa))*dir,0.)).xyz); directLight.visible = true;
        directLight.color = uLuzC[i]*(l.w*ve/(r2+.06));
        RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
      }
    }
    ` + s.slice(j);
  }
  // La curva .5*(2v)^.6 aclara los cuartos: la cámara de verdad no llega a ver a la vez adentro y afuera, y aquí hace falta.
  // Luz del cielo: lo que da el mapa de entorno por cuánto cielo se ve desde el punto
  ShaderChunk.lights_fragment_maps += `
    {
      float ao = 1.;
      #ifndef HOJA
        ao = texture(uAO, gl_FragCoord.xy*uPx).r;
      #endif
      float arriba = .5+.5*norM.y, suelo = uSuelo*(1.-arriba), todo = arriba+suelo, kDif = ao, kEsp = ao;
      #if NUM_DIR_LIGHTS > 1 && defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
      if (uDomo.w > 0. && enCasa < 1.) {
        vec3 c = vDirectionalShadowCoord[1].xyz/vDirectionalShadowCoord[1].w; float v = 1.;
        if (receiveShadow && all(greaterThan(c,vec3(0.))) && all(lessThan(c,vec3(1.)))) v = texture(directionalShadowMap[1], vec3(c.xy,c.z+directionalLightShadows[1].shadowBias));
        float co = max(0.,dot(norM,uDomo.xyz));
        #ifdef HOJA
          co = .5*co+.25;
        #endif
        kDif = (2.*co*v + suelo*ao)/todo; kEsp = mix(.35,1.,v)*ao;
      }
      #endif
      float k = uDomo.w > 0. ? enCasa*uVolN.w : enVol;
      if (k > 0.) {
        vec4 s = bloque(clamp(volQ,0.,1.).xzy,0.); s.x = .5*pow(2.*s.x*s.x+.004,.6); s.yzw = (s.yzw*2.-1.)*s.x*mix(2.,.9,enCasa); s *= 1.+.45*enCasa;
        vec3 nC = mat3(uCasa)*norM, rC = mat3(uCasa)*transformNormalByInverseViewMatrix(reflect(-geometryViewDir,geometryNormal),viewMatrix);
        kDif = mix(kDif, max(0.,s.x+dot(s.yzw,nC))/todo*mix(1.,ao,.8), k);
        kEsp = mix(kEsp, clamp((s.x+dot(s.yzw,rC))*1.6,0.,1.)*ao, k);
      }
      // Balance de blancos: la sombra no sale tan azul como es, y adentro la luz ya rebotó en paredes claras
      irradiance = mix(irradiance, dot(irradiance,vec3(.3,.55,.15))*vec3(1.03,1.,.95), .4+.42*k); radiance = mix(radiance, vec3(dot(radiance,vec3(.3,.55,.15))), .6*k);
      irradiance *= kDif; radiance *= kEsp;
      #ifdef HOJA
        irradiance *= OSCURO;
      #endif
      irradiance += rebote*mix(1.,ao,.8);
      #ifdef USE_CLEARCOAT
        // Adentro, el barniz refleja el cuarto (su luz promedio), no el cielo que hay encima del techo
        clearcoatRadiance = mix(clearcoatRadiance*kEsp, irradiance*.16 + dot(clearcoatRadiance,vec3(.3,.55,.15))*kEsp*.12, k);
      #endif
    }`;

  // Superficies: manchas grandes para que la textura no se note repetida, tierra salpicada en la base y piso mojado con la lluvia
  ShaderChunk.color_fragment += `
    #if defined( STANDARD ) && ( defined( SUELO ) || defined( PARED ) )
      vec3 pM = posMundo(-vViewPosition), nM = normalize(cross(dFdx(pM),dFdy(pM)));
      #ifdef SUELO
        vec4 rA = texture(uRuido,pM.xz*.043), rB = texture(uRuido,pM.zx*.19+.37);
        #ifdef USE_MAP
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuse*texture(map,vMapUv*.31+.17).rgb, .5*rB.g);
        #endif
        diffuseColor.rgb *= mix(.66,1.3,rA.r*.65+rB.r*.35);
        #ifdef ZACATE
          diffuseColor.rgb *= mix(vec3(1.),vec3(1.32,1.08,.62),smoothstep(.45,.8,rB.r*.6+rA.g*.4)*.75)*mix(.7,1.15,texture(uRuido,pM.xz*.9).b);
        #endif
      #endif
      #ifdef PARED
        vec2 qM = vec2(pM.x+pM.z,pM.y); vec4 rA = texture(uRuido,qM*vec2(.11,.07)), rB = texture(uRuido,qM*vec2(.9,.12));
        diffuseColor.rgb *= mix(.93,1.04,rA.r*.6+rB.g*.4);
      #endif
    #endif`;
  ShaderChunk.roughnessmap_fragment += `
    float mojado = 0.;
    #ifndef HOJA
    if (uMojado > 0.) {
      vec3 pW = posMundo(-vViewPosition), cW = (uCasa*vec4(pW,1.)).xyz;
      float alto = smoothstep(.55,.95,transformNormalByInverseViewMatrix(normalize(vNormal),viewMatrix).y);
      mojado = uMojado*alto*(1.-cajaDentro(cW,uCajaMin-vec3(.5,1.,.9),uCajaMax+vec3(.5,0.,1.),.3)*uTecho);
      #ifdef ZACATE
        float charco = 0.; alto *= .5; mojado *= .5;
      #else
        float charco = smoothstep(.5,.62,texture(uRuido,pW.xz*.12).g);
      #endif
      diffuseColor.rgb *= mix(1.,.55,mojado); roughnessFactor = mix(roughnessFactor,mix(.42,.06,charco),mojado);
    }
    #endif\n`;
  ShaderChunk.normal_fragment_maps += `
    #if defined( STANDARD )
      if (mojado > 0.) normal = normalize(mix(normal,nonPerturbedNormal,mojado*.75));
    #endif`;
  // El vidrio refleja más de canto: el reflejo se suma entero aunque el vidrio sea casi transparente
  ShaderChunk.opaque_fragment = `
    #ifdef VIDRIO
      float fV = .04+.96*pow(1.-saturate(abs(dot(normal,normalize(vViewPosition)))),5.), aV = diffuseColor.a+(1.-diffuseColor.a)*fV;
      outgoingLight = (outgoingLight-totalSpecular)*diffuseColor.a/aV + totalSpecular/aV; diffuseColor.a = aV;
    #endif
    #ifndef STANDARD
      #ifdef HALO
        outgoingLight *= .5/uExpo;
      #else
      outgoingLight = curvaInv(outgoingLight)/uExpo;           // líneas, letreros y partículas: salen del color que dice el código
      #endif
    #endif\n` + ShaderChunk.opaque_fragment;
  ShaderChunk.fog_pars_fragment += `\nuniform float uExpo;\n#ifndef STANDARD\n${CURVA}\n#endif\n`;
  ShaderChunk.fog_fragment = `
    #ifdef USE_FOG
      float fogFactor = 1.-exp(-max(0.,vFogDepth-fogNear)*2.2/(fogFar-fogNear));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
    #endif`;
  // Viento: solo mueve las hojas en el juego (uViento.z es cuánto)
  ShaderChunk.begin_vertex += `
    #ifdef HOJA
      if (uViento.z > 0.) { vec4 pV = modelMatrix*vec4(position,1.);
        #ifdef USE_INSTANCING
          pV = modelMatrix*instanceMatrix*vec4(position,1.);
        #endif
        float oV = uViento.w*1.7+pV.x*.7+pV.z*.5; transformed.xz += uViento.xy*uViento.z*(sin(oV)*.6+sin(oV*2.7+pV.y*3.)*.3)*FLEX; }
    #endif`;
  ShaderChunk.common += '\n#ifdef HOJA\nuniform vec4 uViento;\n#endif\n';

  // Lo que brilla solo (bombillos, estrellas, el piso escogido) brilla igual sin importar la exposición
  ShaderChunk.emissivemap_fragment += '\n#ifdef STANDARD\ntotalEmissiveRadiance *= 1.3/uExpo;\n#endif\n';

  // Marcas de los materiales: SUELO, PARED, VIDRIO, HOJA y HALO (resplandor que se suma)
  {
    // En las hojas la normal apunta hacia afuera de la copa: no se voltea al verlas por detrás
    const a = '#ifdef DOUBLE_SIDED\n\t\tnormal *= faceDirection;', c = ShaderChunk.normal_fragment_begin;
    if (!c.includes(a)) console.warn('imagen.js: cambió normal_fragment_begin');
    ShaderChunk.normal_fragment_begin = c.replace(a, '#if defined( DOUBLE_SIDED ) && ! defined( HOJA )\n\t\tnormal *= faceDirection;');
  }
  const marca = (m, d, v = '') => { m.defines = Object.assign(m.defines || {}, { [d]: v }); m.needsUpdate = true; return m; };

  /* ---------- pasadas de pantalla completa ---------- */
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(tri); quad.frustumCulled = false;
  const qScene = new THREE.Scene(); qScene.add(quad); qScene.matrixAutoUpdate = false;
  const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const paso = (frag, uniforms) => new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    vertexShader: 'in vec3 position; out vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: 'precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o;\n' + frag
  });
  const correr = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(qScene, qCam); };
  const u = v => ({ value: v });
  const IGN = 'float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }';

  const mAO = paso(`uniform sampler2D tD; uniform vec2 uPx, uTan, uNF; uniform float uEsc, uFase; ${IGN}
    float Z(vec2 q){ float d=textureLod(tD,q,0.).r; return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x)); }
    vec3 P(vec2 q){ float z=Z(q); return vec3((q*2.-1.)*uTan*z,-z); }
    void main(){
      vec3 p=P(vUv); if(-p.z>70.){ o=vec4(1.); return; }
      vec3 a=P(vUv+vec2(uPx.x,0.))-p, b=p-P(vUv-vec2(uPx.x,0.)), c=P(vUv+vec2(0.,uPx.y))-p, d=p-P(vUv-vec2(0.,uPx.y));
      vec3 n=normalize(cross(abs(a.z)<abs(b.z)?a:b, abs(c.z)<abs(d.z)?c:d));
      float R=.55*(1.+(-p.z)*.035), r=clamp(R*uEsc/-p.z,4.,70.), an=6.2832*fract(ign(gl_FragCoord.xy)+uFase), s=0., bias=.004+.0016*-p.z;
      for(int i=0;i<10;i++){
        float t=(float(i)+.5)/10., g=an+float(i)*2.39996; vec3 v=P(vUv+vec2(cos(g),sin(g))*r*t*uPx)-p;
        float vv=dot(v,v), f=max(0.,1.-vv/(R*R)); s+=f*max(0.,(dot(v,n)-bias)/sqrt(vv+1e-4));
      }
      o=vec4(pow(clamp(1.-s*.21,0.,1.),1.25));
    }`, { tD: u(null), uPx: u(new Vector2()), uTan: u(new Vector2()), uNF: u(new Vector2()), uEsc: u(1), uFase: u(0) });
  const mSuave = paso(`uniform sampler2D tA, tD; uniform vec2 uPx, uNF;
    float Z(vec2 q){ float d=textureLod(tD,q,0.).r; return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x)); }
    void main(){ float z=Z(vUv), s=0., w=0.;
      for(int y=0;y<4;y++) for(int x=0;x<4;x++){ vec2 q=vUv+(vec2(x,y)-1.5)*uPx; float k=max(1e-3,1.-abs(Z(q)-z)*8./(1.+z*.35)); s+=k*textureLod(tA,q,0.).r; w+=k; }
      o=vec4(s/w); }`, { tA: u(null), tD: u(null), uPx: u(new Vector2()), uNF: mAO.uniforms.uNF });
  // Acumular: se guarda c/(1+máx) para que un brillo fuerte no deje bordes dentados
  const mSuma = paso(`uniform sampler2D tN, tV; uniform float uK;
    void main(){ vec3 c=min(textureLod(tN,vUv,0.).rgb,vec3(200.)); c/=1.+max(c.r,max(c.g,c.b)); o=vec4(uK>=1.?c:mix(textureLod(tV,vUv,0.).rgb,c,uK),1.); }`, { tN: u(null), tV: u(null), uK: u(1) });
  const DES = 'vec3 L(sampler2D t, vec2 q){ vec3 c=textureLod(t,q,0.).rgb; return uAcu>.5 ? c/max(1e-3,1.-max(c.r,max(c.g,c.b))) : c; }';
  const mBaja = paso(`uniform sampler2D tA; uniform vec2 uPx; uniform float uAcu, uUmbral, uExpo; ${DES}
    void main(){ vec3 s=vec3(0.); float w=0.;
      for(int i=0;i<4;i++){ vec3 c=min(L(tA,vUv+(vec2(i&1,i>>1)*2.-1.)*uPx),vec3(80.)); float m=max(c.r,max(c.g,c.b));
        if(uUmbral>0.){ float e=m*uExpo; c*=max(0.,e-uUmbral)/max(e,1e-4); m*=uExpo; float k=1./(1.+m); s+=c*k; w+=k; } else { s+=c; w+=1.; } }
      o=vec4(s/w,1.); }`, { tA: u(null), uPx: u(new Vector2()), uAcu: u(0), uUmbral: u(0), uExpo: G.uExpo });
  const mSube = paso(`uniform sampler2D tA, tB; uniform vec2 uPx;
    void main(){ vec3 s=textureLod(tA,vUv,0.).rgb*4.;
      for(int i=0;i<4;i++){ s+=textureLod(tA,vUv+(vec2(i&1,i>>1)*2.-1.)*uPx,0.).rgb*2.; }
      o=vec4(textureLod(tB,vUv,0.).rgb+s/12.*.9,1.); }`, { tA: u(null), tB: u(null), uPx: u(new Vector2()) });
  /* Rayos de sol: desde cada punto se camina hacia el sol sobre la imagen y se suma la luz del cielo que se ve en el camino; el
     techo y los árboles la tapan, y de ahí salen los rayos. Son dos pasadas de 10 pasos (la segunda, con pasos 10 veces más
     largos, sobre la primera): dan 100 muestras por el precio de 20. A un cuarto de la resolución. La máscara es la profundidad
     (cielo = 1); las hojas no están ahí, pero son oscuras contra el cielo y no pasan el umbral */
  const mRayo = paso(`uniform sampler2D tA, tD; uniform vec2 uSolP; uniform vec3 uTinte; uniform float uPasoR, uIni, uExpo, uAsp;
    void main(){
      vec2 d=(uSolP-vUv)*uPasoR; vec3 s=vec3(0.);
      for(int i=0;i<10;i++){ vec2 q=vUv+d*float(i); if(any(lessThan(q,vec2(0.)))||any(greaterThan(q,vec2(1.)))) break;
        vec3 c=textureLod(tA,q,0.).rgb;
        if(uIni>.5){ vec2 r=(q-uSolP)*vec2(uAsp,1.); float l=dot(c,vec3(.3,.55,.15))*uExpo; c=uTinte*(min(l,3.)*step(.99999,textureLod(tD,q,0.).r)*exp(-dot(r,r)*3.5)); }
        s+=c; }
      s*=.1;
      if(uIni<.5){ vec2 r=(vUv-uSolP)*vec2(uAsp,1.); s*=exp(-length(r)*1.1)*mix(.3,1.,step(.99999,textureLod(tD,vUv,0.).r)); }   // sobre lo sólido, menos: no lava la madera ni la pared
      o=vec4(s,1.); }`, { tA: u(null), tD: u(null), uSolP: u(new Vector2()), uTinte: u(new Vector3(1, 1, 1)), uPasoR: u(.01), uIni: u(1), uExpo: G.uExpo, uAsp: u(1) });
  const mSale = paso(`uniform sampler2D tR; uniform float uRayos; uniform sampler2D tA, tB, tC; uniform vec2 uPx; uniform float uAcu, uExpo, uBrillo, uNitidez, uFase, uMez; ${CURVA} ${IGN}
    vec3 L(sampler2D t, vec2 q){ vec3 c=textureLod(t,q,0.).rgb; if(uMez<1.) c=mix(textureLod(tC,q,0.).rgb,c,uMez); return uAcu>.5 ? c/max(1e-3,1.-max(c.r,max(c.g,c.b))) : c; }
    vec3 T(vec3 c){ return curva(c*uExpo); }
    void main(){
      vec3 h=textureLod(tB,vUv,0.).rgb*uBrillo; if(uRayos>0.) h+=textureLod(tR,vUv,0.).rgb*uRayos/uExpo;
      vec3 c=T(L(tA,vUv)+h);
      if(uNitidez>0.){                                     // devuelve la nitidez que se pierde al agrandar la imagen o al promediar
        vec3 a=T(L(tA,vUv+vec2(uPx.x,0.))+h), b=T(L(tA,vUv-vec2(uPx.x,0.))+h), d=T(L(tA,vUv+vec2(0.,uPx.y))+h), e=T(L(tA,vUv-vec2(0.,uPx.y))+h);
        vec3 lo=min(c,min(min(a,b),min(d,e))), hi=max(c,max(max(a,b),max(d,e)));
        c=clamp(c+(c-(a+b+d+e)*.25)*uNitidez,lo,hi);
      }
      vec2 q=vUv-.5; c*=1.-.32*smoothstep(.35,1.05,dot(q,q)*2.2);
      c=mix(12.92*c,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c));
      o=vec4(c+(ign(gl_FragCoord.xy+uFase*7.)-.5)/255.,1.);
    }`, { tA: u(null), tB: u(null), uPx: u(new Vector2()), uAcu: u(0), uExpo: G.uExpo, uBrillo: u(.05), uNitidez: u(0), uFase: u(0), tC: u(null), uMez: u(1), tR: u(null), uRayos: u(0) });

  /* ---------- lienzos intermedios ---------- */
  const okF = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  const rt = (o = {}) => new THREE.WebGLRenderTarget(4, 4, Object.assign({ type: okF ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }, o));
  // R11F_G11F_B10F: la mitad de memoria que RGBA16F, que es lo que más pesa en una tarjeta integrada
  const chico = renderer.extensions.has('EXT_color_buffer_float') ? { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type } : {};
  const hdr = rt(Object.assign({ depthBuffer: true, samples: 4 }, chico));
  const acu = [rt(), rt()], base = rt();                      // base: el último cuadro en movimiento
  const pre = rt({ type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  pre.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  const aoA = rt({ type: THREE.UnsignedByteType, format: THREE.RedFormat }), aoB = rt({ type: THREE.UnsignedByteType, format: THREE.RedFormat });
  const niveles = Array.from({ length: 5 }, () => rt(chico)), sube = Array.from({ length: 4 }, () => rt(chico));
  const rayo = [rt(chico), rt(chico)];
  const blanco = G.uAO.value;

  /* ---------- luz del domo: el cielo, una dirección por cuadro, con su sombra ---------- */
  const domo = new THREE.DirectionalLight(0xffffff, 0); domo.castShadow = true;
  domo.shadow.mapSize.set(1024, 1024); domo.shadow.autoUpdate = false; domo.shadow.needsUpdate = true; domo.shadow.bias = -.0012; domo.shadow.normalBias = .05;
  Object.assign(domo.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 110 });
  domo.position.set(0, 50, 0);

  const I = {
    G, marca, domo, hdr, ao: true, previa: true, sol: null, brillo: .05, rayos: 0,          // rayos: cuánto (la página lo pone según la hora)
    escala: renderer.getPixelRatio(), total: 64, n: 0, ancho: 4, alto: 4,
    antes: () => {}                                            // la página la cambia: pone los uniformes que dependen de la escena
  };
  let w = 0, h = 0;
  I.tamano = (W, H, escala = I.escala) => {
    I.escala = escala; I.ancho = W; I.alto = H;
    const a = Math.max(2, Math.round(W * escala)), b = Math.max(2, Math.round(H * escala));
    if (a === w && b === h) return;
    w = a; h = b; hdr.setSize(w, h); I.n = 0;
    const w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2); pre.setSize(w2, h2); aoA.setSize(w2, h2); aoB.setSize(w2, h2);
    let x = w, y = h; niveles.forEach((r, i) => { x = Math.max(1, x >> (i ? 1 : 2)); y = Math.max(1, y >> (i ? 1 : 2)); r.setSize(x, y); if (i < 4) sube[i].setSize(x, y); });
    rayo.forEach(r => r.setSize(Math.ceil(w / 4), Math.ceil(h / 4)));
    G.uPx.value.set(1 / w, 1 / h);
  };
  I.muestras = n => { if (hdr.samples !== n) { hdr.samples = n; hdr.dispose(); } };

  const camPre = new THREE.PerspectiveCamera(), depthMat = new THREE.MeshDepthMaterial();
  const soloZ = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
  camPre.matrixAutoUpdate = camPre.matrixWorldAutoUpdate = false;
  /* Qué entra en la pasada de profundidad (capa 1): lo opaco. Las hojas no, que llevan su propia oscuridad. Se corre otra vez
     cuando llega algo nuevo a la escena (un personaje) */
  const esc = new Vector3(), CHICA = .6;
  // Capa 2, la de la pasada previa: solo piezas de más de CHICA metros de radio. Las pequeñas tapan poco y cuestan otra llamada de dibujo
  const grande = o => {
    if (o.isInstancedMesh) return true;
    const g = o.geometry, tenia = g.boundingSphere; if (!tenia) g.computeBoundingSphere();
    const r = g.boundingSphere.radius * esc.setFromMatrixScale(o.matrixWorld).length() / 1.732; if (!tenia) g.boundingSphere = null;
    return r >= CHICA;
  };
  I.censo = (root = scene) => { root.updateMatrixWorld(); root.traverse(o => {
    if (!o.isMesh) return;
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    if (ms.every(m => m && m.isMeshStandardMaterial && !m.transparent && !m.alphaTest && !(m.defines && 'HOJA' in m.defines))) o.layers.enable(1); else o.layers.disable(1);
    if (o.layers.isEnabled(1) && grande(o)) o.layers.enable(2); else o.layers.disable(2);
  }); };
  function preparaPre(capa) {
    camPre.projectionMatrix.copy(camera.projectionMatrix); camPre.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    camPre.matrixWorld.copy(camera.matrixWorld); camPre.matrixWorldInverse.copy(camera.matrixWorldInverse); camPre.near = camera.near; camPre.far = camera.far;
    camPre.layers.set(capa);
  }
  function oclusion(fase) {
    if (!I.ao) { G.uAO.value = blanco; return; }
    const sm = renderer.shadowMap.needsUpdate, fondo = scene.background, fog = scene.fog;
    renderer.shadowMap.needsUpdate = false; scene.background = null;
    preparaPre(1);
    scene.overrideMaterial = depthMat; renderer.setRenderTarget(pre); renderer.render(scene, camPre);
    scene.overrideMaterial = null; scene.background = fondo; scene.fog = fog; renderer.shadowMap.needsUpdate = sm;
    const e = camera.projectionMatrix.elements, U = mAO.uniforms;
    U.tD.value = pre.depthTexture; U.uPx.value.set(1 / pre.width, 1 / pre.height); U.uTan.value.set(1 / e[0], 1 / e[5]); U.uNF.value.set(camera.near, camera.far);
    U.uEsc.value = pre.height * .5 * e[5]; U.uFase.value = fase; correr(mAO, aoA);
    mSuave.uniforms.tA.value = aoA.texture; mSuave.uniforms.tD.value = pre.depthTexture; mSuave.uniforms.uPx.value.copy(U.uPx.value); correr(mSuave, aoB);
    G.uAO.value = aoB.texture;
  }
  function escena(fase) {
    camera.updateMatrixWorld(); I.antes(); oclusion(fase);
    renderer.setRenderTarget(hdr);
    if (I.previa) {                                            // primero solo la profundidad: así cada pixel se pinta una vez
      const sm = renderer.shadowMap.needsUpdate; renderer.shadowMap.needsUpdate = false;
      preparaPre(2); scene.overrideMaterial = soloZ; renderer.render(scene, camPre); scene.overrideMaterial = null; renderer.shadowMap.needsUpdate = sm;
      renderer.autoClear = scene.matrixWorldAutoUpdate = false; renderer.render(scene, camera); renderer.autoClear = scene.matrixWorldAutoUpdate = true;   // las posiciones ya las puso la previa
    } else renderer.render(scene, camera);
  }
  // Dónde cae el sol en la pantalla. Se apaga poco a poco al salirse del cuadro y no existe si queda detrás de la cámara
  const sP = new Vector3(), sV = new Vector3();
  function rayosDeSol() {
    const S = mSale.uniforms; S.uRayos.value = 0;
    if (!(I.rayos > 0) || !I.ao || !(I.brillo > 0) || !I.sol) return;
    sV.copy(I.sol.position).transformDirection(camera.matrixWorldInverse); if (sV.z > -.05) return;
    sP.copy(sV).multiplyScalar(100).applyMatrix4(camera.projectionMatrix);
    const borde = Math.max(Math.abs(sP.x), Math.abs(sP.y)), k = Math.min(1, Math.max(0, (1.5 - borde) / .5)) * Math.min(1, (-sV.z - .05) * 4); if (k <= 0) return;
    const R = mRayo.uniforms, c = I.sol.color, m = Math.max(c.r, c.g, c.b, 1e-4);
    R.uSolP.value.set(sP.x * .5 + .5, sP.y * .5 + .5); R.uAsp.value = w / h; R.tD.value = pre.depthTexture;
    R.uTinte.value.set(.25 + .75 * c.r / m, .25 + .75 * c.g / m, .25 + .75 * c.b / m);
    R.tA.value = niveles[0].texture; R.uIni.value = 1; R.uPasoR.value = .0085; correr(mRayo, rayo[0]);
    R.tA.value = rayo[0].texture; R.uIni.value = 0; R.uPasoR.value = .085; correr(mRayo, rayo[1]);
    S.tR.value = rayo[1].texture; S.uRayos.value = I.rayos * k * k * (3 - 2 * k);
  }
  function sale(fuente, acumulado, mezcla = 1) {
    mSale.uniforms.tC.value = base.texture; mSale.uniforms.uMez.value = mezcla;
    mBaja.uniforms.uAcu.value = mSale.uniforms.uAcu.value = acumulado ? 1 : 0;
    let src = fuente, W = w, H = h;
    if (I.brillo > 0) {
      niveles.forEach((r, i) => {
        mBaja.uniforms.tA.value = src; mBaja.uniforms.uPx.value.set((i ? .5 : 1) / W, (i ? .5 : 1) / H); mBaja.uniforms.uUmbral.value = i ? 0 : 1.1; if (i) mBaja.uniforms.uAcu.value = 0;
        correr(mBaja, r); src = r.texture; W = r.width; H = r.height;
      });
      for (let i = 3; i >= 0; i--) {
        mSube.uniforms.tA.value = src; mSube.uniforms.tB.value = niveles[i].texture; mSube.uniforms.uPx.value.set(1 / W, 1 / H);
        correr(mSube, sube[i]); src = sube[i].texture; W = sube[i].width; H = sube[i].height;
      }
    }
    rayosDeSol();
    mSale.uniforms.tA.value = fuente; mSale.uniforms.tB.value = src; mSale.uniforms.uBrillo.value = I.brillo; mSale.uniforms.uPx.value.set(1 / w, 1 / h);
    mSale.uniforms.uNitidez.value = acumulado ? .35 * mezcla : I.escala < .99 * renderer.getPixelRatio() ? .6 : 0;
    correr(mSale, null);
  }

  // Un cuadro normal: en el juego y mientras la cámara o la casa se mueven. Bordes con 2 muestras; la vista quieta usa 4
  I.cuadro = () => {
    if (I.n) renderer.shadowMap.needsUpdate = true;            // si se cortó el afinado, el sol quedó apenas corrido
    I.muestras(2); G.uDomo.value.w = 0; I.n = 0; escena(0); sale(hdr.texture, false);
  };

  /* Un cuadro más de la vista quieta. Devuelve false cuando ya no hace falta seguir. Cada uno corre la cámara menos de un
     pixel, el sol dentro de su disco y toma otra dirección del cielo (sucesión R2: cualquier cantidad queda bien repartida) */
  const solP = new Vector3(), ex = new Vector3(), ey = new Vector3(), Y = new Vector3(0, 1, 0);
  const G1 = .7548776662466927, G2 = .5698402909980532;
  function muestra(n) {
    const a = (.5 + n * G1) % 1, b = (.5 + n * G2) % 1, sun = I.sol;
    camera.setViewOffset(w, h, a - .5, b - .5, w, h);
    solP.copy(sun.position);
    const r = Math.sqrt((n * .6180339887 + .3) % 1) * .011 * solP.length(), t = n * 2.399963;
    ex.crossVectors(solP, Y).normalize(); ey.crossVectors(ex, solP).normalize();
    sun.position.addScaledVector(ex, Math.cos(t) * r).addScaledVector(ey, Math.sin(t) * r); sun.updateMatrixWorld();
    const y = a, c = Math.sqrt(1 - y * y), f = b * Math.PI * 2, d = G.uDomo.value;
    d.set(Math.cos(f) * c, y, Math.sin(f) * c, 1);
    // De canto el mapa de sombras no alcanza: se levanta un poco la dirección con la que se saca, no la que alumbra
    domo.position.set(d.x, Math.max(y, .06), d.z).normalize().multiplyScalar(55); domo.updateMatrixWorld();
    domo.shadow.needsUpdate = true; renderer.shadowMap.needsUpdate = true;
    escena((n * .618) % 1);
    sun.position.copy(solP); sun.updateMatrixWorld(); camera.clearViewOffset(); d.w = 0;
    mSuma.uniforms.tN.value = hdr.texture; mSuma.uniforms.tV.value = acu[0].texture; mSuma.uniforms.uK.value = 1 / (n + 1);
    correr(mSuma, acu[1]); acu.reverse();
  }
  const lienzos = () => [...acu, base].forEach(r => { if (r.width !== w || r.height !== h) r.setSize(w, h); });
  I.acumular = () => {
    if (I.n >= I.total) return false;
    if (!I.n) {                                                // guarda el último cuadro en movimiento: de ahí se pasa poco a poco a la suma
      lienzos(); mSuma.uniforms.tN.value = hdr.texture; mSuma.uniforms.tV.value = null; mSuma.uniforms.uK.value = 1; correr(mSuma, base);
      I.muestras(4);                                           // después de copiarlo: cambiar las muestras borra hdr
    }
    muestra(I.n++);
    // Las primeras muestras solas dan sombras a saltos: se espera a tener 6 y la suma entra de a poco hasta la 36
    const k = I.n >= I.total ? 1 : Math.min(1, Math.max(0, (I.n - 6) / 30)); sale(acu[0].texture, true, k * k * (3 - 2 * k));
    if (I.n >= I.total) renderer.shadowMap.needsUpdate = true;   // que el próximo cuadro normal traiga el sol en su lugar
    return true;
  };
  // Foto: la misma suma, de una vez. Deja el cuadro terminado en el lienzo
  I.foto = (muestras = 24) => { I.cuadro(); const t = I.total; I.total = muestras; while (I.acumular()); I.total = t; I.n = 0; };
  /* Desempaca luz-datos.js a una textura 3D. Devuelve { cielo(x, y, z) } para leer desde la CPU cuánto cielo se ve en un punto
     (coordenadas de la casa), o null si el navegador no puede: la página sigue, con la luz pareja */
  I.cargarLuz = async d => {
    if (!d || typeof DecompressionStream !== 'function') return null;
    try {
      const z = Uint8Array.from(atob(d.b64), c => c.charCodeAt(0)); d.b64 = '';
      const by = new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
      const [nx, ny, nz] = d.n, tot = nx * ny * nz, out = new Uint8Array(tot * 5 * 4);
      for (let i = 1; i < by.length; i++) if (i % nx) by[i] = by[i] + by[i - 1] & 255;
      for (let b = 0; b < 5; b++) for (let c = 0; c < 4; c++) { const o = (b * 4 + c) * tot; for (let i = 0; i < tot; i++) out[(b * tot + i) * 4 + c] = by[o + i]; }
      const t = new THREE.Data3DTexture(out, nx, nz, ny * 5); t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
      G.uVol.value = t; G.uVolMin.value.set(...d.min); G.uVolTam.value.set(nx * d.p, ny * d.p, nz * d.p); G.uVolN.value.set(nx, nz, ny, 1);
      return { cielo: (x, y, z) => { const a = Math.floor((x - d.min[0]) / d.p), b = Math.floor((y - d.min[1]) / d.p), c = Math.floor((z - d.min[2]) / d.p);
        return a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz ? .5 : .5 * (2 * (by[a + nx * (c + nz * b)] / 255) ** 2) ** .6; } };
    } catch (err) { return null; }
  };
  // Lo mismo sin congelar: el navegador compila aparte y avisa cuando está
  I.compilarLuego = () => { renderer.setRenderTarget(hdr); const p = renderer.compileAsync(scene, camera); renderer.setRenderTarget(null); return p; };
  // I.compilar(true): solo lo que se ve, todo pedido de una vez para que la tarjeta lo compile en paralelo
  const visibles = { traverse: f => scene.traverseVisible(f), traverseVisible() { } };
  I.compilar = soloVisible => { renderer.setRenderTarget(hdr); renderer.compile(soloVisible ? visibles : scene, camera, scene); renderer.setRenderTarget(null); };
  return I;
};
