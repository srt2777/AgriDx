import type { FieldReport } from './field-observations';

const compact = (text: string) => text.normalize('NFKC').replace(/[\s,。!?、]/g, '');
const stop = /^(?:我这边|我|车子?|人和车|已经|现在|都|刚刚|刚才|安全|已){0,6}(?:停好车|停稳车|停好|停稳|停车)(?:了|啦|并停机了?|并熄火了?|熄火了?|停机了?)?/;
const purpose = /^(?:我|就是|想|要|只|能不能|能|可以|帮我|请|知道|看看|查下|查一下|查查|这个|按|那|维修){0,8}(?:手册|说明书|故障表)?(?:里|上|中)?(?:说|讲|写|列|列出|列的)?(?:怎么讲|怎么说|咋说|啥原因|有啥原因|什么原因|有哪些原因|可能原因|有啥可能原因|可能哪里出问题|有哪些可能原因)(?:了|吗|呢|啊)?$/;

export function asksIncidentCauses(question: string) {
  const text = compact(question);
  return text.length <= 60 && purpose.test(text.replace(stop, ''));
}

// The driver must have independently reported a safe stop and requested a
// documentary explanation. Never translate a request to drive, test or
// repair, a hypothetical stop, or the assistant's own instructions. Only
// the symptom label goes to retrieval. The router keeps the original turn.
export function parkedSubject(report: FieldReport | undefined, brand: string | undefined, turns: string[]) {
  if (!report || report.turns < 2 || report.observed.parked !== '已停稳' ||
      !brand || !['约翰迪尔', '东方红'].includes(brand)) return;
  const current = compact(turns.at(-1) ?? '');
  if (!asksIncidentCauses(current)) return;
  const previous = compact(turns.at(-2) ?? '');
  if (!stop.test(current) && !(report.turns >= 3 && previous && previous.replace(stop, '') === '')) return;
  const incident = turns.slice(-Math.min(report.turns, 4)).slice(0, -1).map(compact).join(' ');
  if (/还没|没有停|没停|如果|假设|是不是|没说|不是|刚才说错|可能|好像|继续开|开回|试车|试刹|联锁|高速|人受伤|被压|起火|挂车|手刹|驻车|改装|改过|报码|漏油|发热|冒烟|受伤|打滑|换车|另一个|另外一台/.test(incident)) return;
  const { motion, when, other } = report.observed;
  if (report.family === 'brakes' && brand === '东方红' && !other &&
      /(?:脚刹|刹车|制动)(?:力|效果|突然|完全|一点|也|就|已经){0,4}(?:没得用|没效果|没劲|不足|不好使|不顶用|不管用|没用|很差)/.test(incident)) return '制动力不足';
  if (report.family !== 'steering' || !motion) return;
  if (motion.includes('偏') && (when === '制动时才出现' || !when && other === '制动时曾经跑偏')) {
    return brand === '东方红' ? '制动时拖拉机跑偏' : '制动时跑偏';
  }
  if (!when && !other && ['转向沉重', '转向费力', '转向发沉'].includes(motion) &&
      !/一边|一侧|忽轻|时重|跑偏|刹车|制动|发卡|卡住|打不动|打不转|失灵/.test(incident)) return '转向沉重';
}
