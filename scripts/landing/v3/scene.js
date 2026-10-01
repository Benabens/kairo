// Stèle Kairo v3 — pierre claire mate en lévitation au-dessus d'un socle de marbre clair (direction 03 · Kairos).
// Tout est fabriqué en code (aucun asset image) : géométrie sphère + 2 capsules, shaders procéduraux
// (micro-relief, grains minéraux, veines discrètes ; marbre veiné pour le socle), key light chaude haut-gauche,
// côté ombre profond, rim froid léger, ombre de contact floue + ombre portée douce (VSM) sur le socle.
// Interaction amortie (pointeur / drag avec inertie et retour lent), flottement de quelques px, yaw ≤ 24° au scroll.
// Poster : même scène rendue hors ligne (still: true). Pause hors écran et onglet caché, DPR plafonné, reduced-motion → statique.
import {
  CapsuleGeometry, Color, DirectionalLight, Group, HemisphereLight, MathUtils, Mesh, MeshPhysicalMaterial,
  NeutralToneMapping, PerspectiveCamera, PlaneGeometry, RectAreaLight, SRGBColorSpace, Scene,
  ShaderMaterial, SphereGeometry, VSMShadowMap, Vector3, WebGLRenderer,
} from "three";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

// Proportions du logo (identiques à scripts/render-object/scene.js) : disque r8, traîne r4.5×3, fût r4.5×13.
const DISC_RADIUS = 8, TRAIL_RADIUS = 4.5, TRAIL_LEN = 3, STEM_RADIUS = 4.5, STEM_LEN = 13;
const DISC_Y = 23, TRAIL_Y = 3, STEM_Y = -20;
const STEM_BOTTOM = STEM_Y - STEM_LEN / 2 - STEM_RADIUS; // -31
const TILT = MathUtils.degToRad(6); // légère inclinaison : le haut penche à gauche, le bas à droite (comme la référence)
const GAP = 3.4; // lévitation : distance entre le bas du fût et le socle
const PLINTH = { w: 40, h: 6.2, d: 24, r: 0.55 };
const PLINTH_TOP = STEM_BOTTOM * Math.cos(TILT) - GAP; // ≈ -34.2
const SECTION_FLATTEN = 0.96, FACET_DEPTH = 0.0, FACET_SPREAD = 1.05;

function carveStone(geometry, facetAzimuth) {
  geometry.deleteAttribute("normal");
  geometry.deleteAttribute("uv");
  const position = geometry.attributes.position;
  let halfHeight = 1e-4;
  for (let i = 0; i < position.count; i += 1) halfHeight = Math.max(halfHeight, Math.abs(position.getY(i)));
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i) * SECTION_FLATTEN;
    if (Math.hypot(x, z) < 1e-4) { position.setXYZ(i, x, y, z); continue; }
    const a = Math.atan2(z, x) - facetAzimuth;
    const delta = Math.atan2(Math.sin(a), Math.cos(a));
    const across = Math.max(0, 1 - (delta / FACET_SPREAD) ** 2);
    const h = y / halfHeight;
    const along = MathUtils.smoothstep(h, -0.92, -0.3) * (1 - MathUtils.smoothstep(h, 0.3, 0.92));
    const cut = FACET_DEPTH * across * across * (3 - 2 * across) * along;
    position.setXYZ(i, x * (1 - cut), y, z * (1 - cut));
  }
  const merged = mergeVertices(geometry, 1e-4);
  merged.computeVertexNormals();
  geometry.dispose();
  return merged;
}

