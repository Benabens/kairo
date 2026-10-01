// Stèle-comète Kairo en marbre, temps réel — scène reprise de app/src/components/landing/kairo-object.tsx
// (mêmes constantes, même carveStone, même shader de marbre), adaptée à la landing :
// fond transparent (la nappe de lumière est en CSS), drag avec inertie + parallaxe pointeur + rotation idle
// (contre-rotation du disque), pause hors écran (IntersectionObserver) et onglet caché, DPR plafonné,
// prefers-reduced-motion → pose statique, repli poster si WebGL est absent.
import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

const DISC_RADIUS = 8;
const TRAIL_RADIUS = 4.5;
const TRAIL_CYLINDER_LENGTH = 3;
const STEM_RADIUS = 4.5;
const STEM_CYLINDER_LENGTH = 13;
const DISC_Y = 48 - 25;
const TRAIL_Y = 48 - 45;
const STEM_Y = 48 - 68;

const SECTION_FLATTEN = 0.945;
const FACET_DEPTH = 0.085;
const FACET_SPREAD = 1.05;
const TRAIL_FACET_AZIMUTH = 2.05;
const STEM_FACET_AZIMUTH = 2.55;

function carveStone(geometry, facetAzimuth) {
  geometry.deleteAttribute("normal");
  geometry.deleteAttribute("uv");
  const position = geometry.attributes.position;
  let halfHeight = 1e-4;
  for (let index = 0; index < position.count; index += 1) {
    halfHeight = Math.max(halfHeight, Math.abs(position.getY(index)));
  }
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index) * SECTION_FLATTEN;
    const radius = Math.hypot(x, z);
    if (radius < 1e-4) {
      position.setXYZ(index, x, y, z);
      continue;
    }
    const delta = Math.atan2(Math.sin(Math.atan2(z, x) - facetAzimuth), Math.cos(Math.atan2(z, x) - facetAzimuth));
    const across = Math.max(0, 1 - (delta / FACET_SPREAD) ** 2);
    const height = y / halfHeight;
    const along = THREE.MathUtils.smoothstep(height, -0.92, -0.3) * (1 - THREE.MathUtils.smoothstep(height, 0.3, 0.92));
    const cut = FACET_DEPTH * across * across * (3 - 2 * across) * along;
    position.setXYZ(index, x * (1 - cut), y, z * (1 - cut));
  }
  const carved = mergeVertices(geometry, 1e-4);
  carved.computeVertexNormals();
  geometry.dispose();
  return carved;
}

const MARBLE_FRAGMENT_HEADER = /* glsl */ `
uniform vec3 kairoAccent;
uniform vec2 kairoShape;
varying vec3 vKairoPosition;
varying vec3 vKairoObjectNormal;
varying mat3 vKairoNormalMatrix;

vec3 kairoHash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

float kairoValueNoise(vec3 p) {
  vec3 cell = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = kairoHash33(cell + vec3(0.0, 0.0, 0.0)).x;
  float n100 = kairoHash33(cell + vec3(1.0, 0.0, 0.0)).x;
  float n010 = kairoHash33(cell + vec3(0.0, 1.0, 0.0)).x;
  float n110 = kairoHash33(cell + vec3(1.0, 1.0, 0.0)).x;
  float n001 = kairoHash33(cell + vec3(0.0, 0.0, 1.0)).x;
  float n101 = kairoHash33(cell + vec3(1.0, 0.0, 1.0)).x;
  float n011 = kairoHash33(cell + vec3(0.0, 1.0, 1.0)).x;
  float n111 = kairoHash33(cell + vec3(1.0, 1.0, 1.0)).x;
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}

float kairoFbm(vec3 p) {
  float value = 0.0;
  float amplitude = 0.55;
  mat3 transform = mat3(
    0.00, 0.80, 0.60,
    -0.80, 0.36, -0.48,
    -0.60, -0.48, 0.64
  );
  for (int octave = 0; octave < 4; octave++) {
    value += kairoValueNoise(p) * amplitude;
    p = transform * p * 2.03 + vec3(7.1, 3.7, 5.4);
    amplitude *= 0.5;
  }
  return value;
}

vec4 kairoVoronoiEdge(vec3 p, out float cellRandom) {
  vec3 cell = floor(p);
  vec3 f = fract(p);
  float nearest = 8.0;
  float second = 8.0;
  vec3 nearestVector = vec3(0.0, 0.0, 1.0);
  vec3 secondVector = vec3(0.0, 0.0, 1.0);
  vec3 nearestCell = cell;
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 offset = vec3(float(x), float(y), float(z));
        vec3 point = offset + kairoHash33(cell + offset) - f;
        float distanceSquared = dot(point, point);
        if (distanceSquared < nearest) {
          second = nearest;
          secondVector = nearestVector;
          nearest = distanceSquared;
          nearestVector = point;
          nearestCell = cell + offset;
        } else if (distanceSquared < second) {
          second = distanceSquared;
          secondVector = point;
        }
      }
    }
  }
  float nearestDistance = sqrt(nearest);
  float secondDistance = sqrt(second);
  cellRandom = kairoHash33(nearestCell + vec3(17.3, 5.9, 11.7)).y;
  vec3 gradient = nearestVector / max(nearestDistance, 1e-4) - secondVector / max(secondDistance, 1e-4);
  return vec4(gradient, secondDistance - nearestDistance);
}

float kairoCrackMask(float edge, float width, float footprint) {
  float filtered = max(width, footprint);
  return (1.0 - smoothstep(0.0, filtered, edge)) * clamp(width / filtered, 0.0, 1.0);
}

float kairoCrackSlope(float edge, float width, float footprint) {
  float safeWidth = max(width, 1e-4);
  float t = clamp(edge / safeWidth, 0.0, 1.0);
  return -6.0 * t * (1.0 - t) / safeWidth * smoothstep(footprint, footprint * 2.4, width);
}
`;

