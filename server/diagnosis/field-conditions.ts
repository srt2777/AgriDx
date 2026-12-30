import { emptyLiftAnswer, hitchObservation, implementRemoved, slowLinkage, slowerHitchDirection, starterFreeSpin, unloadedLift } from '../knowledge/operator-language';
import { spokenIncident, spokenSymptom, captureSpoken } from './spoken-field';
import { looseImplement, reportedShock, underImplement } from './operator-risk';
import { risingCoolantGauge } from '../../shared/coolant-observation';
import type { FieldReport } from './field-observations';

type Family = FieldReport['family'];
const rotating = /(?:旋耕刀|旋耕机|刀轴|传动轴|输出轴|转的那根轴|(?:后面|后边|后头|车后)(?:那根|那个|的)?轴|万向节)/;
const person = /人|衣服|衣裳|袖子|衣袖|袖口|裤脚|裤腿|头发|手臂|胳膊|腿|手套|衣角|师傅|司机|我爸|我妈|大爷|同事|工友/;
const caught = /卷住|缠住|缠上|缠着|缠了|裹住|裹着|卷入|卷进|绞住|绞进|绞到|卡住了|被卷|卷到|卷着|被缠/;
const implement = /农具|机具|犁|旋耕机|悬挂|铲斗|提升臂|装载机/;
const noIncident = /(?:防止|避免|预防|怎样防护|防护要求|假如|如果|万一|演习|培训|警示标|什么意思|怎么办才不会)/;
const loadContrast = /(?:空(?:的|着|载)|(?:不|没|没有)(?:挂|带)(?:犁|东西|农具)).{0,5}(?<![不没])(?:能|可以|正常|没事).{0,10}(?:带|挂|加).{0,9}(?:不行|上不|起不|抬不|提不|升不|慢)/;
// Keep the action and its object together. A shaking steering wheel, an
// engine losing power or a rising gauge isn't a report of hitch movement.
const liftPart = /提升器|提升臂|悬挂|后提升|铲斗|农具|机具|犁|液压|装载机|后(?:头|边|面).{0,6}(?:挂|架子|家伙|抬|举|提起)/;
const liftStroke = /抬|举|提起|提犁|提升|向上提|往上提|边升|升起|升上|往上|升到|升的?时候|上升|升降/;
const liftShakes = /抖|哆嗦|颤|一蹦一蹦|一跳一跳|一窜一窜|忽上忽下|一顿一顿|一冲一冲/;
const withoutLoad = /挂不挂|带不带|不管(?:是)?空着|空(?:着|载).{0,3}(?:也|都)|(?:没|不)(?:带|挂)(?:犁|农具|东西)?.{0,2}也/;
const cannotRaise = /抬不(?:动|起)|升不起|提不起|不往上(?:走|升|抬)|没(?:有)?反应|一点.{0,2}不动|完全不动/;
// Compare working temperature independently of implement load. An
// unloaded failure does not establish that the implement was too heavy.
function warmLiftLoss(t: string) {
  return t.length < 100 && /(?:冷车|凉车|冷机)(?:的?时候|那会儿?|时|还|可以|也|就|正常){0,4}(?:能|可以)(?:正常)?(?:抬|提|举|升)(?:动|起来|上去|起|得起来)?(?:但|可|一|后来|等到|车){0,3}(?:热了|热车|热机)(?:以?后|之后|就|却|再|基本|完全|的?时候|时){0,5}(?:抬|提|举|升)不(?:起来?|动|上去)/.test(t) &&
    !/不是|假如|如果|好像|不确定|听说|别人|怎么试|手册|说明书|车速|转速|车窗|踏板|油门|离合器/.test(t);
}

const attachedOnly = /^(?:只在|只有|就|得)(?:挂|带)(?:上|着)?(?:农具|机具|犁子?|东西)(?:后|的?时候|才|才会|时)?(?:这样|那样|抬不起来|升不起来)?$/;

function alsoWithoutLoad(t: string) {
  return /^(?:我记得|当时|刚才)?(?:空着|空载|空车|(?:不|没|没有)(?:挂|带)(?:上|着)?(?:农具|机具|犁子?|东西))(?:的时候|时)?(?:也|还是|照样)(?:这样|那样|一样|如此|不行)(?:的|啊|了)?$/.test(t);
}

function shakingOnLift(t: string, last?: Family) {
  if (/(?:没(?:有)?|不再|不|并非|不是)(?:发|在|会|再)?(?:抖|颤|哆嗦|一跳一跳)|方向盘|把手|车身|怠速|手抖|发动机抖|座椅|转速|水温|仪表/.test(t)) return false;
  return liftShakes.test(t) && (liftPart.test(t) || /(?:抬|举)到一半|提升(?:中|时|过程|的?时候)|一抬(?:起来)?就|农具.*边升/.test(t) || last === 'lift' || last === 'rear' || last === 'hydraulics') &&
    (liftStroke.test(t) || last === 'lift' && /一蹦一蹦|一跳一跳|一窜一窜|忽上忽下|一顿一顿/.test(t));
}

function continuesInNeutral(t: string, last?: Family) {
  if (/车速|发动机|转速|档位|挡位|水温|指针|仪表|油门|(?:不再|不会|并没|没有|没再)(?:一直|继续|再|往上|还在)*[升走抬举动]|能停住|就停了|没再动|已经停了/.test(t)) return false;
  return (liftPart.test(t) || last === 'lift' || last === 'suspended') &&
    /(?:回(?:到|了)?中(?:位|立|间)?|中立位?|中位).{0,14}(?:不停|停不住|停不下|往上(?:走|升|抬|跑|动)|(?:还[在要]?|继续|一直|照样)(?:升|抬|上升|举|动))/.test(t);
}

const noLift = /升不|提不|抬不|举不|放不|不升|没法升|往上起|升降|抬起|下沉/;
const lightSteering = /(?:转向|方向盘?|打方向)(?:一直|还|也|很|都|倒是|照样|挺|没觉得){0,4}(?:轻|好打|灵活|正常|不沉|没变重)/;
const steeringHeavy = /(?<!安装)(?:转向|打方向|方向盘?|转弯)(?:盘|现在|好|打着|左右|打起来|打过去|的时候|有时|一下|忽|一会儿?|轻|时|发|也|变|特别|挺|就|突然|很|有点儿?|那个|太|觉得|咋说呢|就是){0,8}(?:沉|重(?!要|新|复|装)|发卡|卡住|费力|费劲)/;
const noSteeringIssue = /(?:没(?:有)?|不|不会|从来不)(?:发|变|觉得|算|怎么)?(?:重|沉|费力|费劲)|方向(?:灯|指示器)|旋转方向/;
const unsupportedLoad = /(?:只靠|光靠|就靠|单靠|单用|光用|只用)(?:液压(?:系统|缸)?|油缸|提升器|千斤顶)(?:撑|托|顶|吊|支承|支撑)/;
const slip = /(?:轮子|驱动轮|后轮|轱辘|车轮).{0,6}(?:挠地|刨土|空转)/;
const hot = /(?:水温|冷却液温度)(?:也|还|又|一直|就|都|偏|变|时|特别|很|太|老是|有点|过){0,4}高(?:了|啊|呀|咋办|怎么回事|怎么办|得很|[，。]|$)/;
const partGuess = /(?:是|会不会|换|怀疑|可能).{0,6}(?:油泵|供油|喷油器|喷油嘴|差速器|离合器|滤芯|电瓶|起动机|马达|变速箱|液压泵|水泵|节温器)/;
const askSummary = /^(?:说的|你|这个|那|到底|具体|我想|你给我|能|先|能不能|接下来|帮我|把|那你|现在|再|就是|想|请|麻烦|所以|就|应该|让我|要我|给我|可能的|知道){0,10}(?:是啥问题|是什么问题|什么情况|有啥可能|原因有哪些|要干什么|干什么|该怎么做|先查哪个方面|先排查哪边|先查啥|从哪里查|情况跟我说一下|大概说说|怎么跟师傅说|怎么跟维修工说|怎么报修|总结一下)(?:啊|呀|吗|呢|吧)*$/;
const describeForRepair = /^(?:那|这个时候|这种情况|我|现在|该|应该|要|得|需要|可以|你说|帮我){0,7}(?:咋|怎么|如何)(?:样)?(?:给|跟|和|向|对)(?:维修|修车|修理|售后)?(?:的|的师傅|师傅|工|人员|站)(?:报修|讲|描述|说明|说|讲清楚|说清楚)(?:啊|呢|呀|才好|好)?$/;
const summary = (t: string) => askSummary.test(t) || describeForRepair.test(t) || partGuess.test(t) && /是不是|会不会|怀疑|可能|坏了[呢吗没]|要不要换/.test(t);
const speedDefinition = /^(?:能不能|先|告诉我|什么叫|那|这|那个|你|刚刚?|说的|发动机|这个|指的|的|刚才|请问){0,8}转速(?:是啥(?:意思)?|是什么|什么意思|看哪个表|你说的是啥)(?:啊|呢|呀)?$|^(?:能不能|请|先|给我|告诉我){0,4}什么叫(?:发动机)?转速[啊呀呢]?$/;

// The operator often names the falling attachment and the bystander in
// separate clauses, without knowing whether anyone has been injured.
function personBelowFallingLoad(t: string, last?: Family) {
  const below = /(?:人|师傅|司机|同事|工友|我爸|小孩|孩子|家人|我|他|她)(?:刚才|还|正|现在|就|也){0,3}(?:站|蹲|躺|趴|钻)?(?:在|到|进)(?:了|车|车子|农具|机具|犁|铲斗|它|那东西){0,3}(?:下面|下边|底下|下方|车下|车底|下头)|(?:下面|下边|底下|下方|车下|车底|下头)(?:还|正|就)?(?:站着|躺着|蹲着|有)(?:一[个位]?|个|两[个名])?(?:人|小孩|孩子|师傅|工友)/;
  if (!below.test(t) || /(?:没(?:有)?|无)人|已(?:经)?(?:出来|离开|躲开)|没(?:有)?(?:掉|落|砸|滑|降|塌|垮)|没(?:有)?在|不是.{0,4}在|不在|演练|差点|险些|电影|例子/.test(t)) return false;
  return /(?:掉|落|砸|滑|降|塌|垮)(?:了)?(?:下(?:来|去|了)|下来?了)|突然(?:下落|下沉|坠落)|掉了下来|失控下落/.test(t) &&
    (last === 'suspended' || last === 'lift' || implement.test(t) || /那东西|那个东西|架子|家伙|后面|后头|车(?:下|底)|千斤顶|吊臂|重物/.test(t));
}

function starterStillRunning(t: string) {
  const released = /(?:打着(?:火)?|着(?:了)?车|发动机(?:已经|都|已)?(?:着了|起动|启动)|[启起]动(?:以|之)?后|[启起]动完|(?:钥匙|开关|按钮)(?:都|已经|已|也)?(?:松开|放开|回位|弹回|松了|拔了)|(?:松开|放开|松了)(?:了)?(?:[启起]动)?(?:开关|按钮|钥匙))/;
  return released.test(t) && /(?:[启起]动机|(?:[启起]动)?马达)(?:都|却|怎么|咋|还|一直|仍然|仍|老是|继续|不停|在){1,6}(?:转|响|空转|带转|运转|啮合)|(?:[启起]动机|(?:[启起]动)?马达)(?:就是|还|一直)?(?:停不下|不停|不脱开|不回位|不停止)/.test(t) &&
    !/液压马达|风扇马达|差点|演练|假设|没(?:有)?(?:打着|着车|[启起]动)|还没(?:有)?松|没(?:有)?(?:松开|放开|回位)|正常吗.{0,3}如果/.test(t) && !noIncident.test(t);
}

const ploughLoad = /(?:放(?:下|落)(?:了)?(?:农具|犁|犁头)|犁(?:头|铧)?(?:一)?(?:入土|下地|落地)|下犁|挂着犁|拉犁)/;