const NOISE_GLSL = /* glsl */ `
varying vec3 vKairoPos;
varying vec3 vKairoObjNormal;
varying mat3 vKairoNormalMatrix;
vec3 kairoHash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float kairoValueNoise(vec3 p) {
  vec3 c = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float n000 = kairoHash33(c).x, n100 = kairoHash33(c + vec3(1,0,0)).x, n010 = kairoHash33(c + vec3(0,1,0)).x, n110 = kairoHash33(c + vec3(1,1,0)).x;
  float n001 = kairoHash33(c + vec3(0,0,1)).x, n101 = kairoHash33(c + vec3(1,0,1)).x, n011 = kairoHash33(c + vec3(0,1,1)).x, n111 = kairoHash33(c + vec3(1,1,1)).x;
  return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y), mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
}
float kairoFbm(vec3 p) {
  float v = 0.0, a = 0.55;
  mat3 m = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
  for (int i = 0; i < 4; i++) { v += kairoValueNoise(p) * a; p = m * p * 2.03 + vec3(7.1, 3.7, 5.4); a *= 0.5; }
  return v;
}
`;
const VERTEX_VARYINGS = "#include <common>\nvarying vec3 vKairoPos;\nvarying vec3 vKairoObjNormal;\nvarying mat3 vKairoNormalMatrix;";
const VERTEX_ASSIGN = "#include <begin_vertex>\nvKairoPos = position;\nvKairoObjNormal = normal;\nvKairoNormalMatrix = normalMatrix;";

// ---- Pierre claire mate (stèle) --------------------------------------------------------------------------------
const STONE_MAP = /* glsl */ `
#include <map_fragment>
vec3 kp = vKairoPos;
float kFoot = length(fwidth(kp));
float kDetail = 1.0 - smoothstep(0.05, 0.30, kFoot);            // le micro-détail s'éteint quand il devient sous-pixel
float kMass = kairoFbm(kp * 0.085 + vec3(3.1, 7.7, 1.9));         // nuages de masse, très bas contraste
float kTone = mix(0.955, 1.055, smoothstep(0.32, 0.68, kMass));
float kFlow = kairoFbm(kp * 0.12 + vec3(9.2, 2.4, 5.5)) * 7.0 + kp.x * 0.30 + kp.y * 0.18 + kp.z * 0.22;
float kVein = (1.0 - smoothstep(0.02, 0.20, abs(sin(kFlow))));   // veines fines, très discrètes, par plaques
kVein *= smoothstep(0.46, 0.72, kairoFbm(kp * 0.16 + vec3(4.4, 1.2, 8.8)));
float kGrain = kairoValueNoise(kp * 2.6);                          // grain fin
float kSpeckA = kairoValueNoise(kp * 9.0 + vec3(1.7));
float kSpeckB = kairoValueNoise(kp * 9.0 + vec3(11.3, 5.1, 2.2));
float kDark = smoothstep(0.82, 0.88, kSpeckA) * kDetail;           // grains minéraux sombres
float kLight = smoothstep(0.83, 0.89, kSpeckB) * kDetail;          // cristaux clairs (un peu plus lisses : ils accrochent la lumière)
diffuseColor.rgb *= kTone;
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.87, 0.90), kVein * 0.7);
diffuseColor.rgb *= mix(0.962, 1.038, kGrain);
diffuseColor.rgb *= mix(1.0, 0.80, kDark);
diffuseColor.rgb *= mix(1.0, 1.10, kLight);
`;
const STONE_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + (kGrain - 0.5) * 0.26 + kVein * 0.05 - kLight * 0.30 + kDark * 0.08, 0.28, 0.98);
`;
const STONE_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
// Micro-relief : champ de hauteur fin (deux octaves), gradient par différences finies, projeté dans le plan tangent.
float kEps = max(0.035, kFoot * 0.6);
#define KAIRO_H(q) (kairoValueNoise((q) * 2.4) * 0.16 + kairoValueNoise((q) * 5.3 + vec3(3.7)) * 0.38 + kairoValueNoise((q) * 11.0 + vec3(8.1)) * 0.46)
float kH0 = KAIRO_H(kp);
vec3 kGrad = vec3(KAIRO_H(kp + vec3(kEps, 0.0, 0.0)) - kH0, KAIRO_H(kp + vec3(0.0, kEps, 0.0)) - kH0, KAIRO_H(kp + vec3(0.0, 0.0, kEps)) - kH0) / kEps;
vec3 kN = normalize(vKairoObjNormal);
vec3 kTan = kGrad - kN * dot(kGrad, kN);
normal = normalize(normal - (vKairoNormalMatrix * kTan) * (0.028 * kDetail + 0.005));
float kFres = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
totalEmissiveRadiance += kairoRim * kFres * 0.030;                  // rim froid très léger
`;

