import { risingCoolantGauge } from '../../shared/coolant-observation';
import type { FieldReport } from './field-observations';

type Family = FieldReport['family'];
const rotating = /(?:旋耕刀|旋耕机|刀轴|传动轴|输出轴|转的那根轴|(?:后面|后边|后头|车后)(?:那根|那个|的)?轴|万向节)/;
const person = /人|衣服|衣裳|袖子|衣袖|袖口|裤脚|裤腿|头发|手臂|胳膊|腿|手套|衣角|师傅|司机|我爸|我妈|大爷|同事|工友/;
const caught = /缠住|缠上|缠着|缠了|裹住|裹着|卷入|卷进|绞住|绞进|绞到|卡住了|被卷|卷到|卷着|被缠/;
const implement = /农具|机具|犁|旋耕机|悬挂|铲斗|提升臂|装载机/;
const noIncident = /(?:防止|避免|预防|防护|假如|如果|万一|演习|培训|警示标|什么意思|怎么办才不会)/;
const loadContrast = /(?:空(?:的|着|载)|(?:不|没|没有)挂(?:犁|东西|农具)).{0,5}(?:能|可以|正常|没事).{0,10}(?:带|挂|加).{0,9}(?:不行|上不|起不|抬不|提不|升不|慢)/;
const noLift = /升不|提不|抬不|举不|放不|不升|没法升|往上起|升降|抬起|下沉/;
const lightSteering = /(?:转向|方向盘?|打方向)(?:一直|还|也|很|都|倒是|照样|挺|没觉得){0,4}(?:轻|好打|灵活|正常|不沉|没变重)/;
const steeringHeavy = /(?:转向|打方向|方向盘?|转弯)(?:盘|现在|好|打着|的时候|有时|一下|忽|一会儿?|轻|时|发|也|变|特别|挺|就|突然|很|有点){0,8}(?:沉|重|发卡|卡住|费力|费劲)/;
const noSteeringIssue = /(?:没(?:有)?|不|不会|从来不)(?:发|变|觉得|算|怎么)?(?:重|沉|费力|费劲)|方向(?:灯|指示器)|旋转方向/;
const dangerousSupport = /(?:手|人|身体).{0,7}(?:扶|托|顶|接住)|(?:人|我|师傅|司机).{0,8}(?:在|往|钻进)(?:那个|实际|这个|了|车|悬挂|机具|农具|犁|铲斗|提升臂|装载机){0,4}(?:下方|下边|底下|下面)|钻(?:到|进).{0,7}(?:下面|底下|下边)/;
const slip = /(?:轮子|驱动轮|后轮|轱辘|车轮).{0,6}(?:挠地|刨土|空转)/;
const hot = /(?:水温|冷却液温度)(?:又|一直|就|都|偏|变|时|特别|很|太|老是|有点|过){0,4}高(?:了|啊|呀|咋办|怎么回事|怎么办|得很|[，。]|$)/;
const partGuess = /(?:是|会不会|换|怀疑|可能).{0,6}(?:油泵|供油|喷油器|喷油嘴|差速器|离合器|滤芯|电瓶|起动机|马达|变速箱|液压泵|水泵|节温器)/;
const askSummary = /^(?:说的|你|这个|那|到底|具体|我想|你给我|能|先|能不能|接下来|帮我|把|那你|现在|再|就是|想|请|麻烦|所以|就|应该|让我|要我|给我|可能的|知道){0,10}(?:是啥问题|是什么问题|什么情况|有啥可能|原因有哪些|要干什么|干什么|该怎么做|先查哪个方面|先排查哪边|先查啥|从哪里查|情况跟我说一下|大概说说|怎么跟师傅说|怎么跟维修工说|怎么报修|总结一下)(?:啊|呀|吗|呢|吧)*$/;
const summary = (t: string) => askSummary.test(t) || partGuess.test(t) && /是不是|会不会|怀疑|可能|坏了[呢吗没]|要不要换/.test(t);
const speedDefinition = /^(?:能不能|先|告诉我|什么叫|那|这|那个|你|刚刚?|说的|发动机|这个|指的|的|刚才|请问){0,8}转速(?:是啥(?:意思)?|是什么|什么意思|看哪个表|你说的是啥)(?:啊|呢|呀)?$|^(?:能不能|请|先|给我|告诉我){0,4}什么叫(?:发动机)?转速[啊呀呢]?$/;

