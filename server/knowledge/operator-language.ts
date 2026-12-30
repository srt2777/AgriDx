/**
 * Turn a whole operator description into a search cue. No repair instructions,
 * causes or answers live here. The source and scope checks remain mandatory.
 */
const compact = (s: string) => s.normalize('NFKC').replace(/[，。！？、,.?!\s]/g, '');

/** A badge, borrowed part, comparison or denial is not a machine identity.
 * Keep punctuation inside model numbers. Let the scope resolver validate it. */
export function spokenNameplate(text: string) {
  const value = text.normalize('NFKC').trim().replace(/\s/g, '').replace(/[。.!?]+$/, '');
  // Transcribed letters and Chinese digits are accepted only next to a
  // spoken brand. Preserve all surrounding denials and scope qualifiers.
  const honghu = /鸿鹄(?:那个|这台|那台|的)?[tT]-?七[零〇](?![零一二三四五六七八九十a-zA-Z0-9])/;
  if (honghu.test(value) &&
      !/(?:不是|并非|并不是|不确定|不叫|好像|可能是|还是).{0,8}鸿鹄|代码|报码|故障码|序列号|零件号|编号|控制器型号|电机型号|充电器型号|对比|比较|举例|(?:和|跟|或者|还是)鸿鹄/.test(value)) {
    return value.replace(honghu, '鸿鹄 T70 ');
  }
  // Treat a misheard *denied* brand as a denial only. Require the
  // explicitly supplied replacement plate before separating its fields.
  // A bare alias never selects a tractor for a real-world repair.
  const plate = /^(?:(?:不是|并非)(?:久保田|九宝田)(?:那个|那台|的)?[,，])?(?:我说的是|我的是|我的车是|是)(?:约翰迪尔|迪尔)(?:的|牌)?(3045B|3050B)(?=[,，]|$)/i.exec(value);
  if (plate) return (value.startsWith('不是') || value.startsWith('并非') ? '不是久保田，' : '') +
    '约翰迪尔 ' + plate[1].toUpperCase() + value.slice(plate[0].length);
  const match = /^(?:我(?:这|那|是|是这|的是|的是一)台|我这辆|这台(?:车)?|牌子|型号|铭牌上(?:写的|写着)?)?(?:就是|是)?迪尔(?:的|牌)?([A-Z0-9][A-Z0-9.-]{2,15})(?:拖拉机|型)?(?:啊|呀|呢)?$/i.exec(value);
  if (!match || !/[A-Z]/i.test(match[1]) || !/\d/.test(match[1])) return text;
  return '约翰迪尔 ' + match[1].toUpperCase();
}

/** Accept discourse words at the edges only. Keep negations and extra
 * actions intact; the observation parser must account for every clause. */
function description(text: string) {
  if (text.length > 150) return '';
  return compact(text)
    .replace(/^(?:昨天|之前|前几天)还好好的(?:今天|这会儿|现在)?/, '')
    .replace(/^(?:我家|我)?(?:这个|那个)?小迪尔/, '')
    .replace(/^(?:我这台|我这个|我的|我|这个|请问|这台|那个|车子?|这车|拖拉机|吧|啊|就是){0,8}/, '')
    .replace(/^(?:是说|指的是)(?=马达|起动机|启动机)/, '')
    .replace(/(?:能不能|能)?(?:帮我)?(?:看看|查查)(?:手册|说明书|书上)(?:是)?怎么说的?(?:吗|么)?$/, '')
    .replace(/(?:能不能|能)?(?:帮我)?(?:看一看|看看|查查|找找)(?:手册|说明书|书)(?:里|上)(?:都)?有(?:哪几种|哪些|什么)(?:可能的?)?原因(?:吗|么)?$/, '')
    // In “带农具就升不了了” the first 了 is part of 不了, not a filler.
    .replace(/([升抬举提])不了(?=了*(?:$|啊|呀|呢|啦|怎么回事|什么情况|咋回事))/, '$1不起来')
    .replace(/(?:我就)?(?:想知道|想问一下|问下)?(?:这个)?(?:是)?(?:按|看)?(?:(?:手册|说明书|书里|书上)(?:里|上)?)?(?:给了|说的)?(?:有哪些可能|有什么可能|哪些可能|有哪些原因|都有什么原因|什么原因|什么情况|什么毛病|啥毛病|怎么回事|咋回事|咋整|为啥|啥原因|是咋了)?(?:啊|呀|呢|吗|啦|了){0,4}$/, '');
}

