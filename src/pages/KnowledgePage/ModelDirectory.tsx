import { useState } from 'react';
import type { CatalogBrand } from '@shared/knowledge-catalog';
import { useUiCopy } from '@/ui/useUiCopy';
import { useUpdateBlocker } from '@/features/updates/useUpdateBlocker';
import ListPager from '@/components/ListPager';
import { matchingModels } from './model-search';

const PAGE_SIZE = 12;

export default function ModelDirectory({ brand, select }: { brand: CatalogBrand; select: (id: string) => void }) {
  const { t } = useUiCopy();
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const models = matchingModels(brand.models, filter);
  const active = Math.min(page, Math.max(1, Math.ceil(models.length / PAGE_SIZE)));
  const offset = (active - 1) * PAGE_SIZE;
  const title = t('型号或系列', 'Models or series');
  useUpdateBlocker('/knowledge', !!filter || page > 1);

  return <section className="model-directory" aria-label={title}>
    <div className="directory-tools">
      <h2>{brand.name} <small role="status">{t(`${models.length} 个型号或系列`, `${models.length} models or series`)}</small></h2>
      {brand.models.length > PAGE_SIZE && <input type="search" maxLength={80} value={filter}
        placeholder={t('输入部分型号筛选', 'Filter by model')}
        aria-label={t('筛选型号或系列', 'Filter models or series')}
        onChange={event => { setFilter(event.target.value); setPage(1); }} />}
      <ListPager page={active} size={PAGE_SIZE} count={models.length} label={title} onChange={setPage} />
    </div>
    {models.length ? <div className="catalog-model-grid">
      {models.slice(offset, offset + PAGE_SIZE).map(item =>
        <button type="button" key={item.id} onClick={() => select(item.id)}>
          <strong>{item.name}</strong>
          <small>{item.scope === 'series' ? t('系列', 'Series') : item.scope === 'pending'
            ? t('待核实', 'Unconfirmed') : t('具体型号', 'Specific model')}</small>
        </button>)}
    </div> : <p role="status">{t('没有匹配的机型，请核对型号或清除筛选。', 'No matching model. Check the name or clear the filter.')}</p>}
  </section>;
}