function createStoneMaterial(rim) {
  const material = new MeshPhysicalMaterial({
    color: new Color("#dad1bf"), roughness: 0.70, metalness: 0,
    sheen: 0.10, sheenColor: new Color("#efe6d8"), sheenRoughness: 0.85,
    specularIntensity: 0.5,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.kairoRim = { value: rim.clone() };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", VERTEX_VARYINGS).replace("#include <begin_vertex>", VERTEX_ASSIGN);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec3 kairoRim;\n${NOISE_GLSL}`)
      .replace("#include <map_fragment>", STONE_MAP)
      .replace("#include <roughnessmap_fragment>", STONE_ROUGH)
      .replace("#include <normal_fragment_maps>", STONE_NORMAL);
  };
  material.customProgramCacheKey = () => "kairo-stone-v3";
  return material;
}

// ---- Marbre clair (socle) --------------------------------------------------------------------------------------
const MARBLE_MAP = /* glsl */ `
#include <map_fragment>
vec3 mp = vKairoPos;
float mCloud = kairoFbm(mp * 0.035 + vec3(2.0, 5.0, 9.0));
float mTone = mix(0.962, 1.038, smoothstep(0.3, 0.7, mCloud));
float mWarp = kairoFbm(mp * 0.05 + vec3(7.3, 1.1, 4.6));
float mVein1 = 1.0 - smoothstep(0.015, 0.11, abs(sin(mWarp * 8.5 + mp.x * 0.075 + mp.z * 0.11 + mp.y * 0.05)));
float mWarp2 = kairoFbm(mp * 0.11 + vec3(1.9, 8.2, 3.3));
float mVein2 = 1.0 - smoothstep(0.01, 0.06, abs(sin(mWarp2 * 12.0 + mp.x * 0.16 - mp.z * 0.09)));
mVein1 *= smoothstep(0.42, 0.62, kairoFbm(mp * 0.06 + vec3(12.0)));
mVein2 *= smoothstep(0.50, 0.70, kairoFbm(mp * 0.09 + vec3(21.0, 3.0, 8.0)));
float mGrain = kairoValueNoise(mp * 1.8);
diffuseColor.rgb *= mTone;
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.80, 0.75, 0.67), mVein1 * 0.40);   // veines beige, faible contraste
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.72, 0.73), mVein2 * 0.30);   // veines grises fines
diffuseColor.rgb *= mix(0.985, 1.015, mGrain);
diffuseColor.rgb *= mix(0.30, 1.0, smoothstep(-2.6, 2.6, mp.y));
`;
const MARBLE_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor - mVein1 * 0.06 + (mGrain - 0.5) * 0.06, 0.18, 0.9);
`;
function createMarbleMaterial() {
  const material = new MeshPhysicalMaterial({
    color: new Color("#e4ded1"), roughness: 0.36, metalness: 0,
    clearcoat: 0.22, clearcoatRoughness: 0.4, specularIntensity: 0.7,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", VERTEX_VARYINGS).replace("#include <begin_vertex>", VERTEX_ASSIGN);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE_GLSL}`)
      .replace("#include <map_fragment>", MARBLE_MAP)
      .replace("#include <roughnessmap_fragment>", MARBLE_ROUGH);
  };
  material.customProgramCacheKey = () => "kairo-marble-v3";
  return material;
}