export type HitchObservation = 'loaded' | 'both' | 'lower' | 'unknown-load';
const liftFail = /(?:升|抬|提|举)不(?:动|起(?:来)?|上(?:来|去)?)|(?:不|没法|没能|不能)(?:抬|提|升|举)|(?:提升|升降)(?:没反应|不动)/;
const hasHitch = /农具|机具|犁|悬挂|旋耕机|后提升|提升臂|耙子/;
const emptyWorks = /^(?:(?:空车|空着)(?:不挂|没挂|不带|没带)|空载|空车|空着|空(?=的时候)|没(?:有)?(?:挂|带)|不(?:挂|带))(?:上|着)?(?:农具|机具|东西|犁|旋耕机|耙子)?(?:时|的时候)?(?:它|还|都|也){0,3}(?:(?:能|可以)(?:够|正常|够正常|往上)?(?:抬|升|举|提)(?:起来|上去|上来)?|(?:抬|举|提|升)得(?:起来|动|上去|上来)|没问题|一切正常|还行|能动|没事|没毛病)/;
const loadFails = /^(?:一?(?:挂|带|套|接|配)(?:上|着)?(?:了|个|那|这)?(?:农具|机具|东西|犁子?|旋耕机|耙子|载|重)|(?:农具|机具|犁子?|旋耕机|耙子)一(?:挂|装)(?:上|好)?|一(?:挂|带)(?:上去|上)?|重载)(?:它|了|以后|后|就是|就|才|马上|根本|完全|却|再|怎么也){0,4}(?:不行|(?:升|抬|提|举)不(?:动|了|起(?:来)?|上(?:来|去)?)|(?:不|没法|没能|不能)(?:抬|提|升|举)|没反应)(?:了)?$/;
const eachLoad = /^(?:带不带|挂不挂|有没有挂|带和不带|挂和不挂|不论轻重|轻重载|空载重载|空车重车)(?:农具|机具|犁|耙子|东西)?(?:都|全|均|一样|是一样|一样的|根本|完全|也){1,5}(?:(?:升|抬|提|举)不(?:动|起(?:来)?|上(?:来|去)?)|(?:不|不能|没法)(?:抬|举|提|升)|没反应|不动)$/;

export function hitchObservation(raw: string, previousLift = false): HitchObservation | undefined {
  let t = description(raw).replace(/^(?:是|后头|后边|后面|在原地|手柄往上抬|后提升器|提升器|后悬挂|提升臂){0,4}/, '');
  // This exact correction rejects a lowering problem. Retain any claim
  // about a suspended implement or a second symptom for safety routing.
  t = t.replace(/(?:并)?不是(?:不(?:能|会)放下来|放不下来)$/, '');
  if (!t || t.length > 90) return;
  // Remove only a vehicle description. A turning shaft, a person, an
  // attachment falling or an extra action must still fail this grammar.
  t = t.replace(/^(?:(?:小作坊|小厂|自己)(?:拼起来|攒|改装|组装)的)?(?:单缸车|单缸拖拉机|小四轮)?(?:尾巴上|车尾|后头)(?:那块|那边|那个)?(?=带|挂)/, '');
  if (previousLift) t = t.replace(/^(?:刚才|我)?(?:说反了|讲反了|说错了|更正一下)(?:其实|是)?/, '');
  const hitch = previousLift || hasHitch.test(raw);
  if (/^(?:那个|这个)?(?:后面|后边|后头)?(?:吊|挂)(?:着|的|了){0,2}(?:犁|农具|机具|耙子|旋耕机)(?:它|就|老是|怎么也|根本){0,3}(?:抬|升|举|提)不(?:上去|起来|动)(?:了|啊|呀)?$/.test(t)) return 'unknown-load';
  if (eachLoad.test(t) && (hitch || /升|抬|举|提/.test(t))) return 'both';
  if (hitch && /^(?:挂(?:上|着)?|带(?:上|着)?)?(?:农具|机具|犁|旋耕机|耙子)?(?:能(?:抬|升|举|提)(?:起来)?)?(?:就是|但是|可|却)?(?:(?:降|放|落)不下(?:来|去)?|(?:放|降|落)下(?:来|去)?(?:它|就)?(?:完全)?不动|不往下降|(?:不能|无法)下降)$/.test(t)) return 'lower';
  if (/^(?:那个|这个|挂着的|后面的)?(?:农具|机具|犁子?|耙子)(?:它|就|怎么也|根本){0,3}(?:抬|提|举|升)不(?:动|起(?:来)?|上去)$/.test(t)) return 'unknown-load';
  const empty = emptyWorks.exec(t);
  const reverse = empty ? -1 : t.search(/空(?:载|车|着)|没挂|没带|不挂|不带/);
  const split = empty?.[0] ?? (reverse > 0 ? emptyWorks.exec(t.slice(reverse))?.[0] : '');
  if (split && (empty || t.endsWith(split))) {
    const loaded = (empty ? t.slice(split.length) : t.slice(0, -split.length)).replace(/^(?:但是|可是|但|可)/, '');
    if (loadFails.test(loaded) && /抬|提|举|升/.test(t) && (hitch || /升|抬|提|举/.test(split))) return 'loaded';
  }
  if ((hitch || /(?:挂|带)(?:上|个)东西/.test(t)) && liftFail.test(t) && loadFails.test(t)) return 'unknown-load';
}

