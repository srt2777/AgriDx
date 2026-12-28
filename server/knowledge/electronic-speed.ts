import type { KnowledgeChunk } from './types';

const lower = new Map([
  ['OMAL153481', '265203'], ['OMAL161979', '398791'], ['OMAL162071', '398791'], ['OMAL152911', '270654'],
]);
const handbooks = /^(?:OMAL(?:171426|171429|179798|171331|153481|171299|152775|152844|152808|152760|161979|162071|152911)|OMRE71736|OMER441477|OMSU41692|OMSU41643|OMSU64779|OMSJ15763|OMSJ10032|OMSJ11436|OMSU47361|OMSU40378|OMSJ14615|OMSU31337|OMSJ23691|OMPY0146|OMSU48342|OMSJ13235|OMP72191|OMSJ10070)$/;

export function isTravelCell(row: KnowledgeChunk) {
  const pub = row.requiredManualNumber;
  const primary = pub === 'OMSJ10032' ? 'OMSU41643' : 'OMSU41692';
  const shared = pub && /^(?:OMSJ15763|OMSJ11436|OMSJ14615|OMSJ10032)$/.test(pub);
  return !!pub && handbooks.test(pub) && row.sourceId === 'SRC-JD-' + pub + '-19-OMVIEW' &&
    (!!row.entryId?.startsWith('KB-JD-' + pub + '-OMV-GS-') ||
      !!shared && !!row.entryId?.startsWith('KB-JD-' + primary + '-OMV-GS-'));
}

