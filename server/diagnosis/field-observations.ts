import type { DiagnosticReply } from '../../shared/diagnosis';

/**
 * Replayed solely from the current user's reports. These are observations for
 * narrowing a query, never manufacturer evidence, completed tests or a diagnosis.
 * No extra persistence, provider call or lookup. A different machine resets it.
 */
type Family = 'unclear' | 'rear' | 'rotation' | 'hydraulics' | 'power' | 'lift' | 'start' | 'noise' | 'leak' | 'display' | 'heat' |
  'brakes' | 'steering' | 'spray' | 'injury' | 'suspended' | 'oilLight' | 'vibration' | 'steeringUncertain' | 'steeringShake' | 'smoke' | 'stall' | 'hot' | 'temperature' | 'pressure';
type Slot = 'symptom' | 'speed' | 'grip' | 'motion' | 'crank' | 'where' | 'when' | 'liquid' |
  'engineSound' | 'gauge' | 'warning' | 'change' | 'exhaust' | 'parked' | 'implement' | 'tool';
export interface FieldReport {
  family: Family;
  observed: Partial<Record<Slot, string>>;
  skipped: Slot[];
  turns: number;
  /** Questions actually sent in this branch, never treated as observations. */
  offered?: string[];
  deferred?: Slot;
  askedAboutSlip?: boolean;
}
type Question = { slot: Slot; text: string; options: string[] };
const ask = (slot: Slot, text: string, ...options: string[]): Question => ({ slot, text, options });
const parked = ask('parked', '人和车现在已经在安全位置停稳了吗？', '已经安全停稳', '还没有停稳');
const speed = ask('speed', '没劲那会儿，发动机转速也往下掉，还是声音很稳、车却走不动？',
  '转速也掉', '转速稳，车走不动', '没留意');
const warning = ask('warning', '当时仪表上有没有报警灯或报码？记得的话直接说亮了什么或报了什么码。',
  '没看到报警', '亮了灯', '没留意');
const when = ask('when', '你记得是平时空车也这样，还是一带农具干活才出现？', '空车也这样', '带农具才这样', '没留意');
const change = ask('change', '第一次出现前，有没有刚做过保养、换过农具，或者停放了很久？',
  '刚保养过', '刚换了农具', '停了很久', '没印象');
const position = ask('where', '按当时看到或听到的，大概在车头、驾驶位置附近，还是车后面？',
  '在车头', '驾驶位置附近', '在车后面', '说不准');
const seen = (s: FieldReport, key: Slot) => !!s.observed[key] || s.skipped.includes(key);
const urgent = new Set<Family>(['rotation', 'stall', 'hot', 'temperature', 'pressure', 'brakes', 'steering', 'spray', 'injury', 'heat', 'suspended', 'oilLight', 'steeringUncertain', 'steeringShake']);
export const fieldDanger = (s?: FieldReport) => !!s && urgent.has(s.family);

function next(s: FieldReport): Question | undefined {
  if (s.skipped.length >= 2 || s.turns >= 7) return;
  const o = s.observed;
  const pick = (...items: Question[]) => {
    const missing = items.filter(item => !seen(s, item.slot) && !s.offered?.includes(item.text));
    return missing.find(item => item.slot !== s.deferred) ?? missing[0];
  };
  switch (s.family) {
    case 'unclear':
      return pick(ask('symptom', o.where === '车后'
        ? '后面具体是哪种表现，农具抬不起来、有怪响，还是有东西往下滴？'
        : '最明显的变化是什么？比如打不着、干活没劲、农具抬不起来，或者有怪响。',
      ...(o.where === '车后' ? ['农具抬不起来', '有怪响', '往下滴东西'] :
        ['打不着', '干活没劲', '农具抬不起来', '有怪响']), '说不准'), warning, position);
    case 'hydraulics':
      return pick(ask('symptom', '你看到的是农具升降不正常、车下有油迹，还是液压那边有怪声？',
        '农具升降不正常', '车下有油迹', '液压那边有怪声', '说不准'), position, warning);
    case 'power':
      return pick(o.engineSound && !o.speed ? ask('speed', '当时看过转速表吗？没看也没关系，不用重新开车。', '转速降了', '转速没变', '没看') : speed,
        ...(o.speed === '转速或声音平稳'
          ? [ask('grip', s.askedAboutSlip
            ? '你当时看见驱动轮刨土了吗？没看清也可以直接说。'
            : '那会儿驱动轮是在原地刨土打滑，还是轮子也没怎么转？', '轮子在刨土', '轮子没怎么转', '没留意')]
          : []),
        when,
        ...(o.speed === '转速下降' || o.speed === '转速提不上去' ? [ask('exhaust',
          o.speed === '转速下降' ? '掉转速时，排气颜色有没有明显变化？' : '转速提不上去时，记得排气颜色有变化吗？', '冒黑烟', '冒白烟', '没看出变化', '没留意')] : []),
        warning, change);
    case 'rear':
      return pick(ask('motion', '回想当时，农具是升降完全不动、升得很慢、升起后自己往下掉，还是能升降但干活带不动？',
        '升降完全不动', '升得很慢', '升起后自己往下掉', '能升降但带不动'), warning, change);
    case 'rotation':
      return o.parked === '已停稳' ? pick(warning, change) : pick(parked);
    case 'lift':
      return pick(ask('motion', '当时农具是完全不动、能升但很慢，还是升上去又自己往下掉？',
        '完全不动', '升得很慢', '升上去又下沉', '没留意'),
      ask('when', '冷车就这样，还是用一阵、车热了才出现？', '冷车就这样', '热车才这样', '没留意'),
      ask('implement', '是后面挂着的农具，还是前面的装载机？', '后面挂的农具', '前装载机', '不清楚'), warning, change);
    case 'start':
      return pick(ask('crank', '上次拧钥匙时，马达没反应、转得慢，还是转得挺快但发动机没着？',
        '马达没反应', '马达转得慢', '马达转得快但没着', '没听清'), warning, change);
    case 'smoke':
      return pick(ask('when', '烟是在刚起动时就有，还是干活带上负荷才有？', '刚起动就冒烟', '干活才冒烟', '没留意'),
        ask('speed', '冒烟时，发动机转速有没有跟着掉？', '转速也掉', '转速没变', '没留意'), warning, change);
    case 'vibration':
      return pick(ask('where', '当时是方向盘抖、座位附近抖，还是后面的农具在抖？', '方向盘抖', '座位附近抖', '后面农具抖', '分不清'),
        ask('when', '记得停着时也会抖，还是一走才抖？', '停着也抖', '一走才抖', '没留意'), warning);
    case 'noise':
      return pick(position, ask('when', '怪声是车停着时也有，还是一走起来才响？', '停着也响', '走起来才响', '没留意'), warning, change);
    case 'leak':
      return pick(ask('liquid', '凭已经看到的痕迹，更像是油、水一样的液体，还是看不出来？',
        '像油', '像水', '看不出来'), position, warning);
    case 'display':
      if (o.gauge === '看起来像电池的图标') return pick(ask('when',
        '只是通电时亮了一下，还是发动机已经运转后还亮着？', '只在通电时亮', '发动机运转后还亮', '记不清'), change);
      if (o.gauge === '仪表指示异常') return pick(warning, change);
      return pick(ask('symptom', '当时是水温表进红区，还是有指示灯亮了？记得图标或文字也可以直接说。',
        '水温表到红区', '亮了灯', '不清楚'), warning);
    case 'temperature':
      if (o.parked === '已停稳' && o.symptom === '有其他报警') {
        return pick(ask('gauge', '记得报警的图标、文字或代码吗？想不起来就先不用找。', '像个油壶', '像个电池', '没留意'));
      }
      return o.parked === '已停稳'
        ? pick(ask('symptom', '你是看到水温表偏高、别的报警，还是发现有地方冒热气？只说已经看到的。', '水温表偏高', '有别的报警', '冒热气', '不清楚'), warning)
        : pick(parked);
    case 'stall': case 'hot': case 'pressure':
      if (o.parked === '已停稳') {
        if (s.family === 'stall') return pick(ask('when', '当时是行驶中、原地怠速，还是带着农具干活时熄火的？', '行驶时', '怠速时', '干活时', '没留意'), warning, change);
        if (s.family === 'pressure') return pick(ask('symptom', '当时是农具升降失常、看到漏油，还是表上有压力指示？',
          '升降失常', '看到漏油', '压力表有变化', '说不准'), warning);
        return pick(ask('gauge', '记得水温表当时进红区了吗？只说当时看到的就行。', '进了红区', '没到红区', '没留意'), warning);
      }
      return pick(parked);
    case 'suspended': case 'oilLight': case 'steeringUncertain': case 'steeringShake':
    case 'heat': case 'brakes': case 'steering': case 'spray':
      return pick(parked);
    case 'injury': return;
  }
}

