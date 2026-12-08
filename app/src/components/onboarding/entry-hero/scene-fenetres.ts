import type { SceneArgs } from "./backdrop";
import { startGl } from "./gl";

/**
 * G · Les fenêtres — une ville avant le jour, trois plans d'immeubles. Les fenêtres s'allument et
 * s'éteignent comme des pages qu'on lit ; quelques-unes, d'une lumière froide, restent allumées.
 * Le pointeur décale les plans (parallaxe légère). Aucun nombre, ni affiché ni sous-entendu.
 */
const FRAG = /* glsl */ `
vec3 sky(vec2 p, vec2 res, float t) {
  float y = p.y / res.y;
  vec3 top = vec3(0.018, 0.022, 0.045);
  vec3 horizon = vec3(0.085, 0.095, 0.17);
  vec3 c = mix(horizon, top, smoothstep(0.05, 0.95, y));
  // L'aube qui n'est pas encore là : une bande chaude, très basse.
  c += vec3(0.13, 0.055, 0.045) * smoothstep(0.42, 0.0, y) * 0.75;
  // Quelques étoiles, à peine.
  vec2 g = floor(p / 3.0);
  float s = step(0.9965, hash(g)) * smoothstep(0.35, 0.9, y);
  c += s * (0.35 + 0.25 * sin(t * (1.0 + hash(g + 1.0) * 2.0) + hash(g) * 6.28));
  return c;
}

// Un plan d'immeubles : couleur et couverture (0 hors des immeubles).
vec4 layer(vec2 p, float t, float L, float s, float hmin, float hmax, vec3 body, float density, float reveal) {
  float cw = s * (7.0 + 2.0 * L);
  float col = floor(p.x / cw);
  float x = p.x - col * cw;
  if (hash(vec2(col, L * 13.1 + 0.5)) < 0.09) return vec4(0.0);
  float gl0 = floor(hash(vec2(col, L + 2.2)) * 2.0) * s;
  float gr0 = floor(hash(vec2(col, L + 4.4)) * 2.0) * s;
  float top = floor(mix(hmin, hmax, hash(vec2(col, L + 6.6))) / s) * s;
  // Un retrait sur le toit d'un immeuble sur trois.
  float step_ = hash(vec2(col, L + 7.7)) < 0.33 ? 2.0 * s : 0.0;
  bool inRoof = p.y > top - step_ && (x < gl0 + 2.0 * s || x > cw - gr0 - 2.0 * s);
  if (x < gl0 || x > cw - gr0 || p.y > top || inRoof) return vec4(0.0);

  vec2 cell = vec2(floor((x - gl0) / s), floor(p.y / s));
  vec2 f = vec2(fract((x - gl0) / s), fract(p.y / s));
  vec2 span = hash(vec2(col, L + 8.8)) < 0.55 ? vec2(0.26, 0.74) : vec2(0.12, 0.88);
  float inWin = step(span.x, f.x) * step(f.x, span.y) * step(0.30, f.y) * step(f.y, 0.72);
  inWin *= step(p.y, top - s - step_);

  vec2 id = vec2(col * 37.0 + cell.x + L * 977.0, cell.y + L * 53.0);
  float period = 6.0 + hash(id) * 16.0;
  float clock = t + hash(id + 3.7) * period;
  float ph = fract(clock / period);
  float on = step(hash(id + floor(clock / period) * 1.37), density * reveal);
  float b = on * smoothstep(0.0, 0.06, ph) * smoothstep(1.0, 0.9, ph);
  float delay = 2.5 + hash(id + 5.1) * 7.0;
  float kept = step(hash(id * 1.91 + 0.3), 0.014) * smoothstep(delay, delay + 1.2, t);

  vec3 warm = mix(vec3(1.0, 0.66, 0.36), vec3(1.0, 0.84, 0.60), hash(id + 9.0));
  vec3 cool = vec3(0.72, 0.76, 1.0);
  vec3 glow = mix(warm * b, cool * 1.15, kept);
  vec3 c = body + inWin * (glow + vec3(0.045, 0.05, 0.075) * (1.0 - max(b, kept)));
  float d = length((f - 0.5) * vec2(1.0, 1.5));
  c += glow * exp(-d * 4.5) * (0.10 + 0.22 * kept) * (1.0 - inWin);
  return vec4(c, 1.0);
}

void main() {
  vec2 p = gl_FragCoord.xy / u_px;
  vec2 res = u_res / u_px;
  float t = u_time;
  float reveal = smoothstep(0.4, 7.0, t);
  float lean = (u_mouse.x / u_px - res.x * 0.5) * u_mouse.z;

  vec3 c = sky(p, res, t);
  vec3 haze = mix(vec3(0.085, 0.095, 0.17), c, 0.4);
  float k = min(1.0, res.x / 1200.0);
  vec4 far = layer(p + vec2(lean * 0.012, 0.0), t, 0.0, 5.0, res.y * 0.24, res.y * mix(0.40, 0.50, k), vec3(0.070, 0.080, 0.130), 0.22, reveal);
  c = mix(c, mix(far.rgb, haze, 0.35), far.a);
  vec4 mid = layer(p + vec2(lean * 0.03 + 400.0, 0.0), t, 1.0, 8.0, res.y * 0.12, res.y * mix(0.28, 0.36, k), vec3(0.042, 0.047, 0.080), 0.16, reveal);
  c = mix(c, mix(mid.rgb, haze, 0.12), mid.a);
  vec4 near = layer(p + vec2(lean * 0.06 + 900.0, 0.0), t, 2.0, 13.0, res.y * 0.04, res.y * mix(0.15, 0.21, k), vec3(0.018, 0.020, 0.032), 0.12, reveal);
  c = mix(c, near.rgb, near.a);

  // Le texte reste lisible : derrière lui, les immeubles baissent d'un ton (le ciel, lui, ne bouge pas).
  float cover = max(far.a, max(mid.a, near.a));
  c = mix(c, c * 0.28, cover * textMask(gl_FragCoord.xy, 120.0));
  c += (hash(gl_FragCoord.xy + fract(t * 5.0) * 77.0) - 0.5) * 0.022;
  o = vec4(c, 1.0);
}
`;

export function startFenetres(args: SceneArgs) {
  return startGl({ ...args, frag: FRAG, scale: 1, stillTime: 40 });
}