const MARBLE_MAP_FRAGMENT = /* glsl */ `
#include <map_fragment>
vec3 kairoMassSpace = vec3(
  vKairoPosition.x * 0.16 + vKairoPosition.y * 0.04,
  vKairoPosition.y * 0.04,
  vKairoPosition.z * 0.16
);
float kairoMassA = kairoFbm(kairoMassSpace + vec3(2.7, 8.1, 4.3));
float kairoMassB = kairoFbm(kairoMassSpace * 2.4 + vec3(11.0, 1.7, 6.2));
float kairoMass = smoothstep(0.42, 0.62, mix(kairoMassA, kairoMassB, 0.3));
float kairoMassTone = mix(0.42, 1.34, kairoMass);
float kairoVeinFlow = vKairoPosition.x * 0.50 + vKairoPosition.z * 0.40 + vKairoPosition.y * 0.10 + kairoMassA * 7.5;
float kairoVein = 1.0 - smoothstep(0.06, 0.46, abs(sin(kairoVeinFlow)));
vec3 kairoCrackSpace = vKairoPosition + vec3(kairoMassA, kairoMassB, kairoMassA * 0.8) * 1.6;
float kairoSlowDensity = kairoFbm(vKairoPosition * 0.14 + vec3(5.2, 9.4, 1.8));
float kairoDensity = smoothstep(0.30, 0.72, kairoSlowDensity);
float kairoNormalizedY = clamp(abs(vKairoPosition.y) / max(kairoShape.y, 0.001), 0.0, 1.0);
float kairoCapsuleEnds = smoothstep(0.46, 0.96, kairoNormalizedY);
float kairoSphereEquator = 1.0 - smoothstep(0.16, 0.62, kairoNormalizedY);
float kairoFeature = mix(kairoCapsuleEnds, kairoSphereEquator, kairoShape.x);
float kairoWear = kairoDensity * mix(0.90, 1.12, kairoFeature);
float kairoCoarseRandom;
vec4 kairoCoarse = kairoVoronoiEdge(kairoCrackSpace / 5.6, kairoCoarseRandom);
float kairoCoarseEdge = kairoCoarse.w * 5.6;
float kairoCoarseWidth = (mix(0.13, 0.38, kairoValueNoise(kairoCrackSpace * 0.9 + 4.2)) + smoothstep(0.70, 0.97, kairoCoarseRandom) * 0.42) * kairoWear;
float kairoFineRandom;
vec4 kairoFine = kairoVoronoiEdge(kairoCrackSpace / 2.6 + 9.1, kairoFineRandom);
float kairoFineEdge = kairoFine.w * 2.6;
float kairoFineWidth = mix(0.05, 0.12, kairoValueNoise(kairoCrackSpace * 1.7 + 13.0)) * kairoWear;
float kairoFootprint = length(fwidth(vKairoPosition));
float kairoCoarseValley = kairoCrackMask(kairoCoarseEdge, kairoCoarseWidth, kairoFootprint);
float kairoCoarseCore = kairoCrackMask(kairoCoarseEdge, kairoCoarseWidth * 0.34, kairoFootprint);
float kairoFineValley = kairoCrackMask(kairoFineEdge, kairoFineWidth, kairoFootprint);
float kairoFineCore = kairoCrackMask(kairoFineEdge, kairoFineWidth * 0.40, kairoFootprint);
float kairoCrack = clamp(kairoCoarseValley + kairoFineValley * 0.22, 0.0, 1.0);
float kairoCrackCore = clamp(kairoCoarseCore + kairoFineCore * 0.35, 0.0, 1.0);
vec3 kairoVeinTint = vec3(0.52, 0.53, 0.54);
diffuseColor.rgb *= kairoMassTone;
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * kairoVeinTint, kairoVein * 0.55);
diffuseColor.rgb *= mix(1.0, 0.78, kairoCoarseValley) * mix(1.0, 0.26, kairoCrackCore);
`;

