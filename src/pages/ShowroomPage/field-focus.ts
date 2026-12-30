import { BlendFunction, Effect, EffectAttribute } from 'postprocessing';
import { Uniform } from 'three';

// Gather a small aperture in the existing HDR pass. The varying radius is
// proportional to the difference in reciprocal depth. Reject nearer samples
// so tyre edges, exhaust stacks and mirrors don't bleed into the background.
const aperture = /* glsl */ `
uniform float focusEdge;

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  outputColor = inputColor;
  if (focusEdge <= 0.0) return;
  float distanceToEye = -getViewZ(depth);
  float radius = min(5., min(resolution.x, resolution.y) * .006) * (1. - focusEdge / distanceToEye);
  if (radius <= .35) return;
  vec3 colour = inputColor.rgb;
  float count = 1.;
  vec2 axis = vec2(1., 0.);
  // Golden angle, uniform sample density across the disc.
  const mat2 turn = mat2(-.737369, .675490, -.675490, -.737369);
  for (int i = 0; i < 12; ++i) {
    axis = turn * axis;
    vec2 at = uv + axis * texelSize * radius * sqrt((float(i) + 1.) / 12.);
    float sampleDistance = -getViewZ(readDepth(at));
    float weight = smoothstep(focusEdge, focusEdge + .45, sampleDistance);
    colour += weight * texture2D(inputBuffer, at).rgb;
    count += weight;
  }
  outputColor.rgb = mix(inputColor.rgb, colour / count, smoothstep(.35, 1., radius));
}
`;

/** The entire tractor stays sharp even at the nearest orbit. On return to
 * driving, show the road at full sharpness without compiling a new program. */
export class FieldFocus extends Effect {
  private readonly edge: Uniform<number>;

  constructor() {
    const edge = new Uniform(0);
    super('FieldFocus', aperture, {
      attributes: EffectAttribute.DEPTH | EffectAttribute.CONVOLUTION,
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([['focusEdge', edge]]),
    });
    this.edge = edge;
  }

  focus(distance: number | null) {
    this.edge.value = distance === null ? 0 : distance + 1.85;
  }
}