/** An explicit, completed lift, without a load. “空车没事” alone
 * does not say which movement the operator observed. */
export function unloadedLift(text: string) {
  const t = description(text);
  return /抬|提|举|升/.test(t) && emptyWorks.exec(t)?.[0] === t;
}

/** Only after the user has reported failure WITH an implement. A reply
 * like “没注意” is deliberately different from “没问题”. */
export function emptyLiftAnswer(text: string) {
  const t = compact(text).replace(/^(?:刚才|之前|是的|我记得){0,2}/, '');
  if (/^(?:空着|空车|空载|没挂(?:农具|犁)|不挂(?:农具|犁))(?:时候|的?时候|时)?(?:也|都|一样|还是)?(?:(?:抬|升|提|举)不(?:动|起来)|不(?:抬|提|升|举)|没反应|不动|不行)(?:了)?$/.test(t)) return 'both';
  if (/^空(?:着|载)(?:是|就)?(?:能|可以)(?:升|抬|提|举)?起来(?:的|了)?$/.test(t)) return 'loaded';
  if (emptyWorks.exec(t)?.[0] === t || /^空(?:载|车|着|手)(?:就|还|都)?(?:行|可以|正常|没问题)(?:啊|呀|呢|的)?$/.test(t)) return 'loaded';
}

/** Use adjacent reports from this vehicle only. Both halves must consume
 * a complete utterance. Never use the assistant's examples as a test. */
export function loadComparison(previous: string, current: string) {
  if (hitchObservation(previous) === 'unknown-load') return emptyLiftAnswer(current);
  if (unloadedLift(previous) && hitchObservation(current, true) === 'unknown-load') return 'loaded';
}

export function slowLinkage(text: string) {
  return /^(?:三点悬挂|后悬挂|悬挂架|提升器|后提升)(?:动作|它|就|总是|有点|有点儿|很|太){0,4}慢$/.test(description(text));
}

export function slowerHitchDirection(raw: string, previousLift = false) {
  let t = description(raw);
  if (previousLift) t = t.replace(/^(?:我)?(?:刚才|之前)?(?:说错了|说反了|讲反了|更正一下)(?:其实|是)?/, '');
  const linked = /^(?:三点悬挂|后悬挂|悬挂架|提升器|后提升|农具|犁)(?:它)?/.exec(t);
  if (!linked && !previousLift) return;
  t = t.slice(linked?.[0].length ?? 0);
  if (/^(?:(?:往上)?(?:升|抬|提|举)(?:起来|上去|得)(?:倒是|还|很|挺)?(?:快|正常|不慢|没事)(?:是|但|但是|就是)?)?(?:往下(?:降|放)|下降|降|放下去|放下来|落下去|落下来)(?:的|这个|那个|过程|时候|时|得|有点|很|太|特别){0,6}慢$/.test(t)) return 'lower';
  if (/^(?:往上)?(?:提升|上升|升|提|抬|举)(?:起来|上去|的|这个|那个|过程|时候|时|得|有点|很|太|特别){0,6}慢$/.test(t)) return 'raise';
}

