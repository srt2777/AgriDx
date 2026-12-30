import{y,aE as w,Z as x,aH as g,aI as S,a6 as _,b as C,a5 as F,aJ as A,j as L,r as P,e as E,ad as M,C as m,aK as U,aF as O}from"./three-DuBfEPLd.js";const b=new WeakSet;function z(){let a=null,o=null;const r={get value(){return o},set value(t){t!==a&&(o?.dispose(),a=t,o=t?.clone()??null)}};return b.add(r),{exposed:{value:0},bind({uniforms:t}){const n=t.dfgLUT;!n||b.has(n)||(n.value&&(r.value=n.value),t.dfgLUT=r)},dispose(){r.value=null}}}async function T(a,o,r=45e3){o.throwIfAborted();const t=new AbortController,n=()=>t.abort(o.reason);o.addEventListener("abort",n,{once:!0});const l=setTimeout(()=>t.abort(),r);try{const e=await fetch(a,{signal:t.signal});if(!e.ok)throw Error("Model unavailable");const i=await e.arrayBuffer();t.signal.throwIfAborted();const s=new DataView(i);if(i.byteLength<20||s.getUint32(0,!0)!==1179937895||s.getUint32(4,!0)!==2||s.getUint32(8,!0)!==i.byteLength)throw Error("Incomplete model data");const c=/[?&]v=([0-9a-f]{12})(?:&|$)/.exec(a)?.[1];if(c&&globalThis.crypto?.subtle){const d=await crypto.subtle.digest("SHA-256",i);if(t.signal.throwIfAborted(),Array.from(new Uint8Array(d,0,6),u=>u.toString(16).padStart(2,"0")).join("")!==c)throw Error("Model version mismatch")}return i}finally{clearTimeout(l),o.removeEventListener("abort",n)}}async function I(a,o){if(!g.supported)throw Error("Meshopt decoder is unavailable");await g.ready,o?.throwIfAborted();const r=new S;r.setMeshoptDecoder(g);const t=await r.parseAsync(a,"");return o?.aborted&&(R(t.scene),o.throwIfAborted()),t}async function B(a,o){return I(await T(a,o),o)}function R(a,o){const r=new Set,t=new Set(o),n=new Set,l=new Set;a.traverse(e=>{if(e instanceof y||e instanceof w){r.add(e.geometry);for(const i of Array.isArray(e.material)?e.material:[e.material])i&&t.add(i)}});for(const e of r)e.dispose();for(const e of t){for(const i of Object.values(e))i instanceof x&&n.add(i);e.dispose()}for(const e of n)typeof ImageBitmap<"u"&&e.image instanceof ImageBitmap&&l.add(e.image),e.dispose();for(const e of l)e.close()}function G(a,o,r={value:0}){const t=a.transparent?a.opacity:0;t&&(a.vertexColors=!1);const n=a.name==="mesh",l=["rubber","lug","sidewall","seal"].includes(a.name);a.onBeforeCompile=e=>{o.bind(e),e.uniforms.hallFocus=r,e.uniforms.hallOpen=o.exposed,e.uniforms.hallPane={value:t},e.uniforms.hallFinish={value:n?2:l?1:0},e.vertexShader=`varying vec3 hallPosition;
uniform float hallOpen;
`+e.vertexShader.replace("#include <color_vertex>",`#include <color_vertex>
        #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
          vColor.rgb = mix(vColor.rgb, vec3(1.), hallOpen * .87);
        #endif`).replace("#include <begin_vertex>",`#include <begin_vertex>
        hallPosition = position;`),e.fragmentShader=`varying vec3 hallPosition;
uniform float hallFinish;
uniform float hallPane;
uniform float hallFocus;
`+e.fragmentShader.replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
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
        }`).replace("#include <aomap_fragment>",`#include <aomap_fragment>
        #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
          // Colours already attenuate diffuse light. Keep a softer portion
          // of the specular fill, even on the inner side of a wheel.
          float visibility = vColor.r * .86 + .14;
          reflectedLight.indirectSpecular *= visibility;
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= visibility;
          #endif
        #endif`).replace("#include <opaque_fragment>",`
        #ifndef OPAQUE
          // An isolated or x-rayed part can also be transparent. Preserve
          // the user's opacity instead of turning its edges into glass.
          if (hallPane > .001) {
            float grazing = pow(1. - saturate(dot(normal, geometryViewDir)), 4.);
            float reflection = saturate(max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b) - .24);
            diffuseColor.a = mix(hallPane, .95, max(grazing, reflection)) * opacity / hallPane;
          }
        #endif
        #include <opaque_fragment>`).replace("#include <colorspace_fragment>",`#include <colorspace_fragment>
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
        #endif`)}}function D(a,o=128){const r=new U(a),t=new E,n=new M,l=[],e=(i,s,c,d,h,u,v=16777215)=>{const p=new O({color:new m(v).multiplyScalar(u),toneMapped:!1});l.push(p);const f=new y(n,p);f.scale.set(d,h,1),f.position.set(i,s,c),f.lookAt(0,0,0),t.add(f)};try{return t.background=new m(.095,.108,.125),e(0,-3,0,26,26,.48,16119026),e(-.1,3,0,10,10,.86,16448767),e(-.39,1.29,.49,1.25,.43,12.2,16775665),e(-.83,.71,.39,.33,1.09,6.3,16776440),e(1.11,.55,.06,1.44,.177,10.6,15266559),e(-.43,.68,-1.21,1.82,.11,18.6,15135743),e(.46,.165,1.28,.65,.51,1.47,16776180),e(1.03,.082,-.97,.109,.79,13.1,16775144),e(-1.15,.06,-.82,.198,1.28,5.6,14872063),e(-.798,.027,1,.074,1.23,9.8,16120831),e(.83,.073,-.99,.062,1.4,6.86,15398399),r.fromScene(t,0,.1,32,{size:o})}finally{r.dispose();for(const i of l)i.dispose();n.dispose()}}async function H(a){if(typeof DecompressionStream>"u")return null;try{const o=AbortSignal.any?.([a,AbortSignal.timeout(3200)])??a,r=await fetch(new URL("/assets/studio-reflections-Cmrym6Nr.bin",import.meta.url),{signal:o});if(!r.ok||!r.body)return null;const t=r.body.pipeThrough(new DecompressionStream("gzip"),{signal:o}),n=await new Response(t).arrayBuffer();return n.byteLength!==384*512*8?null:new Uint16Array(n)}catch{return null}}function V(a,o,r=128){if(!o)return!a.extensions.has("EXT_color_buffer_float")&&!a.extensions.has("EXT_color_buffer_half_float")?null:D(a,r);const t=new _(o,384,512,C,F);return t.mapping=A,t.colorSpace=L,t.minFilter=t.magFilter=P,t.needsUpdate=!0,{texture:t,dispose:()=>t.dispose()}}export{H as a,B as b,T as c,R as d,I as e,G as f,V as r,z as v};
