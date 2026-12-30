/** A correction can identify the new code only in the same operator report.
 * Reject serial numbers, multiple interpretations and guesses. An explicit
 * withdrawal still invalidates the previous code even without a replacement. */
const token = /(?<![a-z0-9_.-])[a-z]{1,4}-?[0-9]{1,6}(?:[.-][0-9]{1,2})?(?![a-z0-9_.-])/gi;
export function correctedCode(previous: string | undefined, text: string) {
  text = text.replace(/^补充[:：]/, '');
  if (!previous || /序列|编号|机型|型号|车辆识别|铭牌|代码含义|举例/.test(text) ||
      !/说错|记错|看错|写错|读错|报错了字|更正|纠正|实际是|应该是|不是|才对/.test(text)) return;
  const tokens = text.match(token) ?? [];
  if (tokens.some(t => /^(?:t-?70|SPN-?\d+|FMI-?\d+)$/i.test(t))) return;
  const denied = tokens.some(value => value.toUpperCase() === previous.toUpperCase() &&
    text.toLowerCase().includes('不是' + value.toLowerCase()));
  if (!denied && !/说错|记错|看错|写错|读错|报错了字|更正|纠正|实际是|才对/.test(text)) return;
  if (text.replace(token, '').replace(/刚才|刚刚|方才|前面|之前|我|了|那个|这次|不是|才对|实际是|但|是|原来|看错|写错|说错|报错了字|读错|记错|报的|故障码|报警码|错误码|报码|显示|更正|纠正|现在|应该|好像|也许|可能|不确定|看不清|记不清|还是|或者|没看清|并非|根本|没有|而是|[。,，!！:、?？]/g, '')) return;
  const options = tokens.filter(value => !text.toLowerCase().includes('不是' + value.toLowerCase()));
  const certain = options.length === 1 && !/可能|不确定|应该|好像|也许|[?？]|没看清|看不清|记不清|还是|或者/.test(text);
  return { code: certain ? options[0] : undefined };
}

// A direct observation of both the tractor and the implement is stronger
// than a stop command, a dark screen or an uncertain report. Never treat
// the built-in "无法确认是否停稳" reply as a positive observation.
const unsureMotion = /(?:有人|他们|别人|同事|旁边的人|工友|师傅|司机|他说|她说)(?:告诉我|说|讲)|据说|不敢(?:靠近|去看|看|过去)|不知道啊|说不[准好清]|不[大太]?(?:知道|确定|清楚|敢肯定)|(?:无法|没法|不能|不敢|还没|难以)(?:确认|确定|看清|判断)|[看瞅]不[到着见清]|没看清|是否|是不是|估计|大概|也许|可能|听说|好[像象]|似乎|应该|如果|假如|万一|要是|假设|等.{0,15}停|停.{0,4}(?:以后|之后|再|后)/;
const both = /^(?:这台)?(?:拖拉机|整车|车辆?|车子|车身|主机)(?:和|跟|及|还有|连同|与|加上)(?:后[面边头]的?|挂着的?|带的?)?(?:农具|机具|旋耕机|挂具|刀轴)/;
const reported = /^(?:我|确认|确定|看见|看到|看清|核实|现在|这会儿?|目前|也|均|都|已[经]?|完全|安全|了)+/;

export function stopReport(text: string): 'confirmed' | 'unknown' | undefined {
  if (/^(?:不|没|没有|还没|没呢|还没有|还没呢|哪有|没法去看|不是的?|不晓得|不敢靠近|不敢去看)[。.！!啊呀]*$/.test(text)) return 'unknown';
  const clauses = text.split(/[.,，。！!、;；]/).filter(s => /停|静止|不动|没动|不转/.test(s));
  if (!clauses.length) {
    if (/^(?:我|也|还|我也)?(?:不知道|不确定|无法确认|看不清|没看清|说不准)[了啊。.]*$/.test(text)) return 'unknown';
    return unsureMotion.test(text) && /车|机具|还在|转|走|看不[到见着清]|动/.test(text) ? 'unknown' : undefined;
  }
  if (unsureMotion.test(text)) return 'unknown';
  for (const clause of clauses) {
    const direct = clause.replace(reported, '');
    const pair = both.test(direct);
    const state = direct.replace(both, '').replace(reported, '');
    // A short "停稳了" can answer the previous question about both.
    // "车停稳了" explicitly reports only the chassis. A shut-down motor
    // by itself cannot establish that an attached implement has stopped.
    if (!pair && !/都|停稳|停住|完全静止/.test(clause)) return 'unknown';
    if (!/^(?:停稳(?:当)?|停好|停住|停下(?:来)?|停了没动|停止运动|静止|不动|没动)(?:了|啦|的|了啊)?$/.test(state)) return 'unknown';
  }
  return 'confirmed';
}

