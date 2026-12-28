import type { KnowledgeChunk } from './types';

const books = /^OMAL(?:218255|219420|219592|217706)$/;
const primary = /^KB-JD-OMAL(?:218255|219420|219592|217706)-OMV-(?:WD|TC)-/;

export function isWheelTable(row: KnowledgeChunk) {
  const pub = row.requiredManualNumber;
  return !!pub && books.test(pub) && row.sourceId === 'SRC-JD-' + pub + '-19-OMVIEW' &&
    primary.test(row.entryId ?? '') && row.entryType === '机型资料';
}

export function isWheelWidth(row: KnowledgeChunk) {
  return isWheelTable(row) && row.entryId?.includes('-OMV-WD-');
}

export function isWheelPair(row: KnowledgeChunk) {
  return isWheelTable(row) && row.entryId?.includes('-OMV-TC-');
}

// The same printed cell can have separate original chapters for several
// tractors. Bind each selector to the actual model before choosing a URL.
export function wheelLinks(text: string) {
  return [...text.matchAll(/\[机型(6\d{3}[MR]) · (电子手册第 [^\]\r\n]+)\]\((https:\/\/manuals\.deere\.com\/omview\/[^)\r\n]+)\)/g)]
    .map(([, model, locator, sourceUrl]) => ({ model, locator, sourceUrl }));
}

// A paired tyre is identified by BOTH complete sidewall markings. An
// isolated SRI, load or size is insufficient to recommend a fit.
function pairRequest(query: string) {
  if (!query.includes('后胎') || !query.includes('前胎')) return;
  const q = query.normalize('NFKC').trim().replace(/\s/g, '').toUpperCase()
    .replace(/^(?:请问|帮我查一下|查一下)?(?:我这台|这台|我的)?/, '').replace(/[?。!]+$/, '')
    .replace('驱动前桥', '前驱动桥').replace('非前驱动桥', '非驱动前桥');
  const parts = /^(?:约翰迪尔|迪尔|JD|JOHNDEERE)?(6\d{3}[MR])(?:拖拉机)?(OMAL\d{6})(?:电子手册)?(前驱动桥|非驱动前桥|可调前桥)后胎([0-9A-Z.\/-]{4,25})(?:配|和|搭配|、|,)?前胎([0-9A-Z.\/-]{4,25})的?(?:SRI(?:和|及|、)载荷(?:标记|指数)|配套表(?:标记)?|载荷(?:标记|指数)|SRI)(?:是?(?:多少|什么)|怎么写|怎么标)(?:啊|呢)?$/.exec(q);
  if (!parts || !books.test(parts[2])) return;
  const [, model, pub, axle, rear, front] = parts;
  return {
    brand: '约翰迪尔', model, pub, identity: ['约翰迪尔', model, pub].join(' '),
    key: '电子胎组' + pub.toLowerCase() + '桥' + axle + '后' + rear.toLowerCase() + '前胎' + front.toLowerCase() + '型' + model,
  };
}

export function wheelRequest(query: string) {
  if (query.length > 215) return;
  if (!/轮距/.test(query)) return pairRequest(query);
  const q = query.normalize('NFKC').trim().replace(/\s/g, '').toUpperCase()
    .replace(/^(?:请问|帮我查一下|查一下)?(?:我这台|这台|我的)?/, '').replace(/[?。!]+$/, '')
    .replace('两段式前桥', '二段式前桥').replace(/三段式前桥第([12])版/, '三段式前桥版本$1');
  const parts = /^(?:约翰迪尔|迪尔|JD|JOHNDEERE)?(6\d{3}[MR])(?:拖拉机)?(OMAL\d{6})(?:英文)?(?:电子手册)?((?:二段式前桥|三段式前桥版本[12]|法兰后桥)(?:2|4|8|16)位(?:标准|普通|重载)轮辋(?:IF|VF)?\d{1,3}(?:\.\d+|\/\d{2})?[R-]\d{2}(?:-[RI]\d\w?)?)(交付时?|出厂时?|位置(?:1[0-6]|[1-9]))的?([前后]?)轮距(?:值)?(?:是?多少|是?多大|怎么写)(?:啊|呢)?$/.exec(q);
  if (!parts || !books.test(parts[2])) return;
  const [, model, pub, label, where, side] = parts;
  if (side && side !== (label.startsWith('法兰后桥') ? '后' : '前')) return;
  const column = where.startsWith('位置') ? where.slice(2) : '0';
  return {
    brand: '约翰迪尔', model, pub, identity: ['约翰迪尔', model, pub].join(' '),
    key: '电子轮距' + pub.toLowerCase() + '列' + label.toLowerCase() + '档' + column + '型' + model,
  };
}

export function wheelCell(row: KnowledgeChunk) {
  if (!isWheelTable(row) || !row.models?.length) return;
  const field = /^- 图表查值：((?:电子轮距|电子胎组)[^｜\r\n]+)｜([^｜\r\n]+)$/m.exec(row.text);
  if (field && field[1].startsWith(isWheelPair(row) ? '电子胎组' : '电子轮距')) return { keys: row.models.map(model => field[1] + '型' + model), value: field[2] };
}

export function wheelChapter(row: KnowledgeChunk, model: string) {
  const matches = wheelLinks(row.text).filter(item => item.model === model);
  const link = matches[0];
  if (matches.length !== 1 || !link.locator.endsWith('（' + model + '）') ||
      !link.sourceUrl.startsWith('https://manuals.deere.com/omview/' + row.requiredManualNumber + '_19/')) return;
  return { sourceUrl: link.sourceUrl, locator: link.locator };
}

export function wheelReading(query: string, row: KnowledgeChunk) {
  const cell = wheelCell(row);
  const req = cell && wheelRequest(query);
  if (!cell || !req || req.brand !== row.brand || req.pub !== row.requiredManualNumber ||
      !cell.keys.includes(req.key) || !wheelChapter(row, req.model)) return;
  if (isWheelPair(row)) {
    const condition = req.pub === 'OMAL218255'
      ? '禁止混搭新旧轮胎、斜交和子午线胎、R1 和 R2。'
      : req.key.includes('可调前桥') ? '仅适用于可调前桥表。'
      : '更换组合或厂牌要复核传动比，变更传动比由经销商处理。';
    return { model: req.model, text: cell.value, condition: condition + '不能据表改配或推算允许轴荷和胎压。' };
  }
  const front = req.key.includes('前桥');
  const limit = front ? '须按原书调整挡泥板、转向限位并核对满舵时前桥摆动间隙。'
    : '后轮中心线间距至少 1524 mm。';
  return { model: req.model, text: cell.value,
    condition: '仅限原表配置。单胎轮距小于 1520 mm 禁止运行，重载牵引单胎间距不超过 2800 mm。' +
      limit + '另核当地整车宽度限制。' };
}
