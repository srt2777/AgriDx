import { useLang } from '@/hooks/useLang';
import { workshopImage } from './workshop-image';
import type { PartsModelId } from './parts-catalog';

export function PartsPoster({ modelId, exploded }: { modelId: PartsModelId; exploded: boolean }) {
  const zh = useLang() === 'zh';
  const label = modelId === 't70'
    ? (zh ? '鸿鹄 T70 静态结构示意' : 'Honghu T70 static structure illustration')
    : (zh ? '柴油拖拉机静态结构示意' : 'Diesel tractor static schematic');
  return <img src={workshopImage(modelId, exploded)} alt={label} />;
}

/** Keep the workshop useful without a graphics context; never label a static drawing as live 3D. */
export default function PartsPreviewFallback({ modelId, exploded, reason, onRetry, onShowParts }: {
  modelId: PartsModelId;
  exploded: boolean;
  reason: 'unsupported' | 'lost' | 'error' | 'manual';
  onRetry: () => void;
  onShowParts?: () => void;
}) {
  const lang = useLang();
  const zh = lang === 'zh';
  return (
    <div className="parts-preview-fallback" data-graphics={reason}>
      <PartsPoster modelId={modelId} exploded={exploded} />
      <div className="parts-preview-message" role="status">
        <strong>{reason === 'manual' ? (zh ? '二维部件浏览' : '2D parts browsing') : (zh ? '静态结构示意' : 'Static structure illustration')}</strong>
        {reason === 'lost' && <p>{zh ? '三维显示已中断，可重试恢复。' : 'The 3D view was interrupted.'}</p>}
        {reason === 'error' && <p>{zh ? '模型加载失败，可重试。' : 'The model could not load.'}</p>}
        {reason === 'unsupported' && <p>{zh ? '请启用浏览器图形加速后重试。' : 'Enable graphics acceleration to use 3D.'}</p>}
        {onShowParts && <p>{zh ? '从部件列表查看详情和故障示例。' : 'Select a part to see details and example faults.'}</p>}
        <div className="parts-preview-actions">
          {onShowParts && <button type="button" className="tractor-tool-button" onClick={onShowParts}>{zh ? '部件列表' : 'Parts list'}</button>}
          <button type="button" className="tractor-tool-button" onClick={onRetry}>{reason === 'manual' ? (zh ? '返回三维' : 'Return to 3D') : (zh ? '重试三维' : 'Retry 3D')}</button>
        </div>
      </div>
    </div>
  );
}
