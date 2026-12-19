const axles: Record<string, string> = { '100.4': '2550', '110.5': '2808', '118.5': '3012' };

/** Read the printed row and column. Left/right are column labels, never
 * machine sides. A blank superscript and an extension are different cells. */
export function rearTreadLookup(text: string) {
  const selectors = new Set<string>();
  const miss = { selectors, tableOnly: false };
  if (!/后轮(?:轮)?距|后胎轮距|双胎行距|双胎间距|挂车气制动|气制动挂车/.test(text)) return miss;
  let q = text.normalize('NFKC').toLowerCase()
    .replace(/\bomre579770\s*j5\b|\b7(?:210|230|250|270|290|310)r\b|\bjohn\s*deere\b/g, ' ')
    .replace(/(?:整机序列号|拖拉机序列号|整机编号|整机号)\s*[:=#]?\s*(?:为|是)?\s*\d{6}(?![a-z\d._-])/g, ' ');
  if (/不确定|未确认|没|未安装|不配|不装|不清|不适用|不含|否认|未带|未选|未采用|取消|不开|并无|无挂|无制动|无配重|无法|不知|未装|未配|非|不是|除外|不带|选装|可能|未知|不详|不明|还是|或者|大约|大概|前轮|前胎|内侧|外侧|安装|安全|调整|能否|可否|能不能|能用|载荷|限位|胎压|扭矩|干涉|间隙|故障|报警|轮距差|[<>≤≥~±/或至]|\d\s*[-–—]\s*\d/.test(q)) return miss;
  // Consume only a single occurrence of each field. Reject leftover sizes,
  // side labels and positions instead of trying to choose between them.
  // Only a standalone request for a cell may narrow the retrieval pool.
  // Keep the normal diagnostic and safety candidates for any other wording.
  const finish = () => {
    const other = q.replace(/拖拉机|英文出口版|随车手册|说明书|手册|原表|查表|请问|请查|后轮(?:轮)?距表?|后胎轮距表?|最小轮距|最小值|实车配备|数值|读数|标注|多少|什么|是|为|的|[\s.,。?、:]/g, '');
    return { selectors, tableOnly: !other };
  };
  const take = (pattern: RegExp) => {
    const match = q.match(pattern);
    if (match) q = q.replace(pattern, ' ');
    return match;
  };
  if (take(/挂车气制动|气制动挂车/)) {
    const option = take(/(?:内)?配重(?:方案|选项)\s*([1-5])(?![a-z0-9.])/);
    const wheel = take(/(?:铸(?:铁)?轮|钢轮)\s*dish\s*(?:in|out)\b|法兰(?:式)?车桥/);
    const size = take(/(?:胎宽|断面宽度)\s*(小于|等于)\s*800\s*(?:mm\b|毫米)/);
    if (!option || !wheel || !!size !== wheel[0].startsWith('铸') || !/最小轮距/.test(q) ||
        /[a-z0-9+-]|[钢铸]|法兰|胎宽|断面|气制动|无气|制动器|方案|选项|千克|毫米|最大/.test(q)) return miss;
    const kind = wheel[0].startsWith('法') ? 'f' : (size ? 'c' : 's') +
      (wheel[0].endsWith('in') ? 'i' : 'o') + (size ? size[1] === '小于' ? 'lt' : 'eq' : '');
    selectors.add('后距气轮' + kind);
    selectors.add('后距配重' + option[1]);
    return finish();
  }
  if (/配重|制动/.test(q)) return miss;
  if (take(/铸(?:铁)?(?:驱动)?轮后双胎行距表/)) {
    const size = take(/(?:后胎|轮胎)规格\s*(18\.4|20\.8|480|520|620|710)(?![a-z0-9.])/);
    const spacing = take(/行距\s*(20|22|30|32|34|36|38|40)\s*(?:英寸|in\b|["″])/);
    const field = take(/(?:驱动轮|双轮)栏|(110\.5|118\.5)\s*(?:英寸|in\b|["″])\s*车桥双胎轮毂加长栏/);
    if (!size || !spacing || !field || /[a-z0-9+-]|英寸|毫米|间距|行距|[钢铸]|加长|车桥|轮位|规格|单胎|轮距/.test(q)) return miss;
    selectors.add('后距行胎' + size[1]);
    selectors.add('后距行距' + spacing[1]);
    selectors.add('后距行栏' + (field[1] ?? (field[0] === '驱动轮栏' ? 'drive' : 'dual')));
    return finish();
  }
  if (take(/后双胎间距|后轮双胎间距/)) {
    const size = take(/(?:断面宽度|胎宽|断面)\s*(480|520|620|650|710)\s*(?:mm\b|毫米)/);
    if (!size || !/最小/.test(q) || /[a-bd-z0-9+-]|英寸|毫米|最大|行距|轮距|单胎|另一/.test(q)) return miss;
    selectors.add('后距间距' + size[1]);
    selectors.add('后距间距最小');
    return finish();
  }
  const wheel = take(/(钢制?|铸(?:铁|造)?)(?:驱动)?轮\s*(单|双)胎/);
  const size = take(/(?:后轮胎|后胎|轮胎)(?:规格|号|宽度?)?\s*(?:为|是|:)?\s*(18\.4|320|380|480|520|620|650|710|800)(?![a-z0-9.])/);
  if (!wheel || !size) return miss;
  const dual = wheel[2] === '双';
  const left = take(dual ? /左列(?:轮位|位置)\s*[:=]?\s*(in|out|[dglop])(?![a-z0-9])/ :
    /(?:轮位|位置)\s*[:=]?\s*(in|out|[dglop])(?![a-z0-9])/);
  const right = dual ? take(/右列(?:轮位|位置)\s*[:=]?\s*(in|out|[dfghjlmnop])(?![a-z0-9])/) : null;
  if (!left || (dual && !right)) return miss;
  const note = dual ? take(/无(?:脚注|上标)(?:栏|列)?|双胎\s*(10|15)\s*(?:英寸|in\b|["″])\s*(?:加长|延长)(?:栏|列)?/) : null;
  if (dual && !note) return miss;
  const field = take(/([左右]列)?\s*(?:(?:(2550|2808|3012)\s*(?:毫米|mm\b)|(100\.4|110\.5|118\.5)\s*(?:英寸|in\b|["″]))\s*(?:后桥|车桥|桥长)(?:的)?\s*最大|最小)轮距/);
  if (!field || !!field[1] !== dual) return miss;
  const side = !dual ? 's' : field[1] === '左列' ? 'l' : 'r';
  const axle = field[2] || axles[field[3]] || '0';
  const marker = !note?.[1] ? 'n' : note[1] === '15' ? 'a' : 'b';
  if (/[a-z0-9+-]|[左右钢铸]|单胎|双胎|轮位|位置|规格|最[大小]|长桥|短桥|轴长|车桥|脚注|上标|加长|延长|英寸|毫米/.test(q)) return miss;
  selectors.add('后距表型' + (wheel[1].startsWith('钢') ? 's' : 'c') + (dual ? 'd' : 's'));
  selectors.add('后距胎号' + size[1]);
  selectors.add('后距轮位' + left[1] + (right ? '-' + right[1] : ''));
  selectors.add('后距栏' + side + axle + marker);
  return finish();
}

export function rearTreadSubjects(text: string): ReadonlySet<string> {
  return rearTreadLookup(text).selectors;
}
