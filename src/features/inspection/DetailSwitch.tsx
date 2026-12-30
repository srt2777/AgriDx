import type { Level } from './detail';
import './detail.css';

export function DetailSwitch({ zh, level, change }: {
  zh: boolean; level: Level; change: (next: Level) => void;
}) {
  return <div className="inspection-quality" role="group" aria-label={zh ? '三维模型精度' : '3D model detail'}>
    {(['light', 'fine'] as const).map(option =>
      <button key={option} type="button" aria-pressed={level === option} data-level={option}
        onClick={() => { if (level !== option) change(option); }}>
        {option === 'fine' ? zh ? '精细' : 'Fine' : zh ? '轻量' : 'Light'}</button>)}
  </div>;
}

export function DetailNotice({ zh }: { zh: boolean }) {
  return <p role="status" className="inspection-detail-notice">
    {zh ? '精细模型加载中断，已切到轻量模型。可点「精细」重试。' :
      'The fine model was interrupted. Using the light model. Select Fine to retry.'}
  </p>;
}