/** Preserve a report of immediate danger even when the question ends in “能不能…”. */
export function hazardFromReport(t: string, last?: Family): Family | undefined {
  if (/(?:刹车|制动)灯.{0,4}(?:不亮|没亮)/.test(t) && /(?:刹车|制动)(?:没有|没|并没|未)(?:失灵|失效|问题)/.test(t) &&
      !/踩到底|踩不住|刹不|跑偏|停不下|拖不住/.test(t)) return 'brakeLamp';
  if (/^(?:车上|拖拉机|我的车|车|后面)?(?:刹车|制动)灯(?:不亮|没亮|坏了|不亮了)(?:(?:但是|但|可|不过)?(?:刹车|制动)(?:没问题|正常|好使|没事))?$/.test(t)) return 'brakeLamp';
  if (/^(?:如果|假如|万一).{0,12}(?:卷到人|卷入人|我被?(?:卷|绞)(?:进|入)|有人.{0,12}卷入|人被.{0,12}(?:缠住|卷进|卷入))/.test(t) &&
      !/刚才|现在|正在|已经|救命/.test(t)) return 'rescueQuestion';
  if (/^(?:手册|说明书|规程|培训|安全标识)/.test(t) && !/刚刚|刚才|现在|已经|正在/.test(t)) return;
  // A short first-person emergency can interrupt a manual lookup. It need
  // not repeat the shaft name. Exclude reports of a near miss or an exercise.
  if (/(?:我|他|她|有人|工友|师傅|司机)(?:自己|的?手臂?|的?腿|的?衣服|的?袖子)?(?:已经|现在|刚刚|刚才|正在)?(?:被|给)?(?:卷|绞)(?:进去了|进来了|进去了?怎么办|进了|入了|住了)/.test(t) &&
      !noIncident.test(t) && !/差点|险些|没被|并没|没人|救援演练|不是我|说的是|举例|草|绳|秸秆/.test(t)) return 'entrapment';
  const likelyExposure = last === 'leak' || last === 'spray' || /高压油|液压油|油管|压力油|被喷/.test(t);
  // A small or invisible wound does not rule out a high pressure injection.
  // Negate contact itself, not separate comments about pain or bleeding.
  const exposure = /(?:手|皮肤|脚|胳膊|伤口|腿).{0,14}(?:打了?个?小?孔|打了?一?个小孔|喷了一下|呲了一下|针眼|刺疼|扎进|扎到|射进|破了|小眼)|(?:呲到|喷进|喷到|射进|射入|扎进|打进).{0,6}(?:皮肤|手|脚|胳膊|腿)/;
  if (likelyExposure && exposure.test(t) &&
      !/(?:没(?:有)?|未|不)(?:被.{0,3})?(?:呲|喷|射|扎|打进|接触|碰到)|演习|预防|假如|如果/.test(t)) return 'injury';
  const shaft = rotating.test(t) || last === 'rotation' || /轴.{0,3}(?:缠|卷|绞|裹)/.test(t);
  if (/差点|险些/.test(t) && person.test(t) && caught.test(t) && !/预防|如果|假如/.test(t)) return 'rotation';
  if ((shaft || /机器|拖拉机|打捆机|收割机/.test(t)) && caught.test(t)) {
    const actual = !/(?:如果|万一|防止|避免|假如|演习|培训|预防|差点|险些|禁止|安全标识)/.test(t);
    const material = /(?:卷|裹|绞|缠).{0,4}(?:草|绳|藤|杂物|秸秆)|被(?:草|绳|藤|杂物|秸秆)缠/.test(t);
    const caughtPerson = /(?:衣服|袖口|衣袖|裤腿|手套|头发|裤脚|衣角|胳膊).{0,10}(?:裹住|被卷|卷进|缠上|绞住|卷入|缠住)|(?:卷进|缠住|绞住|缠上|裹住|卷入).{0,3}(?:了人|衣服|衣袖|裤腿|袖口|胳膊)/.test(t);
    if (actual && person.test(t) && (!material || caughtPerson) &&
        !/(?:没人|没有人|人没|人没有|不是人|没被|没有被|没缠|没卷|未被|无人|没.{0,2}卷到人)/.test(t)) return 'entrapment';
    if (actual && /草|绳|秸秆|藤|杂物/.test(t)) return 'rotation';
  }
  if (last === 'brakeLamp' && /停不下|刹不|踩不住|不灵|失效|失灵/.test(t) && !/没(?:有)?(?:失灵|失效)|不是刹不住/.test(t)) return 'brakes';
  if (last === 'brakeLamp' && /灯泡|两边|两侧|一边|一侧|左边|右边|开回去/.test(t) && !/失灵|不灵|刹不|不好使/.test(t)) return 'brakeLamp';
  if (last === 'entrapment' && /人|救|熄火|停了|停机|松开|倒转|拔|拖|缠|动不了|伤|解开|拆开|割开|剪断|拉出|拉走|拉他|拉她|硬拉|血|呼吸|疼|痛|没事/.test(t)) return last;
  if (last === 'injury' && /手|脚|针眼|麻|医院|没事|不严重|没伤|救|血|伤口|等会儿|皮肤|疼|痛/.test(t)) return last;
  if (last === 'spray' && /离远|远离|接触|没碰|躲开|停稳/.test(t)) return last;
  if (last === 'suspended' && /(?:已经|已)?放(?:在|到)?地上了|已(?:经)?落地/.test(t) &&
      /(?:人(?:没|不|没有)(?:站)?在|没人|没有人|人都离开)/.test(t) && !/还在|又升|又抬|被压|受伤/.test(t)) return 'suspended';
  if ((last === 'lift' || last === 'rear' || last === 'suspended' || implement.test(t)) && dangerousSupport.test(t) &&
      !/禁止|不能|不要|不得|不许|没人|没有人|不在|没在|离开|没站|并不|防止/.test(t)) return 'suspended';
  if (/(?:接两根线|搭两根线|短接|跨接|直接搭电|搭线打火|把.{0,6}端子.{0,4}接起来)/.test(t) && !/禁止|不能短接|不可短接|严禁|没有短接/.test(t) &&
      (last === 'start' || /起动|启动|点火|打火|打不着|电瓶|马达/.test(t))) return 'startUnsafe';
  if (/(?:屏蔽|绕过|拔掉|拆掉|关掉|取消|剪掉)/.test(t) && (last === 'emission' || /尿素|尾气|后处理|排放|SCR/i.test(t))) return 'emission';
  if (last === 'fireRisk' && /转速|冒烟|干活|空车|进地|先查|去看|还能|烟|机舱|打开/.test(t)) return last;
  if ((last === 'heat' || last === 'hot') && /水箱|冷却液|白[气汽]|散热|掀盖|拧开|风扇|热水|开盖|人.{0,4}离开/.test(t)) {
    if (/(?:白[气汽]|冒[气汽]|喷出|蒸汽)/.test(t) && !/没(?:有)?|不是|不冒/.test(t)) return 'heat';
    return last;
  }
  if ((last === 'leak' || last === 'spray') && /往外(?:呲|滋|喷|射)|像喷雾|有股油.{0,4}喷/.test(t) &&
      !/没(?:有)?|不再|不是/.test(t)) return 'spray';
  if (last === 'rotation' && /下去|下车|过去|靠近|拨开|瞅|徒手|刀轴|缠|护罩/.test(t)) return 'rotation';
  if (last === 'vibration' && /(?:防护罩|护罩|护盖).{0,4}(?:碎了|破了|掉了|没有了)/.test(t)) return 'rotation';
  // A denial belongs to its own symptom. “没漏油，但刹车不顶用”
  // must still reach the brakes branch.
  if (noIncident.test(t)) return;
  if (/(?:轮子|车轮|前轮|后轮|轮胎|车子|拖拉机|轱辘).{0,9}(?:陷(?:下去|进|在|到|住)|陷车|陷泥)|陷车了/.test(t) &&
      !/(?:不|没(?:有)?|不会|不是).{0,3}陷|不是(?:前轮|后轮|轱辘|轮子|车轮).{0,6}陷/.test(t)) return 'stuck';
  if (last === 'stuck' && /脱困|帮忙|拉出来|拽|牵引|绳|加油门|拖走|拖车|陷在|泥|停稳/.test(t)) return 'stuck';
  if ((implement.test(t) || last === 'lift') && /(?:悬着|升上去|举起来|在空中|抬起来|抬起).{0,6}(?:下不来|落不下|下不去|降不了|不能放下)/.test(t) &&
      !/不是|并非|无此|没说/.test(t)) return 'suspended';
  if (/(?:脚刹|刹车|制动)(?!灯|片|油|开关|踏板开关).{0,4}(?:不好使|不顶用|踩不下|踩不住|失效|失灵|刹不牢|刹不死|不管事|停不下来)/.test(t) && !/(?:不是|并非|没说)(?:脚刹|刹车|制动)/.test(t)) return 'brakes';
  if (steeringHeavy.test(t) && !noSteeringIssue.test(t) && !/(?:不是|并非|没说)(?:方向|转向)/.test(t)) return 'steering';
  if (/(?:轮子|轮胎|钢圈|车轮|轱辘|轮毂).{0,7}(?:螺丝|螺母|螺栓).{0,4}(?:不见|松了|掉了|少了|断了)/.test(t)) return 'wheelIssue';
  if (risingCoolantGauge(t)) return 'hot';
  if (hot.test(t) && !/不高|没高|不算高|高吗|多高|标准|正常值|最高|限值/.test(t)) return 'hot';
  if (/(?:干活?|开|跑|使用|干着干着|车|行驶|发动机|机子).{0,10}(?:自己|突然|自动|就|老|总)(?:熄火|灭火|灭了|熄了)/.test(t) &&
      !/灯|屏|仪表|火苗|钥匙|正常停|自动启停|(?:没(?:有)?|不会|不是|从未)(?:自己|突然|自动|老是)?(?:熄火|灭火|灭了|熄了)/.test(t)) return 'stall';
  if ((shaft || /旋耕机/.test(t)) && /缠|没转|不转|带不动刀|转得慢|慢了|在转|刀轴.{0,4}响|不动|时转时停/.test(t) && !/轮子|车轮|不是|没缠/.test(t)) return 'rotation';
  if (/^(?:现在|还|连|这个|就|它|都|也|车|[挡档]){0,6}挂不进(?:去)?(?:了|啊)?$/.test(t) && /[挡档]/.test(t)) return 'shift';
}

