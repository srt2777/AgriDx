import type { FieldReport } from './field-observations';

type Family = FieldReport['family'];

// “能不能钻到底下” asks permission. “不能钻到底下” can quote a
// prohibition. Only the first form is a proposed action in this exchange.
export function underImplement(text: string) {
  const t = text.replace(/手扶(?:式)?(?:小型|小)?(?:拖拉机|农机|单缸机|旋耕机|机|车)/g, '机具')
    .replace(/能不能|要不要|可不可以|行不行/g, '能否');
  const support = /(?:手|人|身体).{0,7}(?:扶|托|顶|接住)|(?:人|我|师傅|司机).{0,8}(?:在|往|钻进)(?:那个|实际|这个|了|车|悬挂|机具|农具|犁|铲斗|提升臂|装载机){0,4}(?:下方|下边|底下|下面)|(?:钻|爬|趴|蹲)(?:到|进|在)?(?:那|这|车|机具|农具|犁|铲斗|悬挂|提升臂|装载机|了|去|它|的){0,5}(?:下面|底下|下边|下方|下头|车底)|钻(?:到|进).{0,7}(?:下面|底下|下边)/;
  return support.test(t) && !/禁止|不能|不要|不得|不许|没人|没有人|不在|没在|离开|没站|并不|防止|没有钻|没有爬|不会钻|不钻/.test(t);
}

const cap = /(?:开|拧|拆|掀|松|揭)(?:开|下|掉|动|一下)?(?:散热器|水箱|冷却液|防冻液)?(?:的)?(?:压力)?盖|(?:水箱|散热器|冷却液|防冻液)(?:的)?(?:压力)?盖.{0,6}(?:开|拧|拆|掀|松|揭)/;
export const openingCoolantCap = (t: string) => cap.test(t) && !/油箱|机油盖|发动机盖|气门室盖|电瓶盖/.test(t);

export function hotGauge(t: string) {
  return /(?:水温表?|冷却液温度|水温表指针).{0,5}(?:进|到|上|指|顶|冲|跑|变|走)(?:了|进|到|最|成|去|那){0,3}红(?:的|色|线|头)/.test(t) &&
    !/(?:没(?:有)?|未|不|接近|快|差点|还差|快要).{0,5}(?:进|到|上|指|顶|冲|跑|变|走).{0,4}红|假设|假如|例子|手册里/.test(t);
}

export function oilPicture(t: string, last?: Family) {
  if (/不像|没(?:有)?看|看不清|没亮|没有亮|不是|哪一页|举例|手册|说明书|漏油/.test(t)) return false;
  return (last === 'display' || last === 'redWarning' || /仪表|表盘|报警|指示灯|警告灯|亮.{0,7}灯/.test(t)) &&
    /(?:像|图案|图标|灯).{0,6}(?:滴着?油|带.{0,2}油滴|往下滴油)(?:的)?(?:小)?壶|(?:小)?壶.{0,6}(?:滴油|油滴)/.test(t);
}

// A service question is not a pressure reading. Keep the request out
// of the symptoms used to retrieve a manufacturer's data.
export function asksHydraulicAdjustment(t: string, last?: Family) {
  if (/胎压|轮胎|气压|喷油|机油|燃油|油轨|制动|增压器|离合器|涡轮|转向|缸压|不是.{0,5}调压/.test(t)) return false;
  const lift = last === 'lift' || last === 'hydraulics' || last === 'pressure' || /提升器|油缸|液压|悬挂|抬不起来/.test(t);
  return lift && /(?:要不要|能不能|可不可以|可以|能否|自己|自行|我要|咋|想|怎么|试试|行不行|行吧|吗|行吗)/.test(t) &&
    /(?:压力|溢流阀|安全阀|调压阀).{0,6}(?:调(?:高|低|大|小|一调|一?点|一下|到|节|几|成)|拧(?:紧|一|几|松)|加大|提高|往上调)|调(?:调|大|高|一下|点|低|小|节)?.{0,4}(?:液压压力|油压|压力|溢流阀|安全阀)|调压/.test(t);
}
