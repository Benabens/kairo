// La palette de la landing (« olivier », fond verdi), extraite telle quelle de production/palette.js
// (origin/landing-polish). Seuls changements : les autres palettes, la lecture de l'URL et les variables
// CSS posées sur <html> ne sont pas repris.
import { Color } from "three";

const c = (h) => new Color(h);

export const PAL = {
    clear: 0x070a07, fog: 0x1c241d,
    env: new Color(0.93, 1.0, 0.92),
    accent: c("#d8c39a"),
    glsl: /* glsl */`
    #define CUSTOM_LIGHT
    float customLight(vec2 P, vec2 uv, vec2 warp, float t, float asp){
      vec2 A = vec2(asp, 1.0);
      float l = 0.0;
      l += 0.8*gauss(P, vec2(0.8, 1.08)*A, vec2(0.42*asp, 0.44));
      l += 0.25*gauss(P, vec2(0.95, 0.45)*A, vec2(0.25*asp, 0.35));
      // dappled canopy: soft blobs of light and shade, slowly swaying
      vec2 q = P*1.25 + uCam + vec2(0.25*sin(t*0.08), 0.15*cos(t*0.07)) + warp*0.25;
      float leaves = smoothstep(-0.35, 0.6, snoise(q) + 0.35*snoise(q*2.1 + 3.0));
      l *= mix(0.62, 1.12, leaves);
      l += 0.04*gauss(P, vec2(0.5, 0.0)*A, vec2(0.5*asp, 0.2));
      return l*smoothstep(0.02, 0.6, uv.x + 0.3*uv.y);
    }
    vec3 tone(float lum, vec2 uv, vec2 P, float t){
      vec3 night = vec3(0.012, 0.02, 0.014);
      vec3 olive = vec3(0.42, 0.52, 0.34);
      vec3 hi = mix(vec3(0.9, 0.95, 0.82), vec3(1.0, 0.9, 0.72), uDay);   // 07:00 : la lumière tourne au sable
      return night + mix(mix(olive, vec3(0.52, 0.5, 0.33), uDay*0.6), hi, smoothstep(0.2, 1.0, lum))*lum;
    }`,
};

export const BACKGROUND_GLSL = PAL.glsl
 .replace('return l*smoothstep(0.02, 0.6, uv.x + 0.3*uv.y);','return l*0.58*smoothstep(0.02, 0.6, uv.x + 0.3*uv.y);')
 .replace('vec3(0.42, 0.52, 0.34)','vec3(0.12, 0.37, 0.20)')
 .replace('vec3(0.9, 0.95, 0.82)','vec3(0.45, 0.66, 0.30)')
 .replace('vec3(1.0, 0.9, 0.72)','vec3(0.73, 0.85, 0.67)')
 .replace('vec3(0.52, 0.5, 0.33)','vec3(0.23, 0.49, 0.33)');