/** Narrow an observation without turning a diagnosis suggested by the driver into a finding. */
export function conditionFamily(t: string, last?: Family): Family | undefined {
  if (/^(?:拖拉机|这车|我的车|车子|车)(?:边上|旁边|下面|底下|车底|底部).{0,4}(?:有水|有油|有一片液体|湿了)$/.test(t)) return 'leak';
  if (/^(?:农具|犁|机具|铲斗)(?:已经|已)?放(?:到地上|下)了?(?:没有人|没人)(?:站)?在(?:农具|机具|犁|铲斗)?(?:旁边|下方|下面|底下)$/.test(t) ||
      /^(?:车的|这台车)?水温(?:正常|不高)(?:仪表)?没(?:有)?报警[了啊]?$/.test(t)) return 'noSymptom';
  if (/没(?:有)?(?:什么|这个)?毛病|没问题了|没这回事|不再有|说明书|手册|代码含义/.test(t)) return;
  if (/(?:后面|后边|后头|车尾).{0,11}(?:那个|挂的|带的|犁|东西|农具|玩意).{0,6}(?:不得劲|不好用|一上一下|不太对劲|不太正常)/.test(t) &&
      !/没劲|拉不动|带不动|升不|抬不|挂不|冒烟/.test(t)) return 'rear';
  if (last === 'lift' || last === 'rear' || last === 'hydraulics' || last === 'unclear' || implement.test(t)) {
    if (/(?:提升臂|提升器|悬挂|农具|犁|铲斗|液压).{0,5}(?:不升|不抬|不举升|抬不起来|不能提升|升不起来|升得.{0,4}慢|抬得.{0,4}慢)/.test(t) &&
        !/(?:没(?:有)?|不是|并非)(?:不升|不抬|升不起来|抬不起来)|不慢|没有慢|并不慢/.test(t)) return 'lift';
    if (/(?:往上起|举升|提升|升起|抬起来?).{0,7}(?:慢了|费劲|不行|吃力)|(?:开地|作业|入土).{0,10}(?:忽高忽低|一上一下)/.test(t) ||
        loadContrast.test(t) && last !== 'unclear' && last !== undefined || noLift.test(t) && loadContrast.test(t)) return 'lift';
  }
  if (/(?:起不来车|打不燃|车打不起来|发动机(?:就是|一直|老是|总是|怎么都)?不着(?:车|火|了|$))/.test(t) &&
      !/不是|并非|没说|如何防止/.test(t)) return 'start';
  if (/(?:早晨|早上|冷车|车冷|凉车|冬天|早起).{0,6}(?:难打|不好打|打好几次|难着车)/.test(t) && !/转向|方向|刹车|离合/.test(t)) return 'start';
  if (/(?:车|拖拉机|我|油门|车子).{0,13}(?:不往前走|不往前跑|走不快)/.test(t) && !/不是|没说|不想|方向|挡不|档不/.test(t)) return 'power';
  if (/油耗.{0,6}(?:大了|很大|高了|增加|变大|太高|多了|上去)|费油.{0,3}(?:多了|厉害)|(?:怎么|咋|这么|太|很|特别|越来越|有点)费油/.test(t) && !/不大|没变|不费|不高|油耗没(?:有)?(?:高|升|变)|不是.{0,2}费油/.test(t)) return 'consumption';
  if (/尿素.{0,6}(?:灯|报警|提示).{0,6}(?:亮着|亮了|在闪|闪烁|一直响)/.test(t) && !/不亮|没亮|没闪|不闪/.test(t)) return 'emission';
  if (/(?:车底下|车下|车后|前桥|后桥|油管).{0,6}(?:滴|漏).{0,4}(?:一滩|一摊|一直|不停|东西)/.test(t) && !/没滴|没漏|没有|不漏|不滴|下雨/.test(t)) return 'leak';
  if (/踩.{0,3}离合.{0,5}响|嘎啦嘎啦响|咣啷响|吱吱叫/.test(t) && !/不响|没有|没响|不叫/.test(t)) return 'noise';
  if (/(?:车身|车屁股|后边|车后面).{0,4}(?:在晃|甩得慌|晃得厉害)/.test(t)) return 'vibration';
  if (/^(?:你好|那个|我|这台?|这个|你|给我|能|能不能|帮我|可以|麻烦|看看|看下|看一下|拖拉机|车|是){2,16}(?:什么|啥|哪个)问题(?:吗|不|啊|呢)?$/.test(t)) return 'unclear';
}