export function asksForSameTable(text: string) {
  return /^(?:我|你|好|那|还|能|再|能不能|就|请|帮我|给我|只想|想){0,6}(?:(?:查|看|翻)(?:一下|下|看|查)?)?(?:这本|那个|这台车的)?(?:随车)?(?:手册|说明书|故障表)(?:里|上|中)?(?:怎么(?:说|讲|写)的?|列了什么|有(?:哪些|啥|什么)(?:可能的?)?原因)?(?:吗|啊|呢|呀)?$/.test(compact(text));
}

/** The starter, rather than a wheel, is spinning. Do not treat "转"
 * alone as confirmation that it failed to turn the engine. */
export function starterFreeSpin(text: string) {
  if (/^(?:(?:不是|并非)(?:[启起]动机|马达)(?:没转|不转)(?:而是|是)?它|(?:[启起]动机|马达))(?:只|光|就|是|在|自己|呼呼|一直){1,5}转(?:着|了)?(?:可是|但|却)?(?:柴油机|发动机)(?:却|它)?没(?:有)?(?:被带着|跟着|跟上|跟)?转$/.test(description(text))) return true;
  return /^(?:(?:不是|并非)(?:[启起]动机|马达)(?:没转|不转)(?:而是|是)?|(?:[启起]动机|马达)(?:有声音|有声|能|在|只是|就是|一直){0,2})空转(?:它|却|但|可|就是|但是){0,3}(?:没(?:有)?带动|带不动|没有带着|没带着)(?:发动机|柴油机)(?:转)?$/.test(description(text));
}

export function implementRemoved(text: string) {
  return /^(?:刚才|之前|后来|平时)?(?:卸|摘|取|拆)(?:了|掉|下|下来|下了)(?:农具|机具|犁子?|耙子|旋耕机)(?:以后|后)?(?:车|它)?(?:就|还|又|也){0,2}(?:能跑|能走|没问题|没事|正常)(?:了)?(?:(?:昨天|前天|刚|才){0,3}换(?:了|过|的)(?:油|机油|柴油))?$/.test(compact(text));
}

/** Return a topic only for a complete, single observation. Keep suspended
 * implements on the safety path. Lack of evidence under load is not proof
 * that the linkage works without an implement. */
export function spokenTableTopic(raw: string, previousLift = false): string | undefined {
  const t = description(raw);
  if (/^(?:(?:不是离合器打滑|离合器(?:并)?没(?:有)?打滑|离合器不打滑)(?:而是|只是|是)?)?(?:我就想知道|想知道)?(?:书里|手册上)?(?:车子?|它)?一?起步(?:时|的时候)?(?:车身|车子|车|它)?(?:就|会|老是|总是|有点)?(?:一顿一顿(?:的)?)?(?:直|发|一直)?(?:抖|颤抖|哆嗦|打颤)(?:得厉害|个不停)?$/.test(t)) return '起步时颤抖';
  if (/^(?:开着开着|开着车|在路上|挂上挡|挂上档)(?:它|车|就|自己|自动){1,4}(?:跳|掉|脱)[档挡]了?$/.test(t)) return '自行脱挡';
  if (starterFreeSpin(raw)) return '起动机能空转却带不动发动机';
  if (/^(?:车)?(?:怎么)?(?:一|刚)?(?:打火)?(?:马达|[启起]动机)(?:根本|就|完全){0,3}(?:没(?:有)?反应|没转|不转|不运转)$/.test(t)) return '起动机不运转';
  if (/^(?:车|拖拉机)?(?:换|挂)[挡档](?:怎么|也|都|老是|就是){0,3}挂不(?:上|进)(?:去)?[挡档]?$/.test(t)) return '换挡困难或挂不上挡';
  if (/^(?:家)?(?:车|拖拉机)?(?:只有|就是)?(?:车灯|照明)不亮了?(?:其他|其它)(?:电器|电气|功能)?(?:都|还)?(?:正常|好着呢?|没事)$/.test(t)) return '只有车灯不亮';
  if (/^(?:(?:这)?不是起步抖(?:它|而)?(?:就是|是)?)?(?:(?:带|挂)上(?:农具|犁|机具)(?:能提升)?(?:就)?)?(?:抬犁|升犁|往上升|农具提升)(?:时|的时候|途中|的?过程中)(?:(?:一下一下|不停|一直|老是|就)地?)?(?:哆嗦|颤动?|抖动?)$/.test(t)) return '提升途中农具颤动';
  const direction = slowerHitchDirection(raw, previousLift);
  if (direction === 'lower') return '悬挂架下降缓慢';
  if (direction === 'raise') return '悬挂架不升或升得慢';
  const lift = hitchObservation(raw, previousLift);
  if (lift === 'both') return '轻重载都无法提升';
  if (lift === 'loaded') return '空载能提升带载无力';
}

