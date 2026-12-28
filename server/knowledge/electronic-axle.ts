import type { KnowledgeChunk } from './types';

// Only applications with a lower limit on the cover require an explicit
// tractor serial. A tyre index, engine number or manual date cannot supply it.
const startSerial = new Map([
  ['OMAR172268', '30001'], ['OMAR177989', '40001'], ['OMAR172276', '30001'], ['OMAR189660', '50001'],
]);

const webAxles = /^(?:OMAL(?:218255|219420|219592|217706|171429)|OMAR(?:172268|177989|172276|178078|232106|224650|189660|152156|188670|183678|283044))$/;
const column = /^(?:两驱|机械前驱)?(?:前轮或后轮|前轮|后轮)?(?:第\d{2}组)?(?:斜交|子午线)?(?:单胎|双胎|三胎)?(?:IF)?\d{1,3}(?:\.\d{1,2})?L?(?:\/\d{2})?(?:-|R)\d{2}(?:\.\d)?(?:指数\d{3}|141A8\/144A8|148A82星|\d{3}A8(?:或\d{3}B)?|\d{1,2}PR|[1-4]星(?:\(R1(?:或R2|W)\))?)?$/;

export function isWebAxle(row: KnowledgeChunk) {
  const pub = row.requiredManualNumber;
  // Four books print the same revision and readings. Each edition has
  // its own model scope, chapter URL and selector under the canonical ID.
  const canonical = pub && /^(?:OMAL219420|OMAL219592|OMAL217706)$/.test(pub) ? 'OMAL218255' : pub;
  return !!pub && webAxles.test(pub) && row.sourceId === 'SRC-JD-' + pub + '-19-OMVIEW' &&
    !!row.entryId?.startsWith('KB-JD-' + canonical + '-OMV-AX-');
}

export function webAxleRequest(query: string) {
  if (query.length > 220 || !/OMA[LR]/i.test(query.normalize('NFKC'))) return;
  const q = query.normalize('NFKC').toUpperCase().trim().replace(/\s/g, '')
    .replace(/^(?:请问|请查|帮我查一下|查一下)?(?:我这台|我的|这台)?/, '').replace(/[?。!]+$/, '');
  const match = /^(?:约翰迪尔|迪尔|JOHNDEERE|JD)?(\d{4}(?:RH|R|M)?)(?:拖拉机)?(?:整机(?:序列)?号(\d{5}))?(OMA[LR]\d{6})(?:原厂)?(?:电子手册|英文电子手册)?(.{6,48}?)(?:整桥)?轴荷(?:为)?(\d{4,5})(?:KG|千克|公斤)(?:的)?(?:原表|表列|基准)?(?:胎压|充气压力)(?:是?多少|是?多大|怎么写)(?:呢|啊)?$/.exec(q);
  if (!match) return;
  const [, model, serial, pub, label, load] = match;
  if (!webAxles.test(pub) || !column.test(label)) return;
  const first = startSerial.get(pub);
  if (first ? !serial || serial < first : !!serial) return;
  return {
    brand: '约翰迪尔', model, pub, serial, config: first ? '整机号自 ' + first + ' 起' : '',
    identity: ['约翰迪尔', model, pub, serial && '整机号 ' + serial].filter(Boolean).join(' '),
    key: '电子轴压' + pub.toLowerCase() + '列' + label.toLowerCase().replace(/[()]/g, '') + '荷' + load,
  };
}

export function webAxleCell(row: KnowledgeChunk) {
  if (!isWebAxle(row) || row.entryType !== '机型资料') return;
  const field = /^- 图表查值：(电子轴压[^｜\r\n]+)｜([^｜\r\n]+)$/m.exec(row.text);
  if (field) return { keys: [field[1]], value: field[2] };
}

export function webAxleReading(query: string, row: KnowledgeChunk) {
  const cell = webAxleCell(row);
  const req = cell && webAxleRequest(query);
  if (!cell || !req || req.brand !== row.brand || !row.models?.includes(req.model) ||
      req.pub !== row.requiredManualNumber || !cell.keys.includes(req.key)) return;
  return {
    model: req.model, text: cell.value,
    condition: [req.config, '限本表规格和实测整桥轴荷。实车须另核胎侧限压、星级、车桥限载和作业修正。'].filter(Boolean).join('。'),
  };
}