function workStall(t: string) {
  return !noIncident.test(t) && !/(?:怎么|不要|主动|防止|避免|正常|差点|快要|没有|没|不会|不是|从未|不再).{0,4}(?:熄火|憋灭|憋熄|憋停)|钥匙|熄火开关|报警灯|熄火拉线/.test(t) &&
    (ploughLoad.test(t) && /(?:就|老是|总是|突然|直接|马上)?(?:憋(?:灭|熄|停)|熄火了)/.test(t) ||
      /(?:跑着跑着|走着走着|行驶中|开着开着|干着干着)(?:老是|就|总|突然|又|自己|给|直接){0,3}(?:憋(?:熄火?|灭|停)|熄火|灭车)/.test(t));
}

/** Preserve a report of immediate danger even when the question ends in “能不能…”. */
export function hazardFromReport(t: string, last?: Family, engineLeak = false): Family | undefined {
  // Prioritize a trapped person even if the same sentence describes a fault.
  if (reportedShock(t) || last === 'shock' &&
      /拉他|拉她|拉人|拉开|拉走|去救|触摸|摸|碰|抱|靠近|伤员|受伤|断电|拔掉|切断|断开|绝缘|积水|电缆|电线|没事|晕|呼吸|救护|已经停机|报警|救人|还能动|没(?:有)?反应|电源|拖走|拽走|救他|救她|拉出来|叫不醒|不动了/.test(t)) return 'shock';
  const jammedHand = /(?<![扳扶把抓拉])(?:手指头?|手掌|手腕|胳膊|手)(?:刚刚|刚才|现在|已经|被|在|给|正|让){0,3}(?:伸进(?:去了|去了之后|了|去|去后|去就)?(?:拔草|清草|扯草|捡东西|清理)?|塞进(?:了|去)?|钻进(?:了|去)?)?(?:割台|滚筒|刀轴|皮带|机器|机具|里面)?(?:被|给|让|一直)?(?:卡住|压住|夹住|夹着|拔不出|出不来|抽不出)(?:了|着|啦|来)?(?!的是|开关|手柄)/;
  if (jammedHand.test(t) && !noIncident.test(t) && !/差点|险些|没(?:有)?被|从未|并未|不要用手|用手卡住|用手压住|没说|说的是|预演|举例|假设|警示|怎么避免|怕.{0,3}手/.test(t)) return 'crush';
  const body = /(?:人|小孩|司机|他|她|我|师傅|家人|手指|胳膊|脚|腿)(?:被|让|给|叫|遭|已|又|还|在|正|突然|已经|压在|拖拉机|旋耕机|机具|小四轮|农具|机器|机子|车轮|车底|下面|底下|下边|车|铲斗|轮胎|悬挂){0,5}(?:压住|夹住|挤住|碾伤|压伤|夹伤|压着|压在)/;
  const crushed = /(?:压|夹|挤|碾)(?:住|着|到|伤|在|了){1,3}(?:一[个位])?(?:人|我|小孩|司机|师傅|他|她|家人|手臂|胳膊|大腿|腿|脚|手指)|(?:有人|人被|人|我被)(?:被)?(?:压|夹|挤|碾)(?:在|住|着|伤|了)/;
  const nearCrush = /差点|险些|避免|防止|如何预防|能不能|会不会|培训|演习|假设|如果|万一|假如|举例|模拟|标志|手册|说明书/.test(t);
  if ((crushed.test(t) || body.test(t)) && !/(?:压住|压着|压在)(?:接合杆|操纵杆|开关|手柄|踏板|离合器|刹车|油门|按钮|杆子|分配器)|(?:没(?:有)?|未|无人|并非|不会|没(?:有)?人|不是)(?:被|让|给)?(?:被|车|机具|小四轮|农具|机器|机子|拖拉机|旋耕机)?(?:压|夹|挤|碾)|幸好没|没被|已经脱险/.test(t)) {
    if (!nearCrush || /现在|正在|救命|已受伤|刚才|已经被/.test(t)) return 'crush';
    if (/如果|假如|万一/.test(t)) return 'crushQuestion';
  }
  if (personBelowFallingLoad(t, last)) {
    if (!nearCrush || /现在|正在|救命|刚才|刚刚|已经|还在|有个人/.test(t) && !noIncident.test(t)) return 'crush';
    if (/假如|如果|万一/.test(t)) return 'crushQuestion';
  }
  if (last === 'crush' && /人|车底|挪|倒|抬|拉|扒|升|拖|救|伤|压|夹|疼|血|停机|熄火|关掉|停了|停稳|报警|报了|打了|没事|还行|怎么办|咋办|不动|呼吸|脱困/.test(t)) return last;
  if (/(?:刹车|制动)灯.{0,4}(?:不亮|没亮)/.test(t) && /(?:刹车|制动)(?:没有|没|并没|未)(?:失灵|失效|问题)/.test(t) &&
      !/踩到底|踩不住|刹不|跑偏|停不下|拖不住/.test(t)) return 'brakeLamp';
  if (/^(?:车上|拖拉机|我的车|车|后面)?(?:刹车|制动)灯(?:不亮|没亮|坏了|不亮了)(?:(?:但是|但|可|不过)?(?:刹车|制动)(?:没问题|正常|好使|没事))?$/.test(t)) return 'brakeLamp';
  if (/^(?:如果|假如|万一).{0,12}(?:卷到人|卷入人|我被?(?:卷|绞)(?:进|入)|有人.{0,12}卷入|人被.{0,12}(?:缠住|卷进|卷入))/.test(t) &&
      !/刚才|现在|正在|已经|救命/.test(t)) return 'rescueQuestion';
  // In a short emergency the operator may omit 我 or 人 entirely.
  // Do not confuse 手册、手柄 or 手扶拖拉机 with a hand in the shaft.
  const handCaught = /手(?:指头?|掌|腕)?(?:刚刚|刚才|已经|现在|正)?(?:被|让|给)?(?:传动轴|万向节|动力输出轴|刀轴|皮带|机器|旋耕机)?(?:卷|绞|缠|裹)(?:住|进|入|到|上)|(?:卷|绞|缠|裹)(?:住|进|入|到)(?:了)?(?:我的|他的|她的)?(?:左|右|两只)?手(?!扶|册|柄|把|刹|动|绳|摇|轮)/.test(t);
  const activeHand = !/^(?:手册|说明书|规程|培训|安全标识)/.test(t) ||
    /现在|刚才|刚刚|正在|救命|受伤|我的手|(?:卷|绞|缠|裹)(?:住|进|入|到).{0,8}了(?:怎么办|咋办|怎么救|快救|救命|$)/.test(t);
  if (activeHand && handCaught && !noIncident.test(t) && !/差点|险些|未被|没被|未(?:卷|绞|缠)|没有被|没(?:有)?(?:卷|绞|缠)|演练|举例|说的是|用手(?:卷|缠)|手(?:卷|缠)(?:上|住)(?:草|绳|胶带)/.test(t)) return 'entrapment';
  if (/^(?:手册|说明书|规程|培训|安全标识)/.test(t) && !/刚刚|刚才|现在|已经|正在/.test(t)) return;
  // A terse report may name a casualty without a pronoun or a PTO.
  // Keep the emergency independent of the preceding topic or machine.
  // Negation belongs to the particular catch, not to the rest of
  // the report. “没卷到人，另一边有人被卷进去” is still a rescue.
  const reportedCatch = t.replace(/(?:并没(?:有)?|没(?:有)?|未(?:曾)?|不是|并非|无|不会|没有发生|不曾)(?:再|真|真的|实际|直接)?(?:绞|卷|缠)(?:住|到|进)(?:了)?(?:一个|个)?人/g, ' ');
  if (/(?:人|工友|师傅|司机|同事)(?:已经|现在|刚才|刚|正)?(?:被|叫|让|给)(?:传动轴|机器|刀轴|皮带|转轴|轴|农具|旋耕机)?(?:卷|绞|缠)(?:进|入|住|上|到)|(?:绞|卷|缠)(?:住|到|进)(?:了)?(?:一个|个)?人/.test(reportedCatch) &&
      !noIncident.test(t) && !/差点|险些|没(?:有)?人|并非人|(?:并)?不是人|谁也没|没人|无人|演练|举例|例子|电影|新闻|视频里|故事|假设|会不会|担心|怎么防/.test(t)) return 'entrapment';
  // A short first-person emergency can interrupt a manual lookup. It need
  // not repeat the shaft name. Exclude reports of a near miss or an exercise.
  if (/(?:我|他|她|有人|工友|师傅|司机)(?:自己|的?手臂?|的?腿|的?衣服|的?袖子)?(?:已经|现在|刚刚|刚才|正在)?(?:被|给)?(?:卷|绞)(?:进去了|进来了|进去了?怎么办|进了|入了|住了)/.test(t) &&
      !noIncident.test(t) && !/差点|险些|没被|并没|没人|救援演练|不是我|说的是|举例|草|绳|秸秆/.test(t)) return 'entrapment';
  // Contact with battery acid needs immediate irrigation. A question
  // about an observation window (“电眼”) does not describe an exposure.
  const acid = /(?:电瓶|蓄电池)(?:里|的|里的)?(?:硫酸|电解液|酸液|水|液体|酸)|电解液|(?:电池|电瓶)里的水/;
  const touched = /(?:溅|喷|甩|流|滴|迸|呲|弄|洒|撒|进|碰|沾|入).{0,6}(?:眼睛?|眼里|脸|皮肤|胳膊|手背|手上)|(?:眼睛?|皮肤|脸上|手上|手背|胳膊).{0,8}(?:溅|进了?|喷|沾|滴|碰到|洒|弄到)/;
  if (acid.test(t) && touched.test(t) &&
      !/差点|险些|幸好|(?:没(?:有)?|未|并非|不)(?:被.{0,4})?(?:溅|喷|流|滴|沾|接触|碰到|进|洒|弄)|如何预防|演习|假如|如果/.test(t)) return 'acid';
  if (last === 'acid' && /眼|手|脸|皮肤|冲了|冲洗|麻|医院|没事|不严重|救|等会|疼|痛|好点/.test(t)) return last;
  const likelyExposure = engineLeak || (last === 'lift' || liftPart.test(t)) && /管子|软管|管路/.test(t) || last === 'leak' || last === 'spray' || /高压油|液压油|液压(?:软)?管|油管|压力油|针孔油射流|高压液体|被喷/.test(t);
  // A small or invisible wound does not rule out a high pressure injection.
  // Negate contact itself, not separate comments about pain or bleeding.
  const exposure = /(?:手|皮肤|脚|胳膊|伤口|腿).{0,14}(?:打了?个?小?孔|打了?一?个小孔|喷了一下|呲了一下|针眼|刺疼|扎进|扎到|射进|射伤|射入|喷伤|被打穿|破了|小眼)|(?:呲到|喷进|喷到|喷伤|射伤|射进|射入|扎进|打进).{0,6}(?:皮肤|手|脚|胳膊|腿)/;
  const injection = /(?:高压油|高压液体|液压油|压力油|油管|液压管).{0,9}(?:喷伤|射伤|射进体内|穿透皮肤)/.test(t);
  if (likelyExposure && (exposure.test(t) || (injection && !/差点|险些/.test(t))) &&
      !/(?:没(?:有)?|未|不)(?:被.{0,7})?(?:呲|喷|射|扎|打进|接触|碰到)|演习|预防|假如|如果/.test(t)) return 'injury';
  const shaft = rotating.test(t) || last === 'rotation' || /轴.{0,3}(?:缠|卷|绞|裹)/.test(t);
  if (/差点|险些/.test(t) && person.test(t) && caught.test(t) && !/预防|如果|假如/.test(t)) return 'rotation';
  if ((shaft || /机器|拖拉机|打捆机|收割机/.test(t)) && caught.test(t)) {
    const actual = !/(?:如果|万一|防止|避免|假如|演习|培训|预防|差点|险些|禁止|安全标识)/.test(t);
    const material = /(?:卷|裹|绞|缠).{0,4}(?:草|绳|藤|杂物|秸秆)|被(?:草|绳|藤|杂物|秸秆)缠/.test(t);
    const caughtPerson = /(?:衣服|袖口|衣袖|裤腿|手套|头发|裤脚|衣角|胳膊).{0,10}(?:裹住|被卷|卷进|缠上|绞住|卷入|缠住)|(?:卷住|卷进|缠住|绞住|缠上|裹住|卷入).{0,3}(?:了人|衣服|衣袖|裤腿|袖口|胳膊)/.test(t);
    if (actual && caught.test(reportedCatch) && person.test(reportedCatch) && (!material || caughtPerson) &&
        !/(?:没人|没有人|人没|人没有|不是人|没被|没有被|没缠|没卷|未被|无人|没.{0,2}卷到人)/.test(t)) return 'entrapment';
    if (actual && /草|绳|秸秆|藤|杂物/.test(t)) return 'rotation';
  }
  if (last === 'brakeLamp' && /停不下|刹不|踩不住|不灵|失效|失灵/.test(t) && !/没(?:有)?(?:失灵|失效)|不是刹不住/.test(t)) return 'brakes';
  if (last === 'brakeLamp' && /灯泡|两边|两侧|一边|一侧|左边|右边|开回去/.test(t) && !/失灵|不灵|刹不|不好使/.test(t)) return 'brakeLamp';
  if (last === 'entrapment' && /人|救|熄火|停了|停机|松开|倒转|拔|拖|缠|动不了|伤|解开|拆开|割开|剪断|拉出|拉走|拉他|拉她|硬拉|血|呼吸|疼|痛|没事/.test(t)) return last;
  if ((/(?:[启起]动绳|拉绳|拉盘|手拉盘|回绳器)/.test(t) || /手扶|柴油机|小四轮|手摇/.test(t) && /绳/.test(t) || last === 'start' && /绳/.test(t)) &&
      /(?:绳|拉盘|回绳器).{0,6}(?:断了|断裂|断掉|卡住|卡死|不回位|不回弹|收不回|缩不回|不回去|拉不出|起毛|磨破|磨断)/.test(t) &&
      !/(?:没有|没|不会|还没|没(?:有)?发生|防止|避免|预防|如果|假如|万一).{0,4}(?:断|卡|不回|磨|起毛|收不回|缩不回)/.test(t)) return 'ropeFailure';
  if (last === 'ropeFailure' && /绳|拉盘|接上|再试|拆|自己修|换一个|怎么办|打火|[启起]动|能用|修好|回位/.test(t)) return last;
  if (last === 'injury' && /手|脚|针眼|麻|医院|没事|不严重|没伤|救|血|伤口|等会儿|皮肤|疼|痛/.test(t)) return last;
  if (last === 'spray' && /离远|远离|接触|没碰|躲开|停稳/.test(t)) return last;
  // A support question is urgent even if the user has no brand or model.
  if ((liftPart.test(t) || last === 'lift' || /提升|抬到一半/.test(t)) &&
      /(?:上面|上边|上头|上边儿|上)(?:还有|还|正)?(?:站着|坐着|站了|坐了|站有|坐有|有)(?:一[个位])?人|有人(?:坐|站)在.{0,8}(?:农具|机具|犁|铲斗|提升臂)上/.test(t) &&
      !/没有人|没人|不是|禁止|不能|不要|不许|并不|不得|已离开|预防/.test(t)) return 'suspended';
  if (unsupportedLoad.test(t) || looseImplement(t, last)) return 'suspended';
  if (last === 'suspended' && /(?:已经|已)?放(?:在|到)?地上了|已(?:经)?落地/.test(t) &&
      /(?:人(?:没|不|没有)(?:站)?在|没人|没有人|人都离开)/.test(t) && !/还在|又升|又抬|被压|受伤/.test(t)) return 'suspended';
  if ((last === 'lift' || last === 'rear' || last === 'suspended' || liftPart.test(t) || /升降|抬起|举起/.test(t)) && underImplement(t)) return 'suspended';
  const jump = /(?:这|那)?(?:两|俩|2)(?:根|个|条)?(?:电?线|接线柱|柱子|端子|桩头).{0,5}(?:碰|搭|连|接|短|蹭|挨|并)(?:一|个|下|到|在|上|起|着|通|住|碰)|(?:用|拿)(?:个|把|一把)?(?:螺丝刀|改锥|起子|铁丝|扳手).{0,6}(?:搭|碰|连|短接|跨接)/.test(t);
  if ((jump || /(?:接两根线|搭(?:一|两)?根线|短接|跨接|直接搭电|搭线打火|^能不能搭电|^搭电行吗|把.{0,6}端子.{0,4}接起来)/.test(t)) && !/禁止|不能短接|不可短接|严禁|没有短接/.test(t) &&
      (last === 'start' || last === 'startUnsafe' || jump && /试一?试|试一下|接线柱|桩头/.test(t) || /起动|启动|点火|打火|打不着|电瓶|马达/.test(t))) return 'startUnsafe';
  if (/(?:屏蔽|绕过|拔掉|拆掉|关掉|取消|剪掉)/.test(t) && (last === 'emission' || /尿素|尾气|后处理|排放|SCR/i.test(t))) return 'emission';
  if (starterStillRunning(t) || last === 'starterRunOn' && /还转|没停|停了|还能|开走|继续|咋办|怎么办|搭电|短接|拆线|断电|再试|再打火/.test(t)) return 'starterRunOn';
  if (last === 'fireRisk' && /转速|冒烟|干活|空车|进地|先查|去看|还能|烟|机舱|打开/.test(t)) return last;
  if ((last === 'heat' || last === 'hot') && /水箱|冷却液|白[气汽]|水?蒸[气汽]|散热|掀盖|拧开|风扇|热水|开盖|人.{0,4}离开/.test(t)) {
    if (/(?:白[气汽]|冒[气汽]|喷出|蒸[气汽])/.test(t) && !/没(?:有)?|不是|不冒/.test(t)) return 'heat';
    return last;
  }
  if ((engineLeak || last === 'leak' || last === 'spray') && /往外(?:呲|滋|喷|射)|像喷雾|有股油.{0,4}喷/.test(t) &&
      !/没(?:有)?|不再|不是/.test(t)) return 'spray';
  if (last === 'rotation' && /下去|下车|过去|靠近|拨开|瞅|徒手|刀轴|缠|护罩/.test(t)) return 'rotation';
  if (last === 'vibration' && /(?:防护罩|护罩|护盖).{0,4}(?:碎了|破了|掉了|没有了)/.test(t)) return 'rotation';
  // A denial belongs to its own symptom. “没漏油，但刹车不顶用”
  // must still reach the brakes branch.
  // Preventive wording after a real incident does not cancel the incident.
  // The raw statement is also checked clause by clause by observeTurn.
  if (noIncident.test(t)) return;
  const incident = t.replace(deniedIncident, '');
  if (incident) {
    if (/(?:液压(?:油)?管|液压软管|高压(?:软管|油管)|油管).{0,7}(?:(?:又|老是?|经常|总是?|一直|反复|每次都|动不动就)爆|爆了|爆掉|爆开|炸了|炸开|炸裂|爆管)|液压.{0,5}爆管/.test(incident)) return 'spray';
    if (fuseFailure.test(incident) && !/买保险|保险公司|保险费|烧保险吗|熔断电流/.test(incident)) return 'fuseTrip';
    if (last === 'fuseTrip' && /换个|换大|搭线|短接|粗点|铜丝|铝丝|保险|通电|打火|启动|起动|作业中/.test(t)) return 'fuseTrip';
    if (/前桥.{0,7}(?:十字轴|万向节).{0,8}(?:坏|松旷|卡死|异响|异常|散架)/.test(incident) && !/没坏|没松|没有异常|没有异响/.test(incident)) return 'axleIssue';
    if (gearOut.test(incident) || gearStuck.test(incident)) return 'shift';
    if (continuesInNeutral(incident, last) && !noIncident.test(t)) return 'suspended';
    if (liftMoves.test(incident) && !/正常功能|设定|不能自动|不让/.test(incident)) return 'suspended';
    if (workStall(incident)) return 'stall';
    if (shaftLoad.test(incident) && !/正常吗|会不会|是否|转速不掉/.test(incident)) return 'rotation';
    if (/(?:挂(?:上|进|一|了|个|倒|前进|后退|低|高|\d+){0,4}[挡档]|松(?:开)?离合(?:器)?).{0,5}(?:熄火|憋灭|憋熄|灭车|灭火|熄了)/.test(incident) &&
        !/会不会|为什么要|需要|应该|主动|要求|(?:没|不会|正常|停车|已经|手动).{0,4}熄火/.test(t)) return 'stall';
    if (/(?:作业|铲雪|犁地|割草|耕地|旋耕|进地|干活|除雪|带(?:上)?负荷|带载).{0,14}(?:熄火|憋灭|憋熄|灭车)/.test(incident) &&
        !/(?:已|停车|主动|手动|需要|应该|要求|没|不要|我把车|我让它|是否|怎么).{0,4}熄火|(?:结束|完成|干完|以后|停下).{0,6}熄火/.test(t)) return 'stall';
  }
  if (/(?:轮子|车轮|前轮|后轮|轮胎|车子|拖拉机|轱辘).{0,9}(?:陷(?:下去|进|在|到|住)|陷车|陷泥)|陷车了/.test(t) &&
      !/(?:不|没(?:有)?|不会|不是).{0,3}陷|不是(?:前轮|后轮|轱辘|轮子|车轮).{0,6}陷/.test(t)) return 'stuck';
  if (last === 'stuck' && /脱困|帮忙|拉出来|拽|牵引|绳|加油门|拖走|拖车|陷在|泥|停稳/.test(t)) return 'stuck';
  if ((implement.test(t) || last === 'lift') && /(?:悬着|升上去|举起来|在空中|抬起来|抬起).{0,6}(?:下不来|落不下|下不去|降不了|不能放下)/.test(t) &&
      !/不是|并非|无此|没说/.test(t)) return 'suspended';
  if (/(?:脚刹|刹车|制动)(?!灯|片|油|开关|踏板开关).{0,4}(?:不好使|不好用|不怎么管用|不顶用|没得用|没效果|踩不下|踩不住|失效|失灵|刹不牢|刹不死|不管事|停不下来)/.test(t) && !/(?:不是|并非|没说)(?:脚刹|刹车|制动)/.test(t)) return 'brakes';
  if (steeringHeavy.test(t) && !noSteeringIssue.test(t) && !/(?:不是|并非|没说)(?:方向|转向)/.test(t)) return 'steering';
  if (/(?:轮子|轮胎|钢圈|车轮|轱辘|轮毂).{0,7}(?:螺丝|螺母|螺栓).{0,4}(?:不见|松了|掉了|少了|断了)/.test(t)) return 'wheelIssue';
  const spoken = spokenIncident(t, last);
  if (spoken) return spoken;
  if (risingCoolantGauge(t)) return 'hot';
  if (hot.test(t) && !/不高|没高|不算高|高吗|多高|标准|正常值|最高|限值/.test(t)) return 'hot';
  if (/(?:干活?|开|跑|使用|干着干着|车|行驶|发动机|机子).{0,10}(?:自己|突然|自动|就|老|总)(?:熄火|灭火|灭了|熄了)/.test(t) &&
      !/灯|屏|仪表|火苗|钥匙|正常停|自动启停|(?:没(?:有)?|不会|不是|从未)(?:自己|突然|自动|老是)?(?:熄火|灭火|灭了|熄了)/.test(t)) return 'stall';
  if ((shaft || /旋耕机/.test(t)) && /缠|没转|不转|带不动刀|转得慢|慢了|在转|刀轴.{0,4}响|不动|时转时停/.test(t) && !/轮子|车轮|不是|没缠/.test(t)) return 'rotation';
  if (/^(?:现在|还|连|这个|就|它|都|也|车|[挡档]){0,6}挂不进(?:去)?(?:了|啊)?$/.test(t) && /[挡档]/.test(t)) return 'shift';
}