const MARBLE_NORMAL_FRAGMENT = /* glsl */ `
#include <normal_fragment_maps>
vec3 kairoCrackGradient =
  kairoCoarse.xyz * (kairoCrackSlope(kairoCoarseEdge, kairoCoarseWidth, kairoFootprint) * 0.75 +
    kairoCrackSlope(kairoCoarseEdge, kairoCoarseWidth * 0.34, kairoFootprint) * 0.45) +
  kairoFine.xyz * kairoCrackSlope(kairoFineEdge, kairoFineWidth, kairoFootprint) * 0.30;
vec3 kairoObjectNormal = normalize(vKairoObjectNormal);
vec3 kairoTangential = kairoCrackGradient - kairoObjectNormal * dot(kairoCrackGradient, kairoObjectNormal);
float kairoTangentialLength = length(kairoTangential);
if (kairoTangentialLength > 1e-4) {
  vec3 kairoBump = vKairoNormalMatrix * (kairoTangential / kairoTangentialLength);
  float kairoBumpScale = 0.60 * kairoTangentialLength / (1.0 + kairoTangentialLength);
  normal = normalize(normal + kairoBump * kairoBumpScale);
}
float kairoFresnel = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 4.0);
totalEmissiveRadiance += kairoAccent * kairoFresnel * 0.040;
`;

