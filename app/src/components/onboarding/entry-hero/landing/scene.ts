import {
  ACESFilmicToneMapping, Fog, Group, HalfFloatType, Matrix4, Mesh, PerspectiveCamera, Scene as ThreeScene, ShaderMaterial,
  SRGBColorSpace, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, type Material, type Object3D,
} from "three";
import type { Scene } from "../backdrop";
import { createHero } from "./hero";
import { PAL } from "./palette";

/**
 * Le premier écran de kairocareer.app derrière la carte de connexion. La scène (hero.js, palette.js) est
 * celle de la landing, au caractère près ; ce fichier n'est que son hôte, réduit au premier écran : pas de
 * rivière, de défilement ni de lueur plein écran (au repos, rien sur cet écran n'en passe le seuil).
 * Caméra, pose de la lame, physique de la bille et aube : les valeurs de production/main.js.
 */
const CAMZ = 11.3, FOV = 44, TAN = Math.tan((FOV * Math.PI) / 360);
const CROSS_T = 10.5, H_STEP = 1 / 120, TW = 2.4, DAWN = 1.2;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const out = (u: number, k: number) => 1 - Math.pow(1 - clamp01(u), k);
const sway = (t: number) => 0.02 * Math.sin(t * 0.37) + 0.012 * Math.sin(t * 0.83 + 1);

