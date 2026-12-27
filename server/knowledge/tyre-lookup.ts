import { axleBook } from './axle-chart';
import type { KnowledgeChunk } from './types';
import type { RetrievalContext } from './scope';

export type TyreField = 'outerSize' | 'outerTread' | 'pressure';

export function tyreFailure(question: string): boolean {
  // A cut in the tyre is not a request for the nominal pressure.
  if (/(?:轮胎|车胎|外胎|前胎|后胎|胎侧|胎面|胎壁|轮胎侧边)(?:上面?|边上|侧面|侧边|那里|这边|那边)?(?:有|划|破|开|割|裂|豁|拉)(?:了|着)?(?:一|两)?(?:条|个|道)?(?:大|小|长|深)?(?:豁口|裂口|口子|裂缝|裂纹)/.test(question)) return true;
  // Spoken reports often call the tyre 前轮 or 后轮. A bulge mentioned
  // after a size or pressure question must override the lookup too.
  if (/(?:[前后]轮|车轮|轮胎|胎侧|胎压|打(?:多大|多少|几个)气|充多少气)/.test(question) &&
      /(?:^|[，,；;。！？!?\n]|前轮|后轮|胎侧|轮胎)\s*(?:但是|现在|也|发现|看到|好像|已经|胎侧|侧面|上面|还有|有|出现|冒|看着|这条胎|了|一|个|大|小){0,8}(?:鼓包|起包|鼓(?:起来|了)?(?:一?个)?大?包|露(?:出)?帘线|脱层)/.test(question)) return true;
  // A pasted pressure-table question can put the size, load and edition
  // between the tyre and the damage. Check the reported clause separately.
  if (/胎压|轮胎(?:的)?(?:气压|压力)|打(?:几个|多少)气/.test(question) &&
      /(?:^|[，,；;。！？!?\n])\s*(?:但(?:是)?|还|而且|现在|发现|有点|已经|有|看着|侧面|胎侧|胎壁|这条胎|轮胎|单胎|双胎|前胎|后胎|前轮|后轮|也|在){0,4}(?:鼓包|起包|鼓(?:起|了)(?:来)?(?:一?个)?大?包|漏气|撕裂|露出帘线|脱层)/.test(question)) return true;
  return /爆胎|(?:轮胎|车胎|外胎|内胎|前胎|后胎|双胎|单胎|胎侧|胎壁|胎面)[^。！？\n]{0,10}(?:爆(?:了|开|裂)|炸了|撕裂|裂开|开裂|破裂|鼓包|脱层|露出帘线)|\b(?:tyre|tire)\s+(?:burst|blowout)\b/i.test(question);
}

/** Only classify a direct 7R lookup. Never interpret a wheel spacing, the
 * sidewall size and the maximum load per tyre as interchangeable answers. */