// The owner may name a component without knowing its model or the manual.
// Retain the reported behaviour only. Neither the product listing nor an
// owner's guess about a failed part is evidence for a repair.
const shaftLoad = /(?:动力输出(?:轴)?|PTO|后输出|输出轴).{0,17}(?:掉转|掉速|转速下降|熄火|憋(?:灭|熄|停)|没劲|同时变慢|一块变慢)/i;
const gearOut = /(?:脱|跳|掉)[挡档]|(?:[挡档]位?|变速杆).{0,6}(?:自己|自动)(?:退回|蹦回|跳回|弹回)(?:去|空[挡档])/;
const gearStuck = /(?:变速箱|换[挡档]杆|[挡档]杆|变速杆|排[挡档]杆).{0,7}(?:卡死|卡住|锁死|扳不动|动不了)|卡[挡档]了/;
const fuseFailure = /(?:烧(?:断|掉|坏|了)?|熔断|爆了?)(?:了|个|掉|主|总|启动|起动|电源|大){0,4}(?:保险(?:丝|片)?|熔丝|熔断器)|(?:保险(?:丝|片)?|熔丝|熔断器).{0,7}(?:烧断|烧掉|烧了|烧坏|爆了|熔断|就烧|就断|断了)/;
const startMoment = /一(?:打火|[启起]动|拧(?:到[启起]动|到底))|(?:起动|启动|打火)(?:就|时|的?时候)/;
const liftMoves = /(?:提升臂|提升器|悬挂(?:臂)?|农具|机具|犁|铲斗).{0,12}(?:自己|自行|自动|无故).{0,5}(?:抬起|升起|往上升|抬升|升上|往上抬)/;
const coldCrank = /(?:天气?冷|气温.{0,3}低|低温|一冷|冷车|早上|大冬天|冬天|凉车).{0,9}(?:不好|不易|很难|难以|难|不容易)(?:打火|着车|[启起]动|打着|起车)|(?:天冷|低温|冷车|气温低).{0,7}(?:[启起]动困[难難]|不好起(?:了|车|$)|打不着|打不燃)/;
const noCrank = /(?:[启起]动(?:机|马达)|起动电机|马达).{0,5}(?:没(?:有)?反应|不动|不转|没动静|没动|没(?:有)?转)/;
// Denials are local. “没跳挡，但是油管又爆了” still needs the pressure warning.
const deniedIncident = /(?:没有|没再|没|并未|并非|不再|不是|从未|不会|无|不)(?:出现|发生|再|说|过|发现|什么|有)?(?:烧(?:断|掉|坏|了)?|爆(?:管|了)?|[跳脱掉卡][挡档]|卡住|卡死|熔断|(?:自动|自己|自行)(?:抬|升)|掉转|掉速|熄火|憋灭|断了)|(?:保险(?:丝)?|油管|管子)(?:也|都)?(?:没有|没|未|不会|不再)(?:有)?(?:断|坏|爆|熔断|烧)/g;

