import type { SceneArgs } from "./backdrop";
import { startGl } from "./gl";

/**
 * Fond 3, l'aurore : une lumière qui se lève derrière le titre. Un horizon bas, une nappe de
 * lumière qui monte en rayons verticaux (bruit étiré en hauteur, lent), un cœur pervenche, des
 * bords indigo et une lisière d'or au ras de l'horizon. Le grain est fixe au pixel : la lumière est
 * à peine sablée et se défait en poussière sur sa lisière haute (jamais une trame).
 */
export const FRAG_AURORE = /* glsl */ `
const vec3 BG = vec3(0.012, 0.014, 0.026);
const vec3 CORE = vec3(0.6, 0.65, 1.0);
const vec3 DEEP = vec3(0.2, 0.17, 0.62);
const vec3 GOLD = vec3(1.0, 0.76, 0.44);

void main() {
  vec2 frag = gl_FragCoord.xy;
  float s = u_res.y;
  float t = u_time;
  // Le foyer : sous le titre (à droite), au ras du bas de l'écran.
  float cx = u_text.z > u_text.x + 1.0 ? 0.5 * (u_text.x + u_text.z) : 0.68 * u_res.x;
  float mx = u_mouse.z * (u_mouse.x - cx) / s;
  vec2 p = vec2((frag.x - cx) / s - 0.06 * mx, frag.y / s);

  // L'enveloppe : une cloche large qui monte depuis l'horizon, respire lentement.
  float rise = 0.6 + 0.05 * sin(t * 0.21);
  float bell = exp(-pow(p.x / 0.6, 2.0)) * exp(-p.y / rise) * smoothstep(-0.02, 0.05, p.y);
  // Les rayons : des colonnes fines et nettes (bruit élevé au cube), qui glissent de côté et se
  // tordent un peu en montant, comme une aurore vue de loin.
  float x = p.x * 3.0 + 0.3 * sin(p.y * 1.7 + t * 0.11);
  float wide = noise(vec2(x * 1.6 + t * 0.04, p.y * 0.3 - t * 0.02));
  float fine = noise(vec2(x * 9.0 - t * 0.05, p.y * 0.45));
  float rays = 0.35 + 0.9 * wide * wide + 1.1 * pow(fine, 3.0);
  float field = bell * rays;

  // Le grain : la densité devient une probabilité seulement sur la lisière haute, en poussière fine ;
  // le corps de la lumière reste lisse, à peine sablé.
  vec2 cell = floor(frag);
  float g = grain(cell);
  float dens = smoothstep(0.0, 1.0, field);
  float fringe = smoothstep(0.08, 0.0, dens) * step(0.005, dens);
  float lit = dens * (0.92 + 0.16 * g) + fringe * step(g, dens * 9.0) * 0.08;

  vec3 c = mix(DEEP, CORE, smoothstep(0.2, 0.85, field));
  c = mix(c, vec3(0.88, 0.9, 1.0), smoothstep(0.85, 1.25, field) * 0.5);
  // Le cœur : une colonne plus claire, juste sous le titre, d'où la lumière monte.
  float core = exp(-pow(p.x / 0.14, 2.0)) * exp(-p.y / 0.4);
  c = mix(c, vec3(0.82, 0.86, 1.0), 0.4 * core);
  // La lisière d'or, mince, sur l'horizon.
  c = mix(c, GOLD, exp(-p.y / 0.03) * exp(-pow(p.x / 0.45, 2.0)) * 0.85);
  vec3 col = BG + c * lit * 0.85;
  // Une brume très douce partout au-dessus de l'horizon.
  col += DEEP * 0.1 * exp(-p.y / 0.9) * exp(-pow(p.x / 1.1, 2.0));

  col = mix(col, BG, 0.18 * textMask(frag, 260.0));
  col += (grain(cell + 31.0) - 0.5) * 0.028;
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export function startAurore(args: SceneArgs) {
  return startGl({ ...args, frag: FRAG_AURORE, maxRatio: 2, stillTime: 7 });
}
