import { useId } from 'react';

function Wheel({ cx, r }: { cx: number; r: number }) {
  const cy = 127 - r;
  const count = r > 28 ? 26 : 20;
  return (
    <g transform={'translate(' + cx + ' ' + cy + ')'}>
      <circle r={r - 1} fill="#142e29" />
      {Array.from({ length: count }, (_, i) => (
        <path key={i} d={'M-2 -' + (r - 1) + 'l4 -1 2 4-4 1z'} fill="#28453d" transform={'rotate(' + i * 360 / count + ')'} />
      ))}
      <circle r={r * .76} fill="none" stroke="#4f6d5d" strokeWidth=".9" />
      <circle r={r * .62} fill="#eeead2" stroke="#101e1b" strokeWidth="1.8" />
      <circle r={r * .47} fill="#b6c1a3" stroke="#968f6f" />
      <circle r={r * .40} fill="#dce1c7" />
      {Array.from({ length: 8 }, (_, i) => (
        <circle key={i} r={r * .042} cy={-r * .29} fill="#415047" transform={'rotate(' + i * 45 + ')'} />
      ))}
      <circle r={r * .2} fill="#2e5c47" stroke="#4f6e58" />
      <circle r={r * .105} fill="#183a30" />
    </g>
  );
}

/** An illustration, independent of the selected machine and retrieval state. */
export function DiagnosticTractor() {
  const id = useId().replaceAll(':', '');
  const fill = (part: string) => 'url(#' + id + part + ')';
  return <svg className="diagnostic-tractor" viewBox="0 0 540 146" fill="none" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={id + 'fade'}>
        <stop stopColor="white" stopOpacity="0" /><stop offset=".32" stopColor="white" />
        <stop offset=".68" stopColor="white" /><stop offset="1" stopColor="white" stopOpacity="0" />
      </linearGradient>
      <mask id={id + 'field'}><path fill={fill('fade')} d="M0 0h540v146H0z" /></mask>
      <linearGradient id={id + 'metal'} x2="0" y2="1">
        <stop stopColor="#51a970" /><stop offset=".45" stopColor="#16805a" /><stop offset="1" stopColor="#07503d" />
      </linearGradient>
      <linearGradient id={id + 'glass'} x2="1" y2="1">
        <stop stopColor="#e0f5d3" /><stop offset=".42" stopColor="#83c6ae" /><stop offset=".95" stopColor="#347a6b" />
      </linearGradient>
      <linearGradient id={id + 'sun'} x2="0" y2="1">
        <stop stopColor="#ffcb6a" stopOpacity=".46" /><stop offset="1" stopColor="#f7bf53" stopOpacity=".04" />
      </linearGradient>
      <radialGradient id={id + 'shade'}>
        <stop stopColor="#12492f" stopOpacity=".27" /><stop offset="1" stopColor="#12492f" stopOpacity="0" />
      </radialGradient>
    </defs>
    <g mask={fill('field')}>
      <circle cx="337" cy="63" r="37" fill={fill('sun')} />
      <g className="diagnostic-horizon" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round">
        <path d="M0 92q55-32 109-18t93 8q61-14 113 2t99-9q51-27 126 17v29H0Z" fill="currentColor" opacity=".085" />
        <path d="M0 94c77-2 94-45 189-13S299 92 391 80s105 12 149 7" opacity=".38" />
        <path d="M0 108c109-15 148 8 200-13s119-2 180 14 117-29 160-24" opacity=".44" />
        <path d="M0 99c137-39 192 38 291 4S449 86 540 109" opacity=".27" />
        <path d="M0 107c133-16 204 4 293 0s151-18 247-7v19H0z" fill="currentColor" opacity=".075" />
        <path d="M0 118H540M48 126H183M361 126h147M84 131h34m286 0h58" opacity=".21" />
        <g opacity=".28">
          {Array.from({ length: 12 }, (_, i) => <path key={i} d={'M' + (27 + i * 45) + ' 136Q' + (132 + i * 25) + ' 122 277 108'} />)}
        </g>
        {[126, 140, 394, 404, 413].map((x, i) =>
          <path key={x} transform={'translate(' + x + ' ' + (i < 2 ? 93 : 92) + ') scale(' + (.68 + i % 3 * .17) + ')'}
            d="M0 0v-18M0-5q-9-2-6-9l6-12 6 12Q9-7 0-5Z" fill="currentColor" opacity=".29" />)}
        <path d="M97 54h40m7 0h7m240-6h37m-18 6h28m-290-9h26" opacity=".27" />
        <path d="M166 35q4-4 8 1 2-4 8-3m-29 6q3-3 6 1 3-3 6-2" opacity=".45" />
      </g>
    </g>
    <ellipse cx="272" cy="126" rx="123" ry="9" fill={fill('shade')} />
    <g className="diagnostic-datum" stroke="currentColor" opacity=".45" strokeWidth="1">
      <path d="M177 16h-10v11m210 0V16h-10M167 112v10h10m190 0h10v-10" />
      <path d="M180 17h177M177 123h190M166 33v74m212-74v74" strokeDasharray="1 6" />
    </g>
    <g stroke="#173f34" strokeLinejoin="round" strokeWidth="1.6">
      <path fill="#273e37" d="m198 76-10 8v14l-9 9 20-4 48-2h9l11-6h57l-6-15-69-6z" />
      <path d="m202 76-19-5-4 2m25 9-20 3-4-2m15-1-10 19" strokeWidth="3" />
      <path fill="#3a5749" d="m268 93-6 23h20l1-23z" />
      <path d="M268 99h13m-15 7h14m-15 7h14" stroke="#c2d1ac" strokeWidth="2" />
      <path fill={fill('glass')} d="m210 61 9-34h55l11 43-72 1Z" />
      <path fill="#fff" opacity=".32" stroke="none" d="M232 28h10l-26 29 3-17zm16 0h5l-31 34h-5zm20 0 4 2-32 31h-6Z" />
      <path fill="#213d38" d="m225 48-1-10 4 1 4 16 14 2 1 5h-19z" />
      <path d="m245 70 9-9m5-13 9 5m-5-2-7 14m-34-38-3 35m39 7-8-42m21 0 7 41" strokeWidth="3" />
      <path d="M202 69h80l-4 19h-19l-17-17-41 2Z" fill={fill('metal')} />
      <path d="m278 81 2-21h-7l-14 26h21l27 4 38-6 2-9-9-5-24-5-31-2" fill="#233e33" />
      <path d="M293 66V33l-5-4 2-3 7 5v34" fill="#45675b" />
      <path d="M293 46h5m-5 14h5m-6-28 3 2" stroke="#a6bdab" strokeWidth="1" />
      <path d="m282 64 30-1 25 4 11 6-2 9-10 3-54-1z" fill={fill('metal')} />
      <path d="m284 70 38 1 15 2" stroke="#fac14b" strokeWidth="2.8" />
      <path d="m343 71 5 3-2 7-8 1-3-6z" fill="#172f2c" />
      <path d="m339 72 7 2-1 2-7 1z" fill="#f7edd0" stroke="none" />
      <path d="m293 76 10 1m-10 2 10 1m-10 2 10 1" strokeWidth="1.45" />
      <path d="M347 88h10v10h-25v-8z" fill="#40534a" />
      <path d="M354 89v7m-4-6v6" />
      <path d="M270 43v-8l14-2m-1-2h4v8h-4z" strokeWidth="1.8" fill="#173f34" />
      <path d="m209 26 5-5 18-3h38l12 5v4l-30-1h-34z" fill={fill('metal')} />
      <path d="M215 30h61m-53-9 8-1h30m-46 29h6" strokeWidth="1" />
      <path d="m225 18 1-7h5l1 7z" fill="#ffb331" />
      <path d="M222 18h13M217 33l-12-2-3 8" strokeWidth="2" />
      <path d="M200 37h4v8h-4z" fill="#315946" />
      <path d="M190 63q34-22 58 1l14 22-4 3-13-19q-22-20-54-1z" fill={fill('metal')} />
      <path d="M189 62h8v6h-8z" fill="#fcad24" />
      <path d="M301 88q22-14 42 5l-2 4q-19-16-39-5Z" fill={fill('metal')} />
    </g>
    <Wheel cx={221} r={35} /><Wheel cx={321} r={22.5} />
    <g className="diagnostic-signal" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
      <path d="M356 77h30l5-7 5 13 6-24 6 18h13" strokeWidth="1.75" />
      <circle cx="421" cy="77" r="3.25" fill="currentColor" stroke="none" />
    </g>
  </svg>;
}