const unsure = /^(?:我|这个|那个|也|还|真|暂时|还是|当时|实在|就|有点|都|没太){0,5}(?:不知道|不晓得|不晓得咋说|说不上来|不(?:太)?清楚|不确定|没留意|没印象|没听清|没注意|没看见|记不清|记不得|说不准|说不清(?:楚)?|看不(?:太)?出来|看不太明白|记不住|没看(?:过)?|没听见|忘记了|分不清|忘了)[了啊吧呢呀哦嘛]*$/;
const separate = /(?:再|另|换)(?:来)?(?:问)?(?:一)?个(?:新)?(?:故障|事|问题)|说别的|题外话|不说这个|换(?:一)?台|另(?:外)?一台/;
const explicitLookup = /手册|说明书|原文|页码|第.{1,6}[节页章]|图号|[Kk][Bb]-|型号对比|规格|参数|扭矩|胎压|标准值|多少(?:毫|公|千|升|伏|安|转|度)|保养周期|什么型号|(?:报码|代码|故障码).{0,12}(?:意思|含义|\d)|\d{3,6}[.．]\d{1,2}|怎么(?:换|拆|修|调)|教我|维修步骤|原理|是什么意思|代表什么|含义|如何(?:调|拆|修|更换)|取消诊断|暂停诊断|停止诊断|结束诊断|已修好|已解决/i;
// “一抬就掉” describes movement. It says nothing about the cause or
// which implement is fitted. Keep a drop in engine speed in the power branch.
const sinking = /(?:抬|升|提)(?:起(?:来)?|上(?:来|去)?)?(?:它|了|就|又|自己|马上|往下|慢慢|一直|一会儿?){1,6}(?:掉|落|下沉)|升上去又.{0,3}下/;
const oilSymbol = /油壶|机油(?:压力)?(?:灯|报警|警告)/;
const rearTool = /(?:后面|后边|后头|后部).{0,7}(?:挂|带).{0,4}(?:东西|机器|机子|家伙|农具|旋耕机|犁)/;
const slowLift = /(?:抬|升|提).{0,5}(?:很慢|太慢|慢吞吞|得慢|慢了)|(?:慢慢|一点点).{0,4}(?:往上|抬|升)/;
const drop = /(?:升|抬|提|起).{0,18}(?:自己|自行|慢慢).{0,6}(?:落|下沉|往下走|往下掉|掉下)/;
const rotationStopped = (text: string) => /不转|没有转动|转不起|转不动/.test(text) &&
  !/不是不转|不是转不动|起动机|启动机|马达|车轮|轮子|发动机|方向盘/.test(text);
const delayed = /(?:过|跑|用|干|工作|开|耕|走|热).{0,5}(?:分钟|小时|钟头|一会儿?|一阵|半天).{0,7}(?:后|才|就|开始|出现|不行)/;
const red = /红格|红区|到顶|爆表|开锅|冒汽|冒蒸汽/;
const hasRed = (text: string) => red.test(text.replace(
  /(?:没(?:有)?|未|还差.{0,3}|差点|快要?|接近|不到|尚未)(?:到达?|进(?:到|入)?|上|在)?(?:红格|红区|到顶|爆表|开锅|冒汽|冒蒸汽)/g, ''));
// Steam at the radiator is urgent even if no gauge reading was given.
const steam = (text: string) => /(?:冒|喷)(?:出来|出|着|了|起)?(?:一股|很多)?(?:白|热|蒸|水蒸)?[气汽]/.test(
  text.replace(/(?:不再|并未|没(?:有)?|未|不是)(?:在|往外)?(?:冒|喷)(?:出|着|了)?(?:白|热|蒸|水蒸)?[气汽]/g, ''));
