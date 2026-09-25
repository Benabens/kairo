import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import { SSAOPass } from "three/addons/postprocessing/SSAOPass.js";

const FRAME_COUNT = 300;
const FPS = 30;
const RENDER_SIZE = 1600;
const DISC_RADIUS = 8;
const TRAIL_RADIUS = 4.5;
const TRAIL_CYLINDER_LENGTH = 3;
const STEM_RADIUS = 4.5;
const STEM_CYLINDER_LENGTH = 13;
const DISC_Y = 48 - 25;
const TRAIL_Y = 48 - 45;
const STEM_Y = 48 - 68;
const OBJECT_OFFSET_X = 16;

function oklchToSrgb(value) {
  const match = value.trim().match(/^oklch\(\s*([\d.]+)(%)?\s+([\d.]+)\s+([\d.]+)/i);
  if (!match) return null;
  const lightness = Number(match[1]) / (match[2] ? 100 : 1);
  const chroma = Number(match[3]);
  const hue = (Number(match[4]) * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const lRoot = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const mRoot = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const sRoot = lightness - 0.0894841775 * a - 1.291485548 * b;
  const l = lRoot ** 3;
  const m = mRoot ** 3;
  const s = sRoot ** 3;
  const encode = (channel) => {
    const encoded =
      channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055;
    return THREE.MathUtils.clamp(encoded, 0, 1);
  };
  return [
    encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

function tokenColor(token, fallback) {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim() || fallback;
  const rgb = oklchToSrgb(raw);
  return rgb
    ? new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace)
    : new THREE.Color().setStyle(raw, THREE.SRGBColorSpace);
}

// Section volontairement non circulaire. Une capsule axisymétrique tourne sans
// que sa silhouette bouge : le mouvement ne se lit pas. Quelques pour cent
// d'aplatissement sur Z plus un méplat usé suffisent à faire respirer la
// silhouette sans quitter la forme stade du logo, qui reste intacte de face.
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
    const delta = Math.atan2(
      Math.sin(Math.atan2(z, x) - facetAzimuth),
      Math.cos(Math.atan2(z, x) - facetAzimuth),
    );
    const across = Math.max(0, 1 - (delta / FACET_SPREAD) ** 2);
    const height = y / halfHeight;
    const along =
      THREE.MathUtils.smoothstep(height, -0.92, -0.3) *
      (1 - THREE.MathUtils.smoothstep(height, 0.3, 0.92));
    const cut = FACET_DEPTH * across * across * (3 - 2 * across) * along;
    position.setXYZ(index, x * (1 - cut), y, z * (1 - cut));
  }
  // Le méplat et l'aplatissement déplacent les sommets : les normales doivent
  // être refaites. On soude d'abord la couture (u = 0 et u = 1 au même endroit),
  // sinon elle apparaîtrait comme une arête claire au milieu du volume.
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

// Renvoie la distance au bord de cellule (w) ET son gradient analytique (xyz).
// Les deux centres les plus proches sont déjà connus de la boucle : le gradient
// ne coûte aucun échantillonnage supplémentaire et reste exact à toute
// résolution, là où un dFdx aliaserait sur une fissure large de deux pixels.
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
  vec3 gradient =
    nearestVector / max(nearestDistance, 1e-4) - secondVector / max(secondDistance, 1e-4);
  return vec4(gradient, secondDistance - nearestDistance);
}

// Profil de la crevasse : 1 au cœur, 0 sur la surface intacte. Sous le pixel
// (footprint = un pixel mesuré en unités objet), la fissure est élargie à un
// pixel et éclaircie d'autant : elle garde son poids moyen au lieu de se
// réduire en pointillé qui grésille dès que l'objet tourne.
float kairoCrackMask(float edge, float width, float footprint) {
  float filtered = max(width, footprint);
  return (1.0 - smoothstep(0.0, filtered, edge)) * clamp(width / filtered, 0.0, 1.0);
}

// Dérivée du profil : c'est elle qui incline la normale sur les parois du creux
// et fait accrocher la lumière sur les bords de l'éclat. Les deux parois d'un
// creux sous-pixellaire s'annulent en moyenne : le relief s'y éteint.
float kairoCrackSlope(float edge, float width, float footprint) {
  float safeWidth = max(width, 1e-4);
  float t = clamp(edge / safeWidth, 0.0, 1.0);
  return -6.0 * t * (1.0 - t) / safeWidth * smoothstep(footprint, footprint * 2.4, width);
}
`;

const MARBLE_MAP_FRAGMENT = /* glsl */ `
#include <map_fragment>

// Masse : bruit basse fréquence étiré sur l'axe du volume (facteur quatre entre
// le long et le travers), donc des plages franchement sombres et d'autres
// claires qui défilent quand l'objet tourne, et des veines continues.
vec3 kairoMassSpace = vec3(
  vKairoPosition.x * 0.16 + vKairoPosition.y * 0.04,
  vKairoPosition.y * 0.04,
  vKairoPosition.z * 0.16
);
float kairoMassA = kairoFbm(kairoMassSpace + vec3(2.7, 8.1, 4.3));
float kairoMassB = kairoFbm(kairoMassSpace * 2.4 + vec3(11.0, 1.7, 6.2));
float kairoMass = smoothstep(0.42, 0.62, mix(kairoMassA, kairoMassB, 0.3));
float kairoMassTone = mix(0.42, 1.34, kairoMass);
float kairoVeinFlow =
  vKairoPosition.x * 0.50 + vKairoPosition.z * 0.40 + vKairoPosition.y * 0.10 +
  kairoMassA * 7.5;
float kairoVein = 1.0 - smoothstep(0.06, 0.46, abs(sin(kairoVeinFlow)));

// Fissures. Le réseau est déformé par la masse (pas de polygones réguliers),
// la largeur varie le long du tracé, et une cellule sur trois porte un éclat
// nettement plus large — une pierre ancienne s'écaille, elle ne se quadrille pas.
vec3 kairoCrackSpace =
  vKairoPosition + vec3(kairoMassA, kairoMassB, kairoMassA * 0.8) * 1.6;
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
float kairoCoarseWidth =
  (mix(0.13, 0.38, kairoValueNoise(kairoCrackSpace * 0.9 + 4.2)) +
   smoothstep(0.70, 0.97, kairoCoarseRandom) * 0.42) * kairoWear;

float kairoFineRandom;
vec4 kairoFine = kairoVoronoiEdge(kairoCrackSpace / 2.6 + 9.1, kairoFineRandom);
float kairoFineEdge = kairoFine.w * 2.6;
float kairoFineWidth =
  mix(0.05, 0.12, kairoValueNoise(kairoCrackSpace * 1.7 + 13.0)) * kairoWear;

// Deux profils sur la même distance au bord, donc sans un échantillon de plus :
// la vallée usée (large, elle porte le relief et l'ombre douce) et le cœur
// (étroit, très sombre). Une crevasse se lit à sa profondeur, pas à sa largeur —
// un seul profil large carrelait la pierre en galets.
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
// Cœur de fissure : un facteur 3,8 sous la surface, dans une vallée à peine
// assombrie — c'est l'écart entre les deux qui donne la profondeur.
diffuseColor.rgb *= mix(1.0, 0.78, kairoCoarseValley) * mix(1.0, 0.26, kairoCrackCore);
`;

const MARBLE_NORMAL_FRAGMENT = /* glsl */ `
#include <normal_fragment_maps>

// Relief du creux : la normale bascule vers le cœur de la fissure, la lumière
// accroche donc un bord clair et un bord sombre de part et d'autre du trait.
vec3 kairoCrackGradient =
  kairoCoarse.xyz * (kairoCrackSlope(kairoCoarseEdge, kairoCoarseWidth, kairoFootprint) * 0.75 +
    kairoCrackSlope(kairoCoarseEdge, kairoCoarseWidth * 0.34, kairoFootprint) * 0.45) +
  kairoFine.xyz * kairoCrackSlope(kairoFineEdge, kairoFineWidth, kairoFootprint) * 0.30;
vec3 kairoObjectNormal = normalize(vKairoObjectNormal);
vec3 kairoTangential =
  kairoCrackGradient - kairoObjectNormal * dot(kairoCrackGradient, kairoObjectNormal);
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
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vKairoPosition;\nvarying vec3 vKairoObjectNormal;\nvarying mat3 vKairoNormalMatrix;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvKairoPosition = position;\nvKairoObjectNormal = normal;\nvKairoNormalMatrix = normalMatrix;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${MARBLE_FRAGMENT_HEADER}`)
      .replace("#include <map_fragment>", MARBLE_MAP_FRAGMENT)
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + kairoCrack * 0.30, 0.0, 1.0);",
      )
      .replace("#include <normal_fragment_maps>", MARBLE_NORMAL_FRAGMENT);
  };
  material.customProgramCacheKey = () => `kairo-marble-physical-v5-${shapeKind}`;
  return material;
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

async function setup() {
  RectAreaLightUniformsLib.init();
  const root = document.querySelector("#render-root");
  const colors = {
    background: tokenColor("--bg-app", "oklch(15% 0.007 264)"),
    ink: tokenColor("--ink", "oklch(95% 0.005 264)"),
    inkSecondary: tokenColor("--ink-2", "oklch(78.5% 0.009 264)"),
    warm: tokenColor("--warn", "oklch(79% 0.125 72)"),
    accent: tokenColor("--accent", "oklch(66% 0.155 274)"),
  };
  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(RENDER_SIZE, RENDER_SIZE, false);
  renderer.setClearColor(colors.background, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  root.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = colors.background;
  const camera = new THREE.PerspectiveCamera(29, 1, 0.1, 450);
  camera.position.set(42, -12, 174);
  camera.lookAt(0, 0, 0);

  const discMarble = createMarbleMaterial(colors.accent, 1, DISC_RADIUS);
  const trailMarble = createMarbleMaterial(
    colors.accent,
    0,
    TRAIL_RADIUS + TRAIL_CYLINDER_LENGTH / 2,
  );
  const stemMarble = createMarbleMaterial(
    colors.accent,
    0,
    STEM_RADIUS + STEM_CYLINDER_LENGTH / 2,
  );
  const object = new THREE.Group();
  object.position.x = OBJECT_OFFSET_X;
  object.rotation.x = -0.035;
  scene.add(object);

  const disc = new THREE.Mesh(new THREE.SphereGeometry(DISC_RADIUS, 128, 80), discMarble);
  disc.position.y = DISC_Y;
  const trail = new THREE.Mesh(
    carveStone(
      new THREE.CapsuleGeometry(TRAIL_RADIUS, TRAIL_CYLINDER_LENGTH, 32, 96, 10),
      TRAIL_FACET_AZIMUTH,
    ),
    trailMarble,
  );
  trail.position.y = TRAIL_Y;
  const stem = new THREE.Mesh(
    carveStone(
      new THREE.CapsuleGeometry(STEM_RADIUS, STEM_CYLINDER_LENGTH, 36, 96, 20),
      STEM_FACET_AZIMUTH,
    ),
    stemMarble,
  );
  stem.position.y = STEM_Y;
  object.add(disc, trail, stem);

  scene.add(new THREE.AmbientLight(colors.inkSecondary, 0.042));
  const objectCenter = new THREE.Vector3(OBJECT_OFFSET_X, 0, 0);
  const keyColor = colors.warm.clone().lerp(colors.ink, 0.78);
  const key = new THREE.RectAreaLight(keyColor, 44, 32, 40);
  key.position.set(-60, 74, 86);
  key.lookAt(objectCenter);
  scene.add(key);
  const fillColor = colors.inkSecondary.clone().lerp(colors.ink, 0.18);
  const fill = new THREE.RectAreaLight(fillColor, 0.34, 40, 48);
  fill.position.set(78, -8, 72);
  fill.lookAt(objectCenter);
  scene.add(fill);

  const renderTarget = new THREE.WebGLRenderTarget(RENDER_SIZE, RENDER_SIZE, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
    samples: 4,
  });
  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(1);
  composer.setSize(RENDER_SIZE, RENDER_SIZE);
  composer.addPass(new RenderPass(scene, camera));
  const originalRandom = Math.random;
  Math.random = seededRandom(0x4b414952);
  const ssao = new SSAOPass(scene, camera, RENDER_SIZE, RENDER_SIZE, 48);
  Math.random = originalRandom;
  ssao.kernelRadius = 7;
  ssao.minDistance = 0.0015;
  ssao.maxDistance = 0.06;
  composer.addPass(ssao);
  composer.addPass(new SMAAPass());
  composer.addPass(new OutputPass());

  const gl = renderer.getContext();
  const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
  window.renderInfo = {
    frameCount: FRAME_COUNT,
    fps: FPS,
    width: RENDER_SIZE,
    height: RENDER_SIZE,
    proportions: {
      discRadius: DISC_RADIUS,
      discCenterY: 25,
      trailRadius: TRAIL_RADIUS,
      trailCylinderLength: TRAIL_CYLINDER_LENGTH,
      trailCenterY: 45,
      stemRadius: STEM_RADIUS,
      stemCylinderLength: STEM_CYLINDER_LENGTH,
      stemCenterY: 68,
      totalHeight: 62,
    },
    webglRenderer: debugInfo
      ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER),
  };

  const renderAngle = async (angle) => {
    trail.rotation.y = angle;
    stem.rotation.y = angle;
    disc.rotation.y = -angle;
    scene.updateMatrixWorld(true);
    composer.render(1 / FPS);
    gl.finish();
    await Promise.resolve();
    return { angle };
  };
  window.renderAngle = (degrees) => {
    if (!Number.isFinite(degrees)) throw new TypeError("degrees must be finite");
    return renderAngle(THREE.MathUtils.degToRad(degrees));
  };
  window.renderFrame = (index) => {
    if (!Number.isInteger(index) || index < 0 || index >= FRAME_COUNT) {
      throw new RangeError(`frame index must be an integer from 0 to ${FRAME_COUNT - 1}`);
    }
    const angle = (Math.PI * 2 * index) / FRAME_COUNT;
    return renderAngle(angle).then(() => ({ index, angle }));
  };

  await renderer.compileAsync(scene, camera);
  await window.renderFrame(0);
  window.renderReady = true;
}

setup().catch((error) => {
  window.renderFailure = error instanceof Error ? error.stack : String(error);
  throw error;
});
