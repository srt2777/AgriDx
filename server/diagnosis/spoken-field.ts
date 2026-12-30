import { electricalArcing } from './operator-risk';
import type { FieldReport } from './field-observations';

type Family = FieldReport['family'];

// Interpret a short operator reply only in the matching discussion. Whole
// utterances prevent a new question, a denial or a comparison between two
// tractors from silently supplying an observation about the previous one.
const empty = /^(?:我这|这车|它|就|平时|平常|那|不过){0,3}空(?:车|载)(?:跑着|跑起来|开着|开起来|的?时候|时|倒是|倒|看着|感觉|还|挺|也|都|是){0,5}(?:行|好|正常|好好的|没毛病|没事|没问题|可以)(?:的|啊|呀|呢|吧)?$/;
const loaded = /^(?:只有|就是|是|我|这车|一|等|得){0,4}(?:挂|拉|带)(?:着|上|的|个|了|那个|这个){0,3}(旋耕机|农具|犁|机具|播种机|耙子?)(?:干活|下地|工作|时|的?时候|以后|才|就|会|又|它){0,5}(?:这样|没劲儿?|没力气|这个样|不行|拉不动)(?:的|了|啊|呀|呢)?$/;
const bothGears = /^(?:我|是|我这|车|挂|了|空车|刚刚|刚才|当时){0,6}(?:前进[挡档]?和?(?:后退|倒)[挡档]?|倒[挡档]?和?前进[挡档]?)(?:我|也|试过|试|了|挂过|都|车|就是){0,7}(?:不走|不动|走不动|没反应)(?:了|的|啊|呀)?$/;
const linkage = /^(?:是|就是|那个|这台车|后面|后头|后边|的){0,6}(三点(?:式)?悬挂|三根杆子|三根连杆)(?:的|那种|这种|往上|向上|抬|升|时|一点|它|就|都){0,8}(?:没(?:有)?反应|反应也没(?:有)?|没动静|不动)?(?:啊|呀|的)?$/;
const upOnly = /^(?:(?:落|放|降)(?:下来|下去)?(?:是|倒|能|能行|可以|没问题|正常){1,3}|(?:能|可以)(?:落|放|降)(?:下去|下来)?)(?:就是|但是|可是|但|可|只)?(?:往上|上|升|抬|提)(?:不去|不动|不起来|不上去|不行)$/;
const sounded = /^(?:我|刚才|一|拧|它|就|只有|听|见|到|听着|还|一直|只|响|刚刚|好像){0,8}(?:咔[哒嗒]|[哒嗒]{2,8}|啪嗒)(?:声|响|一下|一声|的|了|啊){0,3}$/;
const engineTurned = /^(?:是|我的意思是|对|能转|它|就|我|转|刚才){0,5}(?:发动机|柴油机)(?:在|一直|会|能|也|跟着|有|是){0,4}转(?:但是|可是|就是|却|就|但|可|还是){0,3}(?:没着|不着|着不了|打不着)(?:火|车|啊|了|的)?$/;
const motorTurned = /^(?:我的意思是|我说的是|它|能转|是|一直|对|能|转){0,5}(?:起动机|启动机|[启起]动马达|着车马达|马达)(?:一直|能|会|在|有|是|还|也|跟着){0,4}转(?:但是|但|就是|还是|可|却|发动机|车|它){0,4}(?:没着|不着|打不着|着不了)?(?:火|车|啊|的|了)?$/;
const tankFull = /^(?:我|这台|这车|我的|那)?(?:柴油箱|燃油箱|油箱|柴油|油)(?:里|里的|还是|是|有|加|加了|已经){0,4}满(?:着|的|了|啊)?$/;
const lamp = /^(?:黄色?的?提示|橙色?的?提示|像是|看着像|颜色是|亮的|那个|有点|好像|像|是个|一个|个|小|的|黄色?|橙色?|是){0,7}齿轮(?:形状|一样|图案|灯|的|吧){0,3}$/;

function slopeRisk(t: string, last?: Family) {
  if (last === 'slope' && /下车|站到|熄火|还没停|停住|停稳|停好|溜|后退|没人|车上|上头|拖车|垫|挡住|石头|木头|走开|能开|怎么办|咋办|没刹住|救援|滑了|安全|开回|动车|推车|挂挡|还在动/.test(t)) return true;
  if (/防止|避免|预防|手册|说明书|保养|怎么防|原理|为什么要|要是|如果|假如|举例|演练|已经修好|再没|不会|并非|没(?:有)?(?:在)?溜|没有发生|没说|不是|使用技巧|规定/.test(t)) return false;
  const hill = /坡上|半坡|下坡|上坡|坡道|斜坡|陡坡|坡里|坡面/.test(t);
  if (/(?:农具|悬挂|提升臂|油缸|铲斗|犁|割台|架子).{0,10}(?:往下|慢慢|自己).{0,5}(?:坠|掉|溜|滑|沉)/.test(t) && !/溜车|车(?:子|身)?(?:也|又|在)?往(?:后|下)溜/.test(t)) return false;
  return (hill || /车子?|拖拉机|小四轮|手刹|驻车/.test(t)) &&
    /溜车|溜坡|往(?:下|后)(?:溜|滑)|自己滑|停不住|刹不住|不断后退|(?:突然|就|车)(?:不动了|动不了了|走不动了|走不了了|停住了动不了)/.test(t) &&
    (hill || /溜车|溜坡|往(?:下|后)溜/.test(t));
}

