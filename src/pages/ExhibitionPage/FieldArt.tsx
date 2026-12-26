import { useId } from 'react';

/** Small vector studies for the three destinations. No observer, canvas or textures. */
export function FieldArt({ kind }: { kind: 'book' | 'orbit' | 'parts' }) {
  const id = useId();
  const fill = `url(#${id})`;
  return <svg className="field-art" aria-hidden="true" viewBox="0 0 152 132" fill="none">
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2=".85" y2=".9">
        <stop stopColor="var(--art-light)" /><stop offset=".52" stopColor="var(--art-mid)" />
        <stop offset="1" stopColor="var(--art-deep)" />
      </linearGradient>
    </defs>
    {kind === 'book' && <g strokeLinejoin="round">
      <path fill="#105842" opacity=".13" d="M7 88 74 54 146 87 79 124Z" />
      <path fill="#10614f" d="M8 76 79 40 145 75V82L78 117 8 82Z" />
      <path fill="#a4d6c5" d="M13 65 78 37 140 63V81L78 112 13 80Z" />
      <path fill="#edfffa" d="m78 90 62-27v18l-62 31Z" />
      <path stroke="#1a836a" opacity=".4" d="m15 75 63 31 60-30M15 70l63 30 60-30" />
      <path fill="#158e73" d="m12 60 67-36 62 35v5l-63 33-66-32Z" />
      <g className="art-detail">
        <path fill={fill} stroke="#effff3" strokeWidth="1.4" d="M11 57 76 22q4-2 8 0l58 34-65 35Z" />
        <path stroke="#ddfff9" strokeWidth="1.7" d="m23 51 64 35" />
        <path stroke="white" strokeLinecap="round" strokeWidth="2.2" d="m64 42 35 19m-41-15 24 13" />
        <path fill="#fce497" d="m100 44 11-6 10 6-11 6Z" />
      </g>
      <path fill="#f5af59" d="m98 96 15-8v19l-8-2-7 9Z" />
    </g>}
    {kind === 'orbit' && <>
      <circle cx="76" cy="65" r="54" fill={fill} opacity=".09" />
      <g stroke="var(--art-deep)" strokeWidth="1" opacity=".55">
        <circle cx="76" cy="65" r="52" strokeDasharray="2 4" />
        <ellipse cx="76" cy="65" rx="64" ry="21" transform="rotate(35 76 65)" />
        <ellipse cx="76" cy="65" rx="58" ry="25" transform="rotate(96 76 65)" />
      </g>
      <circle cx="76" cy="65" r="35" fill={fill} opacity=".26" />
      <circle cx="76" cy="65" r="26" fill={fill} />
      <path d="M54 59q4-16 23-17" stroke="white" strokeWidth="3" strokeLinecap="round" opacity=".64" />
      <g className="art-detail">
        <ellipse cx="76" cy="65" rx="71" ry="19" stroke="var(--art-mid)" strokeWidth="1.6" transform="rotate(-25 76 65)" />
        <path fill="white" d="M10 91q13 10 69-14t61-45Q140 55 80 80T10 91Z" />
        <circle cx="119" cy="31" r="10" fill={fill} /><circle cx="31" cy="92" r="9" fill={fill} />
      </g>
      <circle cx="88" cy="118" r="5" fill="#f3af65" /><circle cx="27" cy="25" r="4" fill="var(--art-mid)" />
    </>}
    {kind === 'parts' && <g strokeLinejoin="round">
      <ellipse fill="var(--art-deep)" opacity=".13" cx="76" cy="109" rx="50" ry="13" />
      <path stroke="var(--art-deep)" opacity=".55" strokeDasharray="3 3" d="M76 6v120M28 37v66m96-66v66" />
      {[96, 67, 37].map((y, i) => <g key={y} transform={`translate(76 ${y})`}>
        <g className={i === 2 ? 'art-detail' : undefined}>
          <path fill={fill} d="M-48-5v10a48 18 0 0 0 96 0V-5Z" />
          <ellipse cy="-5" rx="48" ry="18" stroke="#fff1cc" strokeWidth="1.3" fill={i === 1 ? '#bb8555' : '#ffdfa0'} />
          <ellipse cy="-5" rx="28" ry="11" fill={fill} />
          <path d="M-26-1a28 11 0 0 1 52 0A28 11 0 0 1-26-1" fill="#72422b" opacity=".62" />
          <path stroke="#fff6df" opacity=".76" d="M-44 3q8 9 36 10M-44 7q8 9 36 10" />
          <path stroke="#8c5433" strokeWidth="3" strokeLinecap="round" d="M-38-5h2m72 0h2M-1 9h2m-2-28h2" />
        </g>
      </g>)}
    </g>}
  </svg>;
}
