// Wheel and ballast tables share the exact three-part selector, so a
// qualified request loads only its book, tyre and options. No load limit,
// inflation, repair or ballast recommendation is inferred from curb weight.
const pounds = /^(?:满油|满箱油|油箱加满|满箱燃油)(?:未加|无|没装|不加)配重((?:if)?\d{3}\/\d{2}r\d\d|\d{2}\.\dr\d\d)(单胎|双胎|三联胎|三胎)(无悬挂无pto|带悬挂无pto|有pto无悬挂|带悬挂和pto|仅分悬挂的无悬挂栏|仅分悬挂的带悬挂栏)(?:的)?(前轴重量|前轴重|后轴重量|后轴重|整机总重|整机重量|整车重量|总重|每马力重量|前后重量分配|前后轴占比|前后轴配比)(?:是|为)?(?:多少|多少磅|多少比例)$/;
const metric = /^(?:未加|无|没装|不加)配重(2wd|mfwd未分系列表|1500mfwd|独立连杆悬挂|ils)(powershift|ivt)?前(单胎|双胎)后(单胎|双胎|三联胎|三胎)(?:第)?(47|48)组(\d{3}\/\d{2}\/?r\d{2})(?:的)?(前轴重量|前轴重|后轴重量|后轴重|整机总重|整机重量|整车重量|总重|前后重量分配|前后轴占比|前后轴配比)(?:是|为)?(?:多少|多少公斤|多少千克|多少磅|多少比例)$/;
// 7R 210 and 7210R have separate manuals. Keep the front tyre as
// part of this series' key, even when it was printed on a prior page.
const seven = /^(?:满油|满箱油|油箱加满|满箱燃油)(?:未加|无|没装|不加)配重(1300mfwd|tlsplus|tls)(ivt(?:\/autopowr)?|autopowr|e23)前胎(\d{3}\/\d{2}r\d{2})后胎((?:if|vf)?\d{3}\/\d{2,3}r\d{2}(?:hd)?)(单胎|双胎)(?:的)?(前轴重量|前轴重|后轴重量|后轴重|整机总重|整机重量|整车重量|总重|前后重量分配|前后轴占比|前后轴配比)(?:是|为)?(?:多少|多少公斤|多少千克|多少磅|多少比例)$/;
const field = (text: string) => text.startsWith('前后') ? 's' : text.startsWith('前') ? 'f' : text.startsWith('后') ? 'r' :
  text.startsWith('每') ? 'h' : 't';
const count = (text: string) => text === '单胎' ? 1 : text === '双胎' ? 2 : 3;
const choices = ['无悬挂无pto', '带悬挂无pto', '有pto无悬挂', '带悬挂和pto', '仅分悬挂的无悬挂栏', '仅分悬挂的带悬挂栏'];

export function unballastedSubjects(question: string): Set<string> {
  const empty = new Set<string>();
  if (!question.includes('配重')) return empty;
  const normal = question.normalize('NFKC').toLowerCase().trim();
  const start = normal.search(/(?:满油|满箱油|油箱加满|满箱燃油|未加配重|无配重|没装配重|不加配重)/);
  if (start === -1) return empty;
  // The normal scope parser checks publication, market, serial and model.
  // Restrict everything else, including additional intents and negation.
  const prefix = normal.slice(0, start);
  const value = normal.slice(start).replace(/[\s,、:]/g, '').replace(/[?。!]+$/, '');
  const row = seven.exec(value);
  if (row) {
    if ((prefix.match(/\bomta\d{5}\b/g)?.length ?? 0) > 1 ||
        (prefix.match(/\b[a-z]\d\b/g)?.length ?? 0) > 1 ||
        (prefix.match(/整机序列号/g)?.length ?? 0) > 1 ||
        prefix.replace(/约翰迪尔|john\s*deere|随车手册|随车说明书|操作手册|随车|手册|说明书|北美版|欧洲版|英文出口版|出口版|版次|拖拉机|请问|请查|查一下|整机序列号\s*\d{6}\b|\bomta\d{5}\b|\b7r\s*\d{3}\b|\b[a-z]\d\b|[\s,。:]/g, '')) return empty;
    const axle = row[1] === 'tls' ? 'l' : row[1] === 'tlsplus' ? 'p' : 'm';
    const transmission = row[2] === 'e23' ? 'e23' : 'ivt';
    const code = field(row[6]);
    if ((code === 's' && /(?:公斤|千克|磅)$/.test(value)) || (code !== 's' && /比例$/.test(value))) return empty;
    return new Set(['整机表型7r' + axle + transmission + count(row[5]) + 'f' + row[3], '整机胎号' + row[4], '整机栏位wt' + code]);
  }
  if ((prefix.match(/\bom(?:ar|re)\d{6}\b/g)?.length ?? 0) > 1 ||
      (prefix.match(/\b[a-z]\d\b/g)?.length ?? 0) > 1 ||
      (prefix.match(/整机序列号/g)?.length ?? 0) > 1 ||
      prefix.replace(/约翰迪尔|john\s*deere|随车手册|随车说明书|操作手册|随车|手册|说明书|北美版|欧洲版|英文出口版|出口版|版次|拖拉机|请问|请查|查一下|整机序列号\s*\d{6}\b|\bom(?:ar|re)\d{6}\b|\b[89]\d{3}r?\b|\b[a-z]\d\b|[\s,。:]/g, '')) return empty;
  const a = pounds.exec(value);
  if (a) {
    const code = field(a[4]);
    if ((code === 's' && /磅$/.test(value)) || (code !== 's' && /比例$/.test(value))) return empty;
    return new Set(['整机表型lb' + count(a[2]), '整机胎号' + a[1], '整机栏位' + choices.indexOf(a[3]) + code]);
  }
  const b = metric.exec(value);
  if (!b || (!b[2] && b[1] !== '2wd')) return empty;
  const axle = b[1].startsWith('mfwd') ? 'mfwd' : b[1] === '1500mfwd' ? '1500' : b[1] === '2wd' ? '2wd' : 'ils';
  const code = field(b[7]);
  if ((code === 's' && /(?:公斤|千克|磅)$/.test(value)) || (code !== 's' && /比例$/.test(value))) return empty;
  const group = '整机表型kg' + axle + (b[2] ?? 'base') + count(b[3]) + count(b[4]) + 'g' + b[5];
  return new Set([group, '整机胎号' + b[6].replace('/r', 'r'), '整机栏位wt' + code]);
}

// PTO can be a printed option column in the full-tank weight chart. Only
// remove this token from the keyword risk check for the closed grammar,
// including its single missing-tyre-count question. Never alter retrieval,
// recorded observations, other hazards, or the safety level of a source.
export function weightColumnRiskText(text: string): string {
  if (!/\bpto\b/i.test(text) || !text.includes('配重')) return text;
  const hasColumn = (query: string) => [...unballastedSubjects(query)].some(key => key.startsWith('整机表型lb'));
  if (!hasColumn(text) && !hasColumn(text.replace(/(?:\d{3}\/\d{2}|\d{2}\.\d)r\d{2}/i, '$& 单胎'))) return text;
  return text.replace(/\bpto\b/gi, '选装栏');
}