const looseStart = /(?:不(?:太)?好|很难|不能)(?:起动|启动|着火)|(?:发动|起动|启动)不起(?:来)?|(?:起动|启动).{0,4}困难|(?:打火|点火|钥匙|起动机|启动机|马达).{0,12}(?:不响|没反应|着不了|没着|打不燃|转不动)|(?:转了?|点火).{0,6}着不了/;
function recognize(t: string): Family | undefined {
  if (/制动.{0,4}(?:失灵|失效)|刹不住|刹(?:车)?不灵|没(?:有)?刹车|刹车.{0,6}(?:不灵|刹不住|不管用|没用|失灵|失效|踩到底|踩不动)|停不住车/.test(t)) return 'brakes';
  if (/(?:转向|方向盘).{0,10}(?:卡顿|卡住|卡死|发卡|卡一下|不正常|不好使|变重|太重|沉重|异常)/.test(t) && !explicitLookup.test(t)) return 'steering';
  if (/方向(?:盘)?.{0,5}(?:打不动|转不动|死沉|失灵|失控|拐不动|转不过来|不听使唤)|拐不过来|转向.{0,4}(?:失灵|失效)/.test(t)) return 'steering';
  if (/(?:油管|油液|液压油|压力油|高压油管).{0,7}(?:喷|迸|爆裂|破裂)|喷油.{0,4}(?:扎|手)|油.{0,5}往外喷/.test(t)) return 'spray';
  if (/(?:快|马上|突然|行驶|干活|开着|走着|跑着|发动机|柴油机|拖拉机).{0,10}(?:熄火了|自己熄火|突然熄火|老是熄火|无故熄火|自动熄火|突然灭火|突然停转)/.test(t) &&
      !/(?:已|我|手动|主动|我把车|停车|停稳|钥匙|怎么|需要|应该|让它|要求).{0,5}熄火/.test(t)) return 'stall';
  if (/液压.{0,5}(?:没(?:有)?压力|压力.{0,3}(?:没了|低了|上不去))/.test(t)) return 'pressure';
  if (/冷却液|水箱|散热器|水温/.test(t) && steam(t) ||
      hasRed(t) && /开锅了|(?:水温|冷却液温度).{0,10}(?:红格|红区|到顶|爆表)/.test(t)) return 'heat';
  if (/(?:^|这车|这个车|机器|现在|就是|感觉|表上|仪表上)温度(?:好像|有点儿?|挺|很|太|一直|特别|偏|有些|有一点)?高/.test(t) &&
      !/水温|油温|气温|环境|天气|空调|室内|室外|冷却液/.test(t) && !explicitLookup.test(t)) return 'temperature';
  if (/水温.{0,6}(?:高了|太高|过高|有点高|很高|一直高|偏高|往上窜|快到红区|接近红区|差点进红区)/.test(t) && !explicitLookup.test(t)) return 'hot';
  if (/方向盘.{0,4}(?:发抖|抖动|抖得|一抖一抖|抖$|震动)/.test(t)) return 'steeringShake';
  if (/(?:农具|犁|铲斗|悬挂|提升器).{0,12}(?:放不下|降不下|落不下|掉不下|卡在半空|悬在上面)/.test(t)) return 'suspended';
  if (oilSymbol.test(t) && /红灯|是红的|亮(?:了|着)?|警告|报警/.test(t)) return 'oilLight';
  if (hasRed(t) && /表.{0,6}(?:红格|红区|到顶|爆表)/.test(t) || /仪表.{0,8}(?:一直叫|不停响|滴滴|报警|有点?问题|不对劲|灯亮|有.{0,4}灯亮)|干活.{0,4}温度高|(?:亮了|亮着)(?:个|一个)?(?:红|黄)?灯/.test(t)) return 'display';
  if (!explicitLookup.test(t) && /农具|旋耕机|刀轴|传动轴|动力输出轴/.test(t) &&
      rotationStopped(t)) return 'rotation';
  if (looseStart.test(t)) return 'start';
  if (drop.test(t) || slowLift.test(t)) return 'lift';
  // “带犁没劲” is a load observation. “抬犁没劲” is a lift observation.
  if (!/(?:提升|升降|抬|举|提犁|提农具|升起|农具下降|下沉)/.test(t) &&
      /农具|旋耕机|挂的东西|犁|耙|播种机|深松机/.test(t) &&
      (/带不动|拉不动/.test(t) || /(?:带|拉|拖|挂|干活|耕地|犁地|作业|下地)/.test(t.replaceAll('拖拉机', '')) &&
        /没(?:有)?(?:啥|什么)?(?:劲|力气)|走不动|憋车|掉转速|不出力/.test(t))) return 'power';
  if (rearTool.test(t) && /不(?:太|大|咋|怎么)?好(?:使|用)|不正常|不太对|有毛病|不对劲/.test(t) &&
      !/升降|提不起|升不起|抬不起|抬不动|带不动|怪响|漏油/.test(t)) return 'rear';
  if (sinking.test(t) || /(?:农具|犁|悬挂|提升器|提升臂|装载机|铲斗).{0,12}(?:提不起|升不起|抬不起|不动|下沉|抬不动|没劲|问题|升得慢|升降不正常|跟以前不一样|没(?:有)?反应|慢吞吞|咋回事)|(?:提|抬|升)不起来|(?:后边|后面|后头).{0,5}(?:提|抬|升)不动/.test(t)) return 'lift';
  if (/液压.{0,6}(?:有点?问题|不正常|有毛病|不对劲)/.test(t)) return 'hydraulics';
  if (/打不着|打不起火|打不燃|打不响|打不起来火|打不着火|点不着火|拧钥匙.{0,6}(?:不响|没反应)|马达.{0,5}(?:不转|转得慢|没反应)/.test(t)) return 'start';
  if (/没(?:有)?(?:劲儿?|力气|力了)|不得劲|憋得慌|干不动|拉不动|走不动|跑不动|使不上(?:劲|力)|带不动|没啥力|没啥劲|力气小了|不怎么(?:有|得)劲|(?:车|拖拉机|机器).{0,8}(?:不走了|发软)|不怎么往前走|(?:车|发动机|拖拉机|柴油机).{0,4}(?:不出力|使不出劲|提不起速|跑不起来)|(?:转速|转数).{0,3}(?:掉下去|往下掉|降了|提不上去|上不去|升不起来|起不来)|一干活.{0,6}(?:发闷|有点闷|掉转速|憋车)|^(?:我|我的|我这|它|车|这台|那个|现在){0,3}不走了$/.test(t)) return 'power';
  if (/(?:排气(?:管)?|尾气|发动机).{0,6}冒烟|老冒烟/.test(t) && !/(?:没有|没|不)冒烟/.test(t)) return 'smoke';
  if (/冒(?:着|了点|了)?(?:黑|白|蓝)烟/.test(t) && !/(?:不|没|没有)冒/.test(t)) return 'smoke';
  if (/(?:车|机子|座位|农具|机器).{0,7}(?:发抖|抖动|抖得|一抖一抖|震动)/.test(t)) return 'vibration';
  if (/有点响|响得厉害|哒哒.{0,4}(?:响|声音)|怪声|怪响|异响|响声不对|声音.{0,5}(?:不对|不正常|有问题)|老是?响|咔咔响|哐哐响|嘎吱响|滋滋.{0,2}响/.test(t)) return 'noise';
  if (/往下滴|车下有油迹|滴(?:着)?油|漏了?点油|(?:车|地上|底下|下面|后面).{0,9}(?:漏油|漏水|油渍|有一摊)/.test(t)) return 'leak';
  if (/(?:车|机子|拖拉机|农机|机器).{0,9}(?:这个|那个)?.{0,4}(?:犯毛病|怪怪的|有点怪|有点不对|不太好用|出毛病了)/.test(t)) return 'unclear';
  if (/感觉有点怪|不(?:太|大|咋)?对劲|^(?:我|我的|我这|这个|那个|这台|那台|这|那|就|吧|它|现在|最近|好像|有点|怎么回事){0,6}(?:有点?问题|坏了|有毛病)|(?:车|机子|机器|发动机|拖拉机|农机|那个东西|前面|后面|前边|后边).{0,10}(?:有点?问题|有毛病|出了?问题|有点不对|不太对|不正常|坏了|不行了|不好使|怪怪的|犯毛病|有点怪|不大对|怪得很|不怎么对|出毛病|出了点状况)|(?:出|有)了?点毛病/.test(t)) return 'unclear';
}