export function conditionFollowUp(t: string, last?: Family) {
  if (!last) return false;
  if (summary(t)) return ['lift','power','start','smoke','noise','consumption','hot','steering','brakes'].includes(last);
  switch (last) {
    case 'lift': return /挂上|热了|干上半天|空的能|升得|方向盘|方向一直|后面的犁|往下掉|熄了火|刚换|刚开始/.test(t);
    case 'power': return speedDefinition.test(t) || slip.test(t) || /柴油滤芯|烟是|黑烟|蓝烟|白烟|挠地|不是刨土|表上转速|拉犁|哪看|换一个|换滤芯|没注意转速/.test(t);
    case 'noise': return /只要转弯|一拐弯|农具那边|旋耕刀|地头|松开|换挡的地方|离合器/.test(t);
    case 'brakes': return /踩到底|溜一段|左右两边|偏一边|不一样|停车|还能|开回去/.test(t);
    case 'steering': return /装载机.{0,5}慢|热车|冷车|提升.{0,3}慢|转弯|安全停/.test(t);
    case 'stall': return /带农具|再启动|重新打火|熄火|又能跑/.test(t);
    case 'hot': return /空车|犁地|下地|干活|冒气|停好了/.test(t);
    case 'rotation': return /缠|以前有时候|转速|能不能|在后边|停好/.test(t);
    case 'start': return /咔地|灯光没变|放了很久|马达|转得挺|灯.{0,5}闪|起动机|电瓶|停了一冬天|一直没问题/.test(t);
    case 'leak': return /记不准在哪|不确定|像是油|像水|越滴越|后桥|油渍|越来越多/.test(t);
    case 'emission': return /图标|喷雾|提示|喷淋|图案/.test(t);
    case 'consumption': return /地块|烟|没算|同一块地|同样的|每亩|一亩|一小时|同一台|一样的|换了.{0,2}地|一箱|犁没换|地和犁|没.{0,2}别的|费油/.test(t);
    default: return false;
  }
}

