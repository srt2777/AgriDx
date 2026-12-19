const transmission = /\b(commandquad\s+eco|e23|ivt(?:\s*\/\s*autopowr)?|autopowr)\b/gi;
const speedClass = /(?<![\d.])(?:40|50)\s*(?:km\s*\/\s*h\b|公里\/小时|千米\/小时)/gi;
const speedQuestion = /车速|地面速度|行驶速度|挡速|旅行速度|最低发动机转速|最低转速|至少多少转|最低要多少转/;
const tyre = /(?<![a-z\d.])(\d{3}\/\d{2}r\d{2})(?![a-z\d.])/i;

/** The J5 book has different transmissions and two speed classes. Preserve
 * the difference even for the same model, gear and tyre group. */
export function groundSpeedConfiguration(text: string) {
  const q = text.normalize('NFKC').toLowerCase();
  const names = q.match(transmission);
  const ratings = q.match(speedClass);
  if (names?.length !== 1 || ratings?.length !== 1 ||
      /没|未安装|不配|不装|不带|不含|无此|并无|未配|未装|未确认|并非|不是|不确定|不清楚|未知|不详|不明|怀疑|可能|是否|还是|或者|或|选装|拆除|卸下|拆下|\b(?:no|without|not|powrquad|autoquad|powershift|powrreverser)\b/.test(q)) return;
  const name = names[0];
  const kind = name.startsWith('command') ? 'cq' : name === 'e23' ? 'e23' : 'iv';
  if (kind !== 'iv' && /无级变速/.test(q)) return;
  const rest = q.replace(transmission, ' ').replace(speedClass, ' ');
  if (/\b(?:commandquad|eco|ivt|e23|autopowr)\b|[\d.]\s*(?:km\s*\/\s*h|mph|公里\/小时|千米\/小时)/.test(rest)) return;
  return { kind, rating: ratings[0].slice(0, 2) };
}

/** Only a complete printed-cell question may narrow the candidate pool.
 * Additional measurements, actions and symptoms go to normal diagnosis.
 * Membership of a tyre size in a group is declared on the cited card. */
export function groundSpeedSubjects(text: string): ReadonlySet<string> {
  const miss = new Set<string>();
  if (!speedQuestion.test(text)) return miss;
  const config = groundSpeedConfiguration(text);
  if (!config) return miss;
  const { kind, rating } = config;
  let q = text.normalize('NFKC').toLowerCase()
    .replace(/\bomre579770\s*j5\b|\b7(?:210|230|250|270|290|310)r\b|\bjohn\s*deere\b/g, ' ')
    .replace(/(?:整机序列号|拖拉机序列号|整机编号|整机号)\s*[:=#]?\s*(?:为|是)?\s*\d{6}(?![a-z\d._-])/g, ' ')
    .replace(transmission, ' ').replace(speedClass, ' ');
  const take = (pattern: RegExp) => {
    const found = q.match(pattern);
    if (found) q = q.replace(pattern, ' ');
    return found;
  };
  const group = take(/(?:\bg(?:roup)?|轮胎组|胎组)\s*(4[789])(?![a-z\d.])/);
  const size = group ? undefined : take(tyre);
  if (!group && !size) return miss;
  let position: string;
  if (kind === 'iv') {
    if (!take(/最低(?:发动机)?转速|至少多少转|最低要多少转/)) return miss;
    position = 'min';
  } else if (kind === 'cq') {
    const gear = take(/(?<![a-z\d.-])([a-e][1-4])(?![a-z\d.-])/);
    const direction = take(/前进|倒车|倒退|后退|反向|倒(?=[挡档])/);
    if (!direction || !gear) return miss;
    position = (direction[0] === '前进' ? 'f' : 'r') + gear[1];
  } else {
    const reverse = take(/(?<![a-z\d.-])r(1[01]|[1-9])(?![a-z\d.-])/);
    if (reverse) {
      take(/倒车|倒退|后退|反向|倒(?=[挡档])/);
      position = 'r' + reverse[1];
    } else {
      const forward = take(/前进(?:[挡档])?\s*第?\s*(2[0-3]|1\d|[1-9])(?![a-z\d.-])/);
      if (!forward) return miss;
      position = 'f' + forward[1];
    }
  }
  const other = q.replace(/拖拉机|英文出口版|随车手册|说明书|手册|原表|表列|实车配备|配备|自动无级变速箱|无级变速箱|变速箱|变速器|实车|轮胎|后胎|规格|车速|地面速度|行驶速度|挡速|旅行速度|维持|保持|需要|所需|查表|请查|查询|请问|对应|读数|数值|标注|多少|什么|版本|版|型|时|是|为|的|表|里|挡|档|[\s.,。?、:]/g, '');
  if (other) return miss;
  return new Set(['档速表型' + kind + rating, group ? '档速胎组' + group[1] : '档速胎号' + size![1],
    '档速挡位' + position]);
}
