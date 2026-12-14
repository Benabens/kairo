// Le premier écran, repris tel quel de la v5 (lui-même du hero en ligne) : le fond de soie, l'environnement de studio,
// la lame, la bille, le fil de la lame. Rien n'y change au repos. Ce que la v6 ajoute au fond : il défile avec la page
// (uScroll) et s'éteint quand on quitte le premier écran (uLight, uNight) : ensuite c'est le noir pur, comme chez Relay.
// (Retour 3 de Ben : plus de grille de points, plus de halo qui suit la bille.)
import {
  Scene, Mesh, MeshPhysicalMaterial, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, PMREMGenerator, Color, Vector2, Group,
  SRGBColorSpace, SphereGeometry, BackSide, BufferGeometry, Float32BufferAttribute, AdditiveBlending, Matrix3, Vector3,
  CanvasTexture, RepeatWrapping, CustomBlending, OneFactor, ZeroFactor, AddEquation,
} from "three";
import { PAL, BACKGROUND_GLSL } from "./palette.js";

// direct (retour de Ben du 13/11, « la bille au niveau du cube de Resend ») : la lame, la bille et le fil sont dessinés par
// leur propre renderer (front), droit à l'écran, dans heroScene. La courbe de tons se fait alors dans la matière, AVANT la
// moyenne des échantillons MSAA : l'arête claire sur le fond sombre s'adoucit enfin, sans SMAA ni lueur.
export function createHero({ renderer, front = renderer, scene, heroScene = scene, pScene, lite, mark, direct = false }) {
  /* ------------------------------------------------------------------ */
  /* 0. L'aube : la scène naît dans la couleur du fond, puis s'éclaire   */
  /* ------------------------------------------------------------------ */
  // Pas d'image d'attente ni de fondu d'opacité : la 1re image du canvas est un aplat de la couleur EXACTE du fond CSS
  // (--bg), puis c'est la lumière de la scène qui monte (section 11). uBase est cette couleur ramenée avant la chaîne de
  // sortie : l'inverse du tone mapping ACES de three r170 (OutputPass, exposition 1) puis du transfert sRGB.
  function unTone(hex) {
    const c = new Color(hex); // sRGB -> linéaire affiché
    const v = new Vector3(c.r, c.g, c.b).applyMatrix3(new Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert());
    const inv = (y) => { // RRTAndODTFit : y = (v(v + 0.0245786) − 0.000090537) / (v(0.983729v + 0.432951) + 0.238081)
      const a = 1 - 0.983729 * y, b = 0.0245786 - 0.432951 * y, k = -0.000090537 - 0.238081 * y;
      return (-b + Math.sqrt(b * b - 4 * a * k)) / (2 * a);
    };
    v.set(inv(v.x), inv(v.y), inv(v.z)).applyMatrix3(new Matrix3().set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert());
    return v.multiplyScalar(0.6 / renderer.toneMappingExposure);
  }
  // uLit : lumière reçue par la lame, la bille, le circuit et le verre (0 = silhouette couleur du fond) ;
  // uEdge : allumage du fil de la lame, qui court depuis le côté de la lumière
  const dawnU = { uBase: { value: unTone(PAL.clear) }, uLit: { value: 0 }, uEdge: { value: 0 } };
  function litPatch(sh, d = false) { // après le brouillard : sans lumière, l'objet se confond avec le fond
    sh.uniforms.uBase = dawnU.uBase; sh.uniforms.uLit = dawnU.uLit;
    let fs = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uBase; uniform float uLit;");
    // (direct : le brouillard et l'aube se mélangent en lumière linéaire, comme dans la chaîne de passes ; puis les reflets
    //  sont bornés en gardant leur teinte (3 : 0,93 après la courbe de tons, un reflet garde du modelé au lieu d'un aplat
    //  blanc), puis la courbe de tons et le passage en sRGB, à l'écran)
    if (d) fs = fs.replace("#include <tonemapping_fragment>", "").replace("#include <colorspace_fragment>", "")
      .replace("#include <fog_fragment>", `#include <fog_fragment>
        { float pk = max(max(gl_FragColor.r, gl_FragColor.g), gl_FragColor.b); if (pk > 3.0) gl_FragColor.rgb *= 3.0 / pk; }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>`);
    sh.fragmentShader = fs.replace("#include <fog_fragment>", "#include <fog_fragment>\ngl_FragColor.rgb = mix(uBase, gl_FragColor.rgb, uLit);");
  }

  /* ------------------------------------------------------------------ */
  /* 1. Silk background: domain-warped light folds, top-right key area   */
  /* ------------------------------------------------------------------ */
  const bgUniforms = {
    uRes: { value: new Vector2(1, 1) },
    uTime: { value: 0 },
    uEmerald: { value: 0 },
    uPtr: { value: new Vector2() },
    uBase: dawnU.uBase,
    uLight: { value: 0 },          // la lumière qui monte (0 = nuit)
    uAmb: { value: 0 },            // 0 = aplat couleur du fond CSS, 1 = la nuit de la palette
    uGrain: { value: 0 },
    uCam: { value: new Vector2() }, uDay: { value: 0 }, uScroll: { value: 0 },
    uNight: { value: 1 },          // 1 = le premier écran ; 0 = le fond des sections (vert profond, retour 4)
    // le vert profond des sections (retour 4 de Ben, 27/10 : « plus vert, profond, pas flashy, un halo ; plus de noir
    // mort ») : le fond, le halo, le cœur du halo, en couleurs d'écran ramenées avant la chaîne de sortie (unTone)
    uDeepA: { value: new Vector3() }, uDeepB: { value: new Vector3() }, uDeepC: { value: new Vector3() }, uSc: { value: 0 },
    // le canvas déborde de l'écran (main.js, la scène qui suit la page) : y de l'écran = y du canvas × x + y (1, 0 sans débord)
    uView: { value: new Vector2(1, 0) },
  };
  const bg = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: bgUniforms,
    depthWrite: true,
    vertexShader: /* glsl */`uniform vec2 uView; varying vec2 vUv; void main(){ vUv = vec2(uv.x, uv.y * uView.x + uView.y); gl_Position = vec4(position.xy, 0.99999, 1.0); }`,
    depthTest: false,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv;
      uniform vec2 uRes; uniform float uTime, uEmerald; uniform vec2 uPtr; uniform float uLight, uAmb, uGrain; uniform vec3 uBase;
      uniform vec2 uCam; uniform float uDay; uniform float uScroll, uNight; // le fond monte avec la page puis cède au vert profond des sections
      uniform vec3 uDeepA, uDeepB, uDeepC; uniform float uSc;              // uSc : le défilement, en écrans
      vec3 mod289(vec3 x){ return x - floor(x*(1.0/289.0))*289.0; }
      vec2 mod289(vec2 x){ return x - floor(x*(1.0/289.0))*289.0; }
      vec3 permute(vec3 x){ return mod289(((x*34.0)+1.0)*x); }
      float snoise(vec2 v){
        const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
        vec2 i = floor(v + dot(v, C.yy)); vec2 x0 = v - i + dot(i, C.xx);
        vec2 i1 = (x0.x > x0.y) ? vec2(1.0,0.0) : vec2(0.0,1.0);
        vec4 x12 = x0.xyxy + C.xxzz; x12.xy -= i1; i = mod289(i);
        vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
        vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
        m = m*m; m = m*m;
        vec3 x = 2.0*fract(p*C.www) - 1.0; vec3 h = abs(x) - 0.5; vec3 ox = floor(x + 0.5); vec3 a0 = x - ox;
        m *= 1.79284291400159 - 0.85373472095314*(a0*a0 + h*h);
        vec3 g; g.x = a0.x*x0.x + h.x*x0.y; g.yz = a0.yz*x12.xz + h.yz*x12.yw;
        return 130.0*dot(m, g);
      }
      float fbm(vec2 p){ float s = 0.0, a = 0.5; for(int i = 0; i < 4; i++){ s += a*snoise(p); p = p*2.02 + 17.1; a *= 0.5; } return s; }
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }
      float gauss(vec2 p, vec2 c, vec2 r){ vec2 d = (p - c)/r; return exp(-dot(d, d)); }
      float line(vec2 p, vec2 a, vec2 dir, float w){ vec2 v = p - a; float d = abs(v.x*dir.y - v.y*dir.x); return exp(-(d*d)/(w*w)); }
      ${BACKGROUND_GLSL}
      // Le fond des sections : un vert profond, jamais un noir mort. Des nappes de lumière très douces (un bruit de basse
      // fréquence, déformé) qui dérivent lentement et glissent au tiers de la vitesse de la page (parallaxe : elles sont
      // loin), un halo plus franc à droite là où passe d'ordinaire le faisceau, et les bords qui retombent au fond.
      vec3 deep(vec2 uv, float asp, float t){
        vec2 P = vec2(uv.x*asp, uv.y + uSc*0.34);
        vec2 q = P*0.95 + vec2(0.0, t*0.012);
        float n = 0.5 + 0.5*snoise(q + 0.35*vec2(snoise(q*0.6 + vec2(3.1, t*0.02)), snoise(q*0.6 + vec2(-1.7, -t*0.017))));
        float neb = smoothstep(0.38, 0.95, n);
        float side = gauss(vec2(uv.x*asp, uv.y), vec2(asp*(0.78 + 0.05*sin(t*0.05)), 0.55 + 0.12*sin(t*0.037 + uSc*1.3)), vec2(0.55*asp, 0.62));
        float vig = smoothstep(1.25, 0.25, length((uv - vec2(0.62, 0.5))*vec2(asp*0.75, 1.0)));
        float h = clamp(0.55*neb + 0.7*side, 0.0, 1.2)*mix(0.45, 1.0, vig);
        return uDeepA + (uDeepB - uDeepA)*smoothstep(0.0, 0.75, h) + (uDeepC - uDeepB)*smoothstep(0.65, 1.15, h);
      }
      void main(){
        float asp = uRes.x/uRes.y;
        vec2 uv = vUv;
        float t = uTime;
        if (uNight < 0.002) { // passé le premier écran : le vert profond seul
          vec3 d0 = deep(uv, asp, t) + uGrain*(hash(gl_FragCoord.xy + fract(t*13.0)) - 0.5)/160.0;
          gl_FragColor = vec4(d0, 1.0); return;
        }
        if (uLight < 0.003) { // la lumière est éteinte : la nuit de la palette, qui finit de s'effacer
          vec3 nightC = tone(0.0, uv, vec2(uv.x*asp, uv.y), t);
          vec3 c0 = mix(uBase, nightC, uAmb);
          c0 *= mix(vec3(1.0),vec3(.70,1.04,1.32),uEmerald);
          c0 += uGrain*(hash(gl_FragCoord.xy + fract(t*13.0)) - 0.5)/160.0;
          gl_FragColor = vec4(uNight > 0.998 ? c0 : mix(deep(uv, asp, t), c0, uNight), 1.0);
          return;
        }
        uv.y -= uScroll; // la lumière est accrochée à la page : elle monte avec le premier écran
        // low-frequency silk warp: the whole light field breathes and slides
        vec2 wp = vec2(uv.x*asp, uv.y)*0.9;
        vec2 warp = vec2(snoise(wp*0.9 + vec2(0.0, t*0.07)), snoise(wp*0.9 + vec2(7.3, -t*0.06)));
        warp += 0.5*vec2(snoise(wp*1.9 + vec2(3.1, t*0.07)), snoise(wp*1.9 + vec2(-2.4, t*0.06)));
        vec2 q = uv + warp*0.055 + uPtr*0.02;
        vec2 A = vec2(asp, 1.0);
        vec2 P = q*A;
        float lum = 0.0;
        // white-hot bloom, top right
        lum += 1.25*gauss(P, vec2(0.93, 1.03)*A, vec2(0.17*asp, 0.2));
        lum += 0.42*gauss(P, vec2(0.87, 0.97)*A, vec2(0.22*asp, 0.28));
        // broad grey fill on the right
        lum += 0.13*gauss(P, vec2(0.97, 0.6)*A, vec2(0.2*asp, 0.26));
        lum += 0.05*gauss(P, vec2(0.62, 0.0)*A, vec2(0.25*asp, 0.16));
        // the shaft: from top-centre down to the right, with a soft twin
        vec2 dir = normalize(vec2(0.62, -1.0));
        float along = dot(P - vec2(0.515*asp, 1.0), dir);
        float shaftFade = smoothstep(0.0, 0.03, along)*exp(-max(along, 0.0)*5.5);
        lum += 0.55*line(P, vec2(0.515*asp, 1.0), dir, 0.012 + 0.03*along)*shaftFade;
        lum += 0.1*line(P, vec2(0.56*asp, 1.0), dir, 0.05 + 0.06*along)*shaftFade;
        // broad grey band that the arc lies across (upper-right -> lower-left)
        vec2 bd = normalize(vec2(-0.83, -0.56));
        float bAlong = dot(P - vec2(0.9*asp, 0.92), bd);
        lum += 0.2*line(P, vec2(0.9*asp, 0.92), bd, 0.2 + 0.1*warp.x)*exp(-max(bAlong, 0.0)*0.9)*smoothstep(-0.1, 0.2, bAlong);
        lum += 0.08*gauss(P, vec2(0.86, 0.16)*A, vec2(0.3*asp, 0.22));
        // long faint streaks inside the light (silk grain)
        float across = (P.x - 0.515*asp)*dir.y - (P.y - 1.0)*dir.x;
        float grain = 0.5 + 0.5*snoise(vec2(across*9.0, along*0.8 - t*0.02));
        lum *= mix(0.95, 1.04, grain);
        // dark fold below the hot area
        float fold = gauss(P, vec2(0.655, 0.83)*A, vec2(0.11*asp, 0.12));
        fold += 0.7*gauss(P, vec2(0.74, 0.72)*A, vec2(0.07*asp, 0.2));
        lum *= 1.0 - 0.72*clamp(fold, 0.0, 1.0);
        // portrait screens: keep the light up in the corner, away from the copy
        lum *= mix(0.5, 1.0, smoothstep(0.7, 1.3, asp));
        lum *= mix(smoothstep(0.35, 1.0, uv.y + 0.3*uv.x), 1.0, smoothstep(0.7, 1.3, asp));
        // left side stays near black
        lum *= smoothstep(0.05, 0.62, uv.x + 0.25*uv.y);
        #ifdef CUSTOM_LIGHT
        lum = customLight(P, uv, warp, t, asp);
        #endif
        // l'aube : le plancher passe de la couleur du fond CSS à la nuit de la palette (uAmb), la lumière monte par-dessus (uLight)
        vec3 night = tone(0.0, uv, P, t);
        lum *= mix(0.42, 1.0, smoothstep(0.08, 0.5, q.y));
        vec3 col = mix(uBase, night, uAmb) + (tone(lum*uLight, uv, P, t) - night);
        col *= mix(vec3(1.0),vec3(.70,1.04,1.32),uEmerald);
        col += uGrain*(hash(gl_FragCoord.xy + fract(t*13.0)) - 0.5)/160.0;
        gl_FragColor = vec4(uNight > 0.998 ? col : mix(deep(vUv, asp, t), col, uNight), 1.0);
      }`,
  }));
  bg.frustumCulled = false;
  bg.renderOrder = -10;
  scene.add(bg);
  /* ------------------------------------------------------------------ */
  /* 2. Studio env for the blade / ball reflections                      */
  /* ------------------------------------------------------------------ */
  function buildEnv(blade = false) { // blade = true: extra strips for the blade & ball only (emblem keeps B's env)
    const env = new Scene();
    // dim gradient dome
    const dome = new Mesh(new SphereGeometry(40, 32, 16), new ShaderMaterial({
      side: BackSide,
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vP; void main(){ float k = max(dot(vP, normalize(vec3(0.7,0.6,0.35))), 0.0); gl_FragColor = vec4(vec3(0.015 + 0.45*pow(k,3.0) + 1.6*pow(k,24.0)), 1.0); }`,
    }));
    env.add(dome);
    const panel = (w, h, I, pos, rotZ = 0) => {
      const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: PAL.env.clone().multiplyScalar(I) }));
      m.position.set(...pos); m.lookAt(0, 0, 0); m.rotateZ(rotZ); env.add(m);
    };
    panel(26, 0.7, 30, [4, 12, 5], 0.6);   // razor strip -> the hot white streak
    panel(14, 8, 1.4, [12, 7, -4], 0.3);    // big soft box behind-right -> grey sheen
    panel(18, 0.35, 5, [-10, -4, -6], -0.4); // cold kicker -> lower rim
    panel(30, 30, 0.05, [0, -14, 0]);       // floor bounce
    if (blade) {
      panel(40, 0.9, 22, [-3, 5.5, -14], 0.05); // back rim strip -> the razor line on the edge
      panel(0.8, 22, 6, [15, -2, 3], 0.1);    // thin side strip -> crisp line along the bevel
      panel(40, 7, 1.1, [0, 10, 8], 0.0);     // broad soft box above the camera -> sheen on the hollow grind
      panel(40, 0.8, 7, [0, 11.5, 6], 0.0);   // crisp strip inside it -> a line that runs along the grind
      panel(12, 6, 0.9, [14, 3, 9], 0.2);     // soft box front-right -> grey sweep along the flats
    }
    return gen.fromScene(env, 0.02).texture;
  }
  // un générateur par contexte WebGL (une texture d'un contexte n'existe pas dans l'autre) : le fond et la bille du point
  // du i dans celui de la page, la lame et la bille dans celui du premier écran
  let gen = new PMREMGenerator(renderer);
  scene.environment = buildEnv();
  const seatEnv = buildEnv(true);
  if (front !== renderer) { gen.dispose(); gen = new PMREMGenerator(front); }
  const bladeEnv = front !== renderer ? buildEnv(true) : seatEnv;
  gen.dispose();
  mark("env");
  const SAND = PAL.accent;                     // palette accent (sand by default)

  /* ------------------------------------------------------------------ */
  /* 4. The blade (black chrome, knife section) + the sand ball          */
  /* ------------------------------------------------------------------ */
  // the blade, in its own frame: length along x, cutting edge on y = 0 (top), spine at y = -BLADE_H, flats facing ±z
  const BLADE_L = 64, BLADE_H = 1.08, BLADE_T = 0.36, EDGE_R = 0.011, GRIND = 0.6, MB_H = 0.05, MB_W = 0.034;
  const X_ANCHOR = 2.2, X_HALF_L = 11.5, X_HALF_R = 8.2;  // visible stretch of the blade (local x)
  const X_MIN = X_ANCHOR - X_HALF_L - 0.6, X_MAX = X_ANCHOR + X_HALF_R + 0.6;
  const f = (v) => v.toFixed(4);

  // knife cross-section, as a closed loop in (y, z): razor tip -> front hollow grind -> grind line ->
  // front flat -> rounded spine -> back flat -> back grind -> tip. Straight extrusion along x.
  function bladeProfile() {
    const H = BLADE_H, w0 = BLADE_T / 2, rt = EDGE_R, hb = GRIND * H;
    const hm = MB_H, wm = MB_W;                       // polished micro-bevel (the razor line)
    const halfW = (h) => h >= hb ? w0 : wm + (w0 - wm) * Math.pow((h - hm) / (hb - hm), 1.45); // hollow grind
    const front = [];                                 // [y, z, edge]
    const NT = 6, NM = 5, NG = 30, NF = 6, NS = 18;
    for (let k = 0; k <= NT; k++) { const b = (k / NT) * 1.2; front.push([-rt + rt * Math.cos(b), rt * Math.sin(b), 1]); }
    const y1 = front[NT][0], z1 = front[NT][1];
    for (let k = 1; k <= NM; k++) { const u = k / NM; front.push([y1 + (-hm - y1) * u, z1 + (wm - z1) * u, 1]); }
    front.push([-hm, wm, 0]);                                 // duplicated vertex -> crisp bevel shoulder
    for (let k = 1; k <= NG; k++) { const h = hm + (hb - hm) * Math.pow(k / NG, 1.3); front.push([-h, halfW(h), 0]); }
    front.push([-hb, w0, 0]);                                 // duplicated vertex -> crisp grind line
    for (let k = 1; k <= NF; k++) { const h = hb + (H - hb) * k / NF; front.push([-h, w0, 0]); }
    const loop = [...front];
    for (let k = 1; k < NS; k++) { const b = (k / NS) * Math.PI; loop.push([-H - w0 * Math.sin(b), w0 * Math.cos(b), 0]); }
    for (let k = front.length - 1; k >= 1; k--) loop.push([front[k][0], -front[k][1], front[k][2]]);
    return loop;
  }
  const PROF = bladeProfile();
  function bladeGeometry(segs = 96) {
    const P = PROF.length, pos = [], uv = [], edge = [], idx = [];
    let per = 0; const acc = [0];
    for (let j = 1; j <= P; j++) { const a = PROF[j - 1], b = PROF[j % P]; per += Math.hypot(a[0] - b[0], a[1] - b[1]); acc.push(per); }
    for (let i = 0; i <= segs; i++) {
      const x = (i / segs - 0.5) * BLADE_L;
      for (let j = 0; j < P; j++) {
        pos.push(x, PROF[j][0], PROF[j][1]);
        uv.push(x / 4, acc[j] / per);
        edge.push(PROF[j][2]);
      }
    }
    for (let i = 0; i < segs; i++) for (let j = 0; j < P; j++) {
      const a = i * P + j, b = i * P + ((j + 1) % P), c = a + P, d = b + P;
      idx.push(a, b, c, b, d, c);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    g.setAttribute("aEdge", new Float32BufferAttribute(edge, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  const bladeMat = new MeshPhysicalMaterial({
    color: 0x2a2a2e,
    metalness: 1.0,
    roughness: 0.26,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMap: bladeEnv,
    envMapIntensity: 1.3,
    anisotropy: 0.55, // brushed along the length
  });
  const bladeU = { uBall: { value: new Vector3() }, uBallR: { value: 0.3 }, uBallK: { value: 1 }, uWarm: { value: SAND }, uOut: { value: 0 } }; // uOut : la bille partie, la lame rentre dans l'ombre (elle ne passe pas, éclairée, derrière la barre du haut)
  bladeMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, bladeU);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aEdge; varying float vEdge; varying vec3 vLocal;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLocal = position; vEdge = aEdge;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vLocal; varying float vEdge;\nuniform vec3 uBall; uniform float uBallR; uniform float uBallK; uniform float uOut; uniform vec3 uWarm;`)
      // the razor bevel is mirror-polished, the flats are satin
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.035, smoothstep(0.1, 0.7, vEdge)) + 0.035*smoothstep(-0.7, -0.9, vLocal.y);")
      // The rounded spine reflects a narrow studio strip. Its footprint crosses
      // several normals within one pixel; integrate that footprint in the coat
      // roughness before sampling the environment, keeping the broad flats sharp.
      .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>
        float spine = 1.0 - smoothstep(-${f(BLADE_H)}, -${f(BLADE_H-0.08)}, vLocal.y);
        vec3 nx = dFdx(nonPerturbedNormal), ny = dFdy(nonPerturbedNormal);
        float variance = min(0.065, 1.6 * (dot(nx,nx) + dot(ny,ny)));
        material.clearcoatRoughness = sqrt(material.clearcoatRoughness * material.clearcoatRoughness + spine * max(variance, 0.033));`)
      .replace("#include <opaque_fragment>", `
        // razor line: the polished tip picks up the rim strip, brightest where the reflection points at it
        float edgeK = smoothstep(0.55, 0.95, vEdge);
        // the ball: warm reflection pooled in the bevel under it, gold running along the edge
        vec2 dB = vec2(vLocal.x - uBall.x, vLocal.y);
        float warmPool = exp(-pow(dB.x/(uBallR*1.5), 2.0) - pow((dB.y + 0.08)/0.22, 2.0)) * smoothstep(-0.7, -0.05, vLocal.y);
        float warmLine = exp(-abs(dB.x)/(uBallR*4.0)) * edgeK;
        // (retour 7 de Ben, 13/11 : plus d'éclat blanc au contact, « on dirait un défaut 3D » ; reste le reflet chaud, plus doux)
        outgoingLight *= 1.0 - 0.8*edgeK;              // the razor line itself is drawn crisp after the DOF (6b)
        outgoingLight += uBallK * (uWarm*uWarm*0.32*warmPool + uWarm*0.8*warmLine);
        outgoingLight *= 1.0 - 0.9*uOut;
        #include <opaque_fragment>`);
    litPatch(sh, direct);
  };
  bladeMat.customProgramCacheKey = () => "blade" + (direct ? "-d" : "");

  // the ball: warm polished sand, turned finish + one engraved meridian so the roll reads
  function ballTexture() {
    const c = document.createElement("canvas"); c.width = 1024; c.height = 512;
    const g = c.getContext("2d");
    g.fillStyle = "#e9e9e9"; g.fillRect(0, 0, 1024, 512);
    const r = rng(7);
    for (let y = 0; y < 512; y++) { // lathe rings (latitude lines): fine, irregular
      const v = 200 + Math.floor(r() * 55);
      g.fillStyle = `rgba(${v},${v},${v},${0.18 + r() * 0.25})`; g.fillRect(0, y, 1024, 1);
    }
    for (const u of [256, 768]) { // engraved meridian: dark groove + a lit lip
      g.fillStyle = "rgba(40,36,30,0.9)"; g.fillRect(u - 5, 0, 10, 512);
      g.fillStyle = "rgba(255,255,255,0.9)"; g.fillRect(u + 5, 0, 3, 512);
    }
    g.fillStyle = "rgba(40,36,30,0.55)"; g.fillRect(0, 254, 1024, 4); // hair-line equator
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace; t.wrapS = RepeatWrapping; t.anisotropy = 4;
    return t;
  }
  // its relief, apart from its colour (retour de Ben du 27/10, « pixélisé ») : the bump map is read through screen-space
  // derivatives, so a hard 1-texel edge turns into dotted highlights along the meridians and a shimmer on the rings. Same
  // groove, lip and rings, but with smooth profiles a few texels wide: the relief reads, the dots are gone.
  function ballBump() {
    const c = document.createElement("canvas"); c.width = 1024; c.height = 512;
    const g = c.getContext("2d"), r = rng(7), v = (x) => { const k = Math.round(255 * Math.min(1, Math.max(0, x))); return `rgb(${k},${k},${k})`; };
    const rows = new Float32Array(512); for (let y = 0; y < 512; y++) rows[y] = r();
    for (let y = 0; y < 512; y++) { // lathe rings: the same irregular rows, blurred over 5 rows, a third of the depth
      let s = 0; for (let k = -2; k <= 2; k++) s += rows[(y + k + 512) % 512] * (3 - Math.abs(k));
      const eq = Math.exp(-(((y - 256) / 3) ** 2)); // hair-line equator
      g.fillStyle = v(0.86 + 0.05 * (s / 9 - 0.5) - 0.3 * eq); g.fillRect(0, y, 1024, 1);
    }
    for (const u of [256, 768]) for (let x = u - 12; x <= u + 16; x++) { // engraved meridian: cosine groove, rounded lip
      const d = x - u, groove = Math.abs(d) < 8 ? 0.5 + 0.5 * Math.cos((Math.PI * d) / 8) : 0, lip = Math.exp(-(((d - 9) / 2.5) ** 2));
      g.fillStyle = v(0.86 - 0.62 * groove + 0.1 * lip); g.fillRect(x, 0, 1, 512);
    }
    const t = new CanvasTexture(c);
    t.wrapS = RepeatWrapping; t.anisotropy = 8;
    return t;
  }
  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const ballTex = ballTexture();
  const ballMat = new MeshPhysicalMaterial({
    color: SAND.clone().lerp(new Color(0xc9a266), 0.35), // sand, pre-warmed so ACES doesn't grey it
    map: ballTex,
    bumpMap: ballBump(), bumpScale: 1.2,
    metalness: 1.0,
    roughness: 0.17,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMap: bladeEnv,
    envMapIntensity: 1.75,
  });
  ballMat.onBeforeCompile = (sh) => litPatch(sh, direct);
  ballMat.customProgramCacheKey = () => "ball" + (direct ? "-d" : "");

  // hierarchy: bladePivot (layout, yaw) > tiltG (slope + pointer tilt + pitch) > blade, ballG > ball
  const blade = new Mesh(bladeGeometry(), bladeMat);
  const ballGeo = new SphereGeometry(1, lite ? 64 : 96, lite ? 40 : 64);
  const ball = new Mesh(ballGeo, ballMat);
  ball.rotation.order = "ZYX"; // fixed tilt first, then the roll about the blade normal
  const ballG = new Group(); ballG.add(ball);
  const tiltG = new Group(); tiltG.rotation.order = "ZYX"; tiltG.add(blade, ballG);
  const ringPivot = new Group(); ringPivot.add(tiltG);
  heroScene.add(ringPivot);

  /* 6b. The razor line: drawn after the DOF pass so it stays crisp (a blurred 2 px highlight
     serrates against the non-antialiased depth buffer). A ribbon on the front micro-bevel. */
  const razorU = {
    uBall: bladeU.uBall, uBallR: bladeU.uBallR, uBallK: bladeU.uBallK, uWarm: bladeU.uWarm,
    uSweep: { value: -99 }, uTint: { value: PAL.env }, uEdge: dawnU.uEdge, uOut: bladeU.uOut,
  };
  const razorGeo = (() => {
    const segs = 400, x0 = -BLADE_L / 2, pos = [], v = [], idx = [];
    const bl = Math.hypot(MB_H, MB_W), ny = MB_W / bl, nz = MB_H / bl;
    for (let i = 0; i <= segs; i++) {
      const x = x0 + BLADE_L * i / segs;
      pos.push(x, ny * 0.002, nz * 0.002, x, -MB_H * 0.7 + ny * 0.002, MB_W * 0.7 + nz * 0.002);
      v.push(0, 1);
    }
    for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("aV", new Float32BufferAttribute(v, 1));
    g.setAttribute("normal", new Float32BufferAttribute(pos.map((_, k) => [0, ny, nz][k % 3]), 3));
    g.setIndex(idx);
    return g;
  })();
  const razor = new Mesh(razorGeo, new ShaderMaterial({
    uniforms: razorU, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */`
      attribute float aV; varying float vV; varying vec3 vLocal; varying vec3 vNv; varying vec3 vPv;
      void main(){
        vV = aV; vLocal = position; vNv = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vPv = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      varying float vV; varying vec3 vLocal; varying vec3 vNv; varying vec3 vPv;
      uniform float uBallR, uBallK, uSweep, uEdge, uOut; uniform vec3 uBall, uWarm, uTint;
      void main(){
        // the two studio strips that the polished bevel mirrors (back rim + overhead razor strip)
        vec3 rv = reflect(normalize(vPv), normalize(vNv));
        float lobe = pow(max(dot(rv, normalize((viewMatrix*vec4(-0.2, 0.37, -0.91, 0.0)).xyz)), 0.0), 6.0)
                   + 1.4*pow(max(dot(rv, normalize((viewMatrix*vec4(0.29, 0.87, 0.36, 0.0)).xyz)), 0.0), 40.0);
        float dx = vLocal.x - uBall.x;
        float warm = exp(-abs(dx)/(uBallR*4.0)) * uBallK;
        float sweep = exp(-pow((vLocal.x - uSweep)/1.1, 2.0));        // a slow glint running along the edge
        // (retour de Ben du 27/10, « salement pixélisé » : le liseré se filtre lui-même. Il est si lumineux que la moyenne
        //  de ses bords, en HDR, reste saturée après la courbe de tons : l'anticrénelage MSAA n'y peut rien et l'arête
        //  dessine des marches. Ses deux bords s'éteignent donc sur un pixel et demi d'écran, quelle que soit la densité.)
        float fw = max(fwidth(vV), 1e-4);
        float prof = exp(-vV*vV*3.0) * smoothstep(0.0, 1.5*fw, vV) * smoothstep(0.0, 1.5*fw, 1.0 - vV);
        float I = (0.9 + 2.6*lobe + 2.0*sweep) * prof;
        vec3 col = mix(uTint, uWarm*1.3, clamp(warm*1.3, 0.0, 1.0)) * I;
        // l'aube : le fil s'allume depuis le bout qui plonge dans la lumière (à droite) et court vers la gauche
        col *= uEdge >= 1.0 ? 1.0 : smoothstep(0.0, 1.0, (uEdge*${f(X_MAX - X_MIN + 7)} - (${f(X_MAX)} - vLocal.x))/7.0);
        gl_FragColor = vec4(col * (1.0 - uOut), 1.0);${direct ? `
        // (à l'écran, le fil s'ajoute à une lame déjà passée par la courbe de tons : ajouté entier, il saturait en un
        //  trait blanc plat de trois pixels ; à 0,55 il garde son dégradé)
        gl_FragColor.rgb *= 0.55;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>` : ""}
      }`,
  }));
  // (direct : la lumière s'ajoute à l'image sans toucher à son opacité ; hors de la lame, le canvas reste transparent et
  //  le fil s'ajoute à la page derrière, comme une lumière)
  if (direct) Object.assign(razor.material, { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor });
  razor.matrixAutoUpdate = false;
  razor.frustumCulled = false;
  pScene.add(razor);
  return { dawnU, litPatch, unTone, bgUniforms, bg, bladeEnv, seatEnv, SAND, blade, bladeMat, bladeU, ball, ballG, ballGeo, ballMat, tiltG, ringPivot, razor, razorU, rng,
    BLADE_L, X_ANCHOR, X_MIN, X_MAX };
}