function createMarbleMaterial(accent, shapeKind, halfHeight) {
  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#cec6b6"),
    roughness: 0.76,
    metalness: 0,
    clearcoat: 0.07,
    clearcoatRoughness: 0.88,
    sheen: 0.14,
    sheenColor: new THREE.Color("#d8d2c6"),
    sheenRoughness: 0.9,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.kairoAccent = { value: accent.clone() };
    shader.uniforms.kairoShape = { value: new THREE.Vector2(shapeKind, halfHeight) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vKairoPosition;\nvarying vec3 vKairoObjectNormal;\nvarying mat3 vKairoNormalMatrix;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvKairoPosition = position;\nvKairoObjectNormal = normal;\nvKairoNormalMatrix = normalMatrix;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${MARBLE_FRAGMENT_HEADER}`)
      .replace("#include <map_fragment>", MARBLE_MAP_FRAGMENT)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + kairoCrack * 0.30, 0.0, 1.0);")
      .replace("#include <normal_fragment_maps>", MARBLE_NORMAL_FRAGMENT);
  };
  material.customProgramCacheKey = () => `kairo-marble-landing-v1-${shapeKind}`;
  return material;
}

function color(hex) {
  return new THREE.Color().setStyle(hex, THREE.SRGBColorSpace);
}

export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGL2RenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch {
    return false;
  }
}

/**
 * Monte la stèle dans `host` (boîte dimensionnée par le CSS). Options :
 *  colors {warm, ink, inkSecondary, accent} · maxPixelRatio (1.75) · pose "initial" | "static"
 *  onReady() après la première image · still (true = une seule image, pas de boucle : posters)
 * Renvoie { dispose, renderOnce } ou null si WebGL est indisponible.
 */
export function mountStele(host, opts = {}) {
  if (!webglAvailable()) return null;
  RectAreaLightUniformsLib.init();
  const palette = {
    warm: color(opts.colors?.warm || "#E7D8BC"),
    ink: color(opts.colors?.ink || "#EDEBE6"),
    inkSecondary: color(opts.colors?.inkSecondary || "#A6ABBA"),
    accent: color(opts.colors?.accent || "#4A6BC7"),
  };
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: !!opts.still });
  } catch {
    return null;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.setAttribute("aria-hidden", "true");
  renderer.domElement.className = "stele-canvas";
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(27, 1, 0.1, 450);
  camera.position.set(30, -8, 150);
  camera.lookAt(0, 0, 0);

  const discMarble = createMarbleMaterial(palette.accent, 1, DISC_RADIUS);
  const trailMarble = createMarbleMaterial(palette.accent, 0, TRAIL_RADIUS + TRAIL_CYLINDER_LENGTH / 2);
  const stemMarble = createMarbleMaterial(palette.accent, 0, STEM_RADIUS + STEM_CYLINDER_LENGTH / 2);
  const object = new THREE.Group();
  object.rotation.x = -0.035;
  scene.add(object);
  const disc = new THREE.Mesh(new THREE.SphereGeometry(DISC_RADIUS, 64, 40), discMarble);
  disc.position.y = DISC_Y;
  const trail = new THREE.Mesh(carveStone(new THREE.CapsuleGeometry(TRAIL_RADIUS, TRAIL_CYLINDER_LENGTH, 16, 48, 10), TRAIL_FACET_AZIMUTH), trailMarble);
  trail.position.y = TRAIL_Y;
  const stem = new THREE.Mesh(carveStone(new THREE.CapsuleGeometry(STEM_RADIUS, STEM_CYLINDER_LENGTH, 20, 48, 20), STEM_FACET_AZIMUTH), stemMarble);
  stem.position.y = STEM_Y;
  object.add(disc, trail, stem);

  scene.add(new THREE.AmbientLight(palette.inkSecondary, 0.06));
  const center = new THREE.Vector3(0, 0, 0);
  const key = new THREE.RectAreaLight(palette.warm.clone().lerp(palette.ink, 0.62), 62, 32, 40);
  key.position.set(-60, 74, 86);
  key.lookAt(center);
  key.updateMatrixWorld();
  scene.add(key);
  const fill = new THREE.RectAreaLight(color("#8FA0D6").lerp(palette.ink, 0.3), 0.9, 40, 48);
  fill.position.set(78, -8, 72);
  fill.lookAt(center);
  fill.updateMatrixWorld();
  scene.add(fill);

  const maxPixelRatio = opts.maxPixelRatio ?? 1.75;
  let disposed = false;
  let reducedMotion = false;
  let visible = true;
  let hidden = document.hidden;
  let frame = 0;
  let lastTime = 0;
  let idleTime = 0;
  let dragging = false;
  let pointerX = 0, pointerY = 0, smoothPointerX = 0, smoothPointerY = 0;
  let dragYaw = 0, dragPitch = 0, yawVelocity = 0, pitchVelocity = 0;
  let lastPointerX = 0, lastPointerY = 0, lastPointerTime = 0, lastInteractionTime = 0;
  let readyFired = false;
  let frameCount = 0;

  const render = () => {
    renderer.render(scene, camera);
    if (!readyFired) {
      readyFired = true;
      opts.onReady?.();
    }
  };

  const applyPose = (kind) => {
    if (kind === "static") {
      object.rotation.set(-0.035, 0.1, 0);
      trail.rotation.y = 0.38;
      stem.rotation.y = 0.38;
      disc.rotation.y = -0.32;
    } else {
      object.rotation.set(-0.035, 0, 0);
      trail.rotation.y = 0;
      stem.rotation.y = 0;
      disc.rotation.y = 0;
    }
  };

  const resize = () => {
    const { width, height } = host.getBoundingClientRect();
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  };

  const running = () => !disposed && !reducedMotion && visible && !hidden && !opts.still;

  const animate = (time) => {
    if (!running()) return;
    const delta = lastTime === 0 ? 1 / 60 : Math.min((time - lastTime) / 1000, 0.04);
    lastTime = time;
    idleTime += delta;
    smoothPointerX += (pointerX - smoothPointerX) * Math.min(1, delta * 5.5);
    smoothPointerY += (pointerY - smoothPointerY) * Math.min(1, delta * 5.5);
    if (!dragging) {
      if (time - lastInteractionTime > 320) {
        // Ressort de rappel vers la pose de repos, puis amortissement : l'inertie s'éteint sans jamais osciller.
        yawVelocity += -dragYaw * 2.15 * delta;
        pitchVelocity += -dragPitch * 2.15 * delta;
      }
      const damping = Math.exp(-3.05 * delta);
      yawVelocity *= damping;
      pitchVelocity *= damping;
      dragYaw += yawVelocity * delta;
      dragPitch += pitchVelocity * delta;
    }
    object.rotation.y = dragYaw + smoothPointerX * 0.105;
    object.rotation.x = -0.035 + dragPitch + smoothPointerY * 0.065;
    trail.rotation.y = idleTime * 0.19;
    stem.rotation.y = idleTime * 0.19;
    disc.rotation.y = -idleTime * 0.16;
    render();
    frameCount += 1;
    frame = requestAnimationFrame(animate);
  };

  const start = () => {
    cancelAnimationFrame(frame);
    if (!running()) return;
    lastTime = 0;
    frame = requestAnimationFrame(animate);
  };

  const onPointerDown = (event) => {
    if (reducedMotion || opts.still) return;
    dragging = true;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    lastPointerTime = event.timeStamp;
    lastInteractionTime = event.timeStamp;
    yawVelocity = 0;
    pitchVelocity = 0;
    host.setPointerCapture(event.pointerId);
    host.classList.add("is-dragging");
  };
  const onPointerMove = (event) => {
    if (reducedMotion || opts.still) return;
    const rect = host.getBoundingClientRect();
    pointerX = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
    pointerY = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    if (!dragging) return;
    const dx = event.clientX - lastPointerX;
    const dy = event.clientY - lastPointerY;
    const elapsed = Math.max(8, event.timeStamp - lastPointerTime) / 1000;
    const yawDelta = dx * 0.008;
    const pitchDelta = dy * 0.006;
    dragYaw += yawDelta;
    dragPitch = THREE.MathUtils.clamp(dragPitch + pitchDelta, -0.42, 0.32);
    yawVelocity = yawDelta / elapsed;
    pitchVelocity = pitchDelta / elapsed;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    lastPointerTime = event.timeStamp;
    lastInteractionTime = event.timeStamp;
  };
  const finishDrag = (event) => {
    if (!dragging) return;
    dragging = false;
    lastInteractionTime = event.timeStamp;
    if (host.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);
    host.classList.remove("is-dragging");
  };
  const onPointerLeave = () => {
    if (!dragging) {
      pointerX = 0;
      pointerY = 0;
    }
  };

  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  const syncMotion = () => {
    reducedMotion = media.matches;
    cancelAnimationFrame(frame);
    dragging = false;
    host.classList.toggle("is-static", reducedMotion);
    if (reducedMotion) {
      pointerX = pointerY = smoothPointerX = smoothPointerY = 0;
      dragYaw = dragPitch = yawVelocity = pitchVelocity = 0;
      applyPose("static");
      render();
      return;
    }
    start();
  };
  const onVisibility = () => {
    hidden = document.hidden;
    if (hidden) cancelAnimationFrame(frame);
    else start();
  };
  const io = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    if (visible) start();
    else cancelAnimationFrame(frame);
  }, { rootMargin: "80px" });

  const ro = new ResizeObserver(resize);
  ro.observe(host);
  io.observe(host);
  host.addEventListener("pointerdown", onPointerDown);
  host.addEventListener("pointermove", onPointerMove);
  host.addEventListener("pointerup", finishDrag);
  host.addEventListener("pointercancel", finishDrag);
  host.addEventListener("pointerleave", onPointerLeave);
  media.addEventListener("change", syncMotion);
  document.addEventListener("visibilitychange", onVisibility);
  applyPose(opts.pose === "static" ? "static" : "initial");
  resize();
  if (opts.still) render();
  else syncMotion();

  return {
    renderOnce: () => render(),
    state: () => ({ dragYaw, dragPitch, yawVelocity, pitchVelocity, idleTime, running: running(), frames: frameCount }),
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frame);
      ro.disconnect();
      io.disconnect();
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerup", finishDrag);
      host.removeEventListener("pointercancel", finishDrag);
      host.removeEventListener("pointerleave", onPointerLeave);
      media.removeEventListener("change", syncMotion);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const mesh of [disc, trail, stem]) mesh.geometry.dispose();
      for (const material of [discMarble, trailMarble, stemMarble]) material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

window.KairoStele = { mount: mountStele, webglAvailable };
