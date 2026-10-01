import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, SphereGeometry, CapsuleGeometry,
  MeshPhysicalMaterial, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, PMREMGenerator,
  Color, Vector2, Vector3, ACESFilmicToneMapping, AdditiveBlending, SRGBColorSpace
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

const root = document.documentElement;
const canvas = document.getElementById("stage");
const hero = document.querySelector(".hero");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const params = new URLSearchParams(location.search);
const FROZEN_T = params.has("t") ? parseFloat(params.get("t")) : null;

let renderer;
try {
  renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
} catch (e) {
  root.classList.add("no-webgl");
  throw e;
}
renderer.setClearColor(0x06070a, 1);
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.outputColorSpace = SRGBColorSpace;

const scene = new Scene();
const camera = new PerspectiveCamera(30, 1, 0.1, 100);
camera.position.set(0, 0, 12);

/* ---------- environment: a black studio with one long softbox (the beam) ---------- */
function buildEnv() {
  const env = new Scene();
  env.background = new Color(0x000000);
  const strip = (w, h, intensity, pos, look, rotZ = 0) => {
    const m = new MeshBasicMaterial({ color: new Color(1, 0.975, 0.94).multiplyScalar(intensity) });
    const p = new Mesh(new PlaneGeometry(w, h), m);
    p.position.set(...pos);
    p.lookAt(...look);
    p.rotateZ(rotZ);
    env.add(p);
  };
  // main softbox: top-right, long diagonal strip -> the razor highlight
  strip(18, 0.28, 16, [6, 7, 3], [0, 0, 0], 0.75);
  // grazing strip behind-right -> long rim streak tracing the silhouette
  strip(20, 0.45, 34, [7, 3.5, -5], [0, 0, 0], 0.7);
  // broad soft source on the beam side -> graphite gradient on the lit flank
  strip(10, 9, 0.55, [6.5, 6, -5.5], [0, 0, 0], 0.4);
  strip(9, 7, 0.32, [5, 6.5, 6], [0, 0, 0], 0.4);
  // wide weak fill from the same side -> body gradient
  strip(10, 6, 0.12, [7, 4, -2], [0, 0, 0], 0.4);
  // thin cold kicker from lower-left back -> separates the silhouette from the black
  strip(10, 0.12, 9, [-7, -3, -4], [0, 0, 0], -0.5);
  // faint floor bounce
  strip(12, 12, 0.025, [0, -8, 2], [0, 0, 0]);
  const pm = new PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.015);
  pm.dispose();
  return rt.texture;
}
scene.environment = buildEnv();


/* ---------- the emblem: sphere + two capsules, black glass ---------- */
const glass = new MeshPhysicalMaterial({
  color: 0x020203,
  roughness: 0.07,
  metalness: 0.0,
  clearcoat: 1.0,
  clearcoatRoughness: 0.018,
  ior: 1.52,
  specularIntensity: 1.0,
  envMapIntensity: 1.0,
});

const emblem = new Group();
const parts = [];
const add = (geo, y, r) => {
  const m = new Mesh(geo, glass);
  m.position.y = y;
  emblem.add(m);
  parts.push({ mesh: m, r, y });
};
add(new SphereGeometry(0.75, 128, 96), 1.96, 0.75);
add(new CapsuleGeometry(0.59, 0.38, 32, 96), 0.23, 0.59);
add(new CapsuleGeometry(0.65, 0.66, 32, 96), -1.73, 0.65);
const pivot = new Group();
pivot.add(emblem);
scene.add(pivot);

/* ---------- light beam: back layer + front haze (screen-space) ---------- */
const beamVS = /* glsl */`
  varying vec2 vUv;
  uniform float uDepth;
  void main(){ vUv = uv; gl_Position = vec4(position.xy, uDepth, 1.0); }
`;
const beamFS = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform vec2 uRes;
  uniform float uTime;
  uniform float uGain;
  uniform float uGlare;
  uniform vec2 uSrc;
  uniform vec2 uDir;
  uniform float uWide;
  float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    float a = hash(i), b = hash(i+vec2(1,0)), c = hash(i+vec2(0,1)), d = hash(i+vec2(1,1));
    vec2 u = f*f*(3.0-2.0*f);
    return mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
  }
  float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=0.5; } return s; }
  void main(){
    float asp = uRes.x/uRes.y;
    vec2 p = vec2(vUv.x*asp, vUv.y);
    vec2 S = vec2(uSrc.x*asp, uSrc.y);
    vec2 D = normalize(uDir);
    vec2 v = p - S;
    float t = max(dot(v, D), 0.0);
    float d = abs(v.x*D.y - v.y*D.x);
    float w = (0.04 + 0.34*t)*uWide;
    float core = smoothstep(w, 0.0, d);
    core = pow(core, 2.2);
    float streak = fbm(vec2(d/w*6.0 + 3.0, t*0.35 - uTime*0.015));
    streak = mix(0.55, 1.25, streak);
    float fall = exp(-t*1.75);
    float beam = core*streak*fall;
    float gl = length(v)/uWide;
    float glare = exp(-gl*5.5)*uGlare + exp(-gl*14.0)*uGlare*0.9;
    float drift = fbm(p*1.6 + vec2(uTime*0.01, -uTime*0.006));
    float haze = (0.004 + 0.012*drift)*exp(-t*0.9);
    vec3 warm = vec3(1.0, 0.972, 0.93);
    vec3 col = warm*(beam*uGain + glare + haze*uGain);
    col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5)/255.0;
    gl_FragColor = vec4(col, 1.0);
  }
