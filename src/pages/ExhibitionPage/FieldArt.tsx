/** A single line weight and one accent per shortcut. */
export function FieldArt({ kind }: { kind: 'book' | 'orbit' | 'parts' }) {
  return <svg className="field-art" aria-hidden="true" viewBox="0 0 32 32" fill="none"
    stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    {kind === 'book' ? <>
      <path d="M16 26c-3-2-7-2.5-13-2V6c6-.6 10 .1 13 2 3-1.9 7-2.6 13-2v18c-6-.5-10 0-13 2ZM16 8v18" />
      <path className="art-detail" stroke="none" fill="var(--tool-accent)" d="M20 6.3 25 5v12l-2.5-2-2.5 2Z" />
    </> : kind === 'orbit' ? <>
      <path d="m16 12.7 1-6M12.1 19.3l-4.4 4M19 18.5l4.2 2.2" />
      <circle cx="15.4" cy="16.6" r="4.05" />
      <circle cx="5.8" cy="25" r="3.2" />
      <circle cx="26" cy="22.2" r="3.2" />
      <circle className="art-detail" cx="17.3" cy="5.9" r="3.95" stroke="none" fill="var(--tool-accent)" />
    </> : <>
      <path d="m3 21 13 6.5L29 21" />
      <path stroke="var(--tool-accent)" d="m3 15.5 13 6.4 13-6.4" />
      <path className="art-detail" d="M3 10 16 3.8 29 10l-13 6.3Z" />
    </>}
  </svg>;
}