// Only a response to a question derived from this user's previous observations
// can resolve an ordinal. Never consume free-form assistant text as a fact.
function ordinal(text: string, q?: Question) {
  if (!q || !/^(?:就是|是|选)?(?:前者|后者|第?[一二三四两1234]个?)(?:吧|啊|那个)?$/.test(text)) return;
  const answers = q.options.filter(option => !unsure.test(option));
  if (/后者/.test(text)) return answers.length === 2 ? answers[1] : undefined;
  if (/前者/.test(text)) return answers.length === 2 ? answers[0] : undefined;
  return q.options[/[四4]/.test(text) ? 3 : /[三3]/.test(text) ? 2 : /[二两2]/.test(text) ? 1 : 0];
}

function capture(s: FieldReport, t: string) {
  const o = s.observed;
  const location = t.replace(/(?:不是|并非|不在)(?:车)?(?:前|后)(?:面|边|头|部|方)?/g, '');
  if (/前头|车头|车前|前面|前边|前部/.test(location)) o.where = '车头';
  else if (/后头|车后|后面|后边|后部|后悬挂/.test(location)) o.where = '车后';
  else if (/驾驶位置|座位|驾驶座/.test(t)) o.where = '驾驶位置附近';
  if (/(?:没(?:有)?(?:看见|看到|听到)?(?:什么|别的)?(?:报警|故障码|亮灯)|没看见什么灯)/.test(t) && !/(?:不确定|没留意|没注意)/.test(t)) o.warning = '没看到报警';
  else if (/没(?:有|见|看到|看见|什么)?(?:报(?:警|码)|故障码|码|亮灯)|无报警|没亮灯|仪表也?没亮/.test(t)) o.warning = '没看到报警';
  else if (/有个报警|仪表盘.{0,4}亮|报警了|亮.{0,3}灯|灯亮|报警灯|报了码/.test(t)) o.warning = '仪表有提示';
  if (/(?:没有|没|未)换(?:过|了)?(?:农具|机具)/.test(t)) o.change = '没换过农具';
  else if (/(?:没有|没|未)(?:做过?|做)?保养/.test(t)) o.change = '未做保养';
  else if (/换.*(?:滤芯|滤清器)|保养过|保养(?:之|以)?后/.test(t)) o.change = '保养后出现';
  else if (/换(?:了|过)?农具/.test(t)) o.change = '换过农具';
  else if (/停(?:放)?了?(?:很久|好久|很长)/.test(t)) o.change = '长时间停放过';
  if (/没停稳|没停车|还在(?:走|开)|还没(?:有)?停/.test(t) && fieldDanger(s)) o.parked = '尚未确认停稳';
  else if (/已(?:经)?(?:安全)?停(?:车|稳|好|了)|停稳了|人和?车都停好了|人车都安全/.test(t)) o.parked = '已停稳';

  if (s.family === 'temperature' && /^(?:有|是)?(?:其他|别的)(?:报警|提示)/.test(t)) o.symptom = '有其他报警';
  if (s.family === 'hot' && !hasRed(t) && /(?:没(?:有)?|未)(?:到达?|进(?:到|入)?)红[格区]/.test(t)) o.gauge = '未到红区';
  if (s.family === 'pressure' && /压力表|表上/.test(t)) o.symptom = '压力指示变化';
  if (s.family === 'stall') {
    if (/热(?:机|车|了)/.test(t)) o.when = '热机时熄火';
    else if (/走|开着|行驶/.test(t)) o.when = '行驶时熄火';
    else if (/干活|带负荷|拉犁/.test(t)) o.when = '作业时熄火';
    else if (/怠速/.test(t)) o.when = '怠速时熄火';
    else if (/空车|空载/.test(t)) o.when = '空载时熄火';
  }
  if (s.family === 'power' || s.family === 'smoke') {
    if (/(?:转速|转数).{0,6}(?:忽高忽低|时高时低|不稳|上下波动)/.test(t)) {
      o.speed = '转速有波动';
      delete o.grip;
    } else if (/(?:转速|转数|发动机|声音).{0,6}(?:不掉|没(?:有)?(?:往下)?(?:掉|降|变)|不降|没怎么(?:变|降|掉)|没有下降|没下降|(?<!不)(?:正常|稳))|光吼不走|(?:转速|声音).{0,6}(?:上得去|上去了)/.test(t)) {
      o.speed = '转速或声音平稳';
    } else if (/(?:转速|转数).{0,6}(?:上不去|提不上|升不起来|起不来)/.test(t)) {
      o.speed = '转速提不上去';
      delete o.grip;
    } else if (/(?:转速|转数).{0,12}(?:掉|下降|降了|往下降|低了|下滑|下来了?)|掉转速/.test(t)) {
      o.speed = '转速下降';
      delete o.grip;
    }
    if (/(?:声音|声儿|动静).{0,5}(?:变小|小了|变弱)/.test(t)) o.engineSound = '声音变小';
    else if (!/(?:不|没)(?:发)?闷/.test(t) &&
        /(?:发动机|柴油机|声音|声儿|动静|机器|机子|一干活).{0,5}(?:发闷|有点闷|变闷|闷下去|闷起来)|憋车/.test(t)) o.engineSound = '听起来发闷';
    if (/(?:没(?:有)?|不|并未)(?:在)?(?:打滑|空转|刨土)/.test(t)) o.grip = '未见明显空转';
    else if (/没怎么转|(?:轮子|车轮|后轮).{0,4}(?:不转|不怎么转|没转|不动)/.test(t)) o.grip = '轮子没怎么转';
    else if (/刨土|空转|打滑|轮子一直转.{0,4}不走/.test(t)) o.grip = '车轮打滑';
    else if (/(?:轮子|车轮|后轮).{0,4}转得?.{0,4}(?:车不动|不往前|车没走|车不走)/.test(t)) o.grip = '轮子在转、车没走';
    if (s.family === 'smoke') {
      if (/刚(?:起动|启动)|一打着/.test(t)) o.when = '起动时冒烟';
      else if (/干活|带负荷|作业/.test(t)) o.when = '作业时冒烟';
      else if (/一会.{0,3}才/.test(t)) o.when = '运行一段时间后出现';
    } else if (/空(?:车|载).{0,5}(?:也|就|都|没劲|拉不动)/.test(t)) o.when = '空车也没劲';
    else if (/带(?:上|着|个|着个|了个)?(?:农具|犁|负荷|负载)|(?:挂|拉|装)(?:上|着|了)?(?:农具|犁|旋耕机)|耕地|犁地|旋耕/.test(t)) o.when = '带负荷时没劲';
    else if (/干活|一(?:下地|使劲)|作业时/.test(t)) o.when = '作业时没劲';
    const deniedSmoke = /(?:没(?:有)?|不(?:是)?|并未)(?:冒|看到)?([黑白蓝]烟)/;
    const absent = deniedSmoke.exec(t)?.[1];
    const colour = t.replace(deniedSmoke, '').match(/[黑白蓝]烟/)?.[0];
    if (s.family === 'smoke' && /(?:颜色|烟|有点).{0,4}发黑/.test(t)) o.exhaust = '烟色发黑';
    else if (colour) o.exhaust = '冒' + colour;
    else if (absent) o.exhaust = '未见' + absent;
    else if (/(?:没(?:有)?|不)冒|没看出变化|烟色正常/.test(t)) o.exhaust = '未见明显烟色变化';
  }
  if (s.family === 'lift') {
    if (/后悬挂|后(?:边|头|面)(?:的|挂|带)|挂在后面|挂后(?:边|头|面)|后面.{0,4}犁/.test(location)) o.implement = '后悬挂农具';
    else if (/前装载机|前面的装载机|铲斗/.test(t)) o.implement = '前装载机';
    if (/(?:没有|没|不会|不是)下沉/.test(t)) delete o.motion;
    if (drop.test(t) || sinking.test(t) || /下沉|自己.{0,4}(?:掉|落)/.test(t) && !/(?:没有|没|不会|不是)下沉/.test(t)) o.motion = '升起后自行下沉';
    else if (slowLift.test(t) || /(?:抬|升|提).{0,4}慢|慢慢(?:抬|升|提)|慢腾腾|慢吞吞/.test(t)) o.motion = '提升缓慢';
    else if (/完全不动|一点.{0,3}不动|^不动|没(?:有)?反应|没动静/.test(t)) o.motion = '完全不动';
    if (/(?:已经|刚刚|现在).{0,4}放下/.test(t)) o.parked = '已放下农具';
    if (delayed.test(t) || /用.{0,3}一会.{0,2}才/.test(t)) o.when = '使用一段时间后出现';
    else {
      const issue = t.replace(/(?:冷车|冷机|刚启动|热车|热机|车热|热了)(?:时|启动|就|还|是|都|倒|很|也){0,4}(?:没(?:有)?(?:这(?:个|种))?(?:问题|毛病|事|情况)|正常|好好的|挺好|不这样)/g, '');
      if (/热车|车热|热了|热机/.test(issue)) o.when = '热车时';
      else if (/冷车|冷机|刚启动/.test(issue)) o.when = '冷车时';
      else if (issue !== t) delete o.when;
    }
  }
  if (s.family === 'start') {
    if (/冷车|冷机|冷的时候/.test(t)) o.when = '冷车起动困难';
    else if (/早上|早晨/.test(t)) o.when = '早晨起动困难';
    if (/咔一声|咔一下|哒哒哒/.test(t) && !/没转|没动|不转/.test(t)) o.crank = '起动时听到响声，转动情况待确认';
    else if (/转得挺快|转是正常转|一直转.{0,4}着不了|转得很快|转得正常/.test(t)) o.crank = '马达能转但未着火';
    else if (/咔[嗒哒]|啪嗒|咔一声|咔一下|哒哒哒/.test(t) && /没转|没动|不转/.test(t)) o.crank = '只听到响声，没看到转动';
    else if (/(?:起动机|启动机|马达).{0,5}(?:没反应|不转|不响|没动静|没声|不动)|^(?:没反应|不转|没动静|没声|不动)$/.test(t)) o.crank = '起动机没有转动迹象';
    else if (/转.{0,3}慢|转不太动/.test(t)) o.crank = '起动机转得慢';
    else if (/转.{0,4}(?:正常|快|挺好)|正常转|转得动|马达在转/.test(t)) o.crank = '起动机能转，发动机没着';
  }
  if (s.family === 'vibration') {
    if (/一走.{0,4}(?:抖|有)|行驶时/.test(t)) o.when = '行走时抖动';
    else if (/停.{0,3}也抖/.test(t)) o.when = '停车时也抖动';
  }
  if (s.family === 'noise') {
    if (/一走.{0,5}响|走起来.{0,4}(?:响|咣|有)|行驶时响|停.{0,4}不响/.test(t)) o.when = '行走时响';
    else if (/停.{0,3}也响|停着就响|停着也有|没走就响/.test(t)) o.when = '停车时也响';
  }
  if (s.family === 'leak') {
    if (/说不准|不知道|不确定|不清楚/.test(t)) delete o.liquid;
    else if (/(?:像|是|滴|漏).{0,2}油|油渍|油迹/.test(t)) o.liquid = '看着像油';
    else if (/(?:像|是|滴|漏).{0,2}水/.test(t)) o.liquid = '看着像水';
  }
  if (s.family === 'display' && /通电时|刚通电|开钥匙/.test(t)) o.when = '通电时亮';
  if (s.family === 'display' && /运转后|启动后|起动后|着车后/.test(t)) o.when = '起动后还亮';
  if (s.family === 'display' && /电瓶|电池|蓄电池/.test(t)) {
    o.gauge = '看起来像电池的图标';
    o.warning = '仪表有提示';
  } else if (s.family === 'display' && /指针.{0,3}(?:不亮|不动)|仪表灯不亮/.test(t)) o.gauge = '仪表指示异常';
  else if (s.family === 'display' && hasRed(t)) o.gauge = '仪表进红区';
  else if (s.family === 'display' && !o.gauge && o.warning === '仪表有提示') o.gauge = '指示灯';
}

