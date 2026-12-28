import type { KnowledgeChunk } from './types';

const lowerBound = new Map([
  ['OMAR177989', '40001'], ['OMAR172276', '30001'], ['OMAR189660', '50001'],
  ['OMAR178323', '10001'], ['OMAR172268', '30001'],
]);
const editions = /^(?:OMAR(?:177989|172276|178078|232106|224650|189660|178323|172268|188670|168939|183678|283044)|OMCQ72264|OMRE(?:268160|274654|224589))$/;

export function isDirectionCell(row: KnowledgeChunk) {
  const book = row.requiredManualNumber;
  return !!book && editions.test(book) && row.sourceId === 'SRC-JD-' + book + '-19-OMVIEW' &&
    !!row.entryId?.startsWith('KB-JD-' + book + '-OMV-GT-');
}

function normalized(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/\s/g, '').replace(/×/g, 'x');
}

export function directionRequest(query: string) {
  if (query.length > 240 || !/(?:车速|时速)/.test(query) || !/轮胎/.test(query)) return;
  const q = normalized(query).toUpperCase().replace(/档/g, '挡').replace(/转每分(?:钟)?|转\/分(?:钟)?/g, 'RPM')
    .replace(/^(?:请问|帮我查一下|查一下)?(?:我的|这台|我这台)?/, '').replace(/[?。!]+$/, '');
  const start = /^(?:约翰迪尔|迪尔|JOHNDEERE|JD)?(\d{4}[DEN]?)(?:拖拉机)?(?:整机(?:序列)?号(\d{5}))?(OM(?:AR\d{6}|CQ\d{5}|RE\d{6}))(?:原厂)?(?:英文)?(?:电子手册)?/.exec(q);
  if (!start) return;
  const [, model, serial, pub] = start;
  if (!editions.test(pub)) return;
  const first = lowerBound.get(pub);
  if (first ? !serial || serial < first : !!serial) return;
  const end = /(?:后)?轮胎([A-F]?-?R?\d{0,2}(?:LO|HI|L|H)?)挡(前进|倒车|倒退)(?:的)?(?:表列|理论)?(?:车速|时速|速度)(?:是?多少|是?多大|怎么写)(?:呢|啊)?$/.exec(q);
  if (!end || !end[1]) return;
  const middle = q.slice(start[0].length, end.index);
  const profile = /^(.{3,51}?)(未标转速|(?:低于)?\d{4}RPM)(第\d{2}组|\d{1,3}(?:\.\d{1,2}|\/\d{2})?[-RX]\d{2}(?:R[12]|\(R[12]\))?)$/.exec(middle);
  if (!profile) return;
  const [, type, rpm, tyre] = profile;
  const direction = end[2] === '倒退' ? '倒车' : end[2];
  return {
    brand: '约翰迪尔', model, serial, pub, config: first ? '整机号自 ' + first + ' 起' : '',
    identity: ['约翰迪尔', model, pub, serial && '整机号 ' + serial].filter(Boolean).join(' '),
    key: '电子行速' + pub.toLowerCase() + '箱' + type.toLowerCase() + '速' + rpm.toLowerCase() +
      '胎' + tyre.toLowerCase() + '位' + end[1].replace(/^([A-F])-([1-4])/, '$1$2').toLowerCase() + direction,
  };
}

// Grouped headers provide synonyms for the same physical cell. A second
// tyre here never creates a second catalog entry or graph node.
export function directionCell(row: KnowledgeChunk) {
  if (!isDirectionCell(row) || row.entryType !== '机型资料') return;
  const field = /^- 图表查值：(电子行速[^｜\r\n]+?)胎([^位｜\r\n]+)(位[^｜\r\n]+)｜([^｜\r\n]+)$/m.exec(row.text);
  const listed = /^- 同列胎号：([^\r\n]+)$/m.exec(row.text);
  if (!field || !listed) return;
  const tyres = listed[1].split('、').map(normalized);
  if (tyres[0] !== field[2] || tyres.some(value => !value) || new Set(tyres).size !== tyres.length) return;
  return { keys: tyres.map(value => field[1] + '胎' + value + field[3]), value: field[4] };
}

export function directionReading(query: string, row: KnowledgeChunk) {
  const cell = directionCell(row);
  const req = cell && directionRequest(query);
  if (!cell || !req || req.brand !== row.brand || !row.models?.includes(req.model) ||
      req.pub !== row.requiredManualNumber || !cell.keys.includes(req.key)) return;
  return {
    model: req.model, text: cell.value,
    condition: [req.config, '限本表列示配置和行驶方向。未标转速时不能换算。表值不能当作安全限速。'].filter(Boolean).join('。'),
  };
}