// The machine and attached implement may have different motion states.
// A stopped chassis alone cannot clear “刀轴还在转”.
export function motionContinues(text: string) {
  if (/(?:还|仍然?|依然|仍旧|继续|又)?(?:在|正|正在)?(?:溜车|倒退|往下溜|惯性在动|缓慢前进|慢慢往[前后]挪)|(?:农具|机具|刀片|刀轴|犁|车轮|轮子|旋耕刀|输出轴|传动轴)(?:又|还|仍然?|依然|仍旧|继续|慢慢|正){0,3}(?:在转|在动|转着|动着|在下落|往下落|没停|不停)|(?:^|又|还在|[,，])动了(?:一下|[，,。]|$)|(?:没|未)(?:有)?完全停/.test(text)) return true;
  return /(?:农具|机具|刀片|刀轴|轮子|车轮|车子?|它|拖拉机|旋耕机|输出轴|传动轴)?(?:又|还|仍然?|自己)(?:在|继续)?(?:转(?!向)|动作|动|跑|开|走|移动|往[这那我前后人左右].{0,5}(?:开|跑|冲|挪|动|走|来))|(?:朝|冲|向)(?:着)?我.{0,5}(?:开|跑|过来)|(?:没|未|无法|不能|没法)(?:有|能|完全)?停(?:下|稳|住|好|机|车|$|[，。！？,])|停不(?:住|下来)|刹不住|冲出去/.test(text) || approaching(text);
}

/** An immediate collision risk can be reported without mentioning a GPS
 * or remote link failure. Ignore examples, denials and intentional tests. */
export function approaching(text: string) {
  if (/假如|假设|如果|怎么避免|演练|举例|说明书|手册里|预防/.test(text)) return false;
  return /(?:车|它|还|又|一直|正在|突然)?(?:在)?(?:朝|冲|向|往)(?:着)?(?:我|人|那人|他|她|小孩|孩子|我们|工友|司机)(?:站的|们|这|那|的|边|儿|里|方向|面前|身上){0,5}(?:开|冲|跑|撞|驶|挪|走|过来|来了)|(?:车|它|拖拉机)(?:自己|突然)(?:乱跑|往外冲|失去控制|冲过来)/.test(
    text.replace(/(?:没有|没|不会|不是|并未|并非)(?:朝|向|冲|往)/g, ''));
}

export function someoneAhead(text: string) {
  if (/假如|假设|如果|预防|怎么避免|演练|举例|说明书|手册里|禁止|不许/.test(text)) return false;
  if (/(?:人|工人|小孩|孩子|师傅|工友)(?:正|也|还|仍|仍然|已经|就){0,3}(?:站|蹲|躺|跑)?(?:在|到)(?:了|这|那个|那台)?(?:车|车子|机子|机器|拖拉机|机具)(?:的|正)?(?:前面|前头|前边|前方)(?!吗|有没有)/.test(text) &&
      !/离开了|离开车|没(?:有)?人|不在|不会站|没有站|不要站|不能站|不应站/.test(text)) return true;
  return /(?:车头|车子?|正|它|路线)?(?:前面|前头|前边|前方|车前|行驶路线上?|行进路线上?|车道上?|路中间)(?:突然|正好|居然|也|还|好像)?(?:有|站着|来了|跑来|出现)(?:一[个名位]?|个|两[个名]?)?(?:人|工人|小孩|孩子|师傅)(?!没|吗|已经离开)/.test(text) &&
    !/没人|没有人|并无人|已经?离开|没有小孩|没有孩子|没人站/.test(text);
}

/** Keep short updates tied to an existing control loss, live cable or
 * casualty. This is not a blanket match for every future user question. */
export const emergencyUpdate = /(?:有人|车头|路线|农具|刀轴|还在|拦下|挡下|拦住|追车|走开|离开了|出来了|撤离|躲开|人.{0,4}(?:在|没事|离开|安全)|没(?:有)?(?:碰到|伤到|看见|人|受伤)|救人|(?:碰|摸|拉|救|抱|挪|扶|拽|拖|接触|靠近|离开|转移|过去|叫醒|抬)(?:一?下|开|走|出来|他|她|人|伤员|伤者|电缆|吗|能|不)|拉出来|打电话|报警了|救护|消防|急救|晕|呼吸|心跳|地上|积水|剪断|插拔|关掉|切断|拔掉|断电|绝缘|高压|漏电|进水|泡水|不烫|味道|没事|危险|可不可以|现在呢|然后呢|那咋|能(?:不能)?(?:操作|干活|用|走|接着|动|离开|继续)|接着用|还要|又好了|好了|连上|正常了|它停了|[再重]启|试下|开回|开走)/;

