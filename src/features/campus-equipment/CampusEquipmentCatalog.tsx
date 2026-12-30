import { Search } from 'lucide-react';
import { useState } from 'react';
import { deviceTitle, matchingEquipment } from './inspection';
import { HALL_EXAMPLE_TOTAL, HALL_STATUS_EXAMPLE, HALL_ZONES, type HallZoneId } from './hall-example-data';
import { CAMPUS_EXHIBITS } from './campus-layout';
import { useLang } from '@/hooks/useLang';
import './campus-equipment.css';

export default function CampusEquipmentCatalog({ onSelect, moving, onMotion, reduced }: {
  onSelect: (id: string) => void; moving: boolean; onMotion: () => void; reduced: boolean;
}) {
  const zh = useLang() === 'zh';
  const [zone, setZone] = useState<HallZoneId | 'all'>('all');
  const [search, setSearch] = useState('');
  const shown = matchingEquipment(zone, search);
  let offset = 0;
  return <section id="campus-equipment-catalog" className="campus-equipment-catalog" aria-labelledby="campus-equipment-heading">
    <header><div><span>THE CAMPUS / EQUIPMENT</span><h2 id="campus-equipment-heading">{zh ? '大厅装备陈列' : 'Campus equipment collection'}</h2><p>{zh ? `选择下方 ${CAMPUS_EXHIBITS.length} 台展机中的任意一台，在园区查看。状态与规格为示例。` : `Choose one of ${CAMPUS_EXHIBITS.length} machines to locate it in the tour. Status and specifications are illustrative.`}</p></div>
      <button type="button" className="nv-liquid-cta" disabled={reduced} aria-pressed={moving} onClick={onMotion}>{moving ? (zh ? '暂停机具动态' : 'Pause equipment motion') : (zh ? '播放机具动态' : 'Play equipment motion')}</button></header>
    <div className="campus-equipment-overview"><figure aria-label={zh ? '12条示例记录的状态分布，不是实车监测' : 'Status of 12 example records, not live monitoring'}><svg viewBox="0 0 120 120" role="img"><title>{zh ? '示例状态分布' : 'Example status distribution'}</title>
      {HALL_STATUS_EXAMPLE.map(item => { const start = offset; offset += item.count / HALL_EXAMPLE_TOTAL * 100; return <circle key={item.id} cx="60" cy="60" r="44" pathLength="100" fill="none" strokeWidth="10" className={`equipment-status-${item.id}`} strokeDasharray={`${item.count / HALL_EXAMPLE_TOTAL * 100} 100`} strokeDashoffset={-start} transform="rotate(-90 60 60)" />; })}
      <text x="60" y="58" textAnchor="middle">{HALL_EXAMPLE_TOTAL}</text><text x="60" y="77" textAnchor="middle" className="equipment-ring-caption">{zh ? '示例记录' : 'examples'}</text></svg></figure>
      <dl>{HALL_STATUS_EXAMPLE.map(item => <div key={item.id}><dt><i className={`equipment-status-${item.id}`} />{zh ? item.zh : item.en}</dt><dd>{item.count}<small>{zh ? '示例数据' : 'Example data'}</small></dd></div>)}</dl></div>
    <label className="campus-equipment-search"><Search size={16}/><input type="search" aria-label={zh ? '搜索大厅装备' : 'Search campus equipment'} placeholder={zh ? '搜索名称或型号' : 'Search name or model'} value={search} onChange={event => setSearch(event.target.value)}/><span>{shown.length} / {HALL_EXAMPLE_TOTAL}</span></label>
    <div className="campus-equipment-filters" role="group" aria-label={zh ? '装备分类筛选' : 'Equipment category filters'}><button type="button" aria-pressed={zone === 'all'} onClick={() => setZone('all')}>{zh ? '全部装备' : 'All equipment'}</button>{HALL_ZONES.map(item => <button type="button" key={item.id} aria-pressed={zone === item.id} onClick={() => setZone(item.id)}>{item.id} · {zh ? item.zh : item.en}</button>)}</div>
    {!shown.length && <p role="status">{zh ? '暂无匹配装备。' : 'No matching equipment.'}<button type="button" onClick={() => { setSearch(''); setZone('all'); }}>{zh ? '清除筛选' : 'Clear filters'}</button></p>}
    <ul className="campus-equipment-list">{shown.map(item => { const status = HALL_STATUS_EXAMPLE.find(row => row.id === item.status)!; return <li key={item.id}><button type="button" onClick={() => onSelect(item.id)}><span className="equipment-device-title"><strong>{deviceTitle(item, zh)}</strong><em className={`equipment-status-${item.status}`}>{zh ? status.zh : status.en} · {zh ? '示例' : 'example'}</em></span><span>{item.zone} · {zh ? item.specZh : item.specEn}</span><small>{zh ? '示例管理人' : 'Example manager'}：{item.manager}</small><span className="equipment-locate">{zh ? '在园区查看 ↗' : 'Locate in tour ↗'}</span></button></li>; })}</ul>
  </section>;
}
