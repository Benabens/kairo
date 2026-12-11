import type { SceneArgs } from "./backdrop";
import { startGl } from "./gl";

/**
 * Fond 5, le verre cannelé : derrière une grande vitre à cannelures verticales, deux sources de
 * lumière (une pervenche, une d'or) glissent lentement. Chaque cannelure est une petite lentille :
 * elle prend la lumière d'à côté, la plie et la répète, si bien qu'une simple tache devient une
 * suite de colonnes nettes, chacune avec son reflet sur l'arête. La souris déplace la source.
 */
export const FRAG_CANNELE = /* glsl */ `
const vec3 BG = vec3(0.012, 0.014, 0.026);
const vec3 COOL = vec3(0.5, 0.57, 1.0);
const vec3 GOLD = vec3(1.0, 0.74, 0.42);

// La scène derrière la vitre : deux taches de lumière douces sur la nuit.
vec3 behind(vec2 q, float t, float mx) {
  vec2 a = vec2(0.35 + 0.18 * sin(t * 0.07) + 0.25 * mx, -0.05 + 0.1 * sin(t * 0.05));
  vec2 b = vec2(0.85 + 0.12 * cos(t * 0.06), 0.28 + 0.08 * cos(t * 0.04));
  vec3 c = BG;
  c += COOL * 0.85 * exp(-dot((q - a) * vec2(4.2, 1.6), (q - a) * vec2(4.2, 1.6)));
  c += GOLD * 0.7 * exp(-dot((q - b) * vec2(6.0, 3.2), (q - b) * vec2(6.0, 3.2)));
  c += COOL * 0.05 * (0.5 + 0.5 * noise(q * 2.0 + t * 0.03));
  return c;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  float s = u_res.y;
  float px = 1.0 / s;
  float t = u_time;
  vec2 p = (frag - 0.5 * u_res) / s;
  float mx = u_mouse.z * (u_mouse.x / u_res.x - 0.5);

  // Les cannelures : une bande de largeur fixe en px CSS (pas en écran), pour que le verre ait le
  // même grain sur tous les écrans.
  float flute = 38.0 * u_px / s;
  float u = p.x / flute;
  float f = fract(u) - 0.5;                     // -0,5 … 0,5 dans la cannelure
  float id = floor(u);
  // Chaque cannelure est une lentille cylindrique : elle montre, comprimée, une fenêtre de la scène
  // six fois plus large qu'elle. Une tache devient une suite de petites copies, décalées d'une
  // cannelure à l'autre ; c'est la signature du verre cannelé.
  float center = (id + 0.5) * flute;
  vec2 q = vec2(center + f * flute * 6.0, p.y);
  vec3 col = behind(q, t, mx);
  // Le creux entre deux cannelures (sombre, net) et le reflet fin sur le bombé.
  float valley = smoothstep(0.42, 0.5, abs(f));
  col *= 1.0 - 0.7 * valley;
  float spec = exp(-pow((f + 0.3) / 0.03, 2.0));
  float lum = dot(behind(p, t, mx), vec3(0.33));
  col += vec3(0.82, 0.86, 1.0) * spec * (0.03 + 0.45 * lum);
  // Une imperfection par cannelure : le verre n'est jamais parfait.
  col *= 0.94 + 0.08 * hash(vec2(id, 1.7));
  col = mix(col, BG, 0.4 * textMask(frag, 140.0));
  col += (grain(floor(frag)) - 0.5) * 0.03;
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export function startCannele(args: SceneArgs) {
  return startGl({ ...args, frag: FRAG_CANNELE, maxRatio: 2, stillTime: 6 });
}