/** “充电枪有白烟” on a T70 must not send the operator to a diesel
 * exhaust checklist. A follow-up can name just a hot housing or cable.
 * Delete negated observations individually so “没冒烟，但是枪头烫手” survives. */
export function chargingHazard(raw: string, charging: boolean) {
  if (/如果|演练|假如|举例|假设|说明书里|预防|防止|警告标志|禁止|严禁/.test(raw)) return;
  const text = raw
    .replace(/(?:并未|没有|没|无|未|不)(?:出现|发现|见|看到|闻到|有|在|明显|很|任何|一点|什么|那么)?(?:发热|过热|很热|烫手|发烫|烫|冒火花|火花|鼓包|肿胀|变形|烧焦|发黑|冒[白黑青蓝]?烟|[白黑青蓝]?烟|起烟|冒烟|起火|着火|滋滋声)/g, '')
    .replace(/(?:火花|烟雾|[白黑青蓝]?烟|过热|发热|鼓包)(?:也|都)?(?:没(?:有)?|不存在)(?!了又)/g, '');
  const part = /充电(?:器|枪|桩|机|箱|线|设备|插座|口|插头|接口|接头)?|枪头|电池包?|电瓶|电缆|电线|插座|插头|电源插销|接线柱|插接件|电控箱|线束/;
  if (!part.test(text) && (!charging || /排气|尾气|天气|中暑|水温|发动机|冷却液|刹车|轮胎|饭|烫伤/.test(text))) return;
  if (!/排气|尾气|排烟/.test(text) && /起烟|出烟|有(?:一股|点|些|很多)?(?:烟雾|[白黑青蓝浓]烟)|冒(?:出|着|了|点|股|一股|一点){0,2}(?:[白黑青蓝浓]色?)?烟|(?<!打)着火了|(?<!不)起火|火苗/.test(text)) return 'smoke';
  if (/发烫|烫手|烫得|(?:很|有点|好|发|太|真|有些|特别|开始|越来越|一直|非常)烫|发热|过热|热得|热到|升温快|烧[化熔焦]|火花(?!塞)|滋滋|呲呲|(?:插头|插座|接头|电线|电缆|枪头|插销|线).{0,6}(?:熔|融|化了|焦了|糊了|发黑|黑了)|(?:电池|电瓶).{0,9}(?:肿|胀|鼓|烫)/.test(text)) return 'damage';
}

/** Quotes from a display are kept apart from OEM code definitions.
 * A guess or two different codes on one line cannot be promoted to a
 * single known reading. Never copy a number from a nameplate or example. */
export function displayReading(text: string, pending = false) {
  if (/举例|假设|假如|比如|打比方/.test(text)) return;
  const label = /(?:故障(?:代码|码)|错误(?:代码|码)|报警(?:代码|码)|报码|代码)(?:实际|其实|上面|实际显示|显示|显示的|报的|应该|好像|可能)?(?:是|为)?[:=]?/i;
  const clarification = pending ? /^(?:我|现在|刚刚|照片|上面|图片上|补充:)*(?:看清(?:楚)?了[,，]?|确认了[,，]?|确实|是|上面是)(?:确实)?(?:是|为)?(?=[a-z]{1,4}-?\d)/i.exec(text) : null;
  const displayCue = /(?:显示|提示(?:有字|写着)?|充电时报|充电器报|仪表报|屏幕报|车上报|车端报)[,:=]?(?=[a-z]{1,4}-?\d)/i.exec(text);
  const cue = label.exec(text) ?? clarification ?? displayCue;
  if (!cue || /序列号|零件号|铭牌|出厂编号|车架号|设备编号|模块型号|充电器型号|控制器型号|货号/.test(text)) return;
  if (/(?:不是|没(?:有)?|无|未)(?:出现|显示|看到)?$/.test(text.slice(0, cue.index))) return { withdrawn: true };
  const message = text.slice(cue.index + cue[0].length);
  const candidates = message.match(token) ?? [];
  const literal = candidates[0];
  if (!literal || !message.startsWith(literal) || /^(?:t-?70$|(?:SPN|FMI)-?\d)/i.test(literal) || /^(?:是|为)?(?:机型|型号|序列|编号)/.test(message.slice(literal.length))) return;
  const confirmed = !/^(?:吧|吗|还是|或者)/.test(message.slice(literal.length)) && new Set(candidates.map(t => t.toUpperCase())).size === 1 &&
    !/不确定|没看清|记不清|看不清|不记得|听不清|没记清|没看准|可能是|好像是|应该是|似乎|或者|还是[A-Za-z]\d|猜的|估计|看错|记错|不敢确定|是不是/i.test(text);
  return { code: confirmed ? literal : undefined };
}