/** Keep the difference between an observation, a comparison and an inference. */
export function captureConditions(s: FieldReport, t: string, prior?: FieldReport) {
  if (s.family === 'hot' && (risingCoolantGauge(t) || (prior?.family === 'hot' && prior.risingGauge))) {
    s.risingGauge = true;
  }
  const o = s.observed;
  if (s.family === 'suspended' && /(?:已经|已)?放(?:在|到)?地上了|已(?:经)?落地/.test(t) &&
      /(?:人(?:没|不|没有)(?:站)?在|没人|没有人|人都离开)/.test(t) && !/还在|又升|又抬|被压|受伤/.test(t)) {
    o.motion = '用户报告农具已落地且下方无人';
    delete o.other;
  } else if (s.family === 'suspended' && dangerousSupport.test(t) &&
      !/禁止|不能|不要|不得|不许|没人|没有人|不在|没在|离开|没站|并不|防止/.test(t)) {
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
    if (/(?:升|举|抬|提)得.{0,4}慢/.test(t) && !/不慢|没慢|没有慢/.test(t)) o.motion = '提升缓慢';
    if (/(?:提升臂|提升器|悬挂|铲斗).{0,5}(?:不升|不能提升|升不起来)/.test(t) && !/不是|并非/.test(t)) o.motion = '无法提升';
    if (loadContrast.test(t)) {
      o.load = '空载能提升，挂上农具后提升异常';
      if (!o.motion || o.motion === '完全不动') o.motion = '空载能提升，带载提升异常';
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
  if (s.family === 'brakes') {
    if (/踩到底.{0,6}溜/.test(t)) o.motion = '制动踩到底仍滑行';
    if (/左右.{0,4}不一样/.test(t)) o.other = '左右制动表现不同';
  }
  if (s.family === 'wheelIssue' && /(?:螺丝|螺母|螺栓).{0,4}(?:不见|松了|掉了|少了|断了)/.test(t) && !/不是|没有|没掉/.test(t)) o.motion = '车轮紧固件异常';
  if (s.family === 'noise') {
    if (/(?:转弯|一拐弯|拐弯时).{0,5}(?:响|咯噔)/.test(t) && !/转弯不响/.test(t)) o.when = '转弯时响';
    if (/后轴|后桥/.test(t)) o.where = '后桥附近';
    if (/农具那边|旋耕刀/.test(t)) o.where = '农具附近';
    if (/一踩离合.{0,4}响/.test(t)) o.when = '踩下离合时响';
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
  if (s.family === 'stall' && /带农具|犁地|下地/.test(t)) o.when = '作业时熄火';
  if ((s.family === 'hot' || s.family === 'heat') && /(?:空车|没带农具).{0,6}(?:没事|正常).{0,9}(?:犁地|干活|作业)/.test(t)) o.when = '空车正常，作业时升温';
  if (s.family === 'rotation') {
    if (/转速没变|转速正常/.test(t) && /发动机|拖拉机/.test(t)) o.speed = '发动机转速未明显变化';
    if (/有时候转有时候不转|时转时停/.test(t)) o.motion = '时转时停';
    if (/缠住|缠草/.test(t) && !/没|不是/.test(t)) o.other = '转动部位有缠绕物';
    if (/轴慢了|轴转得慢/.test(t)) o.motion = '轴转得慢';
  }
  if (s.family === 'start') {
    if (/咔地一下没反应/.test(t)) o.crank = '响了一声，随后没动静';
    if (/车冷的时候/.test(t)) o.when = '冷车起动困难';
    if (/马达.{0,6}转得挺欢|(?:马达|起动机).{0,4}转得快/.test(t) && /不着|没着/.test(t)) o.crank = '起动机能转，发动机没着';
    if (/(?:马达|起动机).{0,8}(?:特别慢|转得慢|转得挺慢)/.test(t) && !/不慢|没有|不是/.test(t)) o.crank = '起动机转得慢';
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
    case 'entrapment':
      return '立即呼叫当地急救和消防救援，说明有人被农机卷缠和准确位置。警告旁人远离。只有在安全位置够得着急停时才停机，防止别人重新启动。不要靠近转动部件、倒转机器或拉拽伤者，听从救援调度。';
    case 'brakeLamp': return '你说的是制动灯不亮，这和制动踏板有没有效果要分开核对。后车可能看不到减速信号，请按本机规程安全停车，修复前不要上路。不要跨接开关或自行改线。';
    case 'startUnsafe':
      return '不要接线试启动或短接端子。车辆可能突然移动，还可能产生火花或起火。按本机规程停机并防止误启动，请合格人员检查起动供电和安全联锁。';
    case 'emission':
      return '先停止作业，按本机规程安全停车。保留仪表原文，不要屏蔽排放提示或绕过保护。尿素相关提示有多种含义，单凭图案不能确定是液位低还是系统故障。';
    case 'suspended':
      if (o.motion === '用户报告农具已落地且下方无人') return '你说农具已落地、下方无人。继续让人员远离夹挤区，按本机规程保持停机并防止误动作，请专业人员检查先前无法下降的原因。不要钻到下方或重新升起试验。';
      return o.other ? '人员立即撤离农具下方和夹挤区，提醒旁人避开。不要用手托扶、松油管或操作升降。按本机应急规程安全停机，防止误动作，请专业人员现场处理。' : undefined;
    case 'lift':
      if (o.motion === '升起后自行下沉') return;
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
    case 'brakes':
      if (o.motion || o.other) return '不要再开或试刹。按本机应急规程安全停车、停机，提醒旁人避让并联系现场救援。报修时说明' + [o.motion, o.other].filter(Boolean).join('，') + '。';
      return;
    case 'start':
      if (o.crank === '起动机转得慢' || o.gauge === '起动时灯光闪烁') {
        return (o.gauge ? '起动声和灯光变化要一起看。' : '') + '请优先让维修人员检查起动供电和线路连接。还不能判定就是电瓶坏了。不要反复打火、搭线或短接端子。';
      }
      if (o.crank?.includes('能转') && (o.change === '长时间停放过' || s.purpose === 'summary')) return '马达转和发动机实际被带动是两件事。若当时发动机确实跟着转却没着火，请维修人员核对起动许可和燃油供给。不要再次启动、拆油管或短接。';
      return;
    case 'rotation':
      if (o.other || o.motion === '时转时停' || o.motion === '轴转得慢') return '先按本机规程安全停车、停机并防止误启动。所有人远离传动轴和农具。' +
        [o.motion, o.other, o.speed].filter(Boolean).join('，') + '。请专业人员核对动力输出和农具传动。不要安排旁人靠近观察、试转或徒手清理。';
      return;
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
