import type { SceneArgs } from "./backdrop";
import { startGl } from "./gl";

/**
 * Fond 1, la lame : la lame d'acier de la landing, couchée sous le titre et prise dans une lumière
 * rasante. Acier brossé (stries fines le long de la lame), un méplat, un biseau qui s'allume et un
 * fil tranchant d'un pixel ; un reflet lent glisse le long de la lame, la souris le déplace.
 */
export const FRAG_LAME = /* glsl */ `
const vec3 BG = vec3(0.016, 0.018, 0.03);
const vec3 STEEL = vec3(0.47, 0.5, 0.6);
const vec3 COOL = vec3(0.56, 0.62, 1.0);
const vec3 WARM = vec3(1.0, 0.78, 0.48);

void main() {
  vec2 frag = gl_FragCoord.xy;
  float s = u_res.y;
  float px = 1.0 / s;
  vec2 p = (frag - 0.5 * u_res) / s;
  float t = u_time;

  vec2 dir = normalize(vec2(1.0, 0.3));
  vec2 nrm = vec2(-dir.y, dir.x);
  float u = dot(p, dir);
  float v = dot(p, nrm);

  // La lame : du dos (v0) au fil (v1), un peu plus fine vers la droite.
  float W = 0.23 - 0.05 * smoothstep(-0.9, 0.9, u);
  float vc = -0.17;
  float v0 = vc - 0.5 * W;
  float v1 = vc + 0.5 * W;

  // Le reflet : une lumière rasante qui glisse lentement le long de la lame.
  float mx = u_mouse.z * (u_mouse.x / u_res.x - 0.5);
  float lu = 0.5 * sin(t * 0.09) + 0.12 + 0.7 * mx;
  float wide = exp(-pow((u - lu) / 0.62, 2.0));
  float tight = exp(-pow((u - lu - 0.05) / 0.2, 2.0));

  vec2 cell = floor(frag);
  float g = grain(cell);
  vec3 col = BG;

  // L'air autour : un halo froid au-dessus du fil, plus large sous la lumière.
  float above = max(v - v1, 0.0);
  float below = max(v0 - v, 0.0);
  col += COOL * 0.2 * exp(-above * 6.0) * (0.25 + wide) * step(v1, v);
  col += COOL * 0.08 * exp(-below * 9.0) * (0.2 + wide) * step(v, v0);
  // Le sol reçoit un reflet chaud, flou, sous la lame.
  col += WARM * 0.07 * exp(-pow((v - (v0 - 0.12)) / 0.07, 2.0)) * tight;

  float inside = smoothstep(-px, px, v - v0) * smoothstep(-px, px, v1 - v);
  if (inside > 0.0) {
    float k = (v - v0) / W;                            // 0 au dos, 1 au fil
    float bev = smoothstep(0.715, 0.735, k);           // le biseau
    float br = 0.6 * noise(vec2(u * 2.6, v * 820.0)) + 0.4 * noise(vec2(u * 0.8, v * 190.0));
    float face = 0.06 + 0.1 * k + 0.62 * wide * (0.45 + 0.8 * br) + 0.4 * tight * br;
    float bevel = 0.16 + 1.5 * tight * (0.8 + 0.4 * br) + 0.35 * wide;
    vec3 c = STEEL * mix(face, bevel, bev);
    c *= mix(vec3(1.0), vec3(0.84, 0.9, 1.22), 0.55);   // un acier froid, pervenche
    c += WARM * 0.14 * tight * bev * smoothstep(-0.2, 0.8, u);
    // L'arête du biseau, le fil (un pixel), le dos sombre.
    float ridge = exp(-pow((k - 0.725) * W / (1.3 * px), 2.0));
    float edge = exp(-pow((v1 - v) / (1.0 * px), 2.0));
    float spine = exp(-pow((v - v0) / (1.5 * px), 2.0));
    c += vec3(0.86, 0.9, 1.0) * (0.3 * ridge * (0.25 + wide) + 1.1 * edge * (0.18 + 0.9 * tight));
    c *= 1.0 - 0.5 * spine;
    col = mix(col, c, inside);
  }
  // Le fil déborde dans l'air (une lueur de deux pixels), là où passe la lumière.
  col += vec3(0.8, 0.85, 1.0) * 0.4 * exp(-abs(v - v1) / (2.5 * px)) * tight;

  col = mix(col, BG, 0.35 * textMask(frag, 40.0));
  col += (g - 0.5) * 0.03;
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export function startLame(args: SceneArgs) {
  return startGl({ ...args, frag: FRAG_LAME, maxRatio: 2, stillTime: 2 });
}
