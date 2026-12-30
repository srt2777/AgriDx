import{y as v,aD as L,Z as M,aF as b,aG as P,a6 as _,r as A,aH as F,ad as C,aI as U,b as E,a5 as O,aJ as T,j as I,e as z,C as w,aK as R}from"./three-BMnoAWZH.js";const x=new WeakSet;function V(){let r=null,n=null;const o={get value(){return n},set value(t){t!==r&&(n?.dispose(),r=t,n=t?.clone()??null)}};return x.add(o),{exposed:{value:0},bind({uniforms:t}){const a=t.dfgLUT;!a||x.has(a)||(a.value&&(o.value=a.value),t.dfgLUT=o)},dispose(){o.value=null}}}async function D(r,n,o=45e3){n.throwIfAborted();const t=new AbortController,a=()=>t.abort(n.reason);n.addEventListener("abort",a,{once:!0});const l=setTimeout(()=>t.abort(),o);try{const e=await fetch(r,{signal:t.signal});if(!e.ok)throw Error("Model unavailable");const i=await e.arrayBuffer();t.signal.throwIfAborted();const d=new DataView(i);if(i.byteLength<20||d.getUint32(0,!0)!==1179937895||d.getUint32(4,!0)!==2||d.getUint32(8,!0)!==i.byteLength)throw Error("Incomplete model data");const s=/[?&]v=([0-9a-f]{12})(?:&|$)/.exec(r)?.[1];if(s&&globalThis.crypto?.subtle){const c=await crypto.subtle.digest("SHA-256",i);if(t.signal.throwIfAborted(),Array.from(new Uint8Array(c,0,6),h=>h.toString(16).padStart(2,"0")).join("")!==s)throw Error("Model version mismatch")}return i}finally{clearTimeout(l),n.removeEventListener("abort",a)}}async function k(r,n){if(!b.supported)throw Error("Meshopt decoder is unavailable");await b.ready,n?.throwIfAborted();const o=new P;o.setMeshoptDecoder(b);const t=await o.parseAsync(r,"");return n?.aborted&&(B(t.scene),n.throwIfAborted()),t}async function N(r,n){return k(await D(r,n),n)}function B(r,n){const o=new Set,t=new Set(n),a=new Set,l=new Set;r.traverse(e=>{if(e instanceof v||e instanceof L){o.add(e.geometry);for(const i of Array.isArray(e.material)?e.material:[e.material])i&&t.add(i)}});for(const e of o)e.dispose();for(const e of t){for(const i of Object.values(e))i instanceof M&&a.add(i);e.dispose()}for(const e of a)typeof ImageBitmap<"u"&&e.image instanceof ImageBitmap&&l.add(e.image),e.dispose();for(const e of l)e.close()}const f=256,p=5;function S(r,n,o){const t=o*2+1;for(let a=0;a<2;a++){const l=a?n:r,e=a?r:n,i=a?f:1;for(let d=0;d<f;d++){let s=0,c=d*(a?1:f);for(let u=0;u<f;u++,c+=i)s+=l[c],u>=t&&(s-=l[c-t*i]),u>=o&&(e[c-o*i]=Math.round(s/t))}}}function G(r){const n=new Uint8Array(f*f*4),o=new Uint8Array(f*f),t=new Uint8Array(f*f),a=new Float32Array(o.length).fill(1/0);for(const{xyz:l}of r)for(let e=0;e<l.length;e+=3){const i=l[e+1];if(i>=1.1)continue;const d=Math.round(f*(.5+(l[e]+.075*i)/p)),c=Math.round(f*(.5-(l[e+2]-.13*i)/p))*f+d;a[c]>i&&(a[c]=Math.max(0,i))}for(const[l,e,i,d]of[[.046,1,2,.78],[.247,4,3,.44],[1.1,11,6,.31]]){o.fill(0),t.fill(0);for(let s=0;s<a.length;s++){const c=a[s];if(c>=l)continue;const u=Math.round((1-c/l)*255);for(let h=-i;h<=i;h++){const m=s+h*f;for(let g=m-i;g<=m+i;g++)o[g]<u&&(o[g]=u)}}S(o,t,e),S(o,t,e);for(let s=0;s<o.length;s++){const c=4*s+3;n[c]+=(255-n[c])*(Math.min(255,o[s]*1.28)/255)*d}}return n}function X(r,n){const o=new _(G(r),f,f);o.minFilter=o.magFilter=A,o.needsUpdate=!0;const t=new F({map:o,transparent:!0,depthWrite:!1,toneMapped:!1});n&&(o.repeat.setScalar(2*n/p),o.offset.setScalar(.5-n/p));const a=new v(n?new U(n,64):new C(p,p),t);return a.raycast=()=>{},a.rotation.x=-Math.PI/2,a.position.y=-.001,a.renderOrder=-1,{floor:a,map:o}}function q(r,n,o={value:0}){const t=r.transparent?r.opacity:0;t&&(r.vertexColors=!1);const a=r.name==="mesh",l=["rubber","lug","sidewall","seal"].includes(r.name);r.onBeforeCompile=e=>{n.bind(e),e.uniforms.hallFocus=o,e.uniforms.hallOpen=n.exposed,e.uniforms.hallPane={value:t},e.uniforms.hallFinish={value:a?2:l?1:0},e.vertexShader=`varying vec3 hallPosition;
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
        #endif`)}}function H(r,n=128){const o=new R(r),t=new z,a=new C,l=[],e=(i,d,s,c,u,h,m=16777215)=>{const g=new F({color:new w(m).multiplyScalar(h),toneMapped:!1});l.push(g);const y=new v(a,g);y.scale.set(c,u,1),y.position.set(i,d,s),y.lookAt(0,0,0),t.add(y)};try{return t.background=new w(.095,.108,.125),e(0,-3,0,26,26,.48,16119026),e(-.1,3,0,10,10,.86,16448767),e(-.39,1.29,.49,1.25,.43,12.2,16775665),e(-.83,.71,.39,.33,1.09,6.3,16776440),e(1.11,.55,.06,1.44,.177,10.6,15266559),e(-.43,.68,-1.21,1.82,.11,18.6,15135743),e(.46,.165,1.28,.65,.51,1.47,16776180),e(1.03,.082,-.97,.109,.79,13.1,16775144),e(-1.15,.06,-.82,.198,1.28,5.6,14872063),e(-.798,.027,1,.074,1.23,9.8,16120831),e(.83,.073,-.99,.062,1.4,6.86,15398399),o.fromScene(t,0,.1,32,{size:n})}finally{o.dispose();for(const i of l)i.dispose();a.dispose()}}async function K(r){if(typeof DecompressionStream>"u")return null;try{const n=AbortSignal.any?.([r,AbortSignal.timeout(3200)])??r,o=await fetch(new URL("/assets/studio-reflections-Cmrym6Nr.bin",import.meta.url),{signal:n});if(!o.ok||!o.body)return null;const t=o.body.pipeThrough(new DecompressionStream("gzip"),{signal:n}),a=await new Response(t).arrayBuffer();return a.byteLength!==384*512*8?null:new Uint16Array(a)}catch{return null}}function W(r,n,o=128){if(!n)return!r.extensions.has("EXT_color_buffer_float")&&!r.extensions.has("EXT_color_buffer_half_float")?null:H(r,o);const t=new _(n,384,512,E,O);return t.mapping=T,t.colorSpace=I,t.minFilter=t.magFilter=A,t.needsUpdate=!0,{texture:t,dispose:()=>t.dispose()}}export{K as a,N as b,D as c,B as d,k as e,q as f,W as r,X as s,V as v};
