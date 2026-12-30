import type { MeshStandardMaterial } from 'three';
import type { viewerLighting } from './viewer-lighting';

/** The geometry is in metres. Keep fine texture attached to the part when
 * orbiting or exploding the vehicle, and average it away below pixel size.
 * Share the same program among materials with the same three.js features. */
export function finishSurface(material: MeshStandardMaterial, lighting: ReturnType<typeof viewerLighting>,
  focus = { value: 0 }) {
  // Dark vertices where glass meets a seal don't describe the centre pane.
  const pane = material.transparent ? material.opacity : 0;
  if (pane) material.vertexColors = false;
  const grille = material.name === 'mesh';
  const rubber = ['rubber', 'lug', 'sidewall', 'seal'].includes(material.name);
  material.onBeforeCompile = shader => {
    lighting.bind(shader);
    shader.uniforms.hallFocus = focus;
    shader.uniforms.hallOpen = lighting.exposed;
    shader.uniforms.hallPane = { value: pane };
    shader.uniforms.hallFinish = { value: grille ? 2 : rubber ? 1 : 0 };
    shader.vertexShader = 'varying vec3 hallPosition;\nuniform float hallOpen;\n' + shader.vertexShader
      .replace('#include <color_vertex>', `#include <color_vertex>
        #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
          vColor.rgb = mix(vColor.rgb, vec3(1.), hallOpen * .87);
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        hallPosition = position;`);
    shader.fragmentShader = 'varying vec3 hallPosition;\nuniform float hallFinish;\nuniform float hallPane;\nuniform float hallFocus;\n' + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (hallFinish > 0.5) {
          vec3 dp = fwidth(hallPosition);
          if (hallFinish > 1.5) {
            // Punched grille behind the machined louvres. Use the dominant
            // face normal so both the side and front panels catch the pattern.
            vec3 axis = abs(cross(dFdx(hallPosition), dFdy(hallPosition)));
            vec2 at = 115. * (axis.x > axis.z ? hallPosition.zy : hallPosition.xy);
            float pixel = 115. * length(dp);
            float fade = 1.0 - smoothstep(.28, .98, pixel);
            at.x += .5 * mod(floor(at.y), 2.0);
            float ring = length(fract(at) - .5);
            float edge = clamp(pixel * .39, .024, .23);
            float steel = smoothstep(.35 - edge, .35 + edge, ring);
            diffuseColor.rgb *= mix(1., mix(.13, 1.57, steel), fade);
            roughnessFactor += (.5 - steel) * fade * .21;
          } else {
            // Stochastic fine relief in the rubber. The footprint guard
            // prevents moving speckle on the whole-machine view.
            vec3 cell = floor(hallPosition * 350.);
            vec3 h = fract(cell * vec3(.1031, .1030, .0973));
            h += dot(h, h.yzx + 33.33);
            float grain = (fract((h.x + h.y) * h.z) - .5) * (1. - smoothstep(.24, .84, 350. * length(dp)));
            roughnessFactor += .14 * grain;
            diffuseColor.rgb *= 1. + .24 * grain;
          }
        }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
          // Colours already attenuate diffuse light. Keep a softer portion
          // of the specular fill, even on the inner side of a wheel.
          float visibility = vColor.r * .86 + .14;
          reflectedLight.indirectSpecular *= visibility;
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= visibility;
          #endif
        #endif`)
      .replace('#include <opaque_fragment>', `
        #ifndef OPAQUE
          // An isolated or x-rayed part can also be transparent. Preserve
          // the user's opacity instead of turning its edges into glass.
          if (hallPane > .001) {
            float grazing = pow(1. - saturate(dot(normal, geometryViewDir)), 4.);
            float reflection = saturate(max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b) - .24);
            diffuseColor.a = mix(hallPane, .95, max(grazing, reflection)) * opacity / hallPane;
          }
        #endif
        #include <opaque_fragment>`)
      .replace('#include <colorspace_fragment>', `#include <colorspace_fragment>
        #ifdef TONE_MAPPING
        // Match the medium-high-contrast AgX product render after the
        // shoulder has compressed highlights. Leave transparency alone.
        float grey = dot(gl_FragColor.rgb, vec3(.2126, .7152, .0722));
        vec3 chroma = gl_FragColor.rgb - grey;
        gl_FragColor.rgb = clamp(grey + 1.44 * chroma + (grey - .422) * .115, 0., 1.);
          // Dim the context and catch grazing edges in amber. Adding light
          // to the whole assembly obscures grille holes and changes paint.
          if (hallFocus < 0.) {
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(grey), -.48 * hallFocus) * (1. + .21 * hallFocus);
          } else if (hallFocus > 0.) {
            float edge = 1. - smoothstep(.02, .39, abs(dot(normal, geometryViewDir)));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1., .713, .19), .84 * edge * hallFocus);
          }
        #endif`);
  };
}