export const startLanding: Scene = ({ canvas, text, still, onFirstFrame }) => {
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  } catch {
    return null; // pas de WebGL : le fond CSS tient la place
  }
  renderer.setClearColor(PAL.clear, 1);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.autoClear = false;

  const lite = matchMedia("(pointer: coarse)").matches || Math.min(innerWidth, innerHeight) < 700 || (navigator.hardwareConcurrency || 8) <= 4;
  const scene = new ThreeScene(), heroScene = new ThreeScene();
  heroScene.fog = scene.fog = new Fog(PAL.fog, 10, 32);
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 200);
  camera.position.set(0, 0, CAMZ);
  const h = createHero({ renderer, scene, heroScene, pScene: heroScene, lite, mark: () => {}, direct: true });
  h.ballMat.envMapIntensity = 2.2;

  // Le fond de soie, calculé à 0,67 de la taille puis posé à l'écran avec son grain (silk-field.js).
  const silk = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  const field = new ThreeScene();
  const fieldMat = h.bg.material as ShaderMaterial;
  fieldMat.uniforms = { ...h.bgUniforms, uGrain: { value: 0 } };
  const quad = new Mesh(h.bg.geometry, fieldMat);
  quad.frustumCulled = false;
  field.add(quad);
  h.bg.material = new ShaderMaterial({
    vertexShader: fieldMat.vertexShader,
    depthTest: false,
    depthWrite: false,
    uniforms: { fieldMap: { value: silk.texture }, uGrain: h.bgUniforms.uGrain, uTime: h.bgUniforms.uTime, uView: h.bgUniforms.uView },
    fragmentShader: `varying vec2 vUv; uniform sampler2D fieldMap; uniform float uGrain,uTime;
      void main(){
        vec2 p=gl_FragCoord.xy+fract(uTime*13.0);
        float grain=fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453)-0.5;
        gl_FragColor=vec4(texture2D(fieldMap,vUv).rgb+uGrain*grain/160.0,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  // La bille reste ronde loin de l'axe de la caméra (main.js, « unsquash »).
  const squash = new Group();
  squash.matrixAutoUpdate = false;
  h.ballG.remove(h.ball);
  squash.add(h.ball);
  h.ballG.add(squash);
  const _q = new Vector3(), _r = new Vector3(), _m = new Matrix4(), _v = new Vector3();
  const unsquash = () => {
    h.ballG.getWorldPosition(_q).sub(camera.position);
    const rho = Math.hypot(_q.x, _q.y), dist = _q.length();
    if (rho < 1e-6) return void squash.matrix.identity();
    const a = -_q.z / dist - 1;
    _q.divideScalar(dist);
    _r.set(_q.x, _q.y, 0).divideScalar(rho);
    _r.addScaledVector(_q, -_r.dot(_q)).normalize();
    _r.applyMatrix4(_m.extractRotation(h.ballG.matrixWorld).transpose()).normalize();
    const { x, y, z } = _r;
    squash.matrix.set(1 + a * x * x, a * x * y, a * x * z, 0, a * x * y, 1 + a * y * y, a * y * z, 0, a * x * z, a * y * z, 1 + a * z * z, 0, 0, 0, 0, 1);
    squash.updateMatrixWorld(true);
  };

  let W = 0, H = 0, baseY = 0, slope = 0.1, ballR = 0.31, S0 = -10, S1 = 10, pxY = 0.01;
  const PITCH = -0.22;
  const pose = new Vector2();
  const layout = () => {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, r.width);
    H = Math.max(1, r.height);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(W, H, false);
    silk.setSize(Math.ceil(W * 0.67), Math.ceil(H * 0.67));
    h.bgUniforms.uRes.value.set(W, H);
    const narrow = W / H < 1, visH = 2 * CAMZ * TAN, visW = (visH * W) / H, rig = h.ringPivot;
    camera.aspect = W / H;
    if (narrow) { rig.position.set(-visW * 0.17, -visH * 0.235, 0); rig.scale.setScalar(0.56); rig.rotation.set(0, 0.26, 0); slope = 0.13; ballR = 0.4; }
    else { rig.position.set(visW * 0.02, -visH * 0.215, -0.6); rig.scale.setScalar(1); rig.rotation.set(0, 0.3, 0); slope = 0.1; ballR = 0.31; }
    camera.setViewOffset(W, H, 0, H * (narrow ? 0.26 : 0.21), W, H);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    h.tiltG.rotation.set(PITCH, 0, slope);
    pxY = (2 * (CAMZ - rig.position.z) * TAN) / H;
    // Comme sur la landing : le fil passe sous le texte, jamais dessus (la lame descend d'autant).
    const box = narrow ? null : text()?.getBoundingClientRect();
    if (box) {
      let top = 1e9;
      for (const d of [0.077, -0.077]) {
        h.tiltG.rotation.z = slope + d;
        rig.updateMatrixWorld(true);
        for (let i = 0; i <= 256; i++) {
          _v.set((i / 256 - 0.5) * h.BLADE_L, 0, 0).applyMatrix4(h.tiltG.matrixWorld).project(camera);
          const x = (_v.x * 0.5 + 0.5) * W;
          if (x >= box.left - 16 && x <= box.right + 16) top = Math.min(top, (0.5 - _v.y * 0.5) * H);
        }
      }
      h.tiltG.rotation.z = slope;
      rig.position.y -= Math.max(0, box.bottom + 34 - top) * pxY;
    }
    if (narrow) {
      // Sur téléphone, la carte prend le milieu de l'écran : le fil passe dessous, bille comprise.
      rig.updateMatrixWorld(true);
      _v.set(0, 0, 0).applyMatrix4(h.tiltG.matrixWorld).project(camera);
      rig.position.y -= (H * 0.945 - (0.5 - _v.y * 0.5) * H) * pxY;
    }
    rig.updateMatrixWorld(true);
    pose.set(rig.position.x, rig.position.z);
    baseY = rig.position.y;
    const edge = (target: number) => {
      let lo = -h.BLADE_L / 2, hi = h.BLADE_L / 2;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (_v.set(mid, ballR, 0).applyMatrix4(h.tiltG.matrixWorld).project(camera).x < target) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    };
    S0 = edge(-1.12);
    S1 = edge(1.12);
  };

  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  const sim = { s: 0, v: 0, tilt: 0, tv: 0, roll: 0 };
  const step = (t: number, d: number) => {
    const span = S1 - S0, vc = span / CROSS_T;
    sim.tv += (TW * TW * (-ptr.tx * 0.045 - sim.tilt) - 2 * TW * sim.tv) * d;
    sim.tilt += sim.tv * d;
    sim.v += (0.8 * (vc - sim.v) - 6.4 * vc * (sim.tilt + sway(t))) * d;
    sim.s += sim.v * d;
    sim.roll += sim.v * d;
    if (sim.s > S1) sim.s -= span; else if (sim.s < S0) sim.s += span;
  };

  let t = 0, dawn = still ? DAWN : 0, last = performance.now(), raf = 0, stopped = false, first = true;
  const draw = (dt: number) => {
    dawn = Math.min(DAWN, dawn + dt);
    h.bgUniforms.uAmb.value = out(dawn / 0.6, 3);
    h.bgUniforms.uLight.value = Math.pow(out(dawn / DAWN, 2.5), 2.2);
    h.bgUniforms.uGrain.value = 0.32 * clamp01(dawn / 0.25);
    h.dawnU.uLit.value = Math.pow(out((dawn - 0.1) / (DAWN - 0.1), 3), 2.2);
    h.dawnU.uEdge.value = out((dawn - 0.3) / (DAWN - 0.4), 3);
    if (!still) {
      for (let q = 0; q < dt - 1e-6; q += H_STEP) step(t + q, Math.min(H_STEP, dt - q));
      t += dt;
      ptr.x += (ptr.tx - ptr.x) * 0.05;
      ptr.y += (ptr.ty - ptr.y) * 0.05;
    }
    const bs = still ? h.X_ANCHOR : sim.s;
    h.tiltG.rotation.set(PITCH + (still ? 0 : Math.sin(t * 0.23) * 0.02) + ptr.y * 0.03, 0, slope + (still ? sway(0) : sim.tilt + sway(t)));
    h.ringPivot.position.set(pose.x, baseY + (still ? 0 : Math.sin(t * 0.4) * 0.06), pose.y);
    h.ballG.position.set(bs, ballR, 0);
    h.ball.scale.setScalar(ballR);
    h.ball.rotation.set(0.35, 0, still ? 0.6 : -sim.roll / ballR);
    h.ringPivot.updateMatrixWorld(true);
    unsquash();
    h.bladeU.uBall.value.set(bs, ballR, 0);
    h.bladeU.uBallR.value = ballR;
    h.razor.matrix.copy(h.tiltG.matrixWorld);
    h.razor.matrixWorldNeedsUpdate = true;
    const u = ((t + 5) % 8) / 2.6; // un éclat lent court sur le fil toutes les 8 s
    h.razorU.uSweep.value = still || u > 1 ? -99 : h.X_MIN - 2 + (h.X_MAX - h.X_MIN + 4) * u;
    h.bgUniforms.uTime.value = t;
    h.bgUniforms.uPtr.value.set(ptr.x, -ptr.y);

    renderer.setRenderTarget(silk);
    renderer.render(field, camera);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(heroScene, camera);
    if (first) { first = false; onFirstFrame(); }
  };
  const frame = () => {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!document.hidden) draw(dt);
  };
  const onMove = (e: PointerEvent) => {
    ptr.tx = (e.clientX / innerWidth) * 2 - 1;
    ptr.ty = (e.clientY / innerHeight) * 2 - 1;
  };

  layout();
  sim.v = (S1 - S0) / CROSS_T;
  sim.s = S0 + 0.45 * (S1 - S0); // la bille entre en scène à droite de la carte, pas derrière elle
  const sizes = new ResizeObserver(() => { if (stopped) return; layout(); if (still && !first) draw(0); });
  sizes.observe(canvas);
  const zone = text();
  if (zone) sizes.observe(zone);
  if (!still) addEventListener("pointermove", onMove, { passive: true });

  // Les programmes se compilent hors du fil principal ; la première image n'attend plus qu'eux.
  Promise.all([renderer.compileAsync(scene, camera), renderer.compileAsync(heroScene, camera)])
    .catch(() => {})
    .then(() => {
      if (stopped) return;
      last = performance.now();
      if (still) draw(0); else frame();
    });

  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    sizes.disconnect();
    removeEventListener("pointermove", onMove);
    for (const root of [scene, heroScene, field]) root.traverse((o: Object3D) => {
      const m = o as Mesh;
      m.geometry?.dispose();
      (m.material as Material | undefined)?.dispose();
    });
    h.ballMat.map?.dispose();
    h.ballMat.bumpMap?.dispose();
    h.bladeEnv.dispose();
    silk.dispose();
    renderer.dispose();
  };
};