// 制动力不足 contains the exact substring 动力不足. A token boundary
// matters in both directions and before semantic fallback. Keep any
// independently mentioned engine symptom in a mixed report.
export const weakBrake = /制动力不足|(?:脚刹|刹车|制动)(?:没劲|无力|不灵)|刹不住/;

export function separateBrakeWords(text: string) {
  return text.replace(/制动力不足|(?:脚刹|刹车|制动)(?:有点儿?)?(?:没劲|无力)/g, '制动不灵');
}

const shades = [
  ['蓝烟', /蓝(?:色|灰色?)?(?:浓)?烟|烟(?:是|偏|发|呈)蓝|\bblue smoke\b/i],
  ['黑烟', /黑(?:色)?(?:浓)?烟|烟(?:是|偏|发|呈)黑|\bblack smoke\b/i],
  ['白烟', /白(?:色)?(?:浓)?烟|烟(?:是|偏|发|呈)白|\bwhite smoke\b/i],
  ['灰烟', /灰(?:色)?(?:浓)?烟|烟(?:是|偏|发|呈)灰|\bgr[ae]y smoke\b/i],
] as const;
type Shade = typeof shades[number][0];

/** A complete colour observation is more specific than generic “engine”
 * overlap. Preserve comparisons, corrections and ambiguous colours. */
export function exhaustColour(query: string): Shade | undefined {
  if (!/烟|smoke/i.test(query) ||
      /(?:没(?:有)?|不(?:是|再)?|未见|并非|排除|毫无)(?:再|看见|看到|出现|冒|排出){0,3}[黑白蓝灰]|[黑白蓝灰](?:、|或|和|跟|偏|带|色或)?[黑白蓝灰]色?烟|烟.{0,3}(?:没了|消失|不冒)|\b(?:not|no|without)\b/i.test(query)) return;
  const colours = shades.filter(([, test]) => test.test(query));
  if (colours.length === 1) return colours[0][0];
}

/** Only a request solely about one exhaust colour can narrow a manual
 * search to that observation. Other symptoms, control codes and work
 * conditions must not disappear behind a colour cue. */
export function exhaustTableQuestion(query: string) {
  if (!/手册|说明书|故障表/.test(query) || !exhaustColour(query)) return false;
  return !compact(query).replace(/拖拉机|我|想|请问|请|帮|一下|查|看看|看|翻|关于|对|里|面|中|上|怎么说|怎么写|怎么回事|怎么解释|什么|原因|可能|是|有|哪些|的|了|这个|情况|问题|现象|手册|说明书|故障表|故障|排气管|排气口|发动机|柴油机|排气|排出|冒|[蓝白黑灰]色?(?:浓)?烟/g, '');
}

export function mentionsExhaustColour(asked: Shade, text: string) {
  return shades.some(([name, test]) => name === asked && test.test(text));
}

/** Reject a differently labelled smoke row before lexical and vector ranking.
 * Unlabelled evidence for another reported symptom stays eligible. */
export function differentExhaustColour(asked: Shade, title: string) {
  return !mentionsExhaustColour(asked, title) &&
    shades.some(([, test]) => test.test(title));
}