// Every value is scoped to the printed transmission, rolling equipment
// and gear. A speed question with another issue or a changed configuration
// belongs to the normal diagnostic path.
export function travelRequest(query: string) {
  if (query.length > 250 || !/(?:车速|时速)/.test(query)) return;
  const q = query.normalize('NFKC').toUpperCase().trim().replace(/\s/g, '')
    .replace(/^(?:请问|请查|帮我查一下|查一下)?(?:我这台|我的|这台)?/, '')
    .replace(/[?。!]+$/, '').replace(/档/g, '挡').replace(/转每分(?:钟)?|转\/分(?:钟)?/g, 'RPM');
  if (q.includes('OMER441477')) {
    const orchard = /^(?:约翰迪尔|迪尔|JOHNDEERE|JD)?(5\d{3}G[LVNF])(?:拖拉机)?(OMER441477)(?:原厂)?(?:英文)?(?:电子手册)?((?:NEF|F5C)?(?:12\/12|24\/24|24\/12)(?:[24]WD)?SRI\d{3}MM2[23]00RPM)((?:III|II|I)[1-4](?:HI|LO)?挡|最大倒车)(?:的)?(?:理论|表列)?(?:时速|车速)(?:是?多少|是?多大|怎么写)(?:呢|啊)?$/.exec(q);
    if (!orchard) return;
    const [, model, pub, column, gear] = orchard;
    return {
      brand: '约翰迪尔', model, pub, serial: undefined, config: '',
      identity: ['约翰迪尔', model, pub].join(' '),
      key: '电子车速' + pub.toLowerCase() + '列' + column.toLowerCase() + '挡' + gear.toLowerCase().replace(/挡$/, ''),
    };
  }
  if (/(?:OMSU31337|OMSJ23691|OMPY0146|OMSU48342|OMSJ13235|OMP72191|OMSJ10070)/.test(q)) {
    const variant = /^(?:约翰迪尔|迪尔|JOHNDEERE|JD)?(5\d{3}(?:HC|E[HL]?|S)?)(?:拖拉机)?(OMSU31337|OMSJ23691|OMPY0146|OMSU48342|OMSJ13235|OMP72191|OMSJ10070)(?:原厂)?(?:英文)?(?:电子手册)?([A-Z0-9./+前胎标准爬行-]{5,68}后胎2[134]00RPM(?:前进|倒车))([A-D](?:[1-4]|R[1-4]?)|R[1-4])挡(?:的)?(?:理论|表列)?(?:时速|车速)(?:是?多少|是?多大|怎么写)(?:呢|啊)?$/.exec(q);
    if (!variant) return;
    const [, model, pub, column, gear] = variant;
    return {
      brand: '约翰迪尔', model, pub, serial: undefined, config: '',
      identity: ['约翰迪尔', model, pub].join(' '),
      key: '电子车速' + pub.toLowerCase() + '列' + column.toLowerCase() + '挡' + gear.toLowerCase(),
    };
  }
  if (/OMS[UJ]\d{5}/.test(q)) {
    const compact = /^(?:约翰迪尔|迪尔|JOHNDEERE|JD)?([56]\d{3}(?:EL?|MH?|ML|R))(?:拖拉机)?(?:整机(?:序列)?号(\d{6}))?(OMS[UJ]\d{5})(?:原厂)?(?:英文)?(?:电子手册)?([A-Z0-9/.-]{8,58}后胎(?:\d{4}RPM)?(?:前进|倒车)(?:低|高|爬行|高速爬行)?)([A-Z0-9]{2,10})挡(?:的)?(?:理论|表列)?(?:时速|车速)(?:是?多少|是?多大|怎么写)(?:呢|啊)?$/.exec(q);
    if (!compact) return;
    const [, model, serial, pub, column, gear] = compact;
    if (!handbooks.test(pub) || (pub === 'OMSU64779' ? !serial || serial < '070000' : !!serial)) return;
    return {
      brand: '约翰迪尔', model, pub, serial, config: pub === 'OMSU64779' ? '整机号自 070000 起' : '',
      identity: ['约翰迪尔', model, pub, serial && '整机号 ' + serial].filter(Boolean).join(' '),
      key: '电子车速' + pub.toLowerCase() + '列' + column.toLowerCase() + '挡' + gear.toLowerCase(),
    };
  }
  const match = /^(?:约翰迪尔|迪尔|JOHNDEERE|JD)?(\d{4}(?:SE|S|L)?)(?:拖拉机)?(?:整机(?:序列)?号(\d{6}))?(OM(?:AL\d{6}|RE\d{5}))(?:原厂)?(?:英文)?(?:电子手册)?([A-Z0-9、/+().-]{6,60}(?:KM\/H版)?[A-Z0-9/().-]{3,28}轮胎(?:差速比\d{2}\/\d{1,2})?\d{4}RPM)(普通|(?:高速|标准)?爬行)([A-F])[- ]?(R[1-4]?|[1-4])挡?(?:的)?(?:理论|表列|估计)?(?:车速|时速)(?:是?多少|是?多大|怎么写)(?:呢|啊)?$/.exec(q);
  if (!match) return;
  const [, token, serial, pub, label, state, range, gear] = match;
  if (!handbooks.test(pub)) return;
  const first = lower.get(pub);
  if (first ? !serial || serial < first : !!serial) return;
  const model = token.replace(/SE$/, ' SE');
  return {
    brand: '约翰迪尔', model, pub, serial, config: first ? '整机号自 ' + first + ' 起' : '',
    identity: ['约翰迪尔', model, pub, serial && '整机号 ' + serial].filter(Boolean).join(' '),
    key: '电子车速' + pub.toLowerCase() + '列' + label.toLowerCase().replace(/[、()]/g, '') +
      '挡' + state + (range + gear).toLowerCase(),
  };
}

export function travelCell(row: KnowledgeChunk) {
  if (!isTravelCell(row) || row.entryType !== '机型资料') return;
  const field = /^- 图表查值：(电子车速[^｜\r\n]+)｜([^｜\r\n]+)$/m.exec(row.text);
  if (field) return { keys: [field[1]], value: field[2] };
}

export function travelReading(query: string, row: KnowledgeChunk) {
  const cell = travelCell(row);
  const req = cell && travelRequest(query);
  if (!cell || !req || req.brand !== row.brand || !row.models?.includes(req.model) ||
      req.pub !== row.requiredManualNumber || !cell.keys.includes(req.key)) return;
  return {
    model: req.model, text: cell.value,
    condition: [/^(?:OMS[UJ]|OMP)/.test(req.pub) ? row.scopeBoundary?.split('\n').at(-1)?.split('。')[0] : req.config, '限所列挡位、轮胎及原配条件。实测随负载、胎压和打滑变化，不能据此确定安全限速。'].filter(Boolean).join('。'),
  };
}
