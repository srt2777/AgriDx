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

/** Identify the timing of a sound, never its cause or the condition of
 * the brakes. Another observation supplies the sound only if the driver
 * reported it on this vehicle. Don't carry a negation across a clause. */
export function brakingSound(text: string, last?: Family) {
  if (!/脚刹|刹车|制动|刹起来/.test(text)) return false;
  if (/如果|假如|假设|举例|培训|怎么预防|如何避免|原理|报警器|蜂鸣|刹车灯|制动灯|指示灯|倒车提示|[A-Za-z]{2,}[- ]?\d{3,6}\.\d/.test(text)) return false;
  if (/手册|说明书/.test(text) && !/踏板.{0,4}软|跑偏|刹不住|停不下|我(?:的|这|一踩)|还在开/.test(text)) return false;
  const direct = /(?:踩下?|踩着|踩到|踩了|一踩|每次踩|用)?(?:脚刹|刹车|制动|刹起来)(?:踏板|板|一踩|踩下去|踩下|踩|下去|以后|之后|的时候|时候|时|的|开始|会|有|就|才|听到|听见|一声|能|总是|发出|还|这个|那个|出现|了|又){0,6}(?:吱|叽|唧|嘶|咯|咔|咣|哐|嘎|滋滋|尖叫|异响|怪响|响|怪声|金属声|(?:金属)?摩擦声|(?:声音|动静)(?:刺耳|不对|特别大|好大|很大|变大|不正常|奇怪|怪|异常))/;
  for (const part of text.replace(/((?:脚刹|刹车|制动)(?:踏板|时|的时候)?)[，,](?=(?:一声|就|会|总是|只|能)?(?:听到|听见|有|咯|吱|嘎|咔|哐|发出|响|声音))/, '$1').split(/[，,。；;！？!?]|可是|但是|不过|其实是|而是/)) {
    const clause = part.replace(/\s/g, '');
    if (/(?:不是|并非|不在|没有|没|并不|不)(?:在|一|只|是|踩|踩下|踩着){0,3}(?:脚刹|刹车|制动)|(?:脚刹|刹车|制动).{0,6}(?:没|不|无).{0,3}(?:声|响|动静)|不确定|好像没|不知道|记不清|没听清|响不响|有没有|会不会|是否|是不是|没发现|从没听到|需要有|应该有|怎么会|能响吗|声音大吗|正常声音|有响声吗/.test(clause)) continue;
    if (direct.test(clause) || /(?:吱吱|异响|声音|动静|响声).{0,6}(?:一踩|踩下?|只有|只在)(?:脚刹|刹车|制动)/.test(clause)) return true;
    if (/(?:踩下?|一踩)(?:脚刹|刹车|制动)(?:踏板)?(?:就|才|会|的时候)(?:有|发出)(?:声音|动静)(?!吗|么|吧)/.test(clause)) return true;
    if (last === 'noise' && /(?:脚刹|刹车|制动)(?:踏板|的时候|时候|时)?(?:还|才|就|会){0,3}有(?:这个|那个)(?:声音|动静|响声)/.test(clause)) return true;
    if (last === 'noise' && /(?:一踩|踩下?|只在|只有)(?:脚刹|刹车|制动)(?:踏板|的时候|时候|时|才有|就有|出现|才|会|了|啊|的|那会儿|有|才出现|才会有){0,4}$/.test(clause)) return true;
  }
  return false;
}

/** Only the lever release is reported. Don't conclude that the service brakes failed. */
export function parkingLeverStuck(t: string) {
  return /(?:驻车制动(?:手柄|杆)?|手刹(?:杆|手柄)?|(?:刹车|制动)(?:手柄|拉杆))(?:一直|现在|突然|有点|怎么也|就是|还|我){0,3}(?:放不下(?:来|去)?|松不开|松不掉|放不开|卡住了?|卡死了?|无法释放|解除不了)/.test(t) &&
    !/手册|说明书|假设|假如|如果|预防|避免|不是|并非|以前|之前|修好|没说|会不会|怎么判断|能不能松|刹不住|制动失灵|制动失效/.test(t);
}

/** A wet engine area is an observation, not proof of which circuit failed.
 * Keep the clauses separate. "刹车没问题" doesn't deny a leak, and a
 * reference to oil near the engine doesn't identify engine oil. */
export function reportedEngineLeak(statement: string) {
  const t = statement.replace(/[^\S\n]/g, '');
  if (/^(?:假如|假使|假设|如果|万一|举例|例如|培训|比如|预防|如何预防|怎么防止)/.test(t)) return false;
  return t.split(/[，。,、！!？?；;\n]|但是?|可是|不过|而是/).some(part => {
    if (!/(?:发动机|柴油机|引擎)(?:舱|部位|底下|下方|下面|旁边|边上|附近|那边|这边|那块|这里|这儿|有点|开始|现在|还|也|有|往下|一直|在){0,5}(?:漏(?:机|柴)?油|渗(?:机|柴)?油|滴(?:机|柴)?油|漏了点油)/.test(part)) return false;
    if (/不是|并非|没说|没有|没发现|没看见|未发现|没再|否认|不再|未见|不会|会不会|是否|可能|不确定|怎么判断|假设|如果|防止|预防|如何避免|已解决|修好|以前|曾经|之前|手册|说明书|图示|举例|是什么意思/.test(part)) return false;
    return !/吗$/.test(part) || /(?:漏油|渗油|滴油).{0,6}(?:能|可以|还能).{0,6}(?:开|行驶|继续|用|干活|作业|启动|起动)/.test(part);
  });
}

