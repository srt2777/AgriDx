import { useId } from 'react';

const zinc = '#dcebe2';
const ivory = '#f6fbf6';
const cut = '#104837';
const sun = '#edac3c';
const marks = [0, 60, 120, 180, 240, 300];

/** Illustrated like a parts manual. The moving layers use the same scale
 * as the card, with no extra images, listeners or rendering loop. */
export function FieldArt({ kind }: { kind: 'book' | 'orbit' | 'parts' }) {
  const id = useId();
  const paint = `url(#${id}-paint)`;
  const edge = `url(#${id}-edge)`;
  const metal = `url(#${id}-metal)`;
  return <svg className="field-art" aria-hidden="true" viewBox="0 0 152 132" fill="none"
    strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <linearGradient id={`${id}-paint`} x2=".75" y2="1">
        <stop stopColor="var(--art-light)" /><stop offset=".55" stopColor="var(--art-mid)" />
        <stop offset="1" stopColor="var(--art-deep)" />
      </linearGradient>
      <linearGradient id={`${id}-edge`}>
        <stop stopColor={cut} /><stop offset=".3" stopColor="var(--art-mid)" />
        <stop offset=".7" stopColor="var(--art-deep)" /><stop offset="1" stopColor={cut} />
      </linearGradient>
      <linearGradient id={`${id}-metal`} x2=".8" y2=".9">
        <stop stopColor={ivory} /><stop offset=".46" stopColor={zinc} />
        <stop offset="1" stopColor="#84b8a6" />
      </linearGradient>
    </defs>
    <g stroke="var(--art-line)" strokeWidth="1" opacity=".48">
      <path d="M10 32h10m-5-5v10m116 67h10m-5-5v10" />
      <path strokeDasharray="2 5" d="m5 92 139-70M34 122l113-57" />
    </g>

    {kind === 'book' && <>
      <path fill={cut} opacity=".14" d="m7 89 66-34 72 35-66 35z" />
      <path fill={edge} stroke={cut} d="M10 61q-4 2-4 8v12q0 4 5 6l68 33 64-34v-6Z" />
      <path fill={metal} d="m16 82 63 31 60-31V65l-60 28-63-28Z" />
      <path fill={ivory} d="m79 93 60-29v18l-60 31Z" />
      <path stroke="#75a594" strokeWidth=".9" d="m23 81 56 27 58-30M26 78l53 26 56-30" />
      <path fill={sun} stroke="#b37423" strokeWidth=".7" d="m99 93 12-6v20l-6-2-6 8Z" />
      <path fill={edge} d="m10 60 63-36 71 34v6L79 99 10 65Z" />
      <g className="art-detail">
        <path fill={paint} stroke={zinc} strokeWidth="1.3" d="M9 59 71 24q3-2 6 0l67 34-65 35Z" />
        <path stroke={zinc} strokeWidth="1.25" d="m21 53 68 35" />
        <g transform="matrix(.94 .48 -.85 .47 71 26)" stroke={ivory} strokeWidth="2.5">
          <path fill={sun} stroke="none" d="M9 5h39v4H9zM50 5h10v4H50z" />
          <path d="M13 33V17h20l5 15 17 3 2 8h-5M26 45h13M21 18v12m15 2H25m21 0v-8m-36-8h26" />
          <circle cx="17" cy="42" r="10" /><circle cx="17" cy="42" r="3" />
          <circle cx="46" cy="45" r="7" /><path d="M9 55h50" strokeWidth="1.5" />
        </g>
      </g>
    </>}

    {kind === 'orbit' && <g transform="translate(76 66)">
      <circle r="54" fill="var(--art-line)" fillOpacity=".05" stroke="var(--art-line)" strokeDasharray="2 4" />
      <path d="m-54-15 32-30 45 3 32 25-5 46-39 23-46-12-24-29Z" stroke="var(--art-line)" opacity=".48" />
      <g stroke="var(--art-line)" strokeWidth="1.4">
        <path d="M-54-15 11 52 23-42-35 40-22-45 50 29-59 11 55-17-35 40" />
        <path d="M-54-15 0 0l50 29M-22-45 0 0l55-17" />
      </g>
      <g fill={paint} stroke={zinc} strokeWidth="1.8">
        <circle cx="-54" cy="-15" r="8" /><circle cx="11" cy="52" r="7" />
        <circle cx="23" cy="-42" r="9" /><circle cx="50" cy="29" r="8" />
        <circle cx="-59" cy="11" r="4" /><circle cx="-22" cy="-45" r="5" />
        <circle cx="-35" cy="40" r="6" fill={sun} /><circle cx="55" cy="-17" r="6" fill={sun} />
      </g>
      <g className="art-detail">
        {Array.from({ length: 12 }, (_, i) => <path key={i} transform={`rotate(${i * 30})`}
          d="M-6-25-4-32H4L6-25Z" fill="var(--art-deep)" />)}
        <circle r="27" fill={paint} stroke={cut} strokeWidth="1.5" />
        <circle r="22" stroke={zinc} strokeWidth="1.2" />
        <g fill={cut}>{marks.map(a => <circle key={a} transform={`rotate(${a})`} cy="-17" r="2.5" />)}</g>
        <circle r="12" fill={metal} /><circle r="8" fill={cut} />
        <path fill={sun} d="m0-6 5 3v6L0 6l-5-3v-6Z" />
      </g>
    </g>}

    {kind === 'parts' && <>
      <ellipse fill={cut} opacity=".13" cx="77" cy="112" rx="51" ry="12" />
      <path stroke="var(--art-line)" strokeDasharray="3 4" d="M76 6v118M29 38v62m94-62v62M47 30v63m58-63v63" />
      {[90, 63, 35].map((y, i) => <g key={y} transform={`translate(76 ${y})`}>
        <g className={i === 2 ? 'art-detail' : undefined}>
          <path d="M-47 0v10a47 17 0 0 0 94 0V0Z" fill={edge} stroke={cut} />
          <path d="M-45 9a46 16 0 0 0 90 0" stroke={zinc} opacity=".54" />
          <ellipse rx="47" ry="17" stroke={i === 1 ? '#d48b27' : ivory} strokeWidth="1.3" fill={i === 1 ? sun : metal} />
          <g transform="scale(1 .36)" fill={cut}>{marks.map(a => <circle key={a}
            transform={`rotate(${a})`} cx="37" r="4.4" />)}</g>
          <ellipse rx="26" ry="9" fill={cut} />
          <ellipse cy="3" rx="23" ry="6" fill={paint} />
          {i !== 1 && <>
            <path fill={edge} stroke={cut} d="M-23-12V0a23 8 0 0 0 46 0v-12Z" />
            <ellipse cy="-12" rx="23" ry="8" fill={paint} stroke={zinc} />
            <ellipse cy="-12" rx="13" ry="5" fill={cut} stroke={zinc} />
            <path d="M-17-5v9m6-7v9m6-8v9m6-9v9" stroke={ivory} opacity=".5" />
          </>}
        </g>
      </g>)}
    </>}
  </svg>;
}