`;
const beamUniforms = (gain, glare, depth) => ({
  uRes: { value: new Vector2(1, 1) },
  uTime: { value: 0 },
  uGain: { value: gain },
  uGlare: { value: glare },
  uDepth: { value: depth },
  uWide: { value: 1 },
  uSrc: { value: new Vector2(1.02, 1.05) },
  uDir: { value: new Vector2(-0.86, -1.0) },
});
const back = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
  vertexShader: beamVS, fragmentShader: beamFS, uniforms: beamUniforms(0.5, 1.7, 0.9999),
  depthWrite: false, depthTest: true, toneMapped: true,
}));
back.frustumCulled = false;
back.renderOrder = -1;
scene.add(back);
const front = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
  vertexShader: beamVS, fragmentShader: beamFS, uniforms: beamUniforms(0.07, 0.06, 0.0),
  depthWrite: false, depthTest: false, transparent: true, blending: AdditiveBlending, toneMapped: true,
}));
front.frustumCulled = false;
front.renderOrder = 10;
scene.add(front);

/* ---------- post ---------- */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.42, 0.7, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ---------- layout ---------- */
const labels = [...document.querySelectorAll("[data-part]")];
let W = 1, H = 1, mobile = false;
function layout() {
  const r = canvas.getBoundingClientRect();
  W = Math.max(1, r.width); H = Math.max(1, r.height);
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H, false);
  composer.setPixelRatio(dpr);
  composer.setSize(W, H);
  camera.aspect = W / H;
  mobile = W < 760;
  // frame the emblem: right third on desktop, lower centre on phones
  const visH = 2 * camera.position.z * Math.tan((camera.fov * Math.PI) / 360);
  const visW = visH * camera.aspect;
  if (mobile) {
    camera.fov = 34;
    pivot.position.set(visW * 0.16, -visH * 0.29, 0);
    pivot.scale.setScalar(0.46);
  } else {
    camera.fov = 30;
    pivot.position.set(visW * 0.19, -0.42, 0);
    pivot.scale.setScalar(Math.min(0.84, visH * 0.125));
  }
  camera.updateProjectionMatrix();
  for (const m of [back, front]) m.material.uniforms.uRes.value.set(W, H);
  // portrait screens: steeper, thinner, dimmer beam aimed at the emblem below the copy
  const bu = back.material.uniforms, fu = front.material.uniforms;
  if (mobile) {
    bu.uSrc.value.set(1.1, 1.02); bu.uDir.value.set(-0.2, -1.0); bu.uGain.value = 0.55; bu.uGlare.value = 1.2; bu.uWide.value = fu.uWide.value = 0.42;
    fu.uSrc.value.copy(bu.uSrc.value); fu.uDir.value.copy(bu.uDir.value); fu.uGain.value = 0.05; fu.uGlare.value = 0.02;
  } else {
    bu.uSrc.value.set(1.02, 1.05); bu.uDir.value.set(-0.86, -1.0); bu.uGain.value = 0.5; bu.uGlare.value = 1.7; bu.uWide.value = fu.uWide.value = 1;
    fu.uSrc.value.copy(bu.uSrc.value); fu.uDir.value.copy(bu.uDir.value); fu.uGain.value = 0.07; fu.uGlare.value = 0.06;
  }
}
layout();
addEventListener("resize", layout);

/* ---------- motion ---------- */
const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
addEventListener("pointermove", (e) => {
  pointer.tx = (e.clientX / innerWidth) * 2 - 1;
  pointer.ty = (e.clientY / innerHeight) * 2 - 1;
}, { passive: true });

let visible = true;
new IntersectionObserver(([en]) => { visible = en.isIntersecting; }).observe(hero);
document.addEventListener("visibilitychange", () => { if (!document.hidden) last = performance.now(); });

const tmp = new Vector3(), right = new Vector3(), wp = new Vector3(), ws = new Vector3();
function placeLabels() {
  if (mobile) return;
  emblem.updateWorldMatrix(true, true);
  right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  parts.forEach((p, i) => {
    const el = labels[i];
    if (!el) return;
    p.mesh.getWorldPosition(wp);
    p.mesh.getWorldScale(ws);
    tmp.copy(wp).addScaledVector(right, p.r * ws.x * 1.12).project(camera);
    const x = (tmp.x * 0.5 + 0.5) * W;
    const y = (-tmp.y * 0.5 + 0.5) * H;
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  });
}

let t = FROZEN_T ?? 0, last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  if (!visible || document.hidden) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (FROZEN_T === null && !reduced) t += dt;
  const k = reduced ? 1 : 0.065;
  pointer.x += (pointer.tx - pointer.x) * k;
  pointer.y += (pointer.ty - pointer.y) * k;

  const scroll = Math.min(1, scrollY / Math.max(1, H));
  pivot.rotation.set(
    0.16 + pointer.y * 0.12 + scroll * 0.25,
    Math.sin(t * 0.22) * 0.32 + pointer.x * 0.38 + scroll * 0.5,
    -0.34 + pointer.x * -0.04
  );
  emblem.position.y = reduced ? 0 : Math.sin(t * 0.55) * 0.07;
  parts[0].mesh.position.y = parts[0].y + (reduced ? 0 : Math.sin(t * 0.55 + 0.9) * 0.035);
  parts[2].mesh.position.y = parts[2].y + (reduced ? 0 : Math.sin(t * 0.55 - 0.9) * 0.035);

  for (const m of [back, front]) m.material.uniforms.uTime.value = t;
  composer.render();
  placeLabels();
}
requestAnimationFrame((n) => { last = n; frame(n); root.classList.add("gl-ready"); });