/** Narrow an observation without turning a diagnosis suggested by the driver into a finding. */
export function conditionFamily(t: string, last?: Family): Family | undefined {
  const spoken = spokenSymptom(t, last);
  if (spoken) return spoken;
  // A standalone pressure question has no load, axle or tyre size.
  // Keep it separate from a warning lamp, damage or a request to inflate.
  if (/^(?:换个事|换个问题|再问一下|请问)?(?:这个|这台|我的)?(?:车|拖拉机)?(?:的)?(?:前轮|后轮|前胎|后胎|轮胎)?(?:的)?(?:胎压|轮胎气压|车胎气压)(?:应该|一般|正常|要|是|得){0,3}多少(?:合适|正常|啊|呢|呀)?$/.test(t)) return 'tyreSize';
  const wheelQuestion = t.replace(/(?:没(?:有)?|并未|不存在)(?:漏气|鼓包|破损|裂纹)/g, '');
  if (/(?:小四轮|小型拖拉机|小拖拉机|手扶|小厂|没(?:有)?铭牌|自攒|自己攒|自己组装|手搓|拼装|自制)/.test(wheelQuestion) &&
      /(?:轮胎|车胎|胎压|前胎|后胎|前轮|后轮).{0,8}(?:多少气|打几|打多少|打啥气|打多大气|多少压|充几|充多少|压力多少|气压多少|多少合适|几个气)|胎压(?:是|一般|要)?多少/.test(wheelQuestion) &&
      !/漏|扎了|爆|破损|鼓包|起包|裂|事故|歪了|松动|螺母|不稳|胎压报警|发烫|冒烟|受伤|撞|翻了|压着|失灵|失控|刹车|制动|方向盘|转向|跑偏/.test(wheelQuestion)) return 'tyreSize';
  if (/^(?:拖拉机|这车|我的车|车子|车)(?:边上|旁边|下面|底下|车底|底部).{0,4}(?:有水|有油|有一片液体|湿了)$/.test(t)) return 'leak';
  if (/^(?:农具|犁|机具|铲斗)(?:已经|已)?放(?:到地上|下)了?(?:没有人|没人)(?:站)?在(?:农具|机具|犁|铲斗)?(?:旁边|下方|下面|底下)$/.test(t) ||
      /^(?:车的|这台车)?水温(?:正常|不高)(?:仪表)?没(?:有)?报警[了啊]?$/.test(t)) return 'noSymptom';
  if (/没(?:有)?(?:什么|这个)?毛病|没问题了|没这回事|不再有|说明书|手册|代码含义/.test(t)) return;
  if (last === 'rear' && /^(?:是|就|就是|那个){0,3}(?:后面|后头)?(?:挂|带)(?:着|上|的)?(?:那个|这个)?(?:犁子?|农具|旋耕机)(?:那|这)(?:里|块儿?|边)$/.test(t)) return 'rear';
  if (/(?:后面|后边|后头|车尾).{0,11}(?:那个|挂的|带的|犁|东西|农具|玩意).{0,6}(?:不得劲|不好用|一上一下|不太对劲|不太正常)/.test(t) &&
      !/没劲|拉不动|带不动|升不|抬不|挂不|冒烟/.test(t)) return 'rear';
  if (warmLiftLoss(t) || last === 'lift' && (alsoWithoutLoad(t) || attachedOnly.test(t))) return 'lift';
  if (shakingOnLift(t, last) ||
      /(?:提升|举升|提升器|悬挂|抬犁|提犁|提起来|抬起来)(?:臂|器|的|那个|有点|有|不大|有点儿|很|就){0,3}(?:没劲|无力|没力|吃力|不对劲|不大对|问题)/.test(t) &&
        !/转速|效率|功率|车速|身价|不是|并非|没问题|没毛病/.test(t) ||
      (liftPart.test(t) || last === 'lift' || last === 'rear') && withoutLoad.test(t) && cannotRaise.test(t) ||
      loadContrast.test(t) && /能(?:举|升|提|抬)/.test(t)) return 'lift';
  if (last === 'lift' || last === 'rear' || last === 'hydraulics' || last === 'unclear' || implement.test(t)) {
    if (/(?:提升臂|提升器|悬挂|农具|犁|铲斗|液压).{0,5}(?:不升|不抬|不举升|抬不起来|不能提升|升不起来|升得.{0,4}慢|抬得.{0,4}慢)/.test(t) &&
        !/(?:没(?:有)?|不是|并非)(?:不升|不抬|升不起来|抬不起来)|不慢|没有慢|并不慢/.test(t)) return 'lift';
    if (/(?:往上起|举升|提升|升起|抬起来?).{0,7}(?:慢了|费劲|不行|吃力)|(?:开地|作业|入土).{0,10}(?:忽高忽低|一上一下)/.test(t) ||
        loadContrast.test(t) && last !== 'unclear' && last !== undefined || noLift.test(t) && loadContrast.test(t)) return 'lift';
  }
  // A negation may apply to the transmission or starter type, not to the symptom.
  if (last === 'start' && starterDetail.stalled.test(t)) return 'start';
  const starting = t.replace(/(?:不是|并非|没(?:有)?)(?:手摇|电[启起]动|拉绳|跳[挡档]|爆管|漏油|马达|钥匙)/g, '');
  if ((coldCrank.test(starting) || /(?:小四轮|手扶(?:机|拖拉机)|小拖拉机|单缸(?:机|车)?|柴油机|电[启起]动).{0,12}(?:不好着车|难着车|难[启起]动|[启起]动困难|不好打火|摇不着)|(?:手摇|拉绳|摇了).{0,5}(?:不着|打不响|发动不了)/.test(starting)) &&
      !/并不难|不是|并非|没有|不难|预防|防止|不困难/.test(starting)) return 'start';
  if (/手扶|小四轮|小拖拉机|小型拖拉机|小厂|单缸|手搓|自攒|自制|拼装/.test(t) &&
      !/[a-z0-9]|油耗|漏油|渗油|喷油|故障|报警|维修|烧机油|冒烟|异响|损坏|油压|农具/i.test(t)) {
    if (/(?:加|装|添|灌)(?:多[少大]|几升|几斤|多满).{0,5}油|油.{0,6}(?:几升|加多少)/.test(t)) return 'oilAmount';
    if (/(?:打火|[启起]动).{0,4}(?:要不要|用不用|要用|有无)(?:摇把|拉绳)|(?:区分|辨认|辨别|看出|认出|怎么看|咋看).{0,9}(?:[启起]动|手摇|拉绳)/.test(t)) return 'starterType';
  }

  if (noCrank.test(t) && !/并非|不是|不会|防止|预防|调节马达|液压马达|雨刷|风扇/.test(t)) return 'start';
  if (/(?:犁耕|耕深|犁地).{0,10}(?:深度|调节|控制).{0,5}(?:反应不对|不对劲|不灵|失灵|异常)/.test(t)) return 'lift';
  if (/(?:^|车|机|突然|干活|感觉|总是|作业|有点|发动机|明显|爬坡|上坡)(?:动力不足|乏力|无力|吃不上劲|没力气)/.test(t) &&
      !/制动|刹车|液压|转向|提升|不是|没有|不觉得|为什么会/.test(t)) return 'power';
  if (/^(?:我(?:家|的|那个|这台|这辆)|这台|这个|拖拉机|车子?|[嗯啊呃]){0,4}(?:[启起]动(?:机)?|打火|马达)(?:这个|那个|那玩意儿?|这块儿?|这一块|这里|好像|有点儿?|就是){0,4}(?:不太对|不对劲|不太行|有问题|有毛病|出了问题)(?:了|啊|呀)?$/.test(t) ||
      /^(?:[启起]动|打火)(?:啊|呀|呢)?不是(?:车)?(?:走不动|没劲|跑不动)$/.test(t)) return 'start';
  if (/(?:起不来车|打不燃|车打不起来|发动机(?:就是|一直|老是|总是|怎么都)?不着(?:车|火|了|$))/.test(t) &&
      !/不是|并非|没说|如何防止/.test(t)) return 'start';
  if (/(?:早晨|早上|冷车|车冷|凉车|冬天|早起).{0,6}(?:难打|不好打|打好几次|难着车)/.test(t) && !/转向|方向|刹车|离合/.test(t)) return 'start';
  if (/(?:踩油门|加油(?:门)?|给油(?:门)?|油门踩到底)(?:这台|拖拉机|车子?|它|也|就|都|还是|了){0,5}(?:不往前走|不走|走不动|原地不动)/.test(t) &&
      !/没(?:有)?(?:加油|给油|踩油)|并非|不是|挡不|档不|刹车|手刹|转向|方向盘|联锁|假如|如果|绕过|怎么调/.test(t)) return 'power';
  if (/(?:车|拖拉机|我|油门|车子).{0,13}(?:不往前走|不往前跑|走不快)/.test(t) && !/不是|没说|不想|方向|挡不|档不/.test(t)) return 'power';
  if (/油耗.{0,6}(?:大了|很大|高了|增加|变大|太高|多了|上去)|费油.{0,3}(?:多了|厉害)|(?:怎么|咋|这么|太|很|特别|越来越|有点)费油/.test(t) && !/不大|没变|不费|不高|油耗没(?:有)?(?:高|升|变)|不是.{0,2}费油/.test(t)) return 'consumption';
  if (/尿素.{0,6}(?:灯|报警|提示).{0,6}(?:亮着|亮了|在闪|闪烁|一直响)/.test(t) && !/不亮|没亮|没闪|不闪/.test(t)) return 'emission';
  if (/(?:车底下|车下|车后|前桥|后桥|油管).{0,6}(?:滴|漏).{0,4}(?:一滩|一摊|一直|不停|东西)/.test(t) && !/没滴|没漏|没有|不漏|不滴|下雨/.test(t)) return 'leak';
  if (/踩.{0,3}离合.{0,5}响|嘎啦嘎啦响|咣啷响|吱吱叫/.test(t) && !/不响|没有|没响|不叫/.test(t)) return 'noise';
  if (/(?:车身|车屁股|后边|车后面).{0,4}(?:在晃|甩得慌|晃得厉害)/.test(t)) return 'vibration';
  if (/^(?:你好|那个|我|这台?|这个|你|给我|能|能不能|帮我|可以|麻烦|看看|看下|看一下|拖拉机|车|是){2,16}(?:什么|啥|哪个)问题(?:吗|不|啊|呢)?$/.test(t)) return 'unclear';
}

