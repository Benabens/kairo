import {
  WebGLRenderer, Scene, PerspectiveCamera, Mesh, TorusGeometry, MeshPhysicalMaterial, MeshBasicMaterial,
  PlaneGeometry, ShaderMaterial, PMREMGenerator, Color, Vector2, Group, ACESFilmicToneMapping, SRGBColorSpace,
  SphereGeometry, BackSide, Fog
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { BokehPass } from "three/examples/jsm/postprocessing/BokehPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

const root = document.documentElement;
const canvas = document.getElementById("gl");
const hero = document.querySelector(".hero");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const qs = new URLSearchParams(location.search);
const FROZEN = qs.has("t") ? parseFloat(qs.get("t")) : null;

let renderer;
try {
  renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
} catch (e) { root.classList.add("no-gl"); throw e; }
renderer.setClearColor(0x050505, 1);
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = SRGBColorSpace;

const scene = new Scene();
scene.fog = new Fog(0x262627, 10, 32);
const camera = new PerspectiveCamera(44, 1, 0.1, 200);
camera.position.set(0, 0, 11.3);

/* ------------------------------------------------------------------ */
/* 1. Silk background: domain-warped light folds, top-right key area   */
/* ------------------------------------------------------------------ */
const bgUniforms = {
  uRes: { value: new Vector2(1, 1) },
  uTime: { value: 0 },
  uPtr: { value: new Vector2() },
};
const bg = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
  uniforms: bgUniforms,
  depthWrite: true,
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.99999, 1.0); }`,
  depthTest: false,
  fragmentShader: /* glsl */`
    precision highp float;
    varying vec2 vUv;
    uniform vec2 uRes; uniform float uTime; uniform vec2 uPtr;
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
    void main(){
      float asp = uRes.x/uRes.y;
      vec2 uv = vUv;
      float t = uTime;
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
      vec3 col = vec3(lum)*vec3(1.0, 0.99, 0.98) + vec3(0.02, 0.02, 0.022);
      col += (hash(gl_FragCoord.xy + fract(t*13.0)) - 0.5)/160.0;
      gl_FragColor = vec4(col, 1.0);
    }`,
}));
bg.frustumCulled = false;
bg.renderOrder = -10;
scene.add(bg);

/* ------------------------------------------------------------------ */
/* 2. Studio env for the ring reflections                              */
/* ------------------------------------------------------------------ */
function buildEnv() {
  const env = new Scene();
  // dim gradient dome
  const dome = new Mesh(new SphereGeometry(40, 32, 16), new ShaderMaterial({
    side: BackSide,
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vP; void main(){ float k = max(dot(vP, normalize(vec3(0.7,0.6,0.35))), 0.0); gl_FragColor = vec4(vec3(0.015 + 0.45*pow(k,3.0) + 1.6*pow(k,24.0)), 1.0); }`,
  }));
  env.add(dome);
  const panel = (w, h, I, pos, rotZ = 0) => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(1, 0.99, 0.975).multiplyScalar(I) }));
    m.position.set(...pos); m.lookAt(0, 0, 0); m.rotateZ(rotZ); env.add(m);
  };
  panel(26, 0.7, 30, [4, 12, 5], 0.6);   // razor strip -> the hot white streak
  panel(14, 8, 1.4, [12, 7, -4], 0.3);    // big soft box behind-right -> grey sheen
  panel(18, 0.35, 5, [-10, -4, -6], -0.4); // cold kicker -> lower rim
  panel(30, 30, 0.05, [0, -14, 0]);       // floor bounce
  const pm = new PMREMGenerator(renderer);
  const tex = pm.fromScene(env, 0.02).texture;
  pm.dispose();
  return tex;
}
scene.environment = buildEnv();

/* ------------------------------------------------------------------ */
/* 3. The arc: a thin torus in black chrome                           */
/* ------------------------------------------------------------------ */
const ringMat = new MeshPhysicalMaterial({
  color: 0x2c2c2f,
  metalness: 1.0,
  roughness: 0.3,
  clearcoat: 1.0,
  clearcoatRoughness: 0.06,
  envMapIntensity: 1.25,
});
const ring = new Mesh(new TorusGeometry(5.95, 0.25, 96, 640), ringMat);
const ringPivot = new Group();
ringPivot.add(ring);
ringPivot.rotation.order = 'ZYX';
scene.add(ringPivot);
if (qs.has("noring")) ringPivot.visible = false;

/* ------------------------------------------------------------------ */
/* 4. Post                                                             */
/* ------------------------------------------------------------------ */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bokeh = new BokehPass(scene, camera, { focus: 13.5, aperture: 0.0024, maxblur: 0.009 });
composer.addPass(bokeh);
const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.55, 0.6, 0.86);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ------------------------------------------------------------------ */
/* 5. Layout                                                           */
/* ------------------------------------------------------------------ */
let W = 1, H = 1, narrow = false, baseY = 0, tiltX = 1.39;
function layout() {
  const r = canvas.getBoundingClientRect();
  W = Math.max(1, r.width); H = Math.max(1, r.height);
  const dpr = Math.min(devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H, false);
  composer.setPixelRatio(dpr);
  composer.setSize(W, H);
  camera.aspect = W / H;
  narrow = W / H < 1.0;
  const visH = 2 * camera.position.z * Math.tan((camera.fov * Math.PI) / 360);
  const visW = visH * camera.aspect;
  if (narrow) {
    ringPivot.position.set(visW * 0.05, -visH * 0.2, 0);
    ringPivot.scale.setScalar(visW / 11.5);
  } else {
    ringPivot.position.set(visW * 0.052, -visH * 0.02, 0);
    ringPivot.scale.setScalar(0.9 * visW / 16.3);
  }
  baseY = ringPivot.position.y;
  tiltX = narrow ? 1.18 : 1.39;
  camera.updateProjectionMatrix();
  bgUniforms.uRes.value.set(W, H);
}
layout();
addEventListener("resize", layout);

/* ------------------------------------------------------------------ */
/* 6. Motion                                                           */
/* ------------------------------------------------------------------ */
const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
addEventListener("pointermove", (e) => {
  ptr.tx = (e.clientX / innerWidth) * 2 - 1;
  ptr.ty = (e.clientY / innerHeight) * 2 - 1;
}, { passive: true });
let press = 0, pressT = 0;
hero.addEventListener("pointerdown", () => { pressT = 1; });
addEventListener("pointerup", () => { pressT = 0; });

let visible = true;
new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(hero);

let t = FROZEN ?? 0, last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  if (!visible || document.hidden) { last = now; return; }
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (FROZEN === null && !reduced) t += dt;
  const k = reduced ? 1 : 0.05;
  ptr.x += (ptr.tx - ptr.x) * k;
  ptr.y += (ptr.ty - ptr.y) * k;
  press += (pressT - press) * 0.06;

  // the arc: steep tilt, slow precession -> the white streak crawls along the tube
  ringPivot.rotation.set(
    tiltX + Math.sin(t * 0.23) * 0.07 + ptr.y * 0.08,
    -0.2 + Math.sin(t * 0.17 + 1.0) * 0.28 + ptr.x * 0.18,
    0.6 + Math.sin(t * 0.11) * 0.07
  );
  ringPivot.position.y = baseY + Math.sin(t * 0.4) * 0.12;
  ringPivot.position.z = press * 1.2;

  bgUniforms.uTime.value = t;
  bgUniforms.uPtr.value.set(ptr.x, -ptr.y);
  composer.render();
}
requestAnimationFrame((n) => { last = n; frame(n); root.classList.add("gl-on"); });