export function spokenIncident(t: string, last?: Family): Family | undefined {
  if (slopeRisk(t, last)) return 'slope';
  if (electricalArcing(t)) return 'fireRisk';
  if (last === 'fireRisk' &&
      /(?:还能|能不能|可不可以|可以|要不要|我想).{0,5}(?:摸|碰|拔|插|查|量|开盖)|(?:摸|碰|拔|插|量|开盖).{0,8}(?:接头|电瓶|插头|线束|充电枪|行吗|可以不|行不行|看看)/.test(t)) return last;
  if (last === 'oilLight' && !t.includes('不是') && /^(?:刚才|红的|红色|红灯|的|是|亮着|还|发动机|在转|运转着|当时|运行中|着车|的时候|熄火|已停机|了|灯|它|就|也|灭了|不亮了){1,10}$/.test(t) &&
      /红色|红的|发动机|熄火|停机|灯灭/.test(t)) return last;
  if (last === 'fireRisk' && /^(?:只要|一|是|在|一到|干活|耕地|下地|就|才|还|没|也|又|往外|还在){1,8}冒(?:黑烟|白烟|烟|出来|呢|了)?$/.test(t)) return last;
  if (last === 'surge' && /^(?:声音|发动机声音|响声|转速)(?:也|还|就|在|跟着|变|有点){0,5}(?:忽高忽低|一高一低|一阵大一阵小)(?:的|啊)?$/.test(t)) return last;
  if ((last === 'heat' || last === 'hot' || last === 'temperature') &&
      /^(?:就|已经|表针|指针|水温表|到|跑到|到达|进|冲到|是|现在|刚才|了){0,5}红(?:格|区|线)(?:里|了|上|啊){0,3}$/.test(t)) {
    return last === 'temperature' && !t.includes('水温') ? last : 'heat';
  }
  if ((last === 'heat' || last === 'hot') && /(?:往里|加|倒|浇|冲|灌|补).{0,4}(?:冷水|凉水)/.test(t)) return 'heat';
  if (/假如|如果|如何预防|手册|说明书|例子|演练|已解决|修好|没说|并非|不是|有没|会不会/.test(t)) return;
  if (/(?:脚刹|刹车|制动)(?:踏板|踩着|踩下去|有点|感觉|最近|好像|现在|突然){0,4}(?:不太灵|不咋灵|不怎么灵|不大灵|不灵光|不太管用|不太好使|不太好用)/.test(t)) return 'brakes';
  if ((last === 'brakes' || last === 'brakeNoise') && /(?:踩到底|踩死|踩下去)(?:也|都|了|还是){0,3}(?:不咋能停|不太能停|刹不住|不怎么减速|没反应|没用)/.test(t)) return 'brakes';
  if (/(?:拐弯|转弯|方向盘|打方向|转向)(?:时|的?时候|突然|变得|挺|特别|很|越来越|有点){0,4}(?:难打|难转|打起来费劲)/.test(t) &&
      !/打火|打着|手柄|摇把|转弯灯|转向灯/.test(t)) return 'steering';
  if (/(?:水箱|散热器)(?:里(?:面)?的?)?(?:水|冷却液|防冻液)?(?:已经|都|它|好像|像是|有点儿?|突然|刚才){0,4}(?:沸腾了|烧开了|翻滚了|开了)(?!盖|个|道|裂|口子|关|孔)/.test(t) &&
      !/没(?:有)?|修好了|没开|标志|预防|拆开|打开|开了吗|如果/.test(t)) return 'heat';
  if (/(?:水箱|冷却液|水温|车|水.{0,4}不循环).{0,18}(?:有点|好像|像是|已经|开始|突然|可能)开锅/.test(t) &&
      !/没(?:有)?开锅|没(?:有)?[像这]种|不(?:会|再)开锅|预防|标志|避免|不会|是否|没有|从未|没发生|没出现/.test(t)) return 'heat';
  if (/^(?:水箱|水温|发动机|这车|车子?|刚才|现在|又|有点|像是|好像|突然|它|已经){0,6}开锅(?:了|啊|怎么办|咋办|怎么回事)?$/.test(t) &&
      !/开锅原理|没开锅|不开锅/.test(t)) return 'heat';
  if (/发烫.{0,6}(?:表|表针|指针).{0,5}(?:往上走|往上涨|一个劲升)/.test(t) && !/没发烫|不发烫|油压|转速|电流/.test(t)) return 'temperature';
}

