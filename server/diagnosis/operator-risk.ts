import type { FieldReport } from './field-observations';

type Family = FieldReport['family'];

/** A report of leaving is distinct from an instruction, a question or an
 * inability to escape. It never grants permission to touch or restart. */
export function reportedExit(text: string) {
  // “人离开了，农具还在上面” confirms only the person's position. A
  // second person, a denial or uncertainty must keep the danger active.
  text = text.replace(/(?:农具|机具|悬挂|犁|铲斗)还在(?:上面|半空中?|空中|高处|上边)/g, '');
  return (/(?:人|孩子|小孩|师傅|他|她|大家|工友|我们)(?:们|都|已|经|现在|安全|全|也|刚才){0,5}(?:离开|躲开|走开|撤离|出来了|到安全区)/.test(text) ||
    /^(?:都出来了|都撤离了|都到安全区了)[。！!]*$/.test(text) ||
    /^(?:我|人|大家|我们)(?:已经|都|现在){0,3}不在(?:拖拉机|农具|车子?|机具|铲斗)(?:下方|底下|下面|下边)了(?:[，,](?:能不能|可以|能|还可以)(?:下放|操作|放下|降下|放下来)了?吗?[?？。]?)?$/.test(text)) &&
    !/不确定|不知道|看不清|没法|还没|能不能|好像|可能|如果|假如|是否|是不是|提醒|请|应该|需要|还在|仍在|还留|仍有|还有|另(?:外|有|一)|(?:下面|下方|底下|车底|下边).{0,5}(?:人|工友|小孩|孩子|师傅)|出不来|被困|[?？]|(?:走开|出来|离开|撤离|到安全区)了?[吗没]/.test(text);
}

export function personBelow(t: string) {
  // In a live report the person may come *after* the location. A denial
  // about an oil leak, or a warning to somebody else, must not mask it.
  if (/(?:人|工人|师傅|小孩|孩子|家人|同事|他|她|我)(?:还|仍|仍然|正|现在|就|已经){0,3}(?:站|蹲|躺|趴|钻)?(?:在|到|进)(?:了|这|那个|那台|的)?(?:车|车子|拖拉机|农具|机具|悬挂|犁|铲斗|提升臂)(?:的)?(?:下面|下边|底下|下方|底部|底|下头)/.test(t) &&
      !/(?:没(?:有)?|无)人|(?:不|没)在|不是.{0,5}在|假设|假如|如果|演习|举例|避免|禁止|不能让|没有钻/.test(t)) return true;
  return /(?:下面|底下|下边|下方|下头|车底)(?:还|仍|仍然|正|又|也|居然|好像|可能){0,2}(?:站着|站了|站有|蹲着|躺着|趴着|有)(?:[一二两三四五12345]?[位个名]|俩)?(?:人|小孩|孩子|师傅|工人|维修工)(?!已经?离开|吗|没有|没了)/.test(t) &&
      !/假设|假如|如果|举例|怎么避免|防止|不能让|不得有/.test(t);
}

// “能不能钻到底下” asks permission. “不能钻到底下” can quote a
// prohibition. Only the first form is a proposed action in this exchange.
export function underImplement(text: string) {
  const t = text.replace(/手扶(?:式)?(?:小型|小)?(?:拖拉机|农机|单缸机|旋耕机|机|车)/g, '机具')
    .replace(/能不能|要不要|可不可以|行不行/g, '能否');
  if (personBelow(t)) return true;
  const support = /(?:手|人|身体).{0,7}(?:扶|托|顶|接住)|(?:人|我|师傅|司机).{0,8}(?:在|往|钻进)(?:那个|实际|这个|了|车|悬挂|机具|农具|犁|铲斗|提升臂|装载机){0,4}(?:下方|下边|底下|下面)|(?:钻|爬|趴|蹲)(?:到|进|在)?(?:那|这|车|机具|农具|犁|铲斗|悬挂|提升臂|装载机|了|去|它|的){0,5}(?:下面|底下|下边|下方|下头|车底)|钻(?:到|进).{0,7}(?:下面|底下|下边)/;
  return support.test(t) && !/禁止|不能|不要|不得|不许|没人|没有人|不在|没在|离开|没站|并不|防止|没有钻|没有爬|不会钻|不钻/.test(t);
}

/** Reported abnormal smells near live equipment. Match the denial to
 * its own symptom, including “没有冒烟但有异味”. */
export function electricalOdour(text: string) {
  const reported = text
    .replace(/(?:没(?:有)?|未|无|不曾|闻不到|并非)(?:发现|闻到|闻见|有)?(?:明显|任何|一股|什么)?(?:异味|怪味|刺鼻的?气味|烧塑料味)/g, '')
    .replace(/(?:异味|怪味|刺鼻的?气味|烧塑料味)(?:都|也)?(?:没(?:有)?|消失)(?!了又)/g, '');
  const burnt = reported.replace(/(?:没(?:有)?|未|无|不曾|闻不到)(?:闻到|发现)?(?:一股|什么|任何)?(?:塑料|橡胶|电线|胶皮|电缆)?(?:被)?(?:烧糊|烧焦|烧化)(?:了|的)?味道?/g, '');
  if (/(?:塑料|橡胶|电线|胶皮|电缆)(?:被)?(?:烧糊|烧焦|烧化)(?:了|的)?味道?|(?:烧糊|烧焦|烧化)(?:了|的)?(?:塑料|橡胶|胶皮|电线)味道?/.test(burnt)) return true;
  return /电池包?|电瓶|充电(?:器|枪|设备|口|桩)?|电机|电控|控制器|线束|插头|高压电|电缆/.test(reported) &&
    /异味|怪味|刺鼻的?气味|烧塑料味/.test(reported) && !/演练|说明书里|举例|假设/.test(reported);
}