/** A correction changes the observation used for the next question.
 * Keep the original user message available to the safety router. Accept
 * only a closed denial with no reference, action, uncertainty or new risk. */
export function differentiatedComplaint(statement: string) {
  const t = statement.replace(/[\s，。！？,、!?]/g, '');
  if (!t || t.length > 90 || /手册|说明书|参数|代码|怎么修|怎么调|换件|试车|漏油|油压|失灵|跑偏|停不住|刹不住|不太|好像|到底|是不是|可能|以前|刚才还|之前|正常吗|还正常|有时|正常了|现在又|说不清|不知道|假设|如果/.test(t)) return;
  if (/(?:不踩|没踩)(?:脚刹|刹车|制动)(?:踏板)?(?:时|的时候)?(?:也|还|一样|就|照样)(?:有异响|会响|响)/.test(t) &&
      (t.match(/刹|制动/g)?.length === 1 && !/危险|转向|浓烟|冒烟|被压|高温|[0-9a-z]/i.test(t))) return 'noise';
  const issue = t.replace(/(?:不是|并非)(?:一踩|踩下?|用)?(?:脚刹|刹车|制动)(?:时响|的问题|才响)?|(?:脚刹|刹车|制动)(?:力|效果|踏板|的时候|时)?(?:没(?:有)?(?:问题|毛病|异常|异响|声音|响)|正常|不响|听不见|听不到)/, '');
  if (issue === t || /刹|制动|转向|方向盘|踏板.*软|危险|浓烟|起火|被压|高温|[0-9a-z]/i.test(issue)) return;
  if (/(?:发动机|车子|干活|干起活|引擎|下田|下地|作业|拉犁|拉货).{0,9}(?:动力不足|没劲|没力气|无力)|(?:^|但是?|而是|就是)(?:动力不足|没劲|没力气)/.test(issue) &&
      !/没(?:有)?动力不足|不是.{0,6}(?:动力不足|没劲|无力)|不冒黑烟/.test(issue)) return 'power';
  if (clutchSound(issue) || /(?:拐弯|转弯)(?:的时候|时|才|就|会|有){0,4}(?:响|吱吱|异响|怪声|声音)/.test(issue) &&
      !/不是(?:转弯|拐弯)|没拐弯|没转弯/.test(issue)) return 'noise';
}

// A previous “停好了” is no longer current when the machine moves.
export const lostStop = /停不下(?:来)?了|怎么也停不下|完全停不住|踩到底(?:也|都)(?:停不住|没用)|(?:车|又|还在)(?:往[前后])?(?:自己)?(?:滑动|移动|溜车|溜坡|往下滑|往后溜)了?/;
export const extraSound = /^(?:现在|又|还|同时|也|有|发现|感觉|还有|我|好像){1,6}(?:异响|怪响|奇怪的声音)(?:了|啊|呢)?$/;
/** An unqualified report of a dropped tool can mean separation, not
 * just hydraulic drift. Never infer a broken pin or ask for a closer look. */
export function looseImplement(t: string, last?: Family) {
  if (/假如|如果|假设|怎么预防|没有|没掉|不会掉|没断|不是|并非|说明书|手册|慢慢|自行下沉|升起|抬起|溜下|放下/.test(t)) return false;
  return /(?:农具|机具|犁|旋耕机|耙|拖斗|挂车).{0,12}(?:脱钩|脱开|脱落|掉下去|掉下来了|掉了下来|掉了下去|掉在地上|挂接处断|挂销断)/.test(t) ||
    (last === 'lift' || last === 'suspended' || last === 'rear') &&
      /(?:挂接|连接|挂钩|销子|挂销|连接销|脱钩).{0,6}(?:断了|断开|脱开|脱落|掉了)/.test(t);
}

export const engineOff = /^(?:我|车|车子|人和车|已经|已|现在|安全){0,5}停机了$/;

export function clutchSound(t: string) {
  return /(?:踩下?|踩着|抬起|松开)?离合(?:器|踏板)?(?:松开|踩下|踏板|时|的时候|会|就|才|有|开始|出现){0,5}(?:响|咯噔|嘎吱|异响|吱吱)/.test(t) &&
    !/(?:不|不是|没有|没)(?:踩|松开|踩下)?离合|离合.{0,6}(?:不响|没响|没有响|无异响|没异响)/.test(t);
}