export function spokenSymptom(t: string, last?: Family): Family | undefined {
  if (last === 'power' && (empty.test(t) || loaded.test(t) || bothGears.test(t))) return last;
  if (last === 'lift' && (linkage.test(t) || upOnly.test(t))) return last;
  if (last === 'start' && (sounded.test(t) || engineTurned.test(t) || motorTurned.test(t) || tankFull.test(t))) return last;
  if (last === 'display' && lamp.test(t)) return last;
  if (/手册|例子|假设|如果|可能是|是不是|并非|没说|不是|不再|原理|价格|换一台|已解决/.test(t)) return;
  if (/(?:不太好|不好|难)着车|(?:启动|起动|发动)不来(?:了|啊|呀|咋办|$)/.test(t) && !/电脑|屏幕|手机|充电|不好着车吗/.test(t)) return 'start';
  if (/(?:车上|仪表|指示灯|警告灯|报警灯).{0,6}(?:一直闪|老是闪|闪个不停)/.test(t) &&
      !/转向灯|故障灯代码|不闪|没闪/.test(t)) return 'display';
}

/** A brand alone cannot supply the missing cranking observation. Only a
 * complete short report may skip retrieval, never a manual or repair query. */
export function plainStartReply(line: string, firstTurn: boolean) {
  if (line.length > 60) return false;
  const t = line.normalize('NFKC').replace(/^补充:/, '').replace(/[\s,。?!、]/g, '');
  if (!firstTurn && (sounded.test(t) || engineTurned.test(t) || motorTurned.test(t) || tankFull.test(t))) return true;
  return /^(?:我|的|是|就是|这个|那个|这台|这车|那台|拖拉机|车|最近|今天|很|一直){0,7}(?:(?:不太好|不好|难)着车|(?:启动|起动|发动)不来)(?:了|啊|呀|咋办)?$/.test(t);
}

export function captureSpoken(s: FieldReport, t: string, prior?: FieldReport) {
  if (!prior || prior.family !== s.family) return;
  const o = s.observed;
  if (s.family === 'power') {
    if (empty.test(t)) {
      o.when = /带负荷|作业时|干活时/.test(prior.observed.when ?? '') ? '空车正常，作业时没劲' : '空车时正常';
    }
    const implement = loaded.exec(t)?.[1];
    if (implement) {
      o.when = prior.observed.when?.startsWith('空车') && prior.observed.when.includes('正常') ?
        '空车正常，作业时没劲' : '带负荷时没劲';
      if (!/农具|机具/.test(implement)) o.tool = '带的是' + implement;
    }
    if (bothGears.test(t)) {
      o.motion = '前进和后退都不走';
    }
  }
  if (s.family === 'lift') {
    const part = linkage.exec(t)?.[1];
    if (part) {
      o.implement = part.startsWith('三点') ? '三点悬挂' : '三根连杆，型式待核对';
      if (/往上|向上/.test(t) && /没(?:有)?反应|反应也没(?:有)?|不动|没动静/.test(t)) o.motion = '向上操作时没有反应';
    }
    if (upOnly.test(t)) o.motion = '能放下，不能提升';
  }
  if (s.family === 'start') {
    if (tankFull.test(t)) {
      o.other = /柴油|油箱/.test(t) ? '油箱已满' : '油加满了，还没说是哪种油';
    }
    if (sounded.test(t) && !prior.observed.crank) {
      o.engineSound = '起动时听到响声，转动情况待确认';
      delete o.crank;
    }
    if (engineTurned.test(t)) {
      o.crank = '发动机跟着转但没着火';
      delete o.engineSound;
    } else if (motorTurned.test(t) && !prior.observed.crank?.startsWith('发动机跟着转')) {
      o.starter = '电起动';
      o.crank = /没着|不着|着不了/.test(t) ? '马达能转但未着火' : '马达有转动，发动机是否跟转待确认';
      delete o.engineSound;
    }
  }
  if (s.family === 'display' && lamp.test(t)) o.gauge = '指示灯看起来像齿轮';
  if (s.family === 'oilLight' && /(?:停机|熄火)(?:后|了)?(?:灯|它|也|随即|就){0,4}(?:灭了|不亮了)/.test(t)) {
    o.when = '熄火后提示消失';
  }
}