// Treat electrical contact as an emergency even before a brand or powertrain
// has been identified. Neither an instruction nor a warning label is an event.
export function reportedShock(text: string) {
  const t = text.replace(/(?:没(?:有)?|未|无|不曾|并未|并非|不是)(?:人|小孩|孩子|工友|司机|我|被|发生|出现|看到|发现|已经){0,3}(?:触电|被电|电着|电到|遭电击|电击)/g, '');
  if (/假设|假如|风险评估|演练|预防|防止|如果|怎么避免|例子|举例|手册里|警示牌|安全教育|不要让/.test(t)) return false;
  return /(?:人|司机|有人|工友|小孩|孩子|我|他|她|师傅|师父|大哥|老乡|乘客)(?:刚才|现在|好像|已经|可能|突然|被|让|又|刚刚|电线|电缆|漏电的|充电枪|给){0,5}(?:触电|遭电击|电着了|电到了|电麻了|电了)(?!风险|危险|保护|演习|案例|时怎么预防)|(?:电着|电到|电伤)(?:了)?(?:人|孩子|我|他|她|工友)|(?:^|现场|刚才|刚刚|现在|突然|被)触电了|(?:被|给)电(?:了|到(?:了|人)|麻了|着了|了一下)|(?:人|工友|他|她|我)被电(?:快|伤|麻|击|救命|怎么办|怎么救|昏|$)/.test(t);
}

/** Arcing can be described without the word "electric shock". Keep the
 * emitting component next to the observation so a spark plug or a manual
 * example is not treated as an electrical emergency. */
export function electricalArcing(t: string) {
  return /(?:电线|电缆|线束|充电枪|电池|电瓶|插座|插头|接头|充电线|接线柱|配电盒)(?:这边|那边|那里|旁边|口|在|正|上|忽然|突然|刚才|有点儿?|老是|一直|还|开始|往外){0,4}(?:蹿|窜|冒|跳|打|溅|迸|闪|有|起)(?:出|着|了|起|的)?(?:电火花|火星子?|火花|电弧)(?!塞)/.test(t) &&
    !/手册|说明书|假设|如果|演练|举例|预防|避免|是否|会不会|没有发生|没有看到|未发现|怎么防止/.test(t);
}

const cap = /(?:开|拧|拆|掀|松|揭)(?:开|下|掉|动|一下)?(?:散热器|水箱|冷却液|防冻液)?(?:的)?(?:压力)?盖|(?:水箱|散热器|冷却液|防冻液)(?:的)?(?:压力)?盖.{0,6}(?:开|拧|拆|掀|松|揭)|盖子(?:我|用|拿|有|垫|毛巾|块|布|着|裹|手套){0,7}(?:拧|开|揭|松)/;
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
  const lift = last === 'lift' || last === 'hydraulics' || last === 'pressure' || /提升器|油缸|液压|悬挂|抬不起来|油压.{0,3}调[高大低小]/.test(t);
  return lift && /(?:要不要|能不能|可不可以|可以|能否|自己|自行|我要|咋|想|怎么|试试|行不行|行吧|吗|行吗)/.test(t) &&
    /(?:压力|油压|溢流阀|安全阀|调压阀).{0,6}(?:调(?:高|低|大|小|一调|一?点|一下|到|节|几|成)|拧(?:紧|一|几|松)|加大|提高|往上调)|调(?:调|大|高|一下|点|低|小|节)?.{0,4}(?:液压压力|油压|压力|溢流阀|安全阀)|调压/.test(t);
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

/** Asking to feel a damp hose is not evidence that a jet or injury
 * already occurred. Distinguish a proposed unsafe action from either. */
export function touchingLeak(text: string, last?: Family) {
  const t = text.replace(/可不可以|能不能|要不要|敢不敢/g, '能否');
  if (last !== 'leak' && last !== 'spray' && !/液压管|油管|软管|渗漏|滴油|漏油|漏点|高压油/.test(t)) return false;
  if (/别用手|不(?:要|能|可|会|敢|许|让|准|去)?(?:用手|伸手|摸|碰)|切勿|禁止|没(?:敢|有)?(?:用手|伸手|摸|碰)|不用手|不拿手|假如|举例/.test(t)) return false;
  return /(?:用手|伸手|拿手|手指|徒手|手套|手背|手掌).{0,8}(?:摸|找|试|查|探|挡|碰|摁|擦|堵|捂)|(?:我|能否|直接|想|过去|去|能|用|敢|可以)(?:用手)?(?:摸|碰|捂|堵|摁)(?:一?下|一?摸|住|那|它|这|管|接头|漏点|油管)/.test(t);
}