const drivingFollowUp = /还要开|还得开|打算开|开回去|能不能去|还能|开.{0,6}(?:吗|行|回|走)|再开|开回|开到|能.{0,5}(?:继续|走|开|撑|挪)|怎么办|停|安全|弄一下|试试|就几米|离家|还在路上|要紧|能用|还有多远|咋弄|怎么办|咋办|先走|就开一|拧开|开盖|拆管|能摸|医院|急诊|流血|不疼|试一下|不痛|针眼|处理/;
const exposed = /(?:手|脚|皮肤|身上|胳膊|人).{0,9}(?:扎|刺|伤|破|喷到|被喷|喷了|溅到|射入|针眼|小眼)|(?:扎|刺|喷到|射入|针眼|小眼|蹭到|溅到|喷在|喷上).{0,8}(?:手|脚|皮肤|身上|胳膊|人)/;
// Split at speech pauses. A possibility or a choice between two observations
// is not confirmation of either. Safety detection still sees the entire report.
const speculation = /是不是|会不会|有没有可能|可能是|怀疑|猜(?:是|测)|说不定|听说/;
const uncertainty = /不确定|没看清|记不清|说不上来|不知道|不晓得|没(?:有)?留意|看不出来|分不清|说不准|没看(?!见|到|出)|没注意|记不得|忘了/;
function evidenceWords(statement: string, compact: string) {
  if (!speculation.test(compact) && !uncertainty.test(compact)) return compact;
  return statement.split(/[，,。！!？?；;]/)
    .filter(clause => !speculation.test(clause) && !uncertainty.test(clause)).join('').replace(/\s/g, '');
}
function uncertainObservation(t: string): Slot | undefined {
  if (!uncertainty.test(t)) return;
  if (/打滑|空转|刨土/.test(t)) return 'grip';
  if (/热车|冷车|空载|空车|负荷/.test(t)) return 'when';
  if (/起动机|启动机|马达/.test(t)) return 'crank';
  if (/报警|仪表|提示灯|灯|图案|符号/.test(t)) return 'warning';
  if (/转速|转数/.test(t)) return 'speed';
  if (/烟色|烟/.test(t)) return 'exhaust';
  if (/声音|车头|车后|方向盘/.test(t)) return 'where';
  if (/油|水/.test(t)) return 'liquid';
}