export function sevenRTyreField(question: string, scope: RetrievalContext): TyreField | undefined {
  const q = question.normalize('NFKC').replace(/\s+/g, '');
  if (scope.faultCodes?.length || scope.engineModel || tyreFailure(question.normalize('NFKC')) ||
      /故障|报码|报警|坏了|损坏|漏气|漏油|抖动|异响|跑偏|振动|发热|冒烟|制动|刹车|转向|行驶|还能|继续|带压|危险|怎么修|怎么换|怎么拆|分析|对比|比较|为何|为什么|原因|顺便|另外(?!一?(?:个|辆|台)(?:车|机器|拖拉机|设备))|同时/.test(q)) return;
  if (scope.brand && !/约翰迪尔|john\s*deere|^jd$|^迪尔$/i.test(scope.brand)) return;
  // A 7230R can have a different pressure table. Let a named axle
  // publication select its own edition instead of assuming OMRE579770.
  if (axleBook.test(question.normalize('NFKC'))) return;
  // "7R 210" (new series) is not "7210R" in OMRE579770.
  if (/(?:^|[^a-z0-9])7r\s*\d{3}(?![a-z0-9])/i.test(question) || /^7r\s*\d{3}$/i.test(scope.model?.trim() ?? '')) return;
  if (!/(?:^|[^a-z0-9])7(?:210|230|250|270|290|310)?r(?![a-z0-9])|OMRE579770\b/i.test(question) &&
      !/^7(?:210|230|250|270|290|310)?r$/i.test(scope.model?.trim() ?? '')) return;
  const outerSize = /(?:外侧|外边|外面的?|外层|外)的?(?:轮胎|车胎|双胎|胎)|轮胎外侧/.test(q) &&
    /规格|尺寸|型号|多大|多宽|什么胎|胎号/.test(q);
  const pressure = /胎压|充气压力|轮胎(?:的)?压力/.test(q) &&
    /轴荷|轴载|桥荷|桥(?:的)?(?:载荷|质量|重量)|基准胎压/.test(q);
  const tread = /外侧?轮距/.test(q) && /上限|最大|多宽|限值|最多|不得超过/.test(q);
  if (outerSize) return 'outerSize';
  if (pressure) return 'pressure';
  if (tread) return 'outerTread';
}

/** Index the whole J5 row family, including every eligible material and
 * load column. Never select a value from the directory itself. */
export function tyreChartField(chunk: KnowledgeChunk): TyreField | undefined {
  if (chunk.requiredManualNumber !== 'OMRE579770' || chunk.requiredManualIssue !== 'J5') return;
  const row = chunk.text.match(/^- 图表查值：([^｜\n]+)｜/m)?.[1];
  if (!row) return;
  if (row.startsWith('胎压规格') && row.includes('＋胎压轴荷')) return 'pressure';
  if (row.includes('夹式双胎') && row.includes('外轮距')) return 'outerTread';
  if (/外侧轮胎规格|外侧轮胎尺寸/.test(row)) return 'outerSize';
}

/** Select the field only. Table selectors must still match the complete
 * question, and the Router independently checks applicability and risk. */
export function tyreFieldMatches(field: TyreField, chunk: KnowledgeChunk, question: string): boolean {
  if (tyreChartField(chunk) !== field) return false;
  if (field === 'outerTread') {
    const row = chunk.text.match(/^- 图表查值：([^｜\n]+)｜/m)![1];
    const steel = /钢(?:制)?(?:后)?轮/.test(question);
    const cast = /铸(?:铁|造)?(?:后)?轮/.test(question);
    if (steel === cast || /或|还是|不确定|未确认|可能|不是|不装|没有|并非|不清楚|不带|非夹|前轮/.test(question)) return false;
    return row.includes(steel ? '钢后轮' : '铸后轮');
  }
  return true;
}

/** Narrow only a single table lookup. Unknown words keep the full set
 * of diagnostic candidates for the normal safety assessment. */
export function standaloneTyreField(text: string, scope: RetrievalContext): TyreField | undefined {
  const field = sevenRTyreField(text, scope);
  if (!field || field === 'outerSize') return;
  const rest = text.toLowerCase()
    .replace(/\b7(?:210|230|250|270|290|310)r\b|拖拉机|英文出口版|实车|随车手册|说明书|手册|原表|查表|请问|请查|多少|哪一档|的|是|为|[\s.,，。?？、:]/g, '');
  if (field === 'outerTread') {
    return /^(?:夹式|夹装|夹紧式)双胎(?:钢制?|铸铁|铸造|铸)后?轮(?:外侧?轮距(?:上限|最大值)|最大外侧?轮距)$/.test(rest) ? field : undefined;
  }
  return !rest.replace(/前轮|后轮|前胎|后胎|组|第|单胎|双胎|载荷指数|速度级别|实测|轴荷|轴载|基准胎压|胎压|[0-9/]|if|r|kg|千克|公斤|a8|b|d/g, '') ? field : undefined;
}
