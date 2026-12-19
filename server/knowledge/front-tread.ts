/** Read a single print position, without inferring a wheel from the first
 * digit of an undocumented setting code. The service-option check separately
 * binds the axle series to the model and publication. */
export function frontTreadSubjects(text: string): ReadonlySet<string> {
  const result = new Set<string>();
  if (!/轮距/.test(text) || !/止动|挡泥板|转向限位|前轮设置|轮距表|设置表|组合码/.test(text)) return result;
  const q = text.normalize('NFKC').toLowerCase().replace(/[‐‑–]/g, '-');
  if (/不确定|不清楚|未确认|可能|并非|不是|未知|不知|没有|不带|未装|不装|不配|不含|不明|不清|不详|[或至~]|还是|大概|左右|大约|约\s*\d|以上|以下|超过|至少|不足|介于|大于|小于|[<>≤≥]|最[大小]|[后双]轮|后胎|双胎|前后|胎压|载荷|扭矩|螺栓|半径|故障|报警|干涉|怎么调|如何调|轮距差|[0-9]\s*[-–—]\s*\d|\b(?:2wd|vf|hd)\b|非(?:前|两|二|2|常规)|[0-9]\s*组|组\s*\d/.test(q)) return result;

  const sizes = [...q.matchAll(/(?<![a-z0-9.])((?:if\s*)?(?:\d{3}\s*\/\s*\d{2}|16\.9)\s*r\s*-?\s*\d{2})(?![a-z0-9.])/g)];
  if (sizes.length !== 1 || (q.match(/\d+\s*\/\s*\d+|16\.9/g) ?? []).length !== 1) return result;
  if (/(?:vf|hd|r1w?|r2|r3|r4)\b|\bif\b/.test(q.replace(sizes[0][0], ''))) return result;
  const size = sizes[0][1].replace(/[-\s]/g, '');
  const widths = [...q.matchAll(/(?<![a-z0-9.,+/-])(\d{2,4})\s*(mm\b|毫米|英寸|in\b|["″])/g)];
  if (widths.length !== 1 || (q.match(/\d\s*(?:mm\b|毫米|英寸|in\b|["″]|cm\b|米|厘米)/g) ?? []).length !== 1) return result;
  const width = widths[0];
  const unit = /mm|毫米/.test(width[2]) ? 'mm' : 'in';
  if (width[1].length !== (unit === 'mm' ? 4 : 2) || !/(?:前轮距|轮距)(?:为|是|设定|设置|档|取|:)?\s*$/.test(q.slice(0, width.index)) &&
      !/^\s*(?:的)?(?:前轮距|轮距)/.test(q.slice(width.index! + width[0].length))) return result;

  const base = /基础表|基本表|标准表|无前置机具/.test(q);
  const hitch = /前(?:置)?(?:悬挂|三点悬挂|悬挂机具)|front\s*hitch/.test(q);
  const loader = /前(?:端|置)?装载机|前装机|front\s*loader/.test(q);
  if (Number(base) + Number(hitch) + Number(loader) !== 1 ||
      /装载机|铲斗|前铲/.test(q) && !loader || /前悬挂|前置悬挂/.test(q) && !hitch) return result;
  if (loader && /[摆回转]动式?挡泥板|可转向挡泥板|枢转式?挡泥板|宽挡泥板/.test(q)) return result;
  if (/超宽|特宽|豪华|710\s*(?:mm|毫米)/.test(q)) return result;
  const tls = /\btls\s*(?:plus\b|\+)/.test(q);
  const rigid = /\bmfwd\b|机械前轮驱动/.test(q);
  if (tls === rigid || rigid && /\btls\b/.test(q)) return result;
  const angles = [...q.matchAll(/(?<![0-9.+/-])([0-9]+)\s*(?:°|度)/g)];
  if ((q.match(/\d\s*(?:°|度)/g) ?? []).length !== angles.length ||
      (tls ? angles.length > 1 || angles.length && angles[0][1] !== '9' :
        angles.length !== 1 || !/^[59]$/.test(angles[0][1]))) return result;
  if (angles.length && !/摆动(?:限位|止挡|限位角|角)?(?:为|是|:)?\s*$/.test(q.slice(0, angles[0].index)) &&
      !/^\s*(?:的)?(?:车桥)?摆动/.test(q.slice(angles[0].index! + angles[0][0].length))) return result;

  const two = /(?:两|二|(?<![\da-z])2)\s*(?:位置|位式)(?:车轮|轮辋|前轮|行)?/.test(q);
  const standard = /常规行|普通行|标准行|未标脚注行/.test(q);
  if (two && standard || /(?:三|四|五|六|七|八|十六|(?<![a-z0-9])(?:[013-9]|\d{2,}))\s*(?:位置|位式)/.test(q)) return result;
  if (two) result.add('轮距胎行两位置');
  else {
    result.add('轮距胎行单列');
    if (standard) result.add('轮距胎行常规');
  }
  const attachment = hitch ? 'h' : loader ? 'l' : '';
  result.add('轮距表型' + (tls ? 't' + attachment : (attachment || 'r') + angles[0][1]));
  result.add('轮距胎号' + size);
  result.add('轮距档' + width[1] + unit);
  return result;
}

export function matchesTreadCell(term: string, selectors: ReadonlySet<string>) {
  const field = term.toLowerCase();
  if (!field.startsWith('轮距档')) return selectors.has(field);
  if (selectors.size === 0) return false;
  return field.slice(3).split(',').some(pair => {
    const [mm, inch] = pair.split('/');
    return selectors.has('轮距档' + mm + 'mm') || selectors.has('轮距档' + inch + 'in');
  });
}