export function observeTurn(prior: FieldReport | undefined, statement: string, previousAnswer?: string): FieldReport | undefined {
  if (separate.test(statement)) prior = undefined;
  const previous = prior && next(prior);
  const raw = statement.replace(/^补充[：:]/, '').replace(/[\s，。,、！!？?~～…]/g, '');
  const asked = previous && previousAnswer?.includes(previous.text) ? previous : undefined;
  const short = ordinal(raw, asked);
  // A terse answer is only about rpm when the last question actually asked
  // about rpm. Never turn a change of sound into an observed gauge reading.
  const t = short ?? (asked?.slot === 'speed' && /^(?:也|是|是的)?(?:往下掉|掉了|降了|往下降了|没掉|没降|没变|没怎么降|没怎么掉|没怎么变)(?:啊|呀|一点|好多)?$/.test(raw)
    ? '转速' + raw : asked?.slot === 'speed' && /^(?:没看|没看过|我没看)$/.test(raw) ? '没看转速表' : raw);
  const last = prior?.family;
  const reported = evidenceWords(statement, t);
  const possible = recognize(t);
  let family = possible && urgent.has(possible) ? possible : recognize(reported);
  if (last === 'rear' && !family && /升降完全不动|升得慢|抬不动|完全不动/.test(t)) family = 'lift';
  if (last === 'rear' && !family && rotationStopped(t)) family = 'rotation';
  if (family === 'smoke' && last === 'power') family = 'power';
  if ((last === 'vibration' || last === 'steeringUncertain') && /方向盘/.test(t) && (!family || !urgent.has(family))) {
    if (uncertainty.test(t) || speculation.test(t)) family = 'steeringUncertain';
    else if (!/(?:不是|不在|并非).{0,3}方向盘|方向盘.{0,3}(?:没抖|不抖|没事)/.test(t)) family = 'steeringShake';
  }
  if (last === 'steering' && /有点重|发卡|卡一下|沉/.test(t) && !family) family = 'steering';
  if ((last === 'hot' || last === 'temperature') &&
      (steam(t) && !/排气管|尾气/.test(t) || last === 'hot' && hasRed(t)) &&
      (!family || family === 'hot' || !urgent.has(family))) family = 'heat';
  if (last === 'temperature' && prior?.observed.symptom === '有其他报警' && !family) {
    if (oilSymbol.test(t) && !/不像|不是/.test(t)) family = 'oilLight';
    else if (/像.{0,4}电池/.test(t) && !/不像/.test(t)) family = 'display';
  }
  if (last === 'temperature' && !family && /水温表|冷却液温度/.test(t) && !/不是|没看清|正常/.test(t)) family = 'hot';
  if (last === 'display' && /像.{0,4}小壶/.test(t) && !/不像/.test(t) && (!family || !urgent.has(family))) family = 'oilLight';
  if ((last === 'hydraulics' || last === 'unclear' || last === 'pressure') && /(?:提|升|抬)不动|升降失常|农具.{0,8}慢/.test(reported) && !family) family = 'lift';
  if (last === 'display' && (!family || !urgent.has(family)) && oilSymbol.test(t) && !/不是油壶|不是机油|油壶.{0,2}没亮/.test(t)) family = 'oilLight';
  if ((last === 'lift' || last === 'rear') && (!family || !urgent.has(family)) && /悬着|放不下|降不下|掉不下|落不下/.test(t)) family = 'suspended';
  if ((last === 'leak' || last === 'spray') && (!family || !urgent.has(family)) && /喷出来|往外喷|喷射|喷得/.test(t)) family = 'spray';
  if ((family === 'spray' || last === 'spray' || (last === 'leak' && /喷/.test(t))) && exposed.test(t)) family = 'injury';
  if (last === 'display' && (!family || !urgent.has(family)) && prior?.observed.gauge === '仪表进红区' &&
    /水温|冷却液温度/.test(t) && !/不是水温|不亮/.test(t)) family = 'heat';
  const dangerFollow = fieldDanger(prior) && ((last === 'stall' && /热了|冷车|挂挡|熄火|钥匙|柴油机|打着|负荷|空车|怠速|干活|行驶/.test(t)) ||
    (last === 'pressure' && /压力|升降|提升|冷车|热车|有这个问题/.test(t)) || (last === 'hot' && /红区|水温|温度/.test(t)) || drivingFollowUp.test(t) || /一走就有|一走才|走起来|更厉害|越来越|人没事|还在抖/.test(t) || unsure.test(t) ||
    !explicitLookup.test(t) && t.length <= 26 && /还好|不严重|没事|不碍事|走两步|挪动|能动|可以吗|行吗|还能撑|继续干活|不行吗|不用管|不需要管|什么办|怎么办/.test(t));
  if (last === 'pressure' && prior?.observed.parked !== '已停稳' && (family === 'lift' || family === 'leak')) family = 'pressure';
  if (dangerFollow && (!family || !urgent.has(family))) family = last;
  if (last === 'injury' && dangerFollow) family = 'injury';
  if (explicitLookup.test(t) && !dangerFollow && (!family || !urgent.has(family))) return;
  if (!family && !prior) return;
  const s: FieldReport = prior && (!family || family === last)
    ? { family: prior.family, observed: { ...prior.observed }, skipped: [...prior.skipped], turns: prior.turns + 1 }
    : { family: family!, observed: {}, skipped: [], turns: 1 };
  if (last === 'rear' && prior?.observed.where === '车后' && s.family === 'lift') {
    s.observed.implement = '后面挂的农具';
  }
  if ((last === 'unclear' || last === 'hydraulics') && prior?.observed.where) s.observed.where = prior.observed.where;
  // Not having looked at a gauge is different from seeing no warning.
  const unknownSlot = uncertainObservation(t) ?? (/没(?:有)?看(?:过)?表/.test(t) && (asked?.slot === 'speed' || asked?.slot === 'warning' || asked?.slot === 'gauge') ? asked.slot
    : /仪表.{0,4}(?:没看过|没注意|没留意)/.test(t) ? 'warning'
    : /(?:转速|转数).{0,4}(?:没看过|没看|没注意|没留意)|没看(?:过)?转速表/.test(t) ? 'speed'
      : previous && unsure.test(t) ? previous.slot : undefined);
  if (unknownSlot) {
    if (uncertainObservation(t) && !(unknownSlot === 'warning' && /符号|图案|灯的样子/.test(t))) delete s.observed[unknownSlot];
    if (!seen(s, unknownSlot)) s.skipped.push(unknownSlot);
  }
  if (s.family === 'power' && speculation.test(t) && /打滑|空转|刨土/.test(t)) s.askedAboutSlip = true;
  if (prior && (prior.family === s.family || fieldDanger(prior) && fieldDanger(s))) {
    // Moving on to a different observation must not start a loop. Keep
    // safety advice even if a person ignored the parking question.
    s.offered = [...(prior.offered ?? [])];
    if (asked) s.offered.push(asked.text);
    if (fieldDanger(prior) && fieldDanger(s) && prior.observed.parked && !s.observed.parked) s.observed.parked = prior.observed.parked;
  }
  const proposedPart = s.family === 'power' && speculation.test(t) && /离合器|变速箱|供油|喷油嘴|油泵/.test(t);
  capture(s, reported);
  if (s.family === 'lift' && (asked?.slot === 'implement' || previous?.slot === 'implement' && /挂着|挂的/.test(reported))) {
    // Naming an implement is not a declaration of hitch type or position.
    const tool = /^(?:挂的|挂着|就是|是|带的|那个|一台|一个|一把){0,3}(犁|铧犁|翻转犁|旋耕机|播种机|耙|打捆机|深松机|收割机)(?:啊|呀|呢|来着)?$/.exec(reported);
    if (tool) s.observed.tool = '农具是' + tool[1];
  }
  if (/^(?:没|没有|没有啊|没有的|没啥)$/.test(t)) {
    if (asked?.slot === 'warning') s.observed.warning = '没看到报警';
    if (asked?.slot === 'change') s.observed.change = '没提到近期变化';
  }
  if (previous && prior?.family === s.family && !seen(s, previous.slot) && !fieldDanger(s) && !s.askedAboutSlip &&
      !(s.family === 'unclear' && prior.observed.where !== s.observed.where)) {
    // Don't ask the very same question again when a different useful report arrived.
    s.deferred = previous.slot;
  }
  const inputChanged = !prior || JSON.stringify(s.observed) !== JSON.stringify(prior.observed);
  // A new, unrelated turn must not inherit the last symptom. Merely asking
  // for help again cannot fabricate an observation or advance a repair plan.
  // Repeated support (e.g. “一带上犁就这样” after “干活没劲”)
  // can confirm an existing observation without changing any fields.
  const confirmation: FieldReport = { family: s.family, observed: {}, skipped: [], turns: 1 };
  capture(confirmation, reported);
  if (!family && !unknownSlot && !s.askedAboutSlip && !proposedPart && !unsure.test(t) && !inputChanged && !Object.keys(confirmation.observed).length &&
    !(previous && seen(s, previous.slot) && previous.options.includes(t)) &&
    !/^(?:然后呢|那怎么办|还有呢|下一步呢|怎么弄|咋办|怎么办|那咋办|还有什么办法|是的)$/.test(t)) return;
  return s;
}