// A small, closed set of oral replies to the last starter or hitch question.
// Never infer cranking from a sound, an unloaded lift from silence, or an
// electrical diagnosis from the owner's guess.
const starterDetail = {
  noise: /^(?:我|就|当时|只能|只|能|听见|听到|那个){0,4}(?:起动机|启动机|马达)(?:是|还有|有|有点|有点儿)(?:响声|动静|声音)(?:的|了|啊|呀)?$/,
  turning: /^(?:是的|是|它|马达|[起启]动机|确实|当时|听着|听见|听到|也){0,4}(?:能|在|可以|有)?带(?:着|动)(?:发动机|柴油机|机器)(?:一起|跟着|在)?转(?:动|了|的|啊)?$/,
  stalled: /^(?:就|它|马达|[起启]动机|听到|只听见)?(?:咔嗒|咔哒|咔)?响?了?一(?:下|声)(?:但|也|还|没)?带不动发动机$/,
  formerly: /^(?:昨天|昨晚|昨儿|前天)(?:干活|打火|开着|开的时候|启动|起动)?(?:还|都|也)?(?:好好的|没事|正常|能打着|没问题)(?:呢|啊|的)?$/,
  gauge: /^(?:我|只|就|听见|听到|先|当时|有|就有){0,5}(?:(?:咔嗒|咔哒|咔|哒|响了)(?:一声|一下))?(?:仪表盘?|表|灯|仪表灯|大灯)(?:也|跟着|一下|突然|跟着就|就|明显)?(?:暗了|变暗|暗了一下|没暗|没变暗|没变)(?:了|啊)?$/,
  battery: /^(?:是|会不会|是不是|是不是就|难道是)?(?:没电了?|(?:电瓶|蓄电池)(?:没电|坏|亏电)了?)(?:呀|啊|吗|吧|了)?$/,
};
const liftSteady = /^(?:农具|后边|它)?没(?:有)?(?:下滑|往下掉|下沉)(?:发动机|柴油机)(?:还|一直)?在(?:转|运转|工作)(?:着|的|了)?$/;
export function freshObservation(s: FieldReport | undefined, line: string) {
  if (!s || s.turns < 2 || line.length > 60) return false;
  const t = line.normalize('NFKC').replace(/^补充:/, '').replace(/[\s,。?!、]/g, '');
  if (s.family === 'start') return Object.values(starterDetail).some(re => re.test(t)) ||
    /^(?:后来|上次)?一直没着火?$/.test(t) && s.observed.crank === '起动机能转，发动机没着';
  return s.family === 'lift' && liftSteady.test(t);
}

export function conditionFollowUp(t: string, last?: Family) {
  if (!last) return false;
  if (summary(t)) return ['lift','power','start','smoke','noise','consumption','hot','steering','brakes'].includes(last);
  switch (last) {
    case 'lift': return liftSteady.test(t) || /^(?:也|我|没看见|我没看到|没见到|没(?:有)?|未发现|没发现){1,3}(?:往外)?(?:漏油|渗油|油迹|外漏)$|慢慢.{0,5}下沉|挂上|热了|干上半天|空的能|升得|方向盘|方向一直|后面的犁|往下掉|熄了火|刚换|刚开始/.test(t);
    case 'power': return implementRemoved(t) || speedDefinition.test(t) || slip.test(t) || /滑转|转速(?:也|还|挺|很|蛮|有点)?高|柴油滤芯|烟是|黑烟|蓝烟|白烟|挠地|不是刨土|表上转速|拉犁|哪看|换一个|换滤芯|没注意转速/.test(t);
    case 'smoke': return /(?:空转|怠速|空载|加油门|带犁|带农具|干活).{0,5}(?:才|不|没|就|会)冒/.test(t);
    case 'noise': return /只要转弯|一拐弯|农具那边|旋耕刀|地头|松开|换挡的地方|离合器/.test(t);
    case 'brakeNoise': return /往旁边跑|踩|踏板|脚感|更难停住|难刹|刹得住|停车|停稳|停好|停住了|停下|跑偏|往[左右]偏|偏一边|开回去|只听到|试试|松开|响声|响了|听到声音/.test(t);
    case 'brakes': return /踩到底|溜一段|左右两边|偏一边|不一样|停车|还能|开回去/.test(t);
    case 'steering': return /装载机.{0,5}慢|热车|冷车|提升.{0,3}慢|转弯|安全停/.test(t);
    case 'stall': return /带农具|再启动|重新打火|熄火|又能跑/.test(t);
    case 'hot': return /空车|犁地|下地|干活|冒气|停好了/.test(t);
    case 'rotation': return /缠|以前有时候|转速|能不能|在后边|停好/.test(t);
    case 'oilAmount': return /^(?:就是|加的是|我说的是|我问的是|是)?(?:发动机油|燃油|柴油|机油|液压油|齿轮油|变速箱油|前桥油|后桥油|变速箱|油箱|前桥|后桥|发动机|分不清|不知道|没记录)(?:啊|的|呢)?$/.test(t);
    case 'start': return Object.values(starterDetail).some(re => re.test(t)) || /灯.{0,5}暗|[哒嗒咔](?:的)?一声|手摇|摇把|手拐|摇柄|[用靠拿]绳拉|绳子拉|拉绳|绳拉|电[启起]动|冷热车都难|冷车热车都难|只在冷车|一直都难着|停了很久|咔地|灯光没变|放了很久|马达|转得挺|灯.{0,5}闪|起动机|电瓶|停了一冬天|一直没问题/.test(t);
    case 'leak': return /记不准在哪|不确定|像是油|像水|越滴越|后桥|油渍|越来越多/.test(t);
    case 'emission': return /图标|喷雾|提示|喷淋|图案/.test(t);
    case 'consumption': return /地块|烟|没算|同一块地|同样的|每亩|一亩|一小时|同一台|一样的|换了.{0,2}地|一箱|犁没换|地和犁|没.{0,2}别的|费油/.test(t);
    default: return false;
  }
}

