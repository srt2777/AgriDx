// Parse a request for one printed tyre row. An extra suffix, negation,
// conversion request, proposed pressure or other symptom must survive
// parsing and prevent the short answer. Never infer a fit from a dimension.
export type TyreFields = { axle?: string; size?: string; tyre?: string; model?: string };
const classes: Record<string, string> = {
  标配胎: '标配胎', 普通胎: '标配胎', 标准胎: '标配胎', 常规胎: '标配胎',
  另列选装胎: '另列选装胎', 选配普通胎: '另列选装胎', 选装普通胎: '另列选装胎',
  工业胎: '工业胎', 工业轮胎: '工业胎', 工业用胎: '工业胎',
  草坪胎: '草坪胎', 草地胎: '草坪胎', 草坪轮胎: '草坪胎',
};
const pattern = new RegExp(Object.keys(classes).sort((a, b) => b.length - a.length).join('|'), 'g');

export function tyreFields(input: string, initial = true): TyreFields | undefined {
  if (!input || input.length > 224) return;
  let q = input.normalize('NFKC').toUpperCase().replace(/[×*]/g, 'X').replace(/[‐‑–—]/g, '-')
    .replace(/(?<=\d)\s*([X-])\s*(?=\d)/g, '$1').replace(/^\s*补充\s*:/, '');
  let valid = true, pressure = false;
  const fields: TyreFields = {};
  function put(key: keyof TyreFields, value: string) {
    if (fields[key] && fields[key] !== value) valid = false;
    fields[key] = value;
    return ' ';
  }
  // Remove complete labels before tokenizing the sizes. Keep the separator
  // so a missing hyphen cannot be repaired by joining arbitrary fragments.
  q = q.replace(/(?<![A-Z0-9])DF(254|304|354|404)G2-?6(?![A-Z0-9.-])/g,
    (_, id) => put('model', 'DF' + id + 'G2-6'))
    .replace(/(?<![A-Z0-9./-])(?:\d+X)?\d+(?:\.\d+)?-\d+(?:\.\d+)?(?:-\d+)?(?:\s*NHS)?(?![A-Z0-9./-])/g,
      value => put('size', value.replace(/\s/g, '')))
    .replace(/(前|后)(?:轮胎|轮|胎)(?=压)/g, '$1轮胎')
    .replace(/(前|后)(?:轮胎(?!压)|轮|胎)/g, (_, pos) => put('axle', pos + '轮'))
    .replace(/(标配|普通|选装|标准|常规|工业|工业用|工业轮|草坪|草地|草坪轮)胎(?=压)/g, '$1胎胎')
    .replace(pattern, name => put('tyre', classes[name]))
    .replace(/轮胎胎压|轮胎压|胎压|充气压力|气压|打多少气|充多少气|充几个压|打几个压|打几个气|打几个压儿|打几个风|打多大气|打多少压|充多大压/g, () => {
      pressure = true;
      return ' ';
    })
    .replace(/^\s*(?:请问|请帮我查一下|帮我查查|查一下|我想问一下|问一下|请问下)?/, ' ')
    .replace(/我这台车?|我家这台|我的车?|这台车?|东风|拖拉机|手册(?:里|上)?|表列|轮胎|胎侧(?:标的)?|规格|胎号|上面写着|上面写的|写着|写的|我用的|装的是|是|的|为|应该|需要|一般|正常|多少|多大|[啊呀呢?!.。,、\s]/g, '');
  if (!valid || q || (initial ? !pressure : !(fields.axle || fields.size || fields.tyre))) return;
  return fields;
}

// Search, the coordinator and the final citation must agree even when the
// diagnostic service is not in the call chain. Compare complete fields.
export function tyreMatches(question: string, topic: string) {
  const fields = tyreFields(question);
  if (!fields?.axle || !fields.size || !fields.tyre) return false;
  const [position, names, size] = topic.split('＋');
  return position.split('、').includes(fields.axle) && names.split('、').includes(fields.tyre) &&
    size.replace(/×/g, 'X') === fields.size;
}