// Only symptoms explicitly reported; no guessed controller, configuration,
// failure cause, pressure or repair action is added to retrieval.
export function observationTopic(s: FieldReport) {
  const symptoms: Record<Family, string> = {
    rear: '后方农具异常', rotation: '农具转动异常', temperature: '温度偏高', stall: '意外熄火', hot: '水温偏高', pressure: '液压压力异常', unclear: '', hydraulics: '液压', power: '动力不足', lift: '提升', start: '起动困难', noise: '异响',
    leak: '液体泄漏', display: '仪表', heat: '冷却系统高温风险', brakes: '制动失灵', steering: '转向异常',
    spray: '油液喷射', injury: '油液喷射', suspended: '农具无法下降', oilLight: '仪表报警',
    steeringUncertain: '抖动', steeringShake: '方向盘抖动', vibration: '抖动', smoke: '排烟',
  };
  return symptoms[s.family];
}

export function observedTerms(s: FieldReport) {
  const o = s.observed;
  return [observationTopic(s), (o.speed === '转速下降' || o.speed === '转速有波动' || o.speed === '转速提不上去') && o.speed, o.grip && !o.grip.startsWith('未见') && o.grip, o.crank,
    o.motion, o.implement, o.tool, o.engineSound, o.exhaust?.startsWith('冒') && o.exhaust, o.where, o.when].filter(Boolean).join(' ');
}