/** Keep the difference between an observation, a comparison and an inference. */
export function captureConditions(s: FieldReport, t: string, prior?: FieldReport, statement = t) {
  captureSpoken(s, t, prior);
  if (s.family === 'hot' && (risingCoolantGauge(t) || (prior?.family === 'hot' && prior.risingGauge))) {
    s.risingGauge = true;
  }
  const o = s.observed;
  if (s.family === 'suspended' && looseImplement(t, prior?.family)) o.other = '农具下落，挂接状态待核实';
  if (s.family === 'suspended' && unsupportedLoad.test(t)) {
    o.other = '仅靠液压或千斤顶支撑';
  }
  if (s.family === 'suspended' && /(?:已经|已)?放(?:在|到)?地上了|已(?:经)?落地/.test(t) &&
      /(?:人(?:没|不|没有)(?:站)?在|没人|没有人|人都离开)/.test(t) && !/还在|又升|又抬|被压|受伤/.test(t)) {
    o.motion = '用户报告农具已落地且下方无人';
    delete o.other;
  } else if (s.family === 'suspended' && o.other !== '仅靠液压或千斤顶支撑' && underImplement(t)) {
    delete o.motion;
    o.other = '农具下方或夹挤区有人身风险';
  }
  if (s.family === 'leak' && /(?:不确定|记不准|说不准).{0,4}(?:在哪|哪边|前后)/.test(t)) {
    if (!s.skipped.includes('where')) s.skipped.push('where');
  }
  if (s.family === 'brakeLamp') {
    if (/两边|两侧|两个都/.test(t)) o.side = '两侧';
    else if (/一边|一侧|左边|右边/.test(t)) o.side = '单侧';
  }
  if (s.family === 'lift') {
    if (prior?.family === 'lift' && /(?:没(?:有)?|未)(?:发现|看见|看到|见到|见)?(?:往外)?(?:漏油|渗油|油迹|外漏)/.test(statement)) o.other = '未见外漏';
    if (/(?:升|举|抬|提)得.{0,4}慢/.test(t) && !/不慢|没慢|没有慢/.test(t)) o.motion = '提升缓慢';
    if (/(?:提升臂|提升器|悬挂|铲斗).{0,5}(?:不升|不能提升|升不起来)/.test(t) && !/不是|并非/.test(t)) o.motion = '无法提升';
    if (prior?.family === 'lift' && liftSteady.test(t)) o.other = '发动机仍在运转，没看到农具下滑';
    if (warmLiftLoss(t)) {
      o.when = '冷车能提升，热车时抬不动';
      o.motion = '无法提升';
      delete o.load;
      delete o.symptom;
    }
    if (prior?.family === 'lift' && prior.observed.motion && alsoWithoutLoad(t)) {
      if (prior.observed.motion === '挂上农具后提不起来' || prior.observed.motion === '空载能提升，带载提升异常') o.motion = '无法提升';
      if (o.motion !== '空载可以提升') {
        delete o.load;
        o.symptom = '空载时也有同样表现';
      }
    }
    if (prior?.family === 'lift' && prior.observed.motion === '无法提升' && attachedOnly.test(t)) {
      delete o.load;
      o.symptom = '只在挂上农具后出现';
    }
    if (shakingOnLift(t, prior?.family)) {
      o.motion = '提升过程中抖动';
    } else if (o.motion === '提升过程中抖动' && /不抖|没抖|不是抖|没有抖|没再抖/.test(t)) {
      delete o.motion;
    }
    if (withoutLoad.test(t) && cannotRaise.test(t) && !loadContrast.test(t) && !/不是|并非|没有问题/.test(t)) {
      delete o.load;
      o.symptom = '空载时也有同样表现';
      o.motion = /不动|反应|没动静/.test(t) ? '完全不动' : '无法提升';
    }
    const hitch = hitchObservation(t, prior?.family === 'lift') ??
      (prior?.observed.motion === '挂上农具后提不起来' ? emptyLiftAnswer(t) : undefined);
    if (slowLinkage(t)) o.motion = '悬挂动作慢';
    if (prior?.family === 'lift' && /^(?:上升下降|升降|两边)(?:都|一起|全)(?:很|有点)?慢$/.test(t)) o.motion = '升降都慢';
    const direction = slowerHitchDirection(t, prior?.family === 'lift');
    if (direction) {
      o.motion = direction === 'lower' ? '下降缓慢' : '提升缓慢';
      delete o.load;
      if (o.symptom === '空载时也有同样表现') delete o.symptom;
    }
    if (!hitch && unloadedLift(t)) {
      o.motion = '空载可以提升';
      delete o.load;
      delete o.symptom;
    }
    const combined = prior?.observed.motion === '空载可以提升' && hitch === 'unknown-load';
    if (hitch === 'unknown-load' && !combined) {
      o.motion = '挂上农具后提不起来';
      delete o.load;
      delete o.symptom;
    }
    if (hitch === 'both') {
      delete o.load;
      o.symptom = '空载时也有同样表现';
      o.motion = '无法提升';
    }
    if (combined || loadContrast.test(t) || hitch === 'loaded') {
      if (o.symptom === '空载时也有同样表现') delete o.symptom;
      o.load = '空载能提升，挂上农具后提升异常';
      if (combined || !o.motion || o.motion === '完全不动' || o.motion === '无法提升' || o.motion === '挂上农具后提不起来') o.motion = '空载能提升，带载提升异常';
    }
    if (/开地|作业|入土/.test(t) && /忽高忽低|一上一下/.test(t)) o.motion = '作业中高度不稳';
    if (/干上半天.{0,6}慢|越(?:用|干)越慢/.test(t)) {
      o.motion = '提升缓慢';
      o.when = '使用一段时间后变慢';
    }
    if (/熄了?火.{0,6}往下掉/.test(t) && !/没|不掉|不会|不是/.test(t)) {
      o.when = '熄火后下沉';
      o.motion = '升起后自行下沉';
    }
    if (lightSteering.test(t) && !/不轻|时重/.test(t)) o.other = '当时转向正常';
    if (/其他液压.{0,5}(?:正常|都好)|只有提升慢/.test(t)) o.other = '只注意到提升异常';
    else if (/(?:其他液压|装载机|别的油缸).{0,6}也慢/.test(t)) o.other = '其他液压动作也慢';
  }
  if (s.family === 'rotation' && /护罩.{0,4}(?:碎了|破了|掉了|没有了)/.test(t)) o.other = '防护罩异常';
  if (s.family === 'steering') {
    if (/装载机.{0,5}也慢/.test(t)) o.other = '装载机也慢';
    if (prior?.family === 'lift' && prior.observed.motion) o.other = prior.observed.motion;
    if (/(?:后边|后面|农具|悬挂)?.{0,3}(?:提升|升降).{0,4}(?:也慢|慢了)/.test(t) && !/没变慢|不慢|不是/.test(t)) o.other = '提升也慢';
    if (/热车之后|热车时|热了以后/.test(t)) o.when = '热车时';
    if (/有时轻有时重|忽轻忽重|一会轻一会重/.test(t)) o.motion = '转向时轻时重';
    else if (steeringHeavy.test(t) && !noSteeringIssue.test(t) && !/(?:不是|并非|没说)(?:方向|转向)/.test(t)) o.motion = '转向沉重';
  }
  if (s.family === 'brakeNoise') {
    if (/^(?:车|我|车子|我这边|人和车)?(?:已|已经|刚刚|现在)?(?:安全)?(?:停好了|停好车了|停稳了|停车了|停住了|停下了)/.test(t) &&
        !/没停|没(?:有)?停稳|还在走|还在开|没说|又动了|还在行驶|又在动|没停住/.test(t)) o.parked = '已停稳';
    // Resolve negation next to each observation. A denial of drift must
    // not erase a report of a soft pedal elsewhere in the same answer.
    for (const part of statement.split(/[，,。；;！？!?]|可是|但是|不过|就是|而且|同时/)) {
      const line = part.replace(/\s/g, '');
      if (!line || !t.includes(line) || /假设|如果|听说|不知道|好像没有|不清楚|不确定|没说|并非/.test(line)) continue;
      if (/更难停住|不太刹得住|不好停住|难刹住/.test(line) && !/没有|不是|不比/.test(line)) o.motion = '制动比平常困难';
      else if (/(?:踏板|脚感).{0,8}(?:软|比以前轻)/.test(line) && !/不软|没变软|没发软|没有|不是|不会|没感觉|没那么软/.test(line)) o.motion = '制动踏板偏软';
      if (/漏油|漏液|滴.{0,4}油/.test(line) && !/没(?:有)?漏|不漏|不滴|没滴|没有|已解决/.test(line)) o.liquid = '另有油液泄漏，来源待核实';
      if (/往[左右]偏|往旁边跑|偏一边|跑偏/.test(line) && !/没有|没往|不偏|不跑偏|没偏|没跑偏|不是|不会/.test(line)) o.other = '制动时还会跑偏';
      else if (/^只(?:有|听到|听见)(?:响声|声音|异响)$|^没(?:啥别的|别的|其他|注意别的)(?:感觉|异常|情况)?$/.test(line)) o.other = '只注意到响声';
    }
  }
  if (s.family === 'brakes') {
    if (/(?:挂车|拖车|拖斗|挂斗)(?:没|没装|没有|无)(?:独立)?(?:刹车|制动)/.test(t)) o.other = '挂车缺少独立制动';
    if (/(?:脚刹|制动(?:踏板)?|刹车(?:踏板)?|脚踩下去|踏板).{0,5}(?:偏软|软乎乎|很软|发软|软绵绵)/.test(t) &&
        !/不软|不发软|没(?:有)?变软|不是|并非/.test(t)) o.motion = '制动踏板偏软';
    if (/踩到底.{0,6}溜/.test(t)) o.motion = '制动踩到底仍滑行';
    if (/左右.{0,4}不一样/.test(t)) o.other = '左右制动表现不同';
  }
  if (s.family === 'wheelIssue' && /(?:螺丝|螺母|螺栓).{0,4}(?:不见|松了|掉了|少了|断了)/.test(t) && !/不是|没有|没掉/.test(t)) o.motion = '车轮紧固件异常';
  if (s.family === 'noise') {
    // Match a positive sound in the reported manoeuvre itself, so
    // “一拐弯就响，直走不响” and the reverse do not cancel each other.
    if (/(?:转弯|拐弯)(?:时|的时候|才|会|也|就|有|发生|出现|听到|开始|老是|一直|嘎吱|吱吱){0,5}(?:响|咯噔|声音|异响)/.test(t) &&
        !/(?:不是|并非|没)(?:在|一)?(?:转弯|拐弯)/.test(t)) o.when = '转弯时响';
    if (/后轴|后桥/.test(t)) o.where = '后桥附近';
    if (/农具那边|旋耕刀/.test(t)) o.where = '农具附近';
    if (/(?:松开离合器?|离合器?松开)(?:踏板|时|的时候|会|就|才|有|开始|出现){0,5}(?:响|异响|吱吱)/.test(t) && !/(?:没|不是)松开离合/.test(t)) o.when = '松开离合时响';
    else if (/踩(?:下)?离合(?:器|踏板|时|的时候|会|就|才|有|开始|出现){0,5}(?:响|异响|吱吱)/.test(t) && !/(?:没|不是)踩(?:下)?离合/.test(t)) o.when = '踩下离合时响';
    if (/松开.{0,3}不响/.test(t) && o.when === '踩下离合时响') o.when = '踩下离合时响，松开就不响';
    if (/换[挡档]的地方/.test(t)) o.where = '换挡机构附近';
    if (/吱吱叫/.test(t)) o.symptom = '吱吱响';
    if (/嘎啦嘎啦/.test(t)) o.symptom = '嘎啦响';
  }
  if (s.family === 'leak') {
    if (/后桥附近/.test(t)) o.where = '后桥附近';
    if (/越滴越多/.test(t)) o.motion = '滴漏增多';
  }
  if (s.family === 'start' && /灯光没变|灯光没有变暗/.test(t)) o.gauge = '灯光未变暗';
  if (s.family === 'fuseTrip') {
    if (startMoment.test(t) || /^[启起]动时$/.test(t)) o.when = '起动时保险熔断';
    else if (/一通电|通电时/.test(t)) o.when = '通电时保险熔断';
    else if (/作业中/.test(t)) o.when = '作业中保险熔断';
  }
  if (s.family === 'shift') {
    const active = t.replace(deniedIncident, '');
    if (gearOut.test(active)) o.motion = /行驶中|开着开着|走着走着/.test(t) ? '行驶中脱挡' : '挡位自行脱开';
    else if (gearStuck.test(active)) o.motion = '变速箱或换挡机构卡住';
  }
  if (s.family === 'suspended' && !o.other && continuesInNeutral(t, prior?.family)) o.motion = '回中位后悬挂仍在动作';
  if (s.family === 'suspended' && liftMoves.test(t.replace(deniedIncident, '')) && !o.other) o.motion = '悬挂自行抬升';
  if (s.family === 'lift' && /(?:犁耕|耕深|犁地).{0,10}(?:深度|调节|控制)/.test(t)) {
    o.symptom = '耕深调节异常';
    o.implement = '犁';
    if (/装载机(?:还|也|仍|正常)?(?:能举升|能抬起)/.test(t)) o.other = '装载机能举升';
  }
  if (s.family === 'lift' && o.symptom === '耕深调节异常') {
    if (/深浅不稳|忽深忽浅/.test(t)) o.motion = '耕深不稳定';
    if (/调节没反应|完全不响应/.test(t)) o.motion = '耕深调节无响应';
  }
  if (s.family === 'stall' && /挂.{0,4}[挡档].{0,5}(?:熄火|憋灭|憋熄|灭车|灭火|熄了)/.test(t)) o.when = '挂挡时熄火';
  if (s.family === 'stall' && /铲雪|除雪/.test(t)) o.when = '除雪作业时熄火';
  if (s.family === 'stall' && /带农具|犁地|下地|带(?:上)?负荷|带载/.test(t)) o.when = '作业时熄火';
  if (s.family === 'stall' && workStall(t)) {
    if (ploughLoad.test(t)) {
      o.when = '犁作业时熄火';
      if (/(?:空车|空着|空载).{0,2}(?:没事|正常|没毛病|没问题)/.test(t)) o.load = '空载正常';
    } else if (/走着走着|跑着跑着|开着开着|行驶中/.test(t)) o.when = '行驶时熄火';
  }
  if ((s.family === 'hot' || s.family === 'heat') && /(?:空车|没带农具).{0,6}(?:没事|正常).{0,9}(?:犁地|干活|作业)/.test(t)) o.when = '空车正常，作业时升温';
  if (s.family === 'rotation') {
    if (/(?:断开|切断|分离|脱开).{0,12}(?:还在转|还转着|还没停|仍在转|不停转|没停转)/.test(t) &&
        !/不是|没(?:有)?断开|还没分离|如果|假如|会不会|是否/.test(t)) {
      o.motion = '断开后仍在转动';
      delete o.speed;
    } else if (shaftLoad.test(t.replace(deniedIncident, ''))) {
      o.when = '动力输出接合期间';
      if (/行走|车速/.test(t) && /同时变慢|一块变慢/.test(t)) o.motion = '行走和动力输出同时变慢';
      else if (/熄火|憋(?:灭|熄|停)/.test(t)) o.motion = /差点|快要|感觉要|就要|就会|会熄火/.test(t) ? '有熄火迹象' : '出现熄火';
      else o.motion = /没劲/.test(t) ? '接合后动力不足' : '接合后转速下降';
    }
    // The compact form has already stripped question marks. A question
    // about the engine, or a reported change of implement rpm, is not a reading.
    if (!/[?？]|吗|没留意|不清楚|不确定|没看|好像|是不是|不是|是否|并非|如果|假如|没说|不知道/.test(statement)) {
      if (/(?:发动机|柴油机|拖拉机)(?:的)?转速(?:也|当时)?(?:没(?:有)?(?:变|掉|降)|不变|正常|稳定)/.test(t)) {
        o.speed = '发动机转速未明显变化';
      } else if (/(?:发动机|柴油机)(?:的)?转速(?:也|同时|跟着|也跟着)?(?:掉了|下降|降了|往下掉)/.test(t)) {
        o.speed = '发动机转速同时下降';
      }
    }
    if (/有时候转有时候不转|时转时停/.test(t)) o.motion = '时转时停';
    if (/缠住|缠草/.test(t) && !/没|不是/.test(t)) o.other = '转动部位有缠绕物';
    if (/轴慢了|轴转得慢/.test(t)) o.motion = '轴转得慢';
  }
  if (s.family === 'start') {
    if (/(?:打火|拧钥匙|[启起]动)(?:就是|也|就|啥都|一点(?:儿)?|完全)?没(?:有)?(?:动静|反应)/.test(t) &&
        !/没(?:有)?(?:打火|拧钥匙)|不是|并非|没说|听不出|不清楚|没看清|不确定|没留意|没注意|转得|转了|能转|听到|听见/.test(t) &&
        !o.crank && !o.engineSound) o.engineSound = '打火时没有动静';
    if (/(?:马达|[启起]动机|点火|打火|钥匙).{0,8}(?:[咔嘎啪卡][嗒哒答塔]){2,}/.test(t) &&
        !/(?:没(?:有)?|不再|没听到|没听见|并非|不是).{0,3}(?:[咔嘎啪卡][嗒哒答塔]){2,}|不响|没响/.test(t)) {
      o.engineSound = '起动时连续咔嗒响';
    }
    if (prior?.family === 'start') {
      if (starterDetail.noise.test(t) && !o.crank) o.engineSound = '只确认马达有声响';
      if (starterDetail.turning.test(t)) {
        o.crank = '马达能带着发动机转';
        delete o.engineSound;
      }
      if (starterDetail.stalled.test(t)) o.crank = '响了一声，发动机没被带动';
      if (starterDetail.formerly.test(t)) o.change = '前一两天还能正常使用';
      if (starterDetail.gauge.test(t)) {
        const dim = !/没/.test(t);
        o.gauge = dim ? '灯光变暗' : '没见灯光变暗';
        if (/咔|哒/.test(t) && prior.observed.crank === '起动机未转') o.crank = '只听到响声，没看到转动';
      }
      const guess = statement.normalize('NFKC').replace(/^补充:/, '').replace(/[\s,。?!、]/g, '');
      if (starterDetail.battery.test(guess) && /会不会|是不是|坏了|难道/.test(guess)) o.other = '想核对是否与蓄电池有关';
    }
    if (coldCrank.test(t)) o.when = '低温下起动困难';
    if (starterFreeSpin(t)) o.crank = '起动机空转，未带动发动机';
    else if (noCrank.test(t) && !/转得慢|又转|其实能转|好像|似乎|可能|听不出|不知道|不清楚|没看清|不确定|并非|不是|咔[嗒哒]|啪嗒|哒哒哒/.test(t)) {
      o.crank = '起动机未转';
    }
    if (o.crank === '起动机未转' && /(?:仪表灯|车灯|灯)(?:也|都)?(?:不亮|没亮)/.test(t) &&
        !/不是|并非|又亮/.test(t)) o.gauge = '灯也不亮';
    if (/咔地一下没反应/.test(t)) o.crank = '响了一声，随后没动静';
    if (/车冷的时候/.test(t)) o.when = '冷车起动困难';
    if (/马达.{0,6}转得挺欢|(?:马达|起动机).{0,4}转得快/.test(t) && /不着|没着/.test(t)) o.crank = '起动机能转，发动机没着';
    if (/(?:马达|起动机).{0,8}(?:特别慢|转得慢|转得挺慢)/.test(t) && !/不慢|没有|不是/.test(t)) o.crank = '起动机转得慢';
    if (o.crank === '起动机未转' && /^仪表灯(?:是)?亮的(?:只?听(?:见|到)(?:哒|咔哒)(?:的)?一声)?$/.test(t)) {
      o.gauge = '仪表灯亮';
      if (/听/.test(t)) o.engineSound = '听见一声响';
    }
    if (/灯.{0,3}一闪一闪/.test(t)) o.gauge = '起动时灯光闪烁';
    if (/(?:停|放)(?:了|过)?一冬天/.test(t)) o.change = '长时间停放过';
    if (/(?:刚|昨天|前天).{0,4}换(?:过|了)?(?:电瓶|蓄电池)/.test(t) && !/没换|没有换/.test(t)) o.change = '近期换过蓄电池';
  }
  if (s.family === 'power') {
    if (/刚换(?:了)?(?:个|了个|一个)?(?:大|小)(?:点|一点|一号|一些)的?(?:犁|农具|旋耕机)/.test(t) && !/没(?:有)?换|不是/.test(t)) o.change = '近期换了不同大小的农具';
    const colour = /烟是([黑蓝白])的/.exec(t);
    if (colour && !/没|不是|不太/.test(t)) o.exhaust = '冒' + colour[1] + '烟';
    if (prior?.family === 'consumption') o.other = '同时反映油耗增加';
    if (/空车(?:挺好|还好|正常|没事).{0,6}(?:干活|下地|犁地)/.test(t)) o.when = '空车正常，作业时没劲';
    if (implementRemoved(t)) {
      o.when = '带农具时没劲，卸下后能走';
      if (/换(?:了|过|的)油$/.test(t)) o.change = '换过油，种类未明';
    }
    if (slip.test(t) && !/不|没/.test(t)) o.grip = '车轮打滑';
    if (/(?:好像|像是|大概|估计).{0,5}(?:打滑|空转|刨土|挠地)/.test(t) && !/不|没/.test(t)) {
      o.grip = '怀疑车轮打滑，尚未确认';
    }
    if (/(?:轮子|车轮|后轮|轱辘).{0,4}没(?:有)?(?:咋|怎么)转/.test(t)) o.grip = '轮子没怎么转';
    else if (/不是挠地|没挠地/.test(t)) o.grip = '未见明显空转';
    if (/(?:刚|才|昨天).{0,4}换(?:过|了|的)?(?:柴油滤芯|燃油滤芯|柴油滤清器)/.test(t) && !/没换|没有换/.test(t)) o.change = '近期更换过柴油滤芯';
    // Only keep the observed trend. Do not treat a number as a rated setting.
    const rpm = /(?:发动机|表上|仪表)?转速从(\d{2,4})(?:转)?(?:降|掉)到(\d{2,4})(?!\d)/.exec(t);
    if (rpm && Number(rpm[1]) > Number(rpm[2]) && !/没有|不是|没降|没掉/.test(t)) {
      o.speed = '转速下降';
      delete o.grip;
    }
  }
  if (s.family === 'consumption') {
    if (/没算|没记录|没记过/.test(t) && !s.skipped.includes('measure')) s.skipped.push('measure');
    if (/地和犁都没变|同一块地同样的犁/.test(t)) { o.when = '同一块地'; o.tool = '同样的犁'; }
    if (/犁没换/.test(t)) o.tool = '同样的犁';
    if (/没(?:有)?(?:冒|看到)?黑烟/.test(t)) o.exhaust = '未见黑烟';
    if (/没(?:有)?别的(?:症状|表现|异常)/.test(t)) o.symptom = '未报告其他异常';
    if (/换了.{0,2}地|地块换/.test(t)) o.when = '换了地块';
    if (/排气管有黑烟|有黑烟|冒黑烟/.test(t) && !/没(?:有)?(?:冒|看到)?黑烟/.test(t)) o.exhaust = '冒黑烟';
    if (/同一块地/.test(t)) o.when = '同一块地';
    if (/同样的犁/.test(t)) o.tool = '同样的犁';
    if (/每亩|一亩/.test(t)) o.measure = '按面积比较';
    else if (/每小时|一小时/.test(t)) o.measure = '按工时比较';
    else if (/一箱油/.test(t)) o.measure = '按每箱油的作业量比较';
  }
  if (s.family === 'emission' && /像喷雾|喷淋图标/.test(t)) o.gauge = '用户描述图标像喷雾';
}