// ---- Ombre de contact (c'est elle qui vend la lévitation) ------------------------------------------------------
function createContactShadow() {
  return new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uOpacity: { value: 0.72 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform float uOpacity;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float soft = pow(1.0 - smoothstep(0.0, 1.0, r), 2.2);           // large nappe floue
        float core = 1.0 - smoothstep(0.0, 0.40, length(p * vec2(1.0, 1.2))); // cœur plus dense, sous le fût
        float a = uOpacity * (soft * 0.62 + core * 0.38);
        gl_FragColor = vec4(vec3(0.028, 0.026, 0.024), a);
      }`,
  });
}

function color(hex) { return new Color().setStyle(hex, SRGBColorSpace); }

export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
}

// Appareil modeste : on reste sur le poster (pas de WebGL) — économie de données, mémoire ou cœurs très limités.
export function lowPower() {
  const n = navigator;
  if (n.connection && n.connection.saveData) return true;
  if (typeof n.deviceMemory === "number" && n.deviceMemory <= 2) return true;
  if (typeof n.hardwareConcurrency === "number" && n.hardwareConcurrency <= 2) return true;
  return false;
}

/**
 * Monte la scène dans `host` (boîte dimensionnée par le CSS, 520/760 de préférence).
 * opts : still (une seule image), pose "initial", maxPixelRatio (1.5), shadows (true), onReady(), colors {sand, ink, rim}
 * Renvoie { setScroll(p), setPointer(x, y), renderOnce, state, dispose } ou null si WebGL manque.
 */
export function mountStele(host, opts = {}) {
  if (!webglAvailable()) return null;
  RectAreaLightUniformsLib.init();
  const sand = color(opts.colors?.sand || "#d6c19a");
  const ink = color(opts.colors?.ink || "#edebe6");
  const rim = color(opts.colors?.rim || "#8fa0d6");
  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: !!opts.still });
  } catch { return null; }
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.setClearColor(0x000000, 0);
  const shadows = opts.shadows !== false;
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = VSMShadowMap;
  renderer.domElement.setAttribute("aria-hidden", "true");
  renderer.domElement.className = "stele-canvas";
  host.appendChild(renderer.domElement);

  const scene = new Scene(); // pas d'environnement PMREM : il noyait la pierre en crème uniforme (effet plâtre)

  const camera = new PerspectiveCamera(24, 520 / 760, 1, 600);
  const CAMERA_BASE = new Vector3(4, 9, 188);
  const LOOK_AT = new Vector3(0, -3.2, 0);

  // Stèle
  const stoneMaterial = createStoneMaterial(rim);
  const stele = new Group();
  const disc = new Mesh(new SphereGeometry(DISC_RADIUS, 72, 48), stoneMaterial);
  disc.position.y = DISC_Y;
  const trail = new Mesh(carveStone(new CapsuleGeometry(TRAIL_RADIUS, TRAIL_LEN, 18, 56, 10), 2.05), stoneMaterial);
  trail.position.y = TRAIL_Y;
  const stem = new Mesh(carveStone(new CapsuleGeometry(STEM_RADIUS, STEM_LEN, 22, 56, 20), 2.55), stoneMaterial);
  stem.position.y = STEM_Y;
  for (const m of [disc, trail, stem]) { m.castShadow = shadows; m.receiveShadow = shadows; }
  stele.add(disc, trail, stem);
  const rig = new Group(); // yaw / pitch / flottement ; la stèle porte l'inclinaison fixe
  rig.add(stele);
  scene.add(rig);

  // Socle
  const marbleMaterial = createMarbleMaterial();
  const plinth = new Mesh(new RoundedBoxGeometry(PLINTH.w, PLINTH.h, PLINTH.d, 4, PLINTH.r), marbleMaterial);
  plinth.position.set(0, PLINTH_TOP - PLINTH.h / 2, 0);
  plinth.receiveShadow = shadows;
  scene.add(plinth);

  // Ombre de contact
  const contactMaterial = createContactShadow();
  const contact = new Mesh(new PlaneGeometry(30, 15), contactMaterial);
  contact.rotation.x = -Math.PI / 2;
  contact.renderOrder = 2;
  scene.add(contact);

  // Lumières : key chaude haut-gauche (softbox), ombre portée par une directionnelle alignée, fill quasi nul, rim froid arrière-droit.
  const keyColor = sand.clone().lerp(ink, 0.7);
  const key = new RectAreaLight(keyColor, (opts.debug?.key ?? 1) * 48, 30, 36);
  key.position.set(-72, 68, 50);
  key.lookAt(0, -2, 0);
  scene.add(key);
  const sun = new DirectionalLight(keyColor, (opts.debug?.sun ?? 1) * 1.7);
  sun.position.set(-32, 118, 34);
  sun.target.position.set(0, -6, 0);
  sun.castShadow = shadows;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 48, bottom: -48, near: 20, far: 260 });
  sun.shadow.radius = 9;
  sun.shadow.blurSamples = 12;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const fill = new RectAreaLight(rim.clone().lerp(ink, 0.35), (opts.debug?.fill ?? 1) * 0.35, 40, 46);
  fill.position.set(78, -6, 58);
  fill.lookAt(0, -6, 0);
  scene.add(fill);
  const back = new DirectionalLight(rim, (opts.debug?.back ?? 1) * 0.6);
  back.position.set(56, 34, -54);
  scene.add(back);
  scene.add(new HemisphereLight(color("#3b3f52"), color("#2b2622"), (opts.debug?.hemi ?? 1) * 1.0)); // ciel froid, rebond chaud du marbre

  // ---- Animation ---------------------------------------------------------------------------------------------
  const maxPixelRatio = opts.maxPixelRatio ?? 1.5;
  let disposed = false, reducedMotion = false, visible = true, hidden = document.hidden, paused = false;
  let frame = 0, lastTime = 0, time = 0, frames = 0, readyFired = false;
  let pointerX = 0, pointerY = 0;               // cible (-1..1)
  let yaw = 0, pitch = 0;                        // valeurs amorties appliquées
  let dragYaw = 0, dragVel = 0, dragging = false, lastX = 0, lastT = 0, releaseT = -1e9;
  let scroll = 0, scrollSmooth = 0;              // 0..1 sur le premier écran
  const tiltPoint = new Vector3();

  const render = () => {
    renderer.render(scene, camera);
    if (!readyFired) { readyFired = true; opts.onReady?.(); }
  };
  const layout = (t, dt) => {
    const still = opts.still || reducedMotion;
    const float = still ? 0 : Math.sin(t * 0.85) * 1.15 + Math.sin(t * 0.37 + 1.3) * 0.45;
    const idle = still ? 0 : Math.sin(t * 0.21) * 0.035;
    if (!still) {
      const k = 1 - Math.exp(-dt * 4.4); // ≈ lerp 0.07 à 60 i/s
      yaw += (pointerX * 0.13 - yaw) * k;
      pitch += (pointerY * 0.05 - pitch) * k;
      scrollSmooth += (scroll - scrollSmooth) * (1 - Math.exp(-dt * 6));
      if (!dragging) {
        dragYaw += dragVel * dt;
        dragVel *= Math.exp(-dt * 2.8);                       // inertie qui s'éteint
        if (t - releaseT > 0.9) dragYaw *= Math.exp(-dt * 0.9); // retour lent au repos
      }
    }
    rig.rotation.set(-0.03 + pitch, yaw + idle + dragYaw + scrollSmooth * 0.42, 0);
    rig.position.y = float;
    stele.rotation.z = TILT;
    camera.position.copy(CAMERA_BASE);
    camera.position.z += scrollSmooth * 9;
    camera.lookAt(LOOK_AT);
    // ombre de contact sous le bas du fût, allégée et élargie quand la stèle monte
    tiltPoint.set(0, STEM_BOTTOM, 0).applyAxisAngle(new Vector3(0, 0, 1), TILT).applyEuler(rig.rotation);
    contact.position.set(tiltPoint.x * 0.9, PLINTH_TOP + 0.06, tiltPoint.z * 0.9);
    const lift = (rig.position.y + GAP) / GAP;
    contactMaterial.uniforms.uOpacity.value = MathUtils.clamp(0.72 - (lift - 1) * 0.22, 0.45, 0.8);
    const s = 1 + (lift - 1) * 0.12;
    contact.scale.set(s, s, 1);
  };
  const resize = () => {
    const { width, height } = host.getBoundingClientRect();
    const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    layout(time, 0);
    render();
  };
  const running = () => !disposed && !reducedMotion && !paused && visible && !hidden && !opts.still;
  const animate = (now) => {
    if (!running()) return;
    const dt = lastTime === 0 ? 1 / 60 : Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    time += dt;
    layout(time, dt);
    render();
    frames += 1;
    frame = requestAnimationFrame(animate);
  };
  const start = () => { cancelAnimationFrame(frame); if (!running()) return; lastTime = 0; frame = requestAnimationFrame(animate); };

  // Pointeur : parallaxe douce sur toute la boîte ; drag horizontal avec inertie (touch-action: pan-y laisse le scroll vertical au navigateur).
  const onMove = (e) => {
    if (opts.still || reducedMotion) return;
    const r = host.getBoundingClientRect();
    pointerX = MathUtils.clamp(((e.clientX - r.left) / r.width - 0.5) * 2, -1.2, 1.2);
    pointerY = MathUtils.clamp(((e.clientY - r.top) / r.height - 0.5) * 2, -1.2, 1.2);
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dtp = Math.max(8, e.timeStamp - lastT) / 1000;
    dragYaw += dx * 0.0065;
    dragVel = MathUtils.clamp((dx * 0.0065) / dtp, -2.6, 2.6);
    lastX = e.clientX; lastT = e.timeStamp;
  };
  const onDown = (e) => {
    if (opts.still || reducedMotion || e.button > 0) return;
    dragging = true; dragVel = 0; lastX = e.clientX; lastT = e.timeStamp;
    host.setPointerCapture?.(e.pointerId);
    host.classList.add("is-dragging");
  };
  const onUp = (e) => {
    if (!dragging) return;
    dragging = false; releaseT = time;
    if (host.hasPointerCapture?.(e.pointerId)) host.releasePointerCapture(e.pointerId);
    host.classList.remove("is-dragging");
  };
  const onLeave = () => { if (!dragging) { pointerX = 0; pointerY = 0; } };
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  const syncMotion = () => {
    reducedMotion = media.matches;
    cancelAnimationFrame(frame);
    host.classList.toggle("is-static", reducedMotion);
    if (reducedMotion) { pointerX = pointerY = yaw = pitch = dragYaw = dragVel = 0; layout(0, 0); render(); return; }
    start();
  };
  const onVisibility = () => { hidden = document.hidden; if (hidden) cancelAnimationFrame(frame); else start(); };
  const io = new IntersectionObserver((entries) => { visible = entries.some((e) => e.isIntersecting); if (visible) start(); else cancelAnimationFrame(frame); }, { rootMargin: "60px" });
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  io.observe(host);
  host.addEventListener("pointermove", onMove);
  host.addEventListener("pointerdown", onDown);
  host.addEventListener("pointerup", onUp);
  host.addEventListener("pointercancel", onUp);
  host.addEventListener("pointerleave", onLeave);
  media.addEventListener("change", syncMotion);
  document.addEventListener("visibilitychange", onVisibility);

  resize();
  if (opts.still) render(); else syncMotion();

  return {
    setScroll: (p) => { scroll = MathUtils.clamp(p, 0, 1); },
    setPaused: (v) => { paused = !!v; host.classList.toggle("is-paused", paused); if (paused) { cancelAnimationFrame(frame); layout(time, 0); render(); } else start(); },
    isPaused: () => paused,
    setPointer: (x, y) => { pointerX = x; pointerY = y; },
    renderOnce: () => { layout(time, 0); render(); },
    state: () => ({ frames, running: running(), yaw, dragYaw, scroll: scrollSmooth, pixelRatio: renderer.getPixelRatio() }),
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frame);
      ro.disconnect(); io.disconnect();
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("pointercancel", onUp);
      host.removeEventListener("pointerleave", onLeave);
      media.removeEventListener("change", syncMotion);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const m of [disc, trail, stem, plinth, contact]) m.geometry.dispose();
      stoneMaterial.dispose(); marbleMaterial.dispose(); contactMaterial.dispose();
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    },
  };
}

window.KairoStele = { mount: mountStele, webglAvailable, lowPower };