const reminders: Record<Family, string> = {
  stall: '意外熄火可能影响操控。提醒周围人避让，按本机应急规程安全停车，停稳后不要重启试车，联系现场救援。',
  temperature: '先停止作业，按本机规程安全停车、停机。远离高温和带压部件，不要靠近摸温度或开盖。',
  hot: '水温偏高时先停止作业，按本机规程安全停车、停机。远离蒸汽和风扇，热机或带压时不要开盖。请合格人员检查。',
  pressure: '先停止作业，按本机规程安全停车、停机。远离悬起的农具，不要用手查漏、松接头或自行测压。请合格人员检查。',
  oilLight: '油壶形的灯可能是机油压力警告。先按本机规程在安全位置停车、关闭发动机，不要再启动。请合格人员核对图标和原因。仅凭图标不能断定缺油。',
  suspended: '农具可能突然落下。远离悬起的农具、连杆和夹挤区，提醒旁人避开，禁止钻到下方或松开油管。按本机应急规程停止作业并联系专业人员。',
  steeringUncertain: '抖动的位置还没确定。考虑到可能影响操控，不要继续行驶或试车，提醒周围人避让，按本机规程安全停车并联系专业人员检查。',
  steeringShake: '方向盘抖动可能影响操控。不要继续行驶或试车，提醒周围人避让，按本机规程安全停车并联系专业人员检查。',
  vibration: '先停止作业并安全停车。回想已经出现的抖动位置和时机，不用试车或靠近运动部件。',
  smoke: '先看排烟在什么工况出现，不用重新启动或带负荷试车。远离排气口。',
  hydraulics: '液压系统涉及好几处，先看是哪种表现。远离悬起的农具和带压管路，不要用手找漏点。',
  rear: '先分清是升降不对，还是带农具干活时不对。不要为确认情况再试车，远离悬起的农具和转动部件。',
  rotation: '有卷入风险，不要靠近传动轴或刀具，也不要重新接合试转。按本机规程安全停车、停机，防止意外启动。即使已经停转，也请专业人员处理。',
  unclear: '先从你已经注意到的变化说起，不用知道部件名称，也不用再试车。',
  power: '先分清发动机出力和车轮牵引的表现。回想上次作业就行，不要再带负荷试车。',
  lift: '先分清抬不动、升得慢和自己往下掉。人要远离悬起的农具和连杆，不要站到下面查看。',
  start: '先分清马达带不动，还是能转但不着火。不用再拧钥匙试。',
  noise: '先按声音出现的位置和时机缩小范围。不要为听声音再开车或靠近运动部件。',
  leak: '先停止作业，按本机规程安全停机。不要用手摸、凑近闻或带压找漏点。',
  display: '先停止作业，在安全位置按本机规程停机。不要为了看仪表重新启动。',
  heat: '高温冷却液或蒸汽有烫伤风险。先停止作业，按本机规程安全停机。不要在热机或带压时开盖，远离蒸汽和风扇，请合格人员检查。',
  brakes: '刹不住就不要继续开，也不要试刹。提醒周围人避让，按本机应急规程在安全位置停车，停稳后再安全停机。联系现场救援，请合格人员检查。',
  steering: '转向异常有碰撞风险。不要继续行驶或试车，提醒周围人避让，按本机应急规程安全停车，停稳后再安全停机。联系现场救援。',
  spray: '有压力的液体能穿透皮肤。马上远离喷射区域，警示旁人，不要用手找漏点或松管接头。按本机规程安全停机，请专业人员处理。若可能喷入皮肤，立即急诊。',
  injury: '可能有高压液体注入伤。立刻远离喷射区域，立即联系当地急救并说明可能有高压液体注入。即使只有针眼或不痛也不要等，勿挤压伤口，勿自行拆管查漏。',
};

function focusAdvice(s: FieldReport) {
  const o = s.observed;
  if (s.family === 'power') {
    if (s.askedAboutSlip) return '如果当时驱动轮空转、车却走得慢，才支持打滑这个方向。只回想当时的表现，不要再试车。';
    if (o.speed === '转速下降' || o.speed === '转速提不上去') {
      return o.when === '带负荷时没劲' && o.exhaust?.startsWith('冒')
        ? '请把所带农具、转速变化和烟色一起告诉维修人员。先查带负荷时的动力表现，不要再带负荷试车。'
        : '先沿负荷和发动机转速变化查，不用再带负荷试车。';
    }
    if (o.grip === '车轮打滑' || o.grip === '轮子在转、车没走') return '先看地面附着和牵引情况，别据此认定发动机坏了。不要再试车。';
    if (o.grip === '轮子没怎么转') return '先分清动力传递和负荷的情况，别靠试车或拆件猜原因。';
    if (o.speed === '转速或声音平稳') return '先看车轮有没有把动力传到地面，不用再试车。';
  }
  if (s.family === 'lift' && o.motion) {
    const focus = o.motion === '升起后自行下沉' ? '重点是农具升起后保持不住位置。'
      : o.motion === '提升缓慢' ? '可以按提升速度异常向维修人员报修。' : '报修时说明升降装置完全没有动作。';
    return focus + '请远离悬起的农具和连杆，不要站到下面查看。';
  }
  if (s.family === 'start' && o.crank) {
    const focus = o.crank.includes('能转') ? '报修时说清“马达在转，发动机没着火”。'
      : o.crank.includes('待确认') ? '听到一声响还不能确定马达转没转。' : '请把上次拧钥匙时马达的表现告诉维修人员。';
    return focus + '不用再次试启动。';
  }
  return reminders[s.family];
}

export function fieldReply(s: FieldReport): DiagnosticReply {
  const q = next(s);
  const o = s.observed;
  const facts = [o.where, o.gauge, o.implement, o.tool, o.motion, o.crank, o.when, o.speed, o.engineSound, o.grip, o.exhaust, o.liquid, o.warning, o.change, o.parked];
  const report = [...new Set(facts.filter(Boolean))].join('，');
  const branch = focusAdvice(s);
  let understanding = report && !fieldDanger(s) ? '你提到' + report + '。' + branch : branch;
  if (!q && !fieldDanger(s)) understanding += '先不追问了。以后有报警原文、已有照片或完整机型时，可以接着核对手册。';
  return {
    topic: observedTerms(s) || '异常表现', understanding, supportLevel: 'none', causes: [],
    suggestions: fieldDanger(s) && s.family !== 'injury' ? [{
      text: '停止危险作业，不安排试车、拆检或调压。', kind: 'professional', priority: 0, evidenceIds: [],
    }] : [],
    questions: q ? [{ text: q.text, options: q.options }] : [],
    sourceNote: fieldDanger(s) ? '现场安全提示，未判定具体故障。' : '依据你的现场描述。',
  };
}

/** A device switch is still a rejected request. Do not attach the report to
 * the old record, consult old evidence, or reflect the incoming free text. */
export function deviceChangeNotice(current: string, separation: string) {
  const report = observeTurn(undefined, current);
  return report && fieldDanger(report) ? reminders[report.family] + '\n\n' + separation : separation;
}