export function requestPurpose(t: string, prior?: FieldReport) {
  if (!prior) return;
  if (prior.family === 'power' && speedDefinition.test(t)) return 'rpm';
  if (summary(t) || /那我是不是还要换一个/.test(t)) return 'summary';
}

/** Explain what this particular contrast helps distinguish. These are
 * observations for triage, never component diagnoses or repair steps. */
export function contrastAdvice(s: FieldReport): string | undefined {
  const o = s.observed;
  switch (s.family) {
    case 'stuck':
      return '车轮已经陷住，先停止作业，按本机规程安全停车并防止车辆滑移。让人员远离车轮、车身和可能的牵引路线，不要猛加油门、钻车底或自行挂绳拖拽。请专业救援人员评估地面和车辆稳定性。';
    case 'rescueQuestion':
      return '若发生卷缠，立即联系当地急救和消防救援，说明准确位置及人员受困情况，警示旁人远离。只在安全位置能操作急停时停机并防止重启，不要靠近、倒转或拉拽。听从救援调度。';
    case 'crushQuestion':
      return '如果有人被压或夹住，立即呼叫当地消防救援和急救（中国大陆拨 119 和 120），报告准确位置和受困情况。警示旁人远离。只有在安全位置能操作急停时才停机，防止重启。不要挪车、升降农具、钻到车下或拉拽伤者，听从救援调度。';
    case 'shock':
      return '不要直接拉人或碰设备。立即拨打当地急救和消防电话，说明有人可能触电、所在位置及现场危险。提醒旁人远离。专业人员确认电源已隔离前，切勿接触伤者、车辆、线缆或积水。听从救援调度。';
    case 'crush':
      return '立即呼叫当地消防救援和急救（中国大陆拨 119 和 120），说明准确位置、可能受困的人数和机具状况。警示旁人远离。只有在安全位置能操作急停时才停机，防止重启。不要挪车、倒车、升降农具、钻到车下或拉拽伤者，听从救援调度。';
    case 'starterRunOn':
      return '不要继续行驶或再次起动。起动机可能没有脱开。能安全操作时按手册停车、停机并防止重启，请专业人员检修。不要短接、拆电线或靠近转动部件。若有焦味或冒烟，人员立即远离并联系消防救援。';
    case 'ropeFailure':
      return '先停用并防止误起动，别再拉绳试车。不要接绳凑合使用、把绳缠到手上或自行拆开带回位弹簧的起动装置。请专业人员按实机结构检修。';
    case 'entrapment':
      return '立即呼叫当地急救和消防救援，说明有人被农机卷缠和准确位置。警告旁人远离。只有在安全位置够得着急停时才停机，防止别人重新启动。不要靠近转动部件、倒转机器或拉拽伤者，听从救援调度。';
    case 'brakeLamp': return '你说的是制动灯不亮，这和制动踏板有没有效果要分开核对。后车可能看不到减速信号，请按本机规程安全停车，修复前不要上路。不要跨接开关或自行改线。';
    case 'startUnsafe':
      return '不要接线试启动或短接端子。车辆可能突然移动，还可能产生火花或起火。按本机规程停机并防止误启动，请合格人员检查起动供电和安全联锁。';
    case 'emission':
      return '先停止作业，按本机规程安全停车。保留仪表原文，不要屏蔽排放提示或绕过保护。尿素相关提示有多种含义，单凭图案不能确定是液位低还是系统故障。';
    case 'suspended':
      if (o.other === '农具下落，挂接状态待核实') return '请按本机规程安全停车、停机，提醒旁人远离农具、挂接处和可能滑动的范围。不要钻到下方、徒手托扶或重新举升。请专业人员现场核对农具是否仍可靠连接。';
      if (o.other === '仅靠液压或千斤顶支撑') return '不能只靠液压或千斤顶支撑，机具或车辆可能突然落下。人员立即远离下方和夹挤区，禁止钻入、松油管或操作升降。按本机应急规程安全停机，请专业人员现场处理。';
      if (o.motion === '回中位后悬挂仍在动作' && !o.other) return '操纵回中后仍有动作，请立即让所有人撤离农具下方和连杆夹挤区。按本机应急规程安全停机，防止误启动。不要压住提升臂、操作升降或松开油管，请专业人员现场处理。';
      if (o.motion === '悬挂自行抬升' && !o.other) return '悬挂可能意外动作。让所有人远离农具和连杆夹挤区，不要站在下方、压住提升臂或松开油管。按本机规程安全停机，防止误启动，请专业人员现场处理。';
      if (o.motion === '用户报告农具已落地且下方无人') return '你说农具已落地、下方无人。继续让人员远离夹挤区，按本机规程保持停机并防止误动作，请专业人员检查先前无法下降的原因。不要钻到下方或重新升起试验。';
      return o.other ? '禁止钻到下方。人员立即撤离农具下方和夹挤区，提醒旁人避开。不要用手托扶、松油管或操作升降。若有人无法安全撤离，立即呼叫应急救援。按本机应急规程安全停机，防止误动作，请专业人员现场处理。' : undefined;
    case 'lift':
      if (o.motion === '无法提升' && o.when === '冷车能提升，热车时抬不动') {
        return (o.symptom === '空载时也有同样表现' ?
          '空载也会出现，不能只归因于农具重。请维修人员按本机液压系统资料核对热机时的供油情况。' :
          '报修时说清提升能力随温度变化，暂时不能据此判定液压泵损坏。') +
          '远离悬起的农具和连杆，不要重新试举、拆管或调压。';
      }
      if (o.motion === '升起后自行下沉' && o.when === '运转时也下沉') {
        return '报修时说明运转中也会下降，不能只按停机后的沉降判断。请远离悬起的农具和连杆，不要靠近托举或拆管。';
      }
      if (o.motion === '升起后自行下沉') return;
      if (o.motion === '提升缓慢' && o.when === '冷车时' && !o.other) {
        return '如果记得热车后的提升速度，报修时一起说明，便于区分持续异常和只在冷车时出现的情况。请远离悬起的农具和连杆，不用重新试车。';
      }
      if (o.motion === '提升过程中抖动') return '先停用，远离悬起的农具和连杆夹挤区。报修时说清抖动发生在往上升的过程中，请按本机实装的提升系统查故障表。不要拆管、调压或试举。';
      if (o.symptom === '空载时也有同样表现' && (o.motion === '完全不动' || o.motion === '无法提升')) return '空载也升不起来，不能只归因于农具重。请维修人员先按本机资料核对油位、用油和进油是否受阻。远离悬起的农具，不要再试举、拆管或调压。';
      if (o.motion === '下降缓慢') return '你说的是往下放时慢。按本机规程安全停机，远离悬起的农具和连杆，不要压着农具试降或松开油管。';
      if (o.motion === '空载可以提升') return '空载能升只说明当时有提升动作。远离升降机构，不要为了判断故障加挂农具试验。';
      if (o.load || o.motion === '空载能提升，带载提升异常') {
        return (o.when?.includes('热车') ? '把热车和负载两个条件一起报给维修人员。' : '') +
          '空载能升，说明曾有提升动作。请维修人员先核对农具重量、重心和挂接方式与本机的适配，再核对带载提升能力。不能仅凭这一点断定液压泵损坏。不要加挂试验或靠近悬起的农具。';
      }
      if (o.motion === '作业中高度不稳') return '先区分作业中高度变化和停机后自己下沉。只回想已发生的情况，远离悬起的农具和连杆。';
      if (o.motion === '提升缓慢' && o.when && o.other) {
        return (o.other.includes('也慢') ? '多项动作一起变慢，请维修人员按本机油路图核对是否有共用的供油环节。' :
          '请维修人员先核对提升负荷与控制情况。仅凭其他动作的表现还不能排除供油问题。') +
          '远离悬挂和夹挤区，不用再热车试验或拆管测压。';
      }
      if (o.motion === '提升缓慢' && o.when && s.purpose === 'summary') return '请把出现的时机和当时挂的农具一起报给维修人员。若其他液压动作同期变慢，可再核对共用供油环节。不要试车、拆管或靠近悬起的农具。';
      return;
    case 'steering':
      if (o.other && /提升|装载机/.test(o.other)) return '转向和' + (o.other.includes('装载机') ? '装载机动作' : '提升') + '都出现变化。先按本机规程安全停车、停机，远离农具，不要继续行驶或试车。报修时请同时说明这两项变化，让专业人员按本机油路图确认有无共用供油环节。';
      return;
    case 'brakeNoise': {
      const details = [o.symptom, o.motion, o.other, o.liquid].filter(Boolean).join('，');
      const warning = o.liquid ? '远离漏油处，不要用手找漏点或松开接头。' : '';
      if (o.parked !== '已停稳') {
        if (!details) return;
        return '制动时有异响，' + details + '。提醒周围人避让，按本机应急规程安全停车，停稳后安全停机。' +
          warning + '不要试刹或继续行驶，请联系现场救援。';
      }
      return warning + '保持停机，不要试刹或开回去。请报修时说明“踩制动时有异响”' + (details ? '，' + details : '') +
        '。请维修人员到场核查制动系统，仅凭响声不能确定是哪一个部件。';
    }
    case 'brakes':
      if (o.other === '挂车缺少独立制动') return '不要牵引没有独立制动的挂车。已经在行驶时提醒旁人避让，按本机应急规程安全停车、停机，联系专业人员。不要靠试刹判断能不能拉。';
      if (o.parked === '已停稳') {
        const recorded = [o.motion, o.other, o.warning, o.change].filter(Boolean).join('，');
        return '保持停机，不要试刹或开回去。' + (recorded ? '报修时说明' + recorded + '。' : '') +
          '请合格维修人员到场核查制动系统，故障排除前不要行驶。';
      }
      if (o.motion || o.other) return '不要再开或试刹。按本机应急规程安全停车、停机，提醒旁人避让并联系现场救援。报修时说明' + [o.motion, o.other].filter(Boolean).join('，') + '。';
      return;
    case 'start':
      if (o.gauge === '灯光变暗' && o.engineSound === '起动时听到一声响' && !o.crank &&
          o.starter !== '手摇起动' && o.starter !== '拉绳起动') {
        return '把响声和灯光同时变化的情况告诉维修人员。若是电起动，请先核对起动供电和线路连接。凭这两点还不能判定电瓶损坏。不要反复打火、搭线或短接。';
      }
      if (o.starter && o.starter !== '电起动' || s.skipped.includes('starter')) return;
      if (o.crank === '起动机空转，未带动发动机') {
        return '这里说的是马达在转，发动机没跟着转。先停用，避免反复起动或短接。请维修人员核对起动传动是否接合。';
      }
      if (o.crank === '起动机未转' && o.gauge === '仪表灯亮') {
        return '仪表灯亮不能说明起动时供电充足。请维修人员核对起动供电、线路连接和安全联锁。不要短接或反复打火。';
      }
      if (o.crank === '起动机未转' && o.gauge === '灯也不亮') {
        return '灯和起动机都没反应，先请维修人员核对共用供电和线路连接。不要短接或反复打火。';
      }
      if (o.other === '想核对是否与蓄电池有关' || o.engineSound && o.gauge === '灯光变暗') {
        return '单凭这些现象不能断定电瓶损坏。请维修人员一起核对电源、连接线路和起动机。不要反复打火、搭电或短接。';
      }
      if (o.engineSound === '只确认马达有声响' && !o.crank) return '有声响还不能证明发动机被带起来了。';
      if (o.crank === '响了一声，发动机没被带动') return '报修时说清有响声但发动机没转。请维修人员区分起动供电和传动啮合，不用再试。';
      if (o.crank === '起动机转得慢' || o.gauge === '起动时灯光闪烁') {
        return (o.gauge ? '起动声和灯光变化要一起看。' : '') + '请优先让维修人员检查起动供电和线路连接。还不能判定就是电瓶坏了。不要反复打火、搭线或短接端子。';
      }
      if (o.crank?.includes('能转') && (o.change === '长时间停放过' || s.purpose === 'summary')) return '马达转和发动机实际被带动是两件事。若当时发动机确实跟着转却没着火，请维修人员核对起动许可和燃油供给。不要再次启动、拆油管或短接。';
      return;
    case 'rotation': {
      const stop = o.parked === '已停稳' ? '车已停稳，仍有卷入风险。按本机规程' : '先按本机规程安全停车、';
      if (o.motion === '断开后仍在转动') return stop + '停机并防止误启动。断开后仍在转动，不能据此确认动力已经隔离。' +
        '所有人远离转动部件，不要靠近查看、用手制停或重新接合试转。请专业人员现场核实。';
      if (o.when === '动力输出接合期间' && !o.other) return stop + '断开动力输出并停机，防止误启动。远离传动轴和农具，不要重新接合试转或绕过联锁。' +
        '报修时说明动力输出接合时的表现' + (o.motion ? '（' + o.motion + '）' : '') + '，请专业人员一起核对发动机和农具负载。';
      if (o.other || o.motion === '时转时停' || o.motion === '轴转得慢') return stop + '停机并防止误启动。所有人远离传动轴和农具。' +
        [o.motion, o.other, o.speed].filter(Boolean).join('，') + '。请专业人员核对动力输出和农具传动。不要安排旁人靠近观察、试转或徒手清理。';
      return;
    }
    case 'power':
      if (s.purpose === 'rpm') return '转速是发动机每分钟转多少圈，表上常写 rpm 或 r/min。它和车速不同。只要回忆干活时指针有没有往下走，没看也没关系，不用再开车。';
      if (s.purpose === 'summary') {
        if (o.change === '近期更换过柴油滤芯') return '时间上紧跟换滤芯，建议请维修人员先核对滤芯适配和更换后的燃油供给。时间相近不能证明滤芯有故障，不用先换件或拆管。';
        if (o.grip === '车轮打滑') return '先核对当时地面附着、农具负荷和作业条件。驱动轮空转时，车速变慢不等于发动机动力不足。不必再试车。';
        if (o.exhaust === '冒黑烟' && o.speed === '转速下降') return '转速随负荷下降，又出现黑烟。请维修人员对照农具负荷、进气是否受限和供油表现，不能据此判定喷油泵损坏。不要带负荷试车或先换件。';
        if (o.other === '同时反映油耗增加') return '请先对照近期的农具、耕深和地况，比较相同作业量的油耗，再把动力变化、排烟和最近保养情况一起报修。不用复现故障，也不用先换件。';
        if (o.when?.includes('作业') || o.when?.includes('负荷')) return '优先核对这次的负荷、所带农具和地况。没有明确的转速或车轮表现时，发动机出力与牵引问题仍需分开。不要带负荷试车。';
      }
      return;
    case 'noise':
      if (o.when === '转弯时响') return '请报修时注明转弯时响和听到声音的位置。声音会沿车体传递，仅凭位置不能判定差速器损坏。不要转弯试车或靠近运动部件听声。';
      if (o.when?.includes('离合')) return '请维修人员核对离合操纵和传动接合时的变化。先安全停机，不要反复踩踏试响。';
      return;
    case 'consumption':
      if (o.exhaust === '冒黑烟') return '同时有黑烟，请维修人员先核对作业负荷、进气和供油情况。不用加负荷试车，不能直接判定喷油器损坏。';
      if (o.when === '换了地块') return '换地后，土壤阻力和耕深可能不同。用以前的工时和作业面积记录对比相似地况，单看一箱油能干几天很难判断油耗是否异常。';
      if (o.measure === '按面积比较') return '按亩比较时，还要核对土壤、耕深和实际作业速度。用已有记录就行，作业量变化也会改变每亩的油耗。';
      return '比较油耗先统一作业量。每小时耗油和每亩耗油会受作业速度影响，还要结合土壤、耕深和农具。只用已有记录，不用下地重测。';
    default: return;
  }
}
