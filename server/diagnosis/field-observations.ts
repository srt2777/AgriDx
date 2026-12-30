import { emptyLiftAnswer, hitchObservation, slowerHitchDirection, starterFreeSpin, unloadedLift } from '../knowledge/operator-language';
import { asksIncidentCauses } from './parked-reference';
import { chargingHazard } from './electric-report';
import { asksForStartPage, coldSmokeFollowUp } from './operator-principles';
import { asksHydraulicAdjustment, brakingSound, clutchSound, differentiatedComplaint, electricalArcing, electricalOdour, engineOff, extraSound, hotGauge, lostStop, oilPicture, openingCoolantCap, parkingLeverStuck, personBelow, reportedEngineLeak, reportedExit, touchingLeak, underImplement } from './operator-risk';
import { rankQuestions } from '../../agent/learning/consultation';
import { captureConditions, conditionFamily, conditionFollowUp, contrastAdvice, hazardFromReport, requestPurpose } from './field-conditions';
import type { DiagnosticReply } from '../../shared/diagnosis';

/**
 * Replayed solely from the current user's reports. These are observations for
 * narrowing a query, never manufacturer evidence, completed tests or a diagnosis.
 * No extra persistence, provider call or lookup. A different machine resets it.
 */
type Family = 'starterRunOn' | 'crushQuestion' | 'crush' | 'ropeFailure' | 'oilAmount' | 'starterType' | 'unidentified' | 'fuseTrip' | 'axleIssue' | 'stuck' | 'rescueQuestion' | 'brakeLamp' | 'noSymptom' | 'entrapment' | 'startUnsafe' | 'consumption' | 'emission' | 'surge' | 'redWarning' | 'wheelIssue' | 'tyreSize' | 'directionChange' | 'shift' | 'steeringCode' | 'unreadCode' | 'smokeTerm' |
  'fireRisk' | 'unclear' | 'rear' | 'rotation' | 'hydraulics' | 'power' | 'lift' | 'start' | 'noise' | 'leak' | 'display' | 'heat' |
  'brakeNoise' | 'parkingLever' | 'brakes' | 'slope' | 'shock' | 'drift' | 'implementDrift' | 'steering' | 'spray' | 'injury' | 'casualty' | 'acid' | 'suspended' | 'oilLight' | 'vibration' | 'steeringUncertain' | 'steeringShake' | 'smoke' | 'stall' | 'hot' | 'temperature' | 'pressure';
type Slot = 'starter' | 'layout' | 'assembly' | 'other' | 'load' | 'measure' | 'wheel' | 'wheelNoise' | 'pair' | 'side' | 'mark' | 'needle' | 'symptom' | 'speed' | 'grip' | 'motion' | 'crank' | 'where' | 'when' | 'liquid' |
  'engineSound' | 'gauge' | 'warning' | 'change' | 'exhaust' | 'parked' | 'implement' | 'tool';
export interface FieldReport {
  risingGauge?: boolean;
  lowOilPressure?: boolean;
  precaution?: 'cap' | 'pressure' | 'beneath' | 'leftArea' | 'touch';
  family: Family;
  observed: Partial<Record<Slot, string>>;
  skipped: Slot[];
  turns: number;
  /** Questions actually sent in this branch, never treated as observations. */
  offered?: string[];
  purpose?: 'rpm' | 'summary';
  deferred?: Slot;
  askedAboutSlip?: boolean;
  /** Used only to retract a just-reported, then disclaimed wheel observation. */
  reportedGrip?: boolean;
  /** A brake complaint was denied or unconfirmed. Retain the safety route but do not infer brake failure. */
  brakeCorrection?: boolean;
  noiseTableRequest?: boolean;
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
const urgent = new Set<Family>(['slope', 'shock', 'starterRunOn', 'crushQuestion', 'crush', 'ropeFailure', 'fuseTrip', 'axleIssue', 'stuck', 'rescueQuestion', 'brakeLamp', 'entrapment', 'startUnsafe', 'emission', 'surge', 'redWarning', 'wheelIssue', 'directionChange', 'shift', 'steeringCode', 'fireRisk', 'rotation', 'stall', 'hot', 'temperature', 'pressure', 'brakeNoise', 'parkingLever', 'brakes', 'drift', 'implementDrift', 'steering', 'spray', 'injury', 'casualty', 'acid', 'heat', 'suspended', 'oilLight', 'steeringUncertain', 'steeringShake']);
export const locatedLeak = (s?: FieldReport) =>
  s?.family === 'leak' && /^(前桥|后桥|轮毂|桥壳|发动机)附近$/.test(s.observed.where ?? '');
export const fieldDanger = (s?: FieldReport) => !!s && (urgent.has(s.family) || locatedLeak(s));

function next(s: FieldReport): Question | undefined {
  if (s.skipped.length >= 2 || s.turns >= 7 || s.purpose === 'summary') return;
  const o = s.observed;
  const contrast: Slot | undefined = s.family === 'lift' && o.motion === '提升缓慢' && o.when && o.implement && seen(s, 'warning') ? 'other'
    : s.family === 'start' && o.crank === '起动机转得慢' ? 'gauge'
    : s.family === 'power' && o.when && o.speed === '转速下降' ? 'exhaust' : undefined;
  const pick = (...items: Question[]) => rankQuestions<Slot, Question>(items, {
    ...s, contrast, prerequisite: fieldDanger(s) && items.includes(parked) && o.parked !== '已停稳' ? 'parked' : undefined,
  }).selected;
  switch (s.family) {
    case 'starterRunOn': case 'crushQuestion': case 'crush': case 'ropeFailure': case 'starterType': return;
    case 'oilAmount':
      if (!o.liquid) return pick(ask('liquid', '你指的是油箱里的燃油、发动机机油，还是液压或传动部位的油？', '燃油', '发动机机油', '液压油', '变速箱油', '分不清'));
      return pick(ask('other', o.liquid === '发动机机油' ? '已有记录里，发动机的完整型号是什么？' : '原有记录里，有整车型号和这个部件的标记吗？', '没有记录'));
    case 'unidentified': {
      if (!seen(s, 'layout')) return ask('layout', '人是扶着把跟着走，还是坐在车上用方向盘开？只说已经知道的就行。', '扶着把走', '坐着用方向盘', '说不清');
      if (!seen(s, 'implement')) return ask('implement', '当时带的是什么农具，还是空车？', '旋耕机', '犁', '空车', '没留意');
      return pick(ask('symptom', '当时最明显的问题是什么？例如打不着、挂挡就熄火，或带农具没劲。', '打不着', '挂挡就熄火', '带农具没劲'));
    }
    case 'brakeLamp': return pick(ask('side', '根据已有观察，是单侧还是两侧制动灯都没亮？不用再试车。', '单侧', '两侧', '没留意'));
    case 'noSymptom': return pick(ask('symptom', '你想核对使用方法，还是还观察到别的异常？先说最明显的一点就行。'));
    case 'stuck': case 'rescueQuestion': case 'entrapment': case 'shock': case 'startUnsafe': return;
    case 'emission':
      return o.gauge ? undefined : pick(ask('gauge', '你还记得仪表原话或完整报码吗？只用现有信息，不用再通电。', '没记住'));
    case 'consumption':
      return pick(ask('measure', '你比的是每亩用油、每小时用油，还是一箱油能干多少活？', '每亩', '每小时', '没算过'),
        ask('when', '上次和这次的地块、农具和耕深大致一样吗？', '同一块地，同样的犁', '换了地', '没留意'),
        ask('symptom', '油耗变大时，有没有同时发现动力下降、黑烟或漏油？', '没劲', '有黑烟', '漏油', '没留意'));
    case 'surge':
      if (o.parked !== '已停稳') return pick(parked);
      return pick(ask('when', '只回想刚才，车是刚挂上挡时冲一下，还是已经走起来了还反复顿？',
        '接上挡时冲一下', '走起来还反复顿', '记不清'), warning, change);
    case 'redWarning':
      if (o.parked !== '已停稳') return pick(parked);
      return pick(ask('gauge', '记得红色提示像什么图案，或旁边写了什么字吗？不用再通电找。', '像油壶', '像电池', '记不清'));
    case 'wheelIssue':
      if (o.parked !== '已停稳') return pick(parked);
      if (o.motion === '轮胎有破损迹象') return;
      return pick(
        ...(!o.wheelNoise ? [ask('motion', '只回想当时，最明显的是轮子晃、有怪响，还是轮胎看着瘪了？', '轮子晃', '有怪响', '轮胎瘪了', '说不准')] : []),
        ask('wheel', '记得是前轮还是后轮吗？', '前轮', '后轮', '没留意'),
        ask('side', '从驾驶位置看，是左边、右边，还是两边都有？', '左边', '右边', '两边都有', '分不清'),
        ...(o.wheelNoise || o.motion === '车轮晃动' ? [ask('when', '回想刚才，是一走就这样，还是只在转弯或刹车时出现？', '一走就有', '只在转弯时', '只在刹车时', '没留意')] : []));
    case 'tyreSize':
      if (o.measure === '核对胎压') {
        if (!seen(s, 'wheel')) return ask('wheel', '你问的是前轮还是后轮？只说已知情况，不用靠近轮胎。', '前轮', '后轮', '不清楚');
        return pick(ask('mark', '原有照片或记录里，胎侧完整标记是什么？不用去现场查看。', '没有记录'));
      }
      return pick(ask('wheel', '你问的是前轮还是后轮？', '前轮', '后轮', '不清楚'),
        o.pair ? ask('side', '双胎里你想查里面还是外边那条？', '内侧', '外侧', '不清楚')
          : ask('side', '是单胎，还是双胎中的内边或外边那条？', '单胎', '双胎内侧', '双胎外侧', '不清楚'),
        ask('mark', '已有照片或记录里，胎侧那串规格标记写的是什么？不用靠近车辆查看。', '没看到'));
    case 'directionChange':
      return pick(ask('symptom', '你说的换方向，是转方向盘拐弯，还是前进挡和倒挡来回切换？', '转方向盘拐弯', '前进挡和倒挡切换', '说不清'));
    case 'fuseTrip':
      return o.parked === '已停稳' ? pick(ask('when', '只回忆上一次，保险是在通电时、起动时，还是作业中熔断的？不要再试。',
        '通电时', '起动时', '作业中', '记不清'), change) : pick(parked);
    case 'axleIssue':
      return pick(parked);
    case 'shift':
      if (o.motion === '行驶中脱挡' || o.motion === '挡位自行脱开' || o.motion === '变速箱或换挡机构卡住') {
        return o.parked === '已停稳' ? pick(warning, change) : pick(parked);
      }
      return pick(ask('motion', '回想刚才，挡是挂不进去、挂上后等一会儿才动，还是接上时猛地一冲？',
        '挂不进去', '挂上后过一会儿才动', '接上时猛地一冲', '没看清'), warning, change);
    case 'steeringCode': case 'unreadCode':
      if (o.gauge?.startsWith('读到了 ')) return pick(ask('layout', '这台车的品牌和完整型号是什么？有现成的仪表照片也可以一起核对。'));
      if (o.gauge === '只记得部分数字') return pick(ask('symptom', '当时旁边有没有单位、字母或报警图标？记不清可以直接说。', '有单位', '有报警图标', '没看清'));
      return pick(ask('gauge', '记得屏幕上那行字或完整的字母、数字和小数点吗？只说记得的部分就行。', '没记住'),
        ask('symptom', '当时车有什么变化，还是只看到仪表提示？', '只有提示', '说不清'));
    case 'smokeTerm':
      return pick(ask('symptom', '还记得原话说的是哪里冒烟吗？', '排气管', '别的部位', '记不清'));
    case 'fireRisk':
      return pick(ask('parked', '人都已经离开机器和烟雾、到了安全位置吗？', '人都已远离', '还没有'));
    case 'unclear':
      if (o.other === '尚未确认异响与制动有关') return pick(ask('symptom',
        '只回想上次，当时具体听到什么，或者车有哪些变化？不要试刹来验证。', '有怪响', '刹车不顶用', '车子跑偏', '没听清'), warning);
      if (o.other === '有几处异常') return pick(ask('symptom',
        '先说最影响安全或干活的一件。上次开车时，最先注意到什么变化？不用把几个问题一起说清楚。',
        '打不着火', '干活没劲', '农具抬不起来', '有怪响', '说不准'), warning, position);
      if (o.motion === '车起不来') return pick(ask('symptom',
        '你说的“起不来”，是打不着火，还是发动机已经着了、车却走不了？只回忆当时的情况，不用再试。', '打不着火', '着了但车不走', '说不准'), warning);
      return pick(ask('symptom', o.where === '车后'
        ? '后面具体是哪种表现，农具抬不起来、有怪响，还是有东西往下滴？'
        : '最明显的变化是什么？比如打不着、干活没劲、农具抬不起来，或者有怪响。',
      ...(o.where === '车后' ? ['农具抬不起来', '有怪响', '往下滴东西'] :
        ['打不着', '干活没劲', '农具抬不起来', '有怪响']), '说不准'), warning, position);
    case 'hydraulics':
      return pick(ask('symptom', '你看到的是农具升降不正常、车下有油迹，还是液压那边有怪声？',
        '农具升降不正常', '车下有油迹', '液压那边有怪声', '说不准'), position, warning);
    case 'power':
      if (o.motion === '车不往前走' && !o.speed) return pick(ask('speed',
        '那会儿发动机转得起来吗？是发动机也没劲，还是发动机转得快、车却没走？不用再试。', '转速上不去', '发动机转得快', '没留意'), warning, change);
      if (o.gauge === '有个表针往下走' && !o.speed) return pick(
        ask('needle', '你看到往下走的是发动机转速表的指针，还是别的表？', '转速表', '别的表', '没看清'), when, warning);
      return pick(o.engineSound && !o.speed ? ask('speed', '当时看过转速表吗？没看也没关系，不用重新开车。', '转速降了', '转速没变', '没看') : o.motion === '行驶速度下降'
        ? ask('speed', '车慢下来时，发动机转速跟着往下掉，还是转速稳、车却走不快？没看过也没关系。', '转速也掉', '转速稳，车走不动', '没留意') : speed,
        ...(o.speed === '转速或声音平稳' || o.speed === '发动机转得快' || o.speed === '转速能升高'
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
      if (o.motion === '断开后仍在转动') return pick(parked);
      if (o.parked === '已停稳' && o.motion === '转了一会儿又停了' && !seen(s, 'speed')) {
        return pick(ask('speed', '只回想停转那一刻，发动机转速也掉了，还是发动机转速没变？没留意也没关系，不用试车。',
          '发动机转速也掉了', '发动机转速没变', '没留意'), warning, change);
      }
      return o.parked === '已停稳' ? pick(
        ask('motion', '只回想刚才的表现，转动部分是没转、转得很慢，还是在转但有怪声？',
          '没转', '转得很慢', '在转但有怪声', '没看清'), warning, change) : pick(parked);
    case 'lift':
      if (o.motion === '无法提升' && o.when === '冷车能提升，热车时抬不动' && !o.symptom && !seen(s, 'load')) return ask('load',
        '回想热车时，空着也抬不起来，还是只有挂上农具才抬不起来？没见过就说没留意，不用试车。',
        '没带农具也这样', '只在挂上农具后', '没留意');
      if (o.motion === '悬挂动作慢' && !seen(s, 'symptom')) return pick(ask('symptom',
        '回想上次，往上升时慢、往下放时慢，还是两边都慢？不用试车。',
        '升得慢', '放下去慢', '升降都慢', '没留意'), warning);
      if (o.motion === '空载可以提升' && !seen(s, 'load')) return ask('load',
        '只说上一次，挂着农具时是升不起来、升得慢，还是升起后往下掉？不清楚也不用再挂上试。',
        '挂上农具就升不起来', '升得慢', '升起后往下掉', '没留意');
      if (o.motion === '挂上农具后提不起来' && !seen(s, 'load')) return ask('load',
        '只回想先前的情况，没挂农具时能正常升起，还是空着也升不起来？不清楚就说没留意，不要试车。',
        '空着能升', '空着也升不起来', '没留意');
      if (o.symptom === '耕深调节异常') return pick(ask('motion', '当时是犁入土后忽深忽浅，还是调节没反应？只说已有的观察。',
        '忽深忽浅', '调节没反应', '没留意'), warning, change);
      if (o.motion === '提升过程中抖动' && !seen(s, 'load') && !o.symptom) return pick(ask('load',
        '回想当时，空着也抖，还是挂上农具才抖？没见过空载就说没留意，不用再试。', '空着也抖', '挂上农具才抖', '没留意'), warning);
      return pick(ask('motion', '当时农具是完全不动、能升但很慢、升上去又自己往下掉，还是边升边抖？',
        '完全不动', '升得很慢', '升上去又下沉', '边升边抖', '没留意'),
      ask('when', '冷车就这样，还是用一阵、车热了才出现？', '冷车就这样', '热车才这样', '没留意'),
      ask('implement', '是后面挂着的农具，还是前面的装载机？', '后面挂的农具', '前装载机', '不清楚'), warning,
      ...(o.motion === '提升缓慢' && o.when && o.implement ? [ask('other',
        '只回忆当时的情况，只有提升慢，还是其他液压动作也慢？不用开车验证。', '只有提升慢', '其他液压动作也慢', '没留意')] : []), change);
    case 'start':
      if (o.starter === '起动方式未明' && !s.skipped.includes('starter')) {
        return ask('starter', '这台机平时是用摇把、拉绳，还是电起动？只说原来怎么用，不要再试。', '手摇的', '拉绳的', '电起动', '不清楚');
      }
      if (o.starter === '手摇起动' || o.starter === '拉绳起动' || s.skipped.includes('starter')) {
        return pick(ask('when', '回想之前，是冷车才难着，还是一直都难着？', '只在冷车时', '冷热车都难着', '没留意'), change);
      }
      if (o.crank === '起动机转得慢') return pick(warning, change,
        ask('gauge', '上次拧钥匙时，仪表灯有没有跟着明显变暗？不用再打火。', '灯光变暗', '灯光没变', '没留意'));
      // A first-turn account can describe a spin without saying whether
      // the engine turned. After an explicit cranking prompt, go on to
      // warnings and recent changes instead of asking about the sound twice.
      if (s.turns === 1 && o.crank === '马达能转但未着火' && !seen(s, 'symptom')) return pick(ask('symptom',
        '听起来是马达自己在转，还是发动机也跟着转？只凭当时的印象，不用再打火。', '马达空转，没带动发动机', '发动机也跟着转', '听不出来'), warning);
      if (o.crank === '马达有转动，发动机是否跟转待确认') return pick(ask('symptom',
        '只回想刚才，发动机也被带着转了，还是只听见马达空转？不需要再打火。', '发动机跟着转但没着火', '马达空转，发动机没跟着转', '没留意'));
      if (o.crank === '马达能带着发动机转') return pick(ask('symptom',
        '上次是一直没着火，还是着了一下又熄了？', '一直没着', '着了一下又熄了', '没看清'), warning, change);
      if (o.engineSound === '打火时没有动静' && !o.crank) return pick(ask('gauge', '回想上次打火时，仪表或大灯有没有亮、有没有明显变暗？只说当时看到的，不用再试。', '灯不亮', '灯光变暗', '没留意'), warning, change);
      if (o.engineSound && !o.crank) return pick(ask('crank',
        '当时能听出马达带着发动机转吗？只记得声音也可以，不用再打火。', '能带着转', '只听见响声', '听不出来'), warning, change);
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
      if (locatedLeak(s)) return pick(parked, warning);
      return pick(ask('liquid', '凭已经看到的痕迹，更像是油、水一样的液体，还是看不出来？',
        '像油', '像水', '看不出来'), position, warning);
    case 'display':
      if (o.gauge === '指示灯看起来像齿轮') return pick(ask('other',
        '手头有已经拍过的仪表照片，或者记得图标旁的文字和完整机型吗？不用重新通电。', '没有记录'));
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
    case 'brakeNoise':
      if (o.parked !== '已停稳') return pick(parked);
      if (o.motion || o.other || o.liquid) return;
      return pick(ask('other', '只回忆当时，除了响声，有没有比平常更难停住、往一边偏，或踏板感觉变软？不用再试。',
        '更难停住', '制动时跑偏', '踏板变软', '只听到响声', '没留意'));
    case 'suspended': case 'oilLight': case 'steeringUncertain': case 'steeringShake':
    case 'slope': return pick(parked);
    case 'parkingLever': case 'brakes':
      if (o.parked === '已停稳' && o.motion === '制动踏板偏软') return pick(warning, change);
      return pick(parked);
    case 'heat': case 'spray':
      return pick(parked);
    case 'drift': case 'implementDrift': case 'steering':
      if (o.parked === '已停稳') {
        if (s.family === 'drift') return pick(ask('symptom', '回想当时，偏的是车本身，还是车走得直、后面的农具偏？',
          '车本身跑偏', '车直行，农具偏', '分不清'));
        if (s.family === 'implementDrift') return pick(ask('when', '回想当时，是农具一入土就偏，还是没入土也偏？',
          '入土才偏', '没入土也偏', '没留意'), change);
        return pick(ask('motion', '你当时是车往一边跑，还是方向盘发沉或卡住？不用再试。', '车往一边跑', '方向盘沉', '发卡', '记不清'),
          ...(o.motion?.includes('偏') ? [ask('when', '按刚才的情况，是踩刹车时才偏，还是没踩刹车也偏？',
            '踩刹车时才偏', '没踩刹车也偏', '没留意')] : []), warning,
          ask('change', '出现前换过轮胎或做过保养吗？只说记得的情况。', '换过轮胎', '刚保养过', '都没有', '没印象'));
      }
      return pick(parked);
    case 'injury':
    case 'casualty':
    case 'acid': return;
  }
}

const unsure = /^(?:我|这个|那个|也|还|真|暂时|还是|当时|实在|就|有点|都|没太){0,5}(?:不知道|不晓得|不晓得咋说|说不上来|不(?:太)?清楚|不确定|没留意|没印象|没听清|没注意|没看见|记不清|记不得|说不准|说不好|说不清(?:楚)?|听不出来|看不(?:太)?出来|看不太明白|记不住|没记住|没(?:有)?(?:记录|照片|记下来)|没看(?:过)?|没听见|忘记了|分不清|忘了)[了啊吧呢呀哦嘛]*$/;
const separate = /(?:再|另|换)(?:来)?(?:问)?(?:一)?个(?:新)?(?:故障|事|问题)|说别的|题外话|不说这个|换(?:一)?台|另(?:外)?一台/;
const severalIssues = (t: string) => !/没(?:有)?|不是|并非|假如|手册|举例|预防|常见/.test(t) &&
  /(?:有个?|出|遇到|拖拉机|车上|机器上|^)(?:了|好|这么|那么|挺){0,2}(?:几[个处样种]|两三个|一些|不少|许多|[二两三四五][个处样种]|很多|多个)(?:小|大)?(?:问题|毛病|故障)|(?:毛病|问题)(?:也|有点|挺|太|还真是|比较|有些){1,2}多/.test(t);
const explicitLookup = /(?:坏了|故障车|故障拖拉机|坏车)(?:该|要)?(?:怎么运|如何运|运走)|手册|说明书|原文|页码|第.{1,6}[节页章]|图号|[Kk][Bb]-|型号对比|规格|参数|扭矩|胎压|标准值|多少(?:毫|公|千|升|伏|安|转|度)|保养周期|什么型号|(?:报码|代码|故障码).{0,12}(?:意思|含义|\d)|\d{3,6}[.．]\d{1,2}|怎么(?:换|拆|修|调)|教我|维修步骤|原理|是什么意思|代表什么|含义|如何(?:调|拆|修|更换)|取消诊断|暂停诊断|停止诊断|结束诊断|已修好|已解决/i;
// “一抬就掉” describes movement. It says nothing about the cause or
// which implement is fitted. Keep a drop in engine speed in the power branch.
const spontaneousDrop = /(?:抬|提|升).{0,5}(?:起来|上去).{0,10}(?:一会儿?|自己|自动|自行).{0,5}又?下来/;
const sinking = /(?:抬|升|提)(?:起(?:来)?|上(?:来|去)?)?(?:它|了|就|又|自己|马上|往下|慢慢|一直|一会儿?){1,6}(?:掉|落|下沉)|升上去又.{0,3}下/;
function pressureDrop(t: string) {
  // A lookup of a printed alarm, a low oil level and an actual pressure
  // loss are different observations. Never ask for a restart to compare.
  const stripped = t.replace(/(?:不是|并非|没(?:有)?(?:出现过?)?|未见|否认)(?:发动机)?机油压力(?:过|太|很|偏)?(?:低|不足|为零|不够|没了)/g, '');
  return !explicitLookup.test(t) &&
    /机油压力(?:明显|过|太|很|偏|特别|一直|突然|有点)?(?:低(?!温)|不足|不够|为零|没了|掉到零)/.test(stripped);
}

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
// Unknown smoke location, a burning smell, or smoke at a non-exhaust
// component needs a safe response before diagnosing exhaust colour.
function possibleFire(t: string) {
  if (electricalOdour(t) || chargingHazard(t, false) === 'smoke') return true;
  // A negated exhaust can be followed by an elliptical report about
  // another part, e.g. “排气管没冒烟，是线束冒的”.
  if (/(?:排气管|尾气|排气口).{0,5}没(?:有)?冒烟.{0,4}(?:线束|电瓶|轮胎|电线|仪表|驾驶室|机舱).{0,4}冒/.test(t)) return true;
  const seen = t.replace(/(?:一点)?(?:焦糊味|糊味儿?|烧焦味|焦味|焦臭)(?:都|也)?没(?:有)?/g, '')
    .replace(/(?:禁止|严禁|远离|避免|不能使用|不得使用)明火/g, '')
    .replace(/(?:并未|并没有|未|没(?:有)?|不(?:是)?|无)(?:看见|看到|发现|闻到)?(?:在|明显|什么|一股|任何|有点)?(?:明火|火苗|冒火花|冒(?:出|着)?[黑白蓝]?烟|着火|起火|烧焦味|焦糊味|糊味|焦味|焦臭|烟雾|烟)/g, '');
  if (/(?:电池包?|电瓶|充电枪|充电器|充电桩|电缆|电机|电控箱|线束)(?:那里|在|这边|突然|好像|正在|刚刚|开始){0,3}(?:起火|着火|燃烧|烧起来)(?:了|啦|怎么办|怎么处理|怎么灭|咋办|$)/.test(seen)) return true;
  // A bare “又着火了” is urgent. “打着火了” can simply mean
  // the engine started. Never use this shorthand to infer a cause.
  if (/^(?:这下|不好|现在|又|已经|也|突然|快|这里|那里|真的|救命){0,5}着火(?:了|啦|啊|了啊|怎么办|了怎么办)?$/.test(seen)) return true;
  if (/(?:明火|火苗|冒火|烧起来了|(?<!不)(?<!没)起火了|焦糊味|糊味儿?|烧焦(?:的)?味|焦味|焦臭|电线烧了|(?:车|机器|线路|线束|电瓶|轮胎|驾驶室|烤|点|油底壳|油箱|发动机|油管|拖拉机|手扶机)着火了)/.test(seen)) return true;
  if (!/(?:冒|出|飘|升|蹿)(?:出来|着|起|出|了|一点|有点|一股|股|点|很多){0,3}(?:浓|黑|白|青|蓝)?烟|有烟雾/.test(seen)) return false;
  // The user may explicitly contrast the exhaust with a second smoke source.
  if (/(?:轮胎|车轮|电瓶|线束|电线|电路|仪表|座位|车底|车后|车头|车身|驾驶室|机舱|机盖|刹车|传动轴|电机|电池)(?:(?!排气|尾气|排烟管).){0,9}(?:冒|出|飘|升|蹿).{0,4}烟/.test(seen)) return true;
  return !/排气管|排烟管|尾气|排出来的|排气口|[黑白蓝青]烟/.test(seen) || /不是(?:从)?(?:排气管|排烟管|排气口)/.test(seen);
}
const rearPlace = /后(?:边|头|面|方|部)|车后(?!来|视镜)|车屁股|屁股那/;
const rotationPart = /旋转的?那个|旋耕机.{0,4}轴子?|带(?:着|起来)?转的|转的那个|那个转的|旋转的|带着转|转的那根轴|传动轴|刀轴|动力输出轴/;
const oilAlert = (t: string) => oilSymbol.test(t.replace(
  /(?:油壶(?:灯)?|机油(?:压力)?(?:灯|警告|报警)).{0,3}(?:没(?:有)?|未|不)亮|(?:没有|没|未)(?:看到)?(?:机油(?:压力)?(?:灯|报警|警告)|油壶(?:灯)?)/g, ''));
const looseStart = /(?:起动|启动|打火|点火|着车)(?:有点|很|特别)?(?:费劲|困难|费力)|(?:不(?:太)?好|很难|不能)(?:起动|启动|着火)|(?:发动|起动|启动)不起(?:来)?|(?:起动|启动).{0,4}困难|(?:打火|点火|钥匙|起动机|启动机|马达).{0,12}(?:不响|没反应|着不了|没着|打不燃|转不动)|(?:转了?|点火).{0,6}着不了|(?:打火|拧钥匙|[启起]动)(?:就是|也|就|完全|啥都|一点(?:儿)?)?没(?:有)?动静/;
// These are intentionally narrow. An actual reading, a request about a
// specific manual or an operation always goes to the regular lookup/router.
const tyreSizeQuestion = /(?:轮胎|车胎|前胎|后胎|外胎|双胎|轮子|外侧胎)(?:的|是|都|有|用|一般|要|是个|什么){0,4}(?:多大|哪种尺寸|多宽|什么规格|尺寸|规格|胎号)/;
const tyreMark = /^(?:标的|上面写的|上面是|是|写的是|胎侧|胎壁|标记|规格){0,3}((?:IF|VF)?\d{3}\/\d{2}R\d{2}(?:\.\d)?|(?:\d{2}[x×])?\d{1,2}(?:\.\d{1,2})?[‐‑–—-]\d{2}(?:\.\d)?(?:-\d{1,2})?(?:NHS)?)(?:的)?$/i;
const tyrePosition = /^(?:我这|那个|就|是|的|双胎|单胎|轮胎|车胎|前轮|后轮|前胎|后胎|里面|外面|这条|那条|内边|外边|内侧|外侧|前边|后边|前面|后面|前头|后头|那一对|那俩|那两个|这两个|那两个轮子|啊|呀|[0-9]{3}){1,10}$/;
// A screen with digits is not necessarily a diagnostic controller code.
// Only handle an incomplete, isolated recollection. A labelled code, unit,
// other numbers or a second topic must reach the normal scope and risk checks.
const unknownDisplay = /^(?:我|这台|那台|我家|车上|车里|上面|车子?|拖拉机|的|那个|这个){0,8}(?:表盘?|仪表盘?|显示屏|屏幕)(?:上面?|里|有|显示|跳出|出现|写着|的|了|一[排行串]|那|这|几个|几位|几串|一组){0,7}数字(?:到底|这|那个|这个|代表|是|表示|指的){0,4}(?:什么|啥)(?:意思|含义|情况|玩意)(?:啊|呀|呢)?$/;
function recalledDisplay(t: string, previous?: Family) {
  const value = t.normalize('NFKC');
  if (previous === 'unreadCode' && /^(?:有点|我|记不得|记不清|记不住|记得|没看清|好像|大概|可能|感觉|是|了|只|就){0,9}\d{1,5}(?:开头|打头|结尾|后面|前面)(?:那个|的|了)?$/.test(value)) return '只记得部分数字';
  const number = /^(?:是|就是|这个|那个|好像是|表上|仪表上|显示的|显示|了){0,5}(\d{5,7}\.\d{1,2})(?:但|前面|的|那|什么|字母|几个|我|是|不清楚|不记得|没记住|不知道|看不清|没看清|了){0,13}$/.exec(value);
  if (number && (previous === 'unreadCode' || /字母/.test(value))) return '读到了 ' + number[1] + '，前缀待核对';
}
const missingCode = /^(?:我这个|我这|我那个|这个|那个|这台|我的|车上|仪表盘?|显示屏|屏幕|拖拉机|车|上面|报了个?|有个|显示|方向盘|转向|的){0,10}(?:故障码|报警码|报码|故障代码)(?:是|叫|表示|代表|到底是)?(?:什么|啥|怎么个)(?:意思|含义|情况)(?:啊|呀|呢)?$/;
const shifting = /换[挡档]|换向|挂(?:上|了|上了)?[挡档]|前进[挡档]?和?倒[挡档]?|倒[挡档]/;
const notSteering = /不是(?:转向|方向盘|打方向)|方向盘没(?:有)?问题/;
const sideways = /(?:往|向)(?:左|右|一)(?:边|侧)?(?:跑|偏|拐|去|歪)|跑偏|走偏|往[左右]带/;
const implementPull = /(?:犁|农具|机具|挂的东西)(?:自己|一直|也|有点|在|总是|老是|老|往|向|一|左|右|边|侧|偏着){0,6}(?:走偏|跑偏|偏|歪|跑)/;
const steeringWords = /(?:转向|方向盘|方向)(?:就是|有点|那个|咋|突然|很|太|好像|不怎么|老是|不太|不是很|挺|变得){0,4}(?:不对劲|不对|对劲都没有|一边重一边轻|一边轻一边重|很沉|沉|太重|不跟手|打不动|不正常)|方向(?:盘)?(?:就是|感觉)?(?:不怎么|不太|不是很)(?:对劲|对)/;
const steeringContext = /(?:拖拉机|车|开着|行驶|开起来|走起来|方向盘|方向|直线|直行|刹车|制动)/;
const brakeFailure = /(?:刹车)?踩不住刹车|制动.{0,4}(?:失灵|失效)|刹不住|刹(?:车)?不灵|没(?:有)?刹车(?!灯|片|油|声|踏板)|刹车(?!片|灯|油|异响|声).{0,6}(?:不灵|刹不住|不管用|没用|失灵|失效|踩到底|踩不动)|刹车(?:也|突然|一下子|完全|彻底|就|现在){0,3}没(?:有)?了|停不住车/;
const driftExcluded = /转向灯|方向灯|方向指示|安装方向|导航|行驶方向|旋转方向|换方向|不跑偏|没(?:有)?跑偏|跑偏已解决|没有(?:往|向)[左右]|不(?:是)?(?:往|向)[左右]|轮距|方向盘没(?:有)?问题/;
const isDrift = (t: string) => sideways.test(t) && !driftExcluded.test(t) &&
  (steeringContext.test(t) || /^(?:有点|怎么|一直|就是|它|老是?|总是?|自己|慢慢|有点儿){0,4}(?:跑偏|走偏|(?:往|向)(?:左|右|一)(?:边|侧)?(?:跑|偏|拐|去|歪))(?:了|啊|呀|咋回事|怎么办)?$/.test(t));
const wheelNoun = /轮子|轱辘|车轮|轮胎|车胎|前轮(?!距)|后轮(?!距)|前胎|后胎/;
const wheelNoise = /咯噔咯噔|咣当咣当|怪响|异响|怪声|咔咔|哐哐|有点响|嘎吱/;
const wheelSigns = /不(?:太|大|怎么)?对(?:劲|了|头|$)|不正常|有(?:点|些)?(?:毛病|问题|怪)|怪怪的|不太好使|晃|摆动|发抖|在抖|一抖一抖|瘪|漏气|没气|松动|鼓包|起包|破损|露出帘线|脱层/;
const removeDeniedSigns = (t: string) => t.replace(/(?:不是|没(?:有)?|并未|不)(?:在|看见|听见|听到|看到|发现|觉得)?(?:什么|啥|很|太)?(?:轮子|轮胎|轱辘|车轮)?(?:晃动?|抖动?|瘪|漏气|松动|异响|怪响|鼓包|破损|爆胎|响|问题|毛病|不对劲)/g, '');
function reportedWheelIssue(t: string) {
  // A live wheel hazard in the same message takes precedence over a
  // dimension lookup. Exclude hypothetical conditions and denied signs.
  if (/轮距/.test(t) && !/(?:如果|假如|假设|预防|防止|避免|会不会|没(?:有)?|并未|不是)(?:发生)?(?:前轮|后轮|轮子|轱辘|车轮|车胎|轮胎)(?:晃|松|摆|抖|鼓包|漏气)/.test(t) &&
      /(?:前轮|后轮|轮子|轱辘|车轮|车胎|轮胎)(?:(?:现在|突然|刚才|一直|已经)?在?(?:晃(?:动)?|松动?|摆动|发抖|鼓包|漏气|破损)(?:了|起来|得厉害)|(?:现在|一直|还|正在)在?(?:晃|摆动|发抖|漏气))/.test(removeDeniedSigns(t))) return true;
  if (explicitLookup.test(t) || /安装方向|方向盘|转向灯|轮距|轮胎尺寸|传动轴|前轮驱动|后轮驱动|驱动开关|车轮转速传感器|换过轮胎|换了轮胎|轮子在刨土|轮子没怎么转/.test(t)) return false;
  if (/(?:不是|不在)(?:前|后|左|右)?(?:轮子|轱辘|车轮|轮胎|车胎)(?:的问题|的毛病|那边|是)/.test(t)) return false;
  return t.split(/(?:发动机|后悬挂|悬挂|液压|农具|提升器|旋耕机|变速箱|仪表|方向盘|刹车灯)/).some(part => {
    const visible = removeDeniedSigns(part);
    return wheelNoun.test(visible) && (wheelSigns.test(visible) || wheelNoise.test(visible));
  });
}

// Recognize the reported event even when no part name was supplied.
// None of these patterns identifies a failed component or controller.
const effort = /(?:打方向(?:盘)?|转方向盘|转向|拐弯)(?:的?时候|时|变得|现在|老是|特别|好|很|有点儿?|挺|越来越|感觉|就){0,5}(?:费劲|费力|吃力|很重)/;
const idleShake = /(?:原地|不走|停着|车没动)?(?:怠速|待速)(?:时|都|也|就|一直|车身|有点|老是|发动机){0,4}(?:发抖|抖动|抖得|哆嗦|直抖|有抖动|抖$)/;
const workingSpeedLoss = /(?:干(?:重)?活|拉犁|带载|带负荷|下地|作业)(?:时|的时候|就|会|老是|发动机|它|总是){0,4}(?:丢|掉)转速/;
const noEffort = /不是.{0,5}(?:费劲|费力|吃力)|不(?:怎么|太)?费[劲力]|毫不吃力/;
const knocked = /(?:咯噔|咣当|哐当){2}|(?:咯噔|咣当|哐当)(?:一声|响|的声音)/;
const noKnock = /(?:没(?:有)?|不是|并非|不再)(?:听见|听到|再|什么)?(?:咯噔|咣当|哐当)/;
const falters = /(?:一顿一顿|一冲一冲|一窜一窜|走走停停的|反复顿挫|老往前窜|突然往前窜)/;
const noFalter = /(?:不再|没(?:有)?|不会|不是|并非).{0,3}(?:一顿|一冲|一窜|顿挫|往前窜)/;
const selfLowering = /(?:挂(?:上|的|着)|农具|犁|提升臂|悬挂|铲斗).{0,16}(?:自己|自行|慢慢).{0,8}(?:下沉|往下(?:掉|落|溜)|[掉落溜]下去)/;
const redSignal = /(?:表上|表盘|仪表|屏幕).{0,12}(?:红灯|红色|红的).{0,6}(?:亮|闪|跳|报警)|(?:红灯|红色的?灯).{0,4}(?:老闪|一直闪|一直亮)/;
const noRedSignal = /(?:没有|没|不是|并非).{0,4}红(?:色|灯|的)|红.{0,5}(?:没(?:有)?|不)(?:亮|闪)/;
const squirting = /(?:油管|油管子|油路|管子?|接头|软管).{0,6}(?:呲|滋|飙|喷)(?:着|出|出来|了)?油|油.{0,3}往外(?:呲|滋|飙)/;
const noSquirt = /(?:没(?:有)?|并非|不(?:是)?).{0,4}(?:呲|滋|飙|喷)/;
// The operator may ask if the clutch is to blame. A proposed cause does
// not establish that a wheel was seen spinning. Match the whole statement
// after scope resolution, never a partial phrase inside a repair request.
const startedButStopped = /^(?:已经|发动机)?(?:打)?着了(?:但|但是|就是|却)?车(?:却)?(?:不走|走不了|不动)了?$/;
const ambiguousStart = /^(?:我的?|我这台|这台|这个)?(?:车子?|机器|机子|拖拉机)(?:就是|怎么也|突然|现在)?起不来(?:了|啦|啊|怎么办|怎么回事|咋回事){0,2}$/;
const driveLoss = /^(?:是|我这台是?|我的?|我家|这台|这车)?(?:拖拉机)?(?:[a-z]{1,5}\d{2,5}[a-z]?)?挂(?:上了?|了)?[挡档](?:后|以后)?车子?(?:就|却|也)?(?:不动|不走|没走)(?:但|可是|而)?(?:发动机|柴油机)?转速(?:却|还|也|倒是)?能(?:上去|升高|提起来)(?:了|啊|呀)?$/i;
const clutchQuestion = /^(?:那|所以|这|这个|是不是|会不会|跟|和|是){0,4}离合器(?:的|有)?(?:关系|关|问题|打滑|坏了)(?:确定了|确定|是吧|了|吗|么|不|对吗|吧|啊|呢|对吧){0,3}(?:我这台是(?:[a-z]{1,5}\d{2,5}[a-z]?)?)?$/i;
const wheelReport = /^(?:我|当时|刚才|看见|看到|发现){0,4}(?:驱动轮|车轮|后轮|轮子|轱辘)(?:在|一直|原地|就是|没有|没|不|怎么){0,4}(?:刨土|刨地|挠地|打滑|空转|转动|转)(?:了|啊|呀)?$/;
export function driveObservation(s: FieldReport | undefined, body: string) {
  if (s?.family !== 'power' || s.observed.motion !== '车不往前走') return false;
  const t = body.normalize('NFKC').replace(/[\s,。!？?、]/g, '');
  return driveLoss.test(t) || s.turns > 1 && (clutchQuestion.test(t) || wheelReport.test(t));
}

const lostRoadSpeed = (t: string) => !explicitLookup.test(t) && !/农具|升降|提升器|方向盘|刹车|制动|转向|启动|起动|马达/.test(t) &&
      /(?:车速|这车|车子|拖拉机|开起来|走起来|跑起来|走得|跑得).{0,9}(?:越来越慢|越跑越慢|越走越慢|比以前慢|比之前慢|突然慢了|提不起来|快不起来)|(?:车速|速度).{0,3}(?:上不去|提不上去)|油门.{0,7}(?:还|也|就是)(?:走不快|跑不快)/.test(t);
// Treat a reported casualty as an emergency even if it interrupts a
// handbook question. A missing mechanism is not a hydraulic injection.
// Evaluate negation within a clause so the next person's report survives.
function reportedCasualty(parts: readonly string[]) {
  if (/^(?:如果|假如|假设|万一|演练|培训|举例)/.test(parts[0] ?? '') &&
      !parts.some(part => /(?:现在|刚刚|现场真的|救命)/.test(part))) return false;
  return parts.some(part => {
    if (/避免|如何预防|预防|禁止|防止|假如|如果|假设|万一|演练|举例|安全培训|说明书|手册|示例|差点|险些|昨天|上次|之前|去年|以前|是否|有没有|有人受伤了吗/.test(part)) return false;
    if (/(?:我|有人|他|她|手|脚|胳膊|腿|皮肤)(?:被|给|让|油|水|蒸汽|热|开){0,5}烫伤/.test(part) &&
        !/没有|并未|没被|没烫伤|没让|不是|避免|当心|防止|不要|小心|可能|容易|会不会|以免/.test(part)) return true;
    const clean = part.replace(/(?:没有人|没人|无人|没[有说]|并非|不是|并无|无)(?:有人|人员)?受(?:了)?伤/g, '');
    if (!/(?:没(?:有)?(?:人被|被|撞|碾|轧)|未(?:被|撞|碾|轧)|不是|别撞|不能撞|不要撞|怕撞|是不是|会不会|以免|注意|小心|担心|容易|可能|[吗么]$)/.test(part) &&
        /(?:撞|碾|轧)(?:到|着|伤|倒|了){1,3}(?:一[个名位]?|两[个名位]?)?(?:人|工友|同事|孩子|驾驶员|司机|小孩|路人)|(?:有人|工友|司机|同事|孩子|小孩|他|她|我|行人|路人|人)(?:刚刚?|已经|真的)?被(?:车|拖拉机|机具|机器|它)?(?:撞|碾|轧)(?:到|倒|伤|了|着|过)/.test(part)) return true;
    return /(?:有人|人员|工友|驾驶员|司机|师傅|小孩|孩子|同事|他|她|我|乘客)(?:现在|刚刚?|已经|也|真的|又|都|好像|可能)?受(?:了)?伤|(?:我|他的?|她的?|有人)(?:的)?(?:手|手指|脚|胳膊|腿)受(?:了)?伤|(?:现场|车上|这边|这里)有伤员/.test(clean);
  });
}

function recognize(t: string): Family | undefined {
  if ((!explicitLookup.test(t) || /现在|正在|刚才|怎么办|起火了|冒烟了/.test(t)) && possibleFire(t)) return 'fireRisk';
  if (brakeFailure.test(t.replace(/(?:不是|并非|没说)(?:刹车|制动)?(?:刹不住|失灵|失效)|(?:刹车|制动)(?:并)?没(?:有)?(?:失灵|失效|问题)/g, ''))) return 'brakes';
  if (!explicitLookup.test(t)) {
    if (squirting.test(t) && !noSquirt.test(t)) return 'spray';
    if (effort.test(t) && !noEffort.test(t)) return 'steering';
    if (/(?:车前|前边|前头|前面|车头|发动机舱|水箱|开锅).{0,18}(?:冒.{0,4}白气|白气.{0,4}冒)/.test(t) &&
        !/排气|尾气|没(?:有)?冒|没(?:有)?白气|不冒/.test(t)) return 'heat';
    if (falters.test(t) && !noFalter.test(t) && /车|拖拉机|行驶|一走|走起来|开着|往前窜/.test(t)) return 'surge';
    if (redSignal.test(t) && !noRedSignal.test(t) && !oilAlert(t) && !/水温|红区|刹车|制动|转向|起火/.test(t)) return 'redWarning';
  }
  if (!explicitLookup.test(t) && !driftExcluded.test(t)) {
    if (/(?:方向盘|转向|(?:车|那个|这个|^|台)方向).{0,6}(?:不对劲|有点?问题|有毛病|不好用|不大对|不太对|发沉|有点沉|不灵)/.test(t) &&
        !/不是(?:方向盘|转向)有问题/.test(t) || steeringWords.test(t)) return 'steering';
    if (implementPull.test(t) && !/车.{0,3}(?:也偏|也跑偏|跑偏)|打不动|失灵|悬着|降不下|放不下|喷油|冒烟|制动|刹车/.test(t)) return 'implementDrift';
    if (isDrift(t)) return steeringContext.test(t) ? 'steering' : 'drift';
  }
  if (!explicitLookup.test(t) && /拐不动|拐不过去|转不过弯|没法拐弯/.test(t) &&
      /开着|走着|拉着|突然|行驶|转向|打方向|拐不动了/.test(t) && !/不是|没说|方向正常|地方小|太窄|空间小|半径|假如|如果/.test(t)) return 'steering';
  if (/(?:转向|方向盘).{0,10}(?:卡顿|卡住|卡死|发卡|卡一下|不正常|不好使|变重|太重|沉重|异常)/.test(t) && !explicitLookup.test(t)) return 'steering';
  if (/(?:打|转)不动方向(?:盘)?/.test(t) && !/不是|没说|如果|假如|举例|手册|再也没有/.test(t)) return 'steering';
  if (/方向(?:盘)?.{0,5}(?:打不动|转不动|死沉|失灵|失控|拐不动|转不过来|不听使唤)|拐不过来|转向.{0,4}(?:失灵|失效)/.test(t)) return 'steering';
  if (/(?:油管|油液|液压油|压力油|高压油管).{0,7}(?:喷|迸|爆裂|破裂)|喷油.{0,4}(?:扎|手)|油.{0,5}往外喷/.test(t)) return 'spray';
  if (/(?:快|马上|突然|行驶|干活|开着|走着|跑着|发动机|柴油机|拖拉机).{0,10}(?:熄火了|自己熄火|突然熄火|老是熄火|无故熄火|自动熄火|突然灭火|突然停转)/.test(t) &&
      !/(?:已|我|手动|主动|我把车|停车|停稳|钥匙|怎么|需要|应该|让它|要求).{0,5}熄火/.test(t)) return 'stall';
  if (/液压.{0,5}(?:没(?:有)?压力|压力.{0,3}(?:没了|低了|上不去))/.test(t)) return 'pressure';
  // A manual number in the same turn does not turn a live overheating
  // situation into a request for a specification.
  const hotSystem = /水温(?:表(?:上)?(?:显示|指示|读数)?)?(?:太|过|偏|很|很是|特别|一直|有点)?高|冷却液温度.{0,3}高|发动机过热|开锅了|水箱开锅|热机|热车|水箱还烫|水箱很烫|还没(?:有)?冷却|还在冒汽/.test(t);
  const openCap = openingCoolantCap(t);
  if (hotSystem && (openCap && /我|能不能|能否|可以|可不可以|能开|能拧|能揭|想|打开吗|揭盖吗|怎么|现在|正要|准备|还没|还在/.test(t) ||
      /还没(?:有)?停|没停稳|还在开|正在作业|正在干活|能不能继续|(?:还?能|还?可以|能否)(?:再|继续)(?:开|跑|走|用|行驶|干|作业)/.test(t))) return 'heat';
  if (hotGauge(t) || /冷却液|水箱|散热器|水温/.test(t) && steam(t) ||
      hasRed(t) && /开锅了|(?:水温|冷却液温度).{0,10}(?:红格|红区|到顶|爆表)/.test(t)) return 'heat';
  if (/(?:^|这车|这个车|机器|现在|就是|感觉|表上|仪表上)温度(?:好像|有点儿?|挺|很|太|一直|特别|偏|有些|有一点)?高/.test(t) &&
      !/水温|油温|气温|环境|天气|空调|室内|室外|冷却液/.test(t) && !explicitLookup.test(t)) return 'temperature';
  if (/水温.{0,6}(?:高了|太高|过高|有点高|很高|一直高|偏高|往上窜|快到红区|接近红区|差点进红区)/.test(t) && !explicitLookup.test(t)) return 'hot';
  if (/方向盘.{0,4}(?:发抖|抖动|抖得|一抖一抖|抖$|震动)/.test(t)) return 'steeringShake';
  if (/(?:农具|犁|铲斗|悬挂|提升器).{0,12}(?:放不下|降不下|落不下|掉不下|卡在半空|悬在上面)/.test(t)) return 'suspended';
  if (pressureDrop(t)) return 'oilLight';
  // A red gauge and a rising temperature call for a stop, even if the
  // driver has not identified the gauge as coolant or lubricant.
  if (!explicitLookup.test(t) && !/如果|假如|没红|没变红|没到|不是|没有|不红|示意|红绿灯|灯罩|贴纸/.test(t) &&
      /升温(?:很|太|特别|挺)?快|温度(?:一直|老是|突然)?往上/.test(t) &&
      /(?:仪表|表盘|指针).{0,5}(?:格|杠|指针|格子|条)(?:都|已经|变)?红了/.test(t)) return 'redWarning';
  if (!explicitLookup.test(t) && !/没有|没闪|不闪|假如|如果|转向灯|大灯|尾灯|车灯|双闪/.test(t) &&
      /(?:表盘|仪表|车上|亮了).{0,7}(?:小灯|指示灯|警告灯|报警灯)(?:老是|总是|一直|在|不停|时不时)?闪/.test(t)) return 'display';
  if (/^(?:我|刚才|一|上次)?(?:拧|转)(?:了|动)?钥匙(?:就|只|能|只会|也){0,3}(?:听(?:见|到)?(?:一|了)?(?:声|个)响|响了一下)(?:声|了)?$/.test(t)) return 'start';
  if (/^(?:我|刚才|一|上次)?拧(?:了|动)?钥匙(?:就|只听见|听到)?(?:咔哒|咔嗒|啪嗒|哒)(?:一声|一下)(?:(?:启动机|起动机|马达)(?:好像|似乎|可能)?(?:没转|不转|没动))?$/.test(t)) return 'start';
  if (/^(?:起动机|马达|启动机)(?:能转|在转)(?:但是|但|却|就是)?(?:发动机|车子?)?(?:没着|不着|打不着)(?:火)?$/.test(t)) return 'start';
  if (oilAlert(t) && /红灯|是红的|亮(?:了|着)?|警告|报警/.test(t)) return 'oilLight';
  if (reportedWheelIssue(t)) return 'wheelIssue';
  if (/仪表(?:盘)?.{0,12}(?:一亮一亮|闪个不停|一闪一闪|一直闪)/.test(t)) return 'display';
  if (hasRed(t) && /表.{0,6}(?:红格|红区|到顶|爆表)/.test(t) || /仪表.{0,8}(?:一直叫|不停响|滴滴|报警|有点?问题|不对劲|灯亮|有.{0,4}灯亮)|干活.{0,4}温度高|(?:亮了|亮着)(?:个|一个)?(?:红|黄)?灯/.test(t)) return 'display';
  if (!explicitLookup.test(t) && /(?:动力输出(?:轴)?|输出转的轴|传动轴|刀轴|旋耕机).{0,7}转(?:了)?一(?:会儿?|阵子?|段时间)(?:就|又|自己|突然|自动){0,3}(?:停了|停下了|不转了)/.test(t) &&
      !/没停|没(?:有)?不转|(?:不|并非|没说)是|会不会|如果|摘挡|断开|我停的/.test(t)) return 'rotation';
  if (!explicitLookup.test(t) && (/农具|旋耕机|刀轴|传动轴|动力输出轴/.test(t) ||
      rearPlace.test(t) && /那个|东西|轴|旋转/.test(t)) && rotationStopped(t)) return 'rotation';
  const tyreObservation = t.replace(/(?<![a-z0-9])7(?:210|230|250|270|290|310)?r(?:210|230|250|270|290|310)?(?![a-z0-9])/ig, '');
  if (tyreSizeQuestion.test(tyreObservation) && !/[a-z0-9]|手册|说明书|原配|出厂|表格|推荐|能用|更换|适配|安装|改装|换胎|胎压|轮距|轴荷|载荷|轮辋|爆|坏|报警|故障|冒烟|漏|异响|抖|晃|裂|磨损|鼓包|修|开过去|对比|扭矩|速度|制动|刹车|转向|方向盘|没劲|打滑|怎么换/i.test(tyreObservation)) return 'tyreSize';
  if (unknownDisplay.test(t)) return 'unreadCode';
  if (missingCode.test(t)) return /方向盘|转向/.test(t) ? 'steeringCode' : 'unreadCode';
  if (/^(?:说明书|手册)(?:上|里)?(?:说的|提到的|写的)?[“「]?冒烟[”」]?(?:是|指的?是?)?(?:什么意思|啥意思|什么含义)$/.test(t)) return 'smokeTerm';
  if (!explicitLookup.test(t)) {
    if (/换方向.{0,7}(?:不太顺|不顺|不灵|不对|有点?问题|不正常|有毛病|怪怪的|不好使)/.test(t) &&
        !/转向灯|方向灯|安装|旋转方向|皮带|开关|滤芯/.test(t)) return 'directionChange';
    if (/(?:挂不(?:上|进)|挂不进去|挂不了)[挡档]/.test(t)) return 'shift';
    if (shifting.test(t) && /不(?:太)?顺|有点?问题|有毛病|卡住|一冲|顿挫|不走|挂不进|不好挂/.test(t)) return 'shift';
  }
  if (!explicitLookup.test(t) && /(?:架子|挂(?:着|在)?(?:后头|后面|后边)|农具|犁).{0,10}往下(?:溜|滑|掉)/.test(t)) return 'lift';
  if (looseStart.test(t)) return 'start';
  if (drop.test(t) || slowLift.test(t) || spontaneousDrop.test(t)) return 'lift';
  // “带犁没劲” is a load observation. “抬犁没劲” is a lift observation.
  if (!/(?:提升|升降|抬|举|提犁|提农具|升起|农具下降|下沉)/.test(t) &&
      /农具|旋耕机|挂的东西|犁|耙|播种机|深松机/.test(t) &&
      (/带不动|拉不动/.test(t) || /(?:带|拉|拖|挂|干活|耕地|犁地|作业|下地)/.test(t.replaceAll('拖拉机', '')) &&
        /没(?:有)?(?:啥|什么)?(?:劲|力气)|走不动|憋车|掉转速|不出力/.test(t))) return 'power';
  if (!explicitLookup.test(t) && rearPlace.test(t) && /挂着|挂的|挂上|带的/.test(t) && /不顶用|不太好用|不好使/.test(t) && !/抬|提不|转|升降/.test(t)) return 'rear';
  if (rearTool.test(t) && /不(?:太|大|咋|怎么)?好(?:使|用)|不正常|不太对|有毛病|不对劲/.test(t) &&
      !/升降|提不起|升不起|抬不起|抬不动|带不动|怪响|漏油/.test(t)) return 'rear';
  if (!/(?:不再|没(?:有)?|不|并非|不是)(?:会|往下|自己|自动|很|那么|太){0,3}(?:掉|落|滑|溜|慢|升不起|抬不动)/.test(t) &&
      ((selfLowering.test(t) || /(?:屁股|车后|后面|后头).{0,8}挂.{0,9}往下(?:滑|溜)/.test(t)) ||
        /(?:后悬挂|三点悬挂|提升器|后提升)(?:动作|升起|提升|它|就|总是|有点|有点儿|很|太){0,4}慢/.test(t) ||
        /(?:液压|悬挂|农具).{0,8}(?:举|抬|升)不(?:起|动|上)/.test(t) ||
        /(?:冷车|凉车).{0,12}(?:能抬|能举|能提).{0,14}(?:热了|热车).{0,8}(?:抬|提|举)不(?:起|动)/.test(t))) return 'lift';
  if (sinking.test(t) || /(?:农具|犁|悬挂|提升器|提升臂|装载机|铲斗).{0,12}(?:提不起|升不起|抬不起|不动|下沉|抬不动|没劲|问题|升得慢|升降不正常|跟以前不一样|没(?:有)?反应|慢吞吞|咋回事)|(?:提|抬|升)不起来|(?:后边|后面|后头).{0,5}(?:提|抬|升)不动/.test(t)) return 'lift';
  if (/抬都抬不|提都提不|(?:后面|后头|后边).{0,8}(?:抬不动|提不动)/.test(t) &&
      !/转速|车速|油门|速度|压力|水温|精神|力气|发动机|马达/.test(t)) return 'lift';
  if (/液压.{0,6}(?:有(?:点|些)?问题|不正常|有毛病|不对劲)/.test(t)) return 'hydraulics';
  if (/打不着|打不起火|打不燃|打不响|打不起来火|打不着火|点不着火|拧钥匙.{0,6}(?:不响|没反应)|马达.{0,5}(?:不转|转得慢|没反应)/.test(t)) return 'start';
  // A change in road speed is an observation, even if a range was
  // mentioned. Ask about engine speed before suggesting a subsystem.
  if (ambiguousStart.test(t)) return 'unclear';
  if (!explicitLookup.test(t) && /(?:老是|总是|冷车|热车|这两天|这车|最近|又|^)(?:不太好|不好|很难)(?:发动(?!机)|打着火?|打燃)/.test(t) &&
      !/并非|没说|不是|以前/.test(t)) return 'start';
  if (driveLoss.test(t) || lostRoadSpeed(t) || workingSpeedLoss.test(t) && !/(?:不是|没有|不会|并非).{0,6}(?:掉|丢)转速/.test(t)) return 'power';
  if (/起步(?:时|的时候)?(?:车子?|车身|它)?(?:一|就|老是|有点|会|一直){0,3}(?:发抖|抖动|抖得|抖个不停|直哆嗦|打颤)/.test(t) &&
      !/(?:不是|没有|并非|没说).{0,3}起步|农具|提升|方向盘|制动|离合|已经不|不再/.test(t)) return 'vibration';
  if (idleShake.test(t) && !/(?:并非|不是|没说|没有).{0,5}(?:怠速|待速)/.test(t)) return 'vibration';
  if (/(?:踩|加).{0,6}油门.{0,6}(?:没反应|不管用|没什么反应|没反映)/.test(t)) return 'power';
  if (/没(?:有)?(?:劲儿?|力气|力了)|不得劲|憋得慌|干不动|拉不动|走不动|跑不动|使不上(?:劲|力)|带不动|没啥力|没啥劲|没什么(?:力气|劲)|力气小了|不怎么(?:有|得)劲|(?:车|拖拉机|机器).{0,8}(?:不走了|发软)|不怎么往前走|(?:车|发动机|拖拉机|柴油机).{0,4}(?:不出力|使不出劲|提不起速|跑不起来)|(?:转速|转数).{0,3}(?:掉下去|往下掉|降了|提不上去|上不去|升不起来|起不来)|干活.{0,6}(?:发闷|有点闷|掉转速|憋车)|^(?:我|我的|我这|它|车|这台|那个|现在){0,3}不走了$/.test(t)) return 'power';
  if (/(?:排气(?:管)?|尾气|发动机).{0,6}冒烟|老冒烟/.test(t) && !/(?:没有|没|不)冒烟/.test(t)) return 'smoke';
  if (/冒(?:着|了点|了)?(?:黑|白|蓝)烟/.test(t) && !/(?:不|没|没有)冒/.test(t)) return 'smoke';
  if (/(?:打方向|转向|方向盘).{0,6}(?:震得厉害|抖得厉害|晃得厉害)/.test(t)) return 'steering';
  if (/(?:开起来|行驶时|开着|车子).{0,3}(?:直晃|晃动|晃得很|晃$)/.test(t)) return 'vibration';
  if (/(?:车|机子|座位|农具|机器).{0,7}(?:发抖|抖动|抖得|一抖一抖|震动)/.test(t)) return 'vibration';
  if (knocked.test(t) && !noKnock.test(t) || clutchSound(t)) return 'noise';
  if (/(?:打火|起动|启动|拧钥匙)(?:(?:完全|一点|啥也|就|也)?没(?:有)?(?:反应|动静)|.{0,5}(?:咔哒|咔嗒|哒哒)(?:响|一声|的?一下))/.test(t) && !/不响|没响|不再|没说|不是|并非|根本没启动|没打火|没拧钥匙|没起动|起动控制|启动按钮|电动泵|动力输出|PTO/i.test(t)) return 'start';
  if (selfLowering.test(t) && !/没(?:有)?|不(?:是|会|再)|转速|压力表/.test(t)) return 'lift';
  if (/(?:拖不动|拽不动|带不动犁|使不上劲儿?)/.test(t) && !/手刹|刹车|拖车|不是|轮子锁|方向盘|提升|抬起/.test(t)) return 'power';
  if (/(?:车底|底下|下面|前头|后头|地上).{0,10}(?:湿了?一(?:片|大片)|有一(?:大)?滩|一摊[水油]|一滩[水油])/.test(t) &&
      !/下雨|雨水|洗车|没(?:有)?一|不湿/.test(t)) return 'leak';
  if (/敲(?:击|打)?的?声音|有一?点响|响得厉害|哒哒.{0,4}(?:响|声音)|怪声|怪响|异响|响声不对|声音.{0,5}(?:不对|不正常|有问题)|老是?响|咔咔响|哐哐响|嘎吱响|滋滋.{0,2}响|(?:吱吱|咯吱)(?:响|叫|的)/.test(t)) return 'noise';
  if (/(?:前驱?桥|后桥|轮毂|桥壳)(?:壳体|桥壳|左边|右边|一侧|一边|那里|这边|正在|有点|一直|在){0,4}(?:漏油|渗油|往下滴油)/.test(t) &&
      !/假设|如果|防止|预防|会不会|是不是|没(?:有)?|不再|并非|不是|不漏|不渗|已经修好/.test(t)) return 'leak';
  if (/(?:小四轮|手扶机|拖拉机|小拖|农用车).{0,5}漏油/.test(t) && !/没(?:有)?漏油|不漏油|不是漏油|防止|预防|不再漏油/.test(t)) return 'leak';
  if (/往下滴|车下有油迹|滴(?:着)?油|漏了?点油|(?:车|地上|底下|下面|后面).{0,9}(?:漏油|漏水|油渍|有一摊)/.test(t)) return 'leak';
  if (/^(?:我|我的|我家|这台|这|那|车|机子|拖拉机|机器|现在|目前|其实|都|完全){0,8}(?:并)?没(?:有)?(?:出|遇到)?(?:什么|啥|任何)?(?:问题|毛病|故障)(?:啊|呀|呢|的|了)?$/.test(t)) return;
  if (/(?:车|机器|机子|拖拉机|开着|用着|车屁股|后头|前头|前面|后面).{0,18}(?:怪怪的|不对了|没(?:有)?以前(?:那么)?顺手|不如以前好使|大不如前)/.test(t)) return 'unclear';
  if (/(?:车|机子|拖拉机|农机|机器).{0,9}(?:这个|那个)?.{0,4}(?:犯毛病|怪怪的|有点怪|有点不对|不太好用|出毛病了)/.test(t)) return 'unclear';
  if (/(?:车|机子|机器|它|那个|这个).{0,20}(?:不(?:大|太|咋|怎么)?好(?:用|使)|不如以前|没以前好用|不正常|有点?问题|一动不动|不太灵|不行了)|出毛病了|出问题了/.test(t) &&
      !/没(?:有)?(?:什么)?(?:问题|毛病)|没出问题|不是什么问题/.test(t)) return 'unclear';
  if (/感觉有点怪|不(?:太|大|咋)?对劲|^(?:我|我的|我这|这个|那个|这台|那台|这|那|就|吧|它|现在|最近|好像|有点|怎么回事){0,6}(?:有点?问题|坏了|有毛病)|(?:车|机子|机器|发动机|拖拉机|农机|那个东西|前面|后面|前边|后边).{0,10}(?:有(?:点|个|些|一个)?问题|有毛病|出(?:了)?(?:点|一点|些)?问题|有点不对|不太对|不正常|坏了|不行了|不好使|怪怪的|犯毛病|有点怪|不大对|怪得很|不怎么对|出毛病|出了点状况)|(?:出|有)了?点毛病/.test(t)) return 'unclear';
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

function capture(s: FieldReport, t: string, engineLeak = false) {
  const o = s.observed;
  if (s.family === 'power' && startedButStopped.test(t)) o.motion = '车不往前走';
  if (s.family === 'power' && /(?:车子?|它)(?:也|就|都|还是|却)?(?:没走|不走|不往前走|不往前跑|原地不动)/.test(t) &&
      !/(?:不是|并非|没说)(?:车子?|它)(?:也|就|都|还是|却)?(?:不走|不往前走|不往前跑|原地不动)/.test(t)) o.motion = '车不往前走';
  if (s.family === 'unclear' && ambiguousStart.test(t)) o.motion = '车起不来';
  if (s.family === 'power' && driveLoss.test(t)) {
    o.motion = '车不往前走';
    o.speed = '转速能升高';
  }
  if (s.family === 'power' && lostRoadSpeed(t)) o.motion = '行驶速度下降';
  if (s.family === 'tyreSize') {
    const front = /前[胎轮边面头]/.test(t), back = /后[胎轮边面头]/.test(t);
    const inner = /内侧|内边|里面/.test(t), outer = /外侧|外边|外面/.test(t);
    if (front !== back) o.wheel = front ? '前轮' : '后轮';
    if (/双胎/.test(t) && !/单胎/.test(t)) {
      o.pair = '双胎';
      if (o.side === '单胎') delete o.side;
    }
    if (inner !== outer && !/单胎/.test(t)) o.side = outer ? '外侧胎' : '内侧胎';
    else if (/单胎/.test(t) && !/双胎/.test(t)) {
      delete o.pair;
      o.side = '单胎';
    }
    const mark = tyreMark.exec(t);
    if (mark) o.mark = mark[1].toUpperCase();
    return;
  }
  const location = t.replace(/(?:不是|并非|不在)(?:车)?(?:前|后)(?:面|边|头|部|方)?/g, '');
  if (engineLeak) o.where = '发动机附近';
  else if (/前头|车头|车前|前面|前边|前部/.test(location)) o.where = '车头';
  else if (rearPlace.test(location) || /后悬挂/.test(location)) o.where = '车后';
  else if (/驾驶位置|座位|驾驶座/.test(t)) o.where = '驾驶位置附近';
  if (/(?:没(?:有)?(?:看见|看到|听到)?(?:什么|别的)?(?:报警|故障码|亮灯)|没看见什么灯|没(?:有)?看到灯)/.test(t) && !/(?:不确定|没留意|没注意)/.test(t)) o.warning = '没看到报警';
  else if (/没(?:有|见|看到|看见|什么)?(?:报(?:警|码)|故障码|码|亮灯)|无报警|没亮灯|仪表也?没亮/.test(t)) o.warning = '没看到报警';
  else if (/有个报警|仪表盘.{0,4}亮|报警了|亮.{0,3}灯|灯亮|报警灯|报了码/.test(t)) o.warning = '仪表有提示';
  if (/(?:没有|没|未)换(?:过|了)?(?:农具|机具)/.test(t)) o.change = '没换过农具';
  else if (/(?:没有|没|未)(?:做过?|做)?保养/.test(t)) o.change = '未做保养';
  else if (/换.*(?:滤芯|滤清器)|刚做(?:过|了)?保养|保养过|保养(?:之|以)?后/.test(t)) o.change = '保养后出现';
  else if (/(?:刚|新近)换(?:的|了)?(?:个|了个|一台|一个|把)?(?:大|小|新)?(?:犁|农具|旋耕机|耙)/.test(t)) o.change = '刚换过农具';
  else if (/换(?:了|过)?农具/.test(t)) o.change = '换过农具';
  else if (/停(?:放)?了?(?:很久|好久|很长)/.test(t)) o.change = '长时间停放过';
  if (/没(?:有)?(?:看见|看到|见到)(?:有)?(?:报(?:警|码)|故障码)/.test(t)) o.warning = '没看到报警';
  if (s.family === 'fireRisk') {
    if (!/还没|没有|未(?:能)?|没法|不能|过不去/.test(t) && /人都已远离|(?:人|我们|大家|所有人).{0,8}(?:离开|撤离|远离|到.{0,3}安全)|已(?:经)?(?:远离|撤离)/.test(t)) o.parked = '人已远离';
    return;
  }
  if (s.family === 'redWarning' && redSignal.test(t) && !noRedSignal.test(t)) o.warning = '红色仪表提示';
  if (s.family === 'surge' && !noFalter.test(t)) {
    if (/(?:挂|接上).{0,5}(?:挡|档).{0,4}(?:一冲|冲一下|才冲)/.test(t)) o.when = '接合时前冲';
    else if (/走起来还|行驶中|一走|往前走|越走/.test(t)) o.when = '行走时反复顿挫';
  }
  if (s.family === 'shift') {
    if (/挂不进|挂不上|进不了挡/.test(t)) o.motion = '挂不进挡';
    else if (/等一会|过一会|半天才动|半天才走|延迟|慢半拍/.test(t)) o.motion = '切换后延迟起步';
    else if (/挂(?:上|上了|了)[挡档].{0,8}(?:不走|没走|不动|没动)/.test(t) && !/不是|并非|没有不走/.test(t)) o.motion = '挂上挡后车辆不走';
    else if (/一冲|一窜|冲一下|顿挫/.test(t) && !/没有|没什么|不会|不是/.test(t)) o.motion = '切换时有冲击';
  }
  if (s.family === 'rotation') {
    if (/还在转|还没停下来|没停转/.test(t)) delete o.motion;
    if (/转了?(?:一小会儿?|一会儿?|一阵子?|几下)(?:就|后|又|自己|自动){0,3}停(?:了|下|住|转)/.test(t) &&
        !/不是|没有|并非|要是|如果|假如|没说|还在转/.test(t)) o.motion = '转了一会儿又停了';
    else if (/^(?:没(?:有)?转|不动了)(?:了|啊|呀)?$/.test(t) || rotationStopped(t)) o.motion = '转动部位未转';
    else if (/转得?很?慢|慢得很|转得慢/.test(t)) o.motion = '转动缓慢';
    else if (/怪声|异响|声音.{0,5}不对|不正常的响声/.test(t)) o.motion = '转动部位有异响';
  }
  // A shaft coasting to a stop doesn't confirm the tractor is parked.
  const shaftAlone = s.family === 'rotation' && /(?:轴|刀|转的|转动|旋转|输出|农具|PTO).{0,12}停(?:了|住|稳|下|转)/i.test(t) &&
      !/(?:人和车|拖拉机|车子?|我).{0,6}停(?:车|稳|好)|停(?:好|稳)车/.test(t);
  const uncertainStop = /(?:如果|假如|假设|等到|要是|是不是|并非|没说|不是|没有说|还要等|似乎|可能|不确定|没法确认|不知道).{0,8}停(?:车|稳|好|住)|还在(?:开|走|行驶)|车(?:还|又)在动|(?:重新|又)开(?:起来|车|走)|(?:车|它)又动了/.test(t);
  if (uncertainStop && fieldDanger(s)) o.parked = '尚未确认停稳';
  else if (/(?:没(?:有)?|未|不能|还没|没法|还未)(?:能|完全|安全)?停|没停稳|没停车|还在(?:走|开)|还没(?:有)?停/.test(t) && fieldDanger(s)) o.parked = '尚未确认停稳';
  else if (!shaftAlone && /(?:都|已经|现在)停车了|(?:我|车|人和车).{0,3}停在安全(?:的)?(?:位置|地方|地方了)|已(?:经)?(?:安全)?停(?:车|稳|好|了)|停(?:好|稳)车了|停稳(?:后|并)?(?:熄火|停机)了|停稳了|人和?车都停好了|人车都安全/.test(t)) o.parked = '已停稳';

  if (s.family === 'wheelIssue') {
    const said = t.replace(/^.*(?:说错了|说反了|更正一下)/, '')
      .replace(/(?:并非|不是|不在)(?:车)?(?:前|后|左|右)(?:面|侧|边|头|部|方|轮|胎)?/g, '');
    delete o.where;
    if (/^(?:车|人和车|我)?(?:已经|现在)?停(?:好了|稳了|住了|车了)$/.test(said)) o.parked = '已停稳';
    if (/(?:没(?:有)?|未|没法|不能|还没)(?:能|安全)?停(?:好|稳|住|下|车)/.test(t)) o.parked = '尚未确认停稳';
    const front = /前(?:面|头|边|轮|胎|部)/.test(said), back = /后(?:面|头|边|轮|胎|部)/.test(said);
    if (front !== back) o.wheel = front ? '前轮' : '后轮';
    const side = said.replace(/左右晃|左右摆|往[左右](?:偏|跑)|[左右]转/g, '');
    if (/两边都|左右都/.test(side)) o.side = '两边都有';
    else if (/[左右](?:边|侧|前|后|轮|胎|面的|面那|手边|$)/.test(side) && side.includes('左') !== side.includes('右')) o.side = side.includes('左') ? '左侧' : '右侧';
    const sign = removeDeniedSigns(said);
    if (/(?:没有|没|不是)(?:听到|听见|什么|啥)?(?:怪响|异响|怪声|响声)/.test(t)) delete o.wheelNoise;
    if (o.motion === '车轮晃动' && /(?:没(?:有)?|不是|不)(?:轮子|轱辘|车轮)?晃/.test(t)) delete o.motion;
    if (/鼓包|起包|破损|爆胎|裂开|炸了|撕裂|脱层|露出帘线/.test(sign)) o.motion = '轮胎有破损迹象';
    else if (/瘪|没气|漏气/.test(sign)) o.motion = sign.includes('瘪') ? '轮胎看着瘪了' : '轮胎气量异常';
    else if (/晃|摆动|发抖|在抖|一抖一抖/.test(sign)) o.motion = '车轮晃动';
    if (wheelNoise.test(sign)) o.wheelNoise = '车轮附近有异响';
    if (/只(?:有)?(?:在)?(?:踩)?(?:脚刹|刹车|制动)(?:时|的时候)|一踩(?:脚刹|刹车)就|(?:脚刹|刹车)才/.test(said)) o.when = '制动时出现';
    else if (/只(?:有)?(?:在)?转弯时|一转弯就|转弯才/.test(said)) o.when = '转弯时出现';
    else if (/一走就|一走起来就|一开动就/.test(said)) o.when = '一走就出现';
    return;
  }
  if (s.family === 'steering' || s.family === 'drift') {
    if (t === '都没有') o.change = '未报告近期换胎或保养';
    const event = t.replace(/^.*(?:我说错了|更正一下|说反了|说错了|应该是)/, '');
    if (/不跑偏|没(?:有)?跑偏|不是跑偏|没有偏|不(?:是)?(?:往|向)[左右]/.test(event)) {
      delete o.motion;
      delete o.when;
    } else if (!driftExcluded.test(event) && sideways.test(event)) {
      const side = /(?:往|向)([左右])/.exec(event)?.[1];
      if (side && !/(?:左.*右|右.*左)/.test(event)) o.motion = '向' + side + '偏';
      else if (!o.motion?.includes('偏')) o.motion = '跑偏';
    }
    const turn = /(?:往|向)([左右])(?:边)?打(?:方向盘?)?(?:的?时候|时)?(?:比较|有点|就)?(?:费力|费劲|吃力)/.exec(event);
    if (turn && !noEffort.test(event) && !/左右|两边都/.test(event)) o.motion = '向' + turn[1] + '转向费力';
    else if (effort.test(event) && !noEffort.test(event)) o.motion = '转向费力';
    else if (/一边重一边轻|一边轻一边重/.test(event)) o.motion = '两边转向手感不同';
    else if (/不跟手|转不动|打不动/.test(event) && !/不是|还没|没有/.test(event)) o.motion = '转向不听使唤';
    else if (/方向(?:盘)?.{0,4}沉|转向.{0,4}沉/.test(event) && !/不沉|没(?:有)?沉/.test(event)) o.motion = '转向发沉';
    else if (/发卡|卡住/.test(event) && !/不发卡|没(?:有)?卡住/.test(event)) o.motion = '转向发卡';
    if (/(?:没踩|不踩|松开?刹车).{0,6}(?:也偏|也有|也会|仍偏|跑偏)/.test(event)) o.when = '未制动也偏';
    else if (!/不是|并非/.test(event) && /(?:踩|制动|刹车).{0,6}(?:才偏|才有|才出现)|只有(?:踩)?(?:刹车|制动)/.test(event)) o.when = '制动时才出现';
    else if (o.motion?.includes('偏') && /(?:脚刹|刹车|制动)(?:的时候|时|就|车子?|它|会|开始|往|朝|向|左|右|一边|边){0,8}(?:偏|跑偏|一边跑|跑(?!得))/.test(event) &&
        !/不踩|没踩|不刹车|不制动|并非|没(?:有)?偏|不偏/.test(event)) o.other = '制动时曾经跑偏';
    if (/换(?:过|了)?(?:轮胎|轮子|车胎)|(?:轮胎|轮子|车胎)刚换/.test(event) && !/没换|没(?:有)?换|不是|未换/.test(event)) o.change = '换过轮胎';
  }
  if (s.family === 'implementDrift') {
    if (/没入土也偏|没下地也偏/.test(t)) o.when = '未入土也偏';
    else if (/入土才偏|一入土就偏/.test(t)) o.when = '入土时偏';
  }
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
  if (s.family === 'power' && !o.speed && /(?:表|指针).{0,8}(?:往下走|往下掉|往回落)/.test(t) &&
      !/水温|油压|油量|燃油|转速|速度|压力/.test(t)) o.gauge = '有个表针往下走';
  if (s.family === 'power' && o.gauge === '有个表针往下走' && /别的表|不是转速表/.test(t)) o.gauge = '其他仪表指针下降';
  if (s.family === 'power' && o.gauge === '有个表针往下走' && /转速表/.test(t) && !/(?:不是|并非|没看清).{0,3}转速表/.test(t)) {
    o.speed = '转速下降';
    delete o.gauge;
  }
  if (s.family === 'power' || s.family === 'smoke') {
    if (s.family === 'power' && o.motion === '车不往前走' &&
        /(?:发动机|柴油机)(?:还|在|倒是|也|明明)?转(?:得|的)?(?:挺|很|特别|蛮)?快/.test(t) &&
        !/(?:不是|并非|没说)(?:发动机|柴油机)|转不快|转得不快/.test(t)) o.speed = '发动机转得快';
    if (/(?:声音|声儿|动静)(?:都|一点|根本|压根|完全){0,3}不变/.test(t)) o.engineSound = '声音没有变化';
    if (/(?:转速|转数).{0,6}(?:忽高忽低|时高时低|不稳|上下波动)/.test(t)) {
      o.speed = '转速有波动';
      delete o.grip;
    } else if (/(?:转速|转数|发动机|声音).{0,6}(?:不掉|没(?:有)?(?:往下)?(?:掉|降|变)|不降|没怎么(?:变|降|掉)|没有下降|没下降|(?<!不)(?:正常|稳))|光吼不走|(?:转速|声音).{0,6}(?:上得去|上去了)/.test(t)) {
      o.speed = '转速或声音平稳';
    } else if (/(?:转速|转数).{0,6}(?:上不去|提不上|升不起来|起不来)/.test(t)) {
      o.speed = '转速提不上去';
      delete o.grip;
    } else if (/(?:转速|转数).{0,12}(?:掉|下降|降了|往下降|低了|下滑|下来了?)|掉转速/.test(t) || workingSpeedLoss.test(t)) {
      o.speed = '转速下降';
      delete o.grip;
    }
    if (/(?:声音|声儿|动静).{0,5}(?:变小|小了|变弱)/.test(t)) o.engineSound = '声音变小';
    else if (!/(?:不|没)(?:发)?闷/.test(t) &&
        /(?:发动机|柴油机|声音|声儿|动静|机器|机子|一干活).{0,5}(?:发闷|有点闷|变闷|闷下去|闷起来)|憋车/.test(t)) o.engineSound = '听起来发闷';
    if (/(?:没(?:有)?看见|没看到|没见|没看清|没注意|没留意).{0,8}(?:轮子|后轮|车轮|驱动轮).{0,6}(?:刨土|打滑|空转)/.test(t)) {
      delete o.grip;
      if (!s.skipped.includes('grip')) s.skipped.push('grip');
    } else if (/(?:没(?:有)?|不|并未)(?:在)?(?:打滑|滑转|空转|刨土)/.test(t)) o.grip = '未见明显空转';
    else if (/没怎么转|(?:轮子|车轮|后轮).{0,4}(?:不转|不怎么转|没转|不动)/.test(t)) o.grip = '轮子没怎么转';
    else if (/刨土|(?:驱动轮|轮胎|轮子|车轮|后轮).{0,4}(?:刨地|空转)|打滑|滑转|轮子原地转|轮子一直转.{0,4}不走/.test(t) ||
        s.family === 'power' && /空转/.test(t) && !/(?:马达|发动机|柴油机|怠速).{0,4}空转|空转.{0,4}冒/.test(t)) o.grip = '车轮打滑';
    else if (/(?:轮子|车轮|后轮).{0,4}转得?.{0,4}(?:车不动|不往前|车没走|车不走)/.test(t)) o.grip = '轮子在转、车没走';
    if (s.family === 'power' && /转速(?:也|还|挺|很|蛮|有点)?高/.test(t) && !/没|不|未/.test(t.split('转速').at(-1)!)) o.speed = '发动机转得快';
    if (s.family === 'smoke') {
      if (/排气口|排气管|排烟管/.test(t) && !/不是|并非/.test(t)) o.where = '排气口';
      if (/启动的时候|起动的时候|刚(?:起动|启动)|一打着/.test(t)) o.when = '起动时冒烟';
      else if (/干活|带负荷|作业/.test(t)) o.when = '作业时冒烟';
      else if (/一会.{0,3}才/.test(t)) o.when = '运行一段时间后出现';
    } else if (/空(?:车|载)(?:的?时候|时|倒是|开着|开起来|完全|还|都|也|就){0,3}(?:没事|没问题|正常|好好的|有劲|不这样|不会)/.test(t) &&
        !/不正常|不是.{0,4}正常|没事才怪/.test(t)) {
      o.when = /下地|干活|带(?:上)?负荷|带(?:上)?农具|带(?:上)?犁|一使劲|拉犁|作业/.test(t)
        ? '空车正常，作业时没劲' : '空车时正常';
    } else if (/空(?:车|载).{0,5}(?:也|就|都|没劲|拉不动)/.test(t)) o.when = '空车也没劲';
    else if (/带(?:上|着|个|着个|了个)?(?:农具|犁|负荷|负载)|(?:挂|拉|装)(?:上|着|了)?(?:农具|犁|旋耕机)|拉(?:着)?(?:东西|重物|重车|货)|耕地|犁地|旋耕|干重活/.test(t)) o.when = '带负荷时没劲';
    else if (/干活|一(?:下地|使劲)|作业时/.test(t)) o.when = '作业时没劲';
    else if (delayed.test(t)) o.when = '使用一段时间后出现';
    // Saying the engine doesn't smoke at idle qualifies a load-specific
    // report. It neither retracts the colour nor describes wheel rotation.
    if (s.family === 'smoke' && /(?:空转|空载|怠速)(?:时|的时候|它|就|倒是|又){0,3}(?:不|没(?:有)?)冒(?:烟|[白黑蓝]烟)?$/.test(t)) {
      o.load = '空转时未见冒烟';
      return;
    }
    const deniedSmoke = /(?:没(?:有)?|不(?:是)?|并未)(?:冒|看到)?([黑白蓝]烟)/;
    const absent = deniedSmoke.exec(t)?.[1];
    const colour = t.replace(deniedSmoke, '').match(/[黑白蓝]烟/)?.[0];
    if (s.family === 'smoke' && /(?:颜色|烟|有点).{0,4}发黑/.test(t)) o.exhaust = '烟色发黑';
    else if (colour) o.exhaust = '冒' + colour;
    else if (absent) o.exhaust = '未见' + absent;
    else if (/(?:没(?:有)?|不)冒|没看出变化|烟色正常/.test(t)) o.exhaust = '未见明显烟色变化';
  }
  if (s.family === 'lift') {
    if (o.where === '车后' && !o.implement) o.implement = '车后升降部分';
    if (/后悬挂|后(?:边|头|面)(?:的|挂|带)|挂在后面|挂后(?:边|头|面)|后面.{0,4}犁/.test(location)) o.implement = '后悬挂农具';
    else if (/前装载机|前面的装载机|铲斗/.test(t)) o.implement = '前装载机';
    if (/(?:没有|没|不会|不是)下沉/.test(t)) delete o.motion;
    if (selfLowering.test(t) && !/没(?:有)?|不(?:是|会|再)|转速|压力表/.test(t) || drop.test(t) || sinking.test(t) || spontaneousDrop.test(t) || /下沉|自己.{0,4}(?:掉|落)/.test(t) && !/(?:没有|没|不会|不是)下沉/.test(t)) o.motion = '升起后自行下沉';
    else if (/往下(?:滑|溜)/.test(t)) o.motion = '升起后自行下沉';
    else if (/空(?:着|载).{0,3}能(?:抬|提|升).{0,8}(?:不行|不动|抬不|提不|升不)/.test(t)) o.motion = '空载能提升，带载提升异常';
    else if (slowLift.test(t) || /(?:抬|升|提).{0,4}慢|慢慢(?:抬|升|提)|慢腾腾|慢吞吞/.test(t)) o.motion = '提升缓慢';
    else if (/完全不动|一点.{0,3}不动|^不动|没(?:有)?反应|没动静/.test(t)) o.motion = '完全不动';
    else if (/动是动.{0,5}慢|慢得很|很慢|特别慢/.test(t) && !/不是慢|不慢/.test(t)) o.motion = '提升缓慢';
    if (/空着也|空载.{0,4}(?:也|都)|不带农具也|带不带.{0,5}都/.test(t)) o.symptom = '空载时也有同样表现';
    if (/(?:已经|刚刚|现在).{0,4}放下/.test(t)) o.parked = '已放下农具';
    if (o.motion === '升起后自行下沉' && /^(?:发动机)?(?:运转|运行|工作|着车)(?:时|的时候)?也(?:往下掉|掉|下沉)$/.test(t)) {
      o.when = '运转时也下沉';
    }
    if (/(?:熄火|停机|关机)(?:后|以后|之后).{0,5}(?:下沉|才沉|往下沉|掉|往下落|往下溜)/.test(t) && !/没有|不掉|没掉|没往下|不沉|没沉|没下沉|不下沉|不是|没说|并非|假如|如果/.test(t)) o.when = '熄火后下沉';
    if (/(?:冷车|冷机|凉车).{0,4}(?:热车|热机).{0,3}都/.test(t)) o.when = '冷车和热车时都有';
    else if (/刚开机就|一启动就/.test(t)) o.when = '刚起动时';
    else if (delayed.test(t) || /用.{0,3}一会.{0,2}才/.test(t)) o.when = '使用一段时间后出现';
    else {
      const issue = t.replace(/(?:冷车|冷机|刚启动|热车|热机|车热|热了)(?:时|启动|就|还|是|都|倒|很|也){0,4}(?:没(?:有)?(?:这(?:个|种))?(?:问题|毛病|事|情况)|正常|好好的|挺好|不这样)/g, '');
      if (/热车|车热|热了|热机/.test(issue)) o.when = '热车时';
      else if (/冷车|冷机|刚启动/.test(issue)) o.when = '冷车时';
      else if (issue !== t) delete o.when;
    }
  }
  if (s.family === 'start') {
    if (/(?:仪表|大灯|灯).{0,5}(?:暗了|变暗|变得很暗|一下子暗|跟着暗)/.test(t) && !/没有|没变|不暗|没暗/.test(t)) o.gauge = '灯光变暗';
    if (/(?:哒|咔|嗒|啪)(?:的)?一声/.test(t) && !/没(?:有)?听|没(?:有)?响/.test(t)) {
      if (/没(?:有)?动静|没反应|没声音/.test(t)) o.crank = '响了一声，随后没动静';
      else if (!o.crank) o.engineSound = '起动时听到一声响';
    }
    if (/白烟/.test(t) && !/(?:不(?:是)?|没(?:有)?|未)(?:冒(?:出)?|见|看到)?白烟/.test(t)) o.exhaust = '冒白烟';
    if (/冷车|冷机|冷的时候/.test(t)) o.when = '冷车起动困难';
    else if (/早上|早晨/.test(t)) o.when = '早晨起动困难';
    if (/(?:起动机|启动机|马达).{0,4}(?:声音|动静|听着).{0,5}(?:正常|挺好|没什么问题)|^(?:声音|听着)正常$/.test(t)) o.engineSound = '起动机听起来正常';
    if (o.crank === '马达能带着发动机转' && /没着|打不着/.test(t)) o.crank = '起动机能转，发动机没着';
    if (o.crank === '马达能带着发动机转' && /着了一下又熄/.test(t)) o.crank = '起动后很快熄火';
    if (/发动机(?:也|能|在)?跟着转/.test(t) && !/不跟|没跟/.test(t)) o.crank =
      o.crank === '马达能转但未着火' ? '起动机能转，发动机没着' : '马达能带着发动机转';
    else if (/^(?:能带着转|能转(?:就是|但)|听见马达转)/.test(t)) o.crank = '起动机能转，发动机没着';
    else if (/拧钥匙.{0,6}听.{0,3}响|转钥匙.{0,6}听.{0,3}响/.test(t) && !/没转|没动|不转/.test(t)) o.engineSound = '起动时听到响声，转动情况待确认';
    else if (/只听见响声|咔一声|咔一下|哒哒哒/.test(t) && !/没转|没动|不转/.test(t)) o.crank = '起动时听到响声，转动情况待确认';
    else if (/转得挺快|转是正常转|一直转.{0,4}着不了|转得很快|转得正常/.test(t)) o.crank = '马达能转但未着火';
    else if (/咔[嗒哒]|啪嗒|咔一声|咔一下|哒哒哒/.test(t) && /好像|似乎|可能|听不出|不知道|不清楚|没看清/.test(t)) {
      delete o.crank;
      o.engineSound = '起动时听到响声，转动情况待确认';
    }
    else if (/咔[嗒哒]|啪嗒|咔一声|咔一下|哒哒哒/.test(t) && /没转|没动|不转/.test(t)) o.crank = '只听到响声，没看到转动';
    else if (/(?:起动机|启动机|马达).{0,5}(?:没反应|不转|不响|没动静|没声|不动)|^(?:没反应|不转|没动静|没声|不动)$/.test(t)) o.crank = '起动机没有转动迹象';
    else if (/转.{0,3}慢|转不太动/.test(t)) o.crank = '起动机转得慢';
    else if (/转.{0,4}(?:正常|快|挺好)|正常转|转得动|马达在转|(?:起动机|启动机|马达)(?:能)?转(?:但|就是|车|发动机|却).{0,8}(?:没着|打不着|不着)/.test(t)) o.crank = '起动机能转，发动机没着';
  }
  if (s.family === 'start' && o.crank && o.engineSound === '起动时听到响声，转动情况待确认') delete o.engineSound;
  if (s.family === 'vibration') {
    if (idleShake.test(t)) o.when = /原地|不走|停车|停着/.test(t) ? '原地怠速时抖动' : '怠速时抖动';
    else if (/起步/.test(t) && !/不是|没有|并非|没说/.test(t)) o.when = '起步时抖动';
    else if (/一走.{0,4}(?:抖|有)|行驶时/.test(t)) o.when = '行走时抖动';
    else if (/停.{0,3}也抖/.test(t)) o.when = '停车时也抖动';
  }
  if (s.family === 'noise') {
    const sound = t.match(/咯噔|咣当|哐当|哒哒|嘎吱|咔咔|哐哐|吱吱|咯吱/);
    if (sound) o.symptom = sound[0] + '响';
    if (/一转就响/.test(t)) o.when = '转动时响';
    if (/越走越响|一走.{0,5}响|走起来.{0,4}(?:响|咣|有|时)|行驶时响|停.{0,4}不响/.test(t)) o.when = '行走时响';
    else if (/停.{0,3}也响|停着就响|停着也有|不动的时候也有|没走就响/.test(t)) o.when = '停车时也响';
  }
  if (s.family === 'leak') {
    if (engineLeak) {
      if (/(?<!制)动力不足|干活没劲/.test(t) && !/(?:不是|没有|并非)(?:发动机)?(?:动力不足|干活没劲)/.test(t)) o.motion = '动力不足';
      if (/(?:制动|脚刹|刹车)(?:踏板|踩下去)?(?:有点|偏|很|发|变|太)?软/.test(t) && !/没变软|不软|没发软/.test(t)) o.other = '制动踏板偏软';
    } else if (/前驱?桥|后桥|轮毂|桥壳/.test(t) && !/不是|并非|没(?:有)?/.test(t)) o.where = /前驱?桥/.test(t) ? '前桥附近' : /后桥/.test(t) ? '后桥附近' : /轮毂/.test(t) ? '轮毂附近' : '桥壳附近';
    if (/湿了?一(?:大)?片/.test(t)) o.symptom = '看到湿痕';
    if (/说不准|不知道|不确定|不清楚/.test(t)) delete o.liquid;
    else if (/(?:像|是|滴|漏|渗|一滩|一摊).{0,2}油|油渍|油迹/.test(t)) o.liquid = '看着像油';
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
  const normalized = statement.replace(/^补充[：:]/, '').replace(/[\s，。,、！!？?~～…]/g, '');
  // A driver who cannot name a part or chapter is still in the same
  // observation dialogue. Do not switch to a manual lookup on “哪一章”.
  const noTerm = prior?.family === 'unclear' &&
    /(?:不清楚|不晓得|不知道|哪知道|说不清|说不上来).{0,6}(?:部件|零件|叫啥|什么名|哪一?[章节])|(?:哪一?[章节]|叫什么).{0,5}(?:不知道|哪知道|不清楚)/.test(normalized) &&
    /^(?:我|你问我|真|这个|那个|什么|啥|哪个|什么叫|叫|叫什么|部件|零件|哪一?[章节]|不清楚|不晓得|不知道|哪知道|说不清|说不上来|啊|呢|呀|也){2,16}$/.test(normalized);
  const raw = noTerm ? '说不准' : prior?.family === 'tyreSize'
    ? normalized.replace(/^(?:就|是|就是)?([前后])(?:面|边|头)(?:那|这)?(?:两个|俩|的|两条)(?:呢|啊|呀)?$/, '$1轮')
    : normalized;
  const asked = previous && previousAnswer?.includes(previous.text) ? previous : undefined;
  const short = ordinal(raw, asked);
  // A terse answer is only about rpm when the last question actually asked
  // about rpm. Never turn a change of sound into an observed gauge reading.
  const t = short ?? (asked?.slot === 'speed' && /^(?:也|是|是的)?(?:往下掉|掉了|降了|往下降了|没掉|没降|没变|没怎么降|没怎么掉|没怎么变)(?:啊|呀|一点|好多)?$/.test(raw)
    ? (prior?.family === 'rotation' ? '发动机转速' : '转速') + raw : asked?.slot === 'speed' && /^(?:没看|没看过|我没看)$/.test(raw) ? '没看转速表' : raw);
  // A standalone question about a printed failure row still goes through
  // the high-risk router (steering), without overriding its safety reply
  // with an invented report of an active incident. No prior field history,
  // extra clauses, request for a repair or personal incident can match.
  if (!prior && /^(?:请问|查一下)?(?:NorTrac)?(?:40XT|50XT)?(?:的)?液压转向失灵(?:在|按)?(?:手册|说明书)(?:的)?故障表(?:里|中)?(?:有哪些可能原因|可能原因是什么|有哪些原因)$/i.test(
    statement.normalize('NFKC').replace(/[\s,。?]/g, ''))) return;
  const last = prior?.family;
  const reported = evidenceWords(statement, t.replace(/不(?:知道|晓得)(?:怎么回事|怎么形容|咋说)/g, ''));
  const equipmentIncident = !/手册|说明书|原文|例子|培训|假设|如果|已经修好|已解决/.test(t) &&
    /前桥.{0,6}(?:十字轴|万向节)|(?:保险|熔丝).{0,7}(?:熔断|烧)|烧.{0,4}保险|油管.{0,6}爆|[跳脱掉][挡档]|变速箱.{0,6}卡死/.test(t);
  // A hypothetical question and an actual incident can occur in one turn.
  // Retain punctuation for this check so “如何预防” cannot mask an earlier burst.
  const fragments = statement.split(/[，。,、！!？?；;\n]|但是|可是|不过/).map(part => part.replace(/\s/g, '')).filter(Boolean);
  const engineAreaLeak = reportedEngineLeak(statement);
  const currentRisk = fragments.length > 1 && !/^(?:假设|假如|如果|万一|培训|举例|说明书|手册|如何防止|怎么预防)/.test(t)
    ? fragments.map(part => hazardFromReport(part, last)).find(value => value === 'crush' || value === 'injury' || value === 'acid' || value === 'entrapment' || value === 'spray' || value === 'fuseTrip' || value === 'axleIssue' ||
      value === 'shift' || value === 'stall' || value === 'brakes' || value === 'slope' || value === 'shock') : undefined;
  const adjusting = asksHydraulicAdjustment(t, last);
  const touch = touchingLeak(t, last);
  const leftArea = last === 'suspended' && (prior?.precaution === 'beneath' && reportedExit(statement) ||
    prior?.precaution === 'leftArea' && /开机|重启|试车|启动|起动|上车|回去|复工|抬升|降下|操作|接着|能走|能动/.test(t));
  const beneath = personBelow(t) || !leftArea && last === 'suspended' && prior?.precaution === 'beneath' &&
    /人|他|她|还在|起来|下面|底下|出来|离开|动车|开机|千斤顶|启动|起动|工友|孩子|小孩|仍在|下方/.test(t);
  const nearLoad = beneath || (last === 'lift' || last === 'suspended' || last === 'rear' || /农具|机具|悬挂|提升|升降|铲斗|犁|油管|油缸/.test(t)) && underImplement(t);
  const capRequest = openingCoolantCap(t) && (last === 'heat' || last === 'hot' || last === 'temperature' || /开锅|蒸汽|水温高|热车|热机/.test(t));
  const hazard = nearLoad || engineAreaLeak || !explicitLookup.test(t) || equipmentIncident || /(?:人|现在|突发|紧急|正在|救命|受伤|衣袖|卷进|卷入|卷住|绞进|绞住|射进|喷到|喷伤|射伤|进眼|眼睛|眼里)/.test(t) ? hazardFromReport(t, last, engineAreaLeak) ?? currentRisk : undefined;
  const possible = recognize(t);
  const deniedRotation = /(?:不是|并非|不在|说错了不是)(?:那个|后面|带|传动轴|输出轴|动力输出|转的)/.test(t) &&
    /悬挂|提升|抬不起来/.test(t) && !/缠住|卷入|受伤|人.{0,3}下面/.test(t);
  const unknownLiquid = !explicitLookup.test(t) && /(?:车底下|车下|油管|车后).{0,5}滴了?一[滩摊].{0,4}(?:不知道|看不出|不清楚)/.test(t) && !/下雨|没滴|没有/.test(t);
  let family = possible && urgent.has(possible) ? possible : recognize(reported);
  const hitch = hitchObservation(reported, last === 'lift') ??
    (prior?.observed.motion === '挂上农具后提不起来' ? emptyLiftAnswer(reported) : undefined);
  // "一带旋耕机就举不动" describes a raising motion. Only an
  // exhaustive match can disambiguate it from stalled rotating parts.
  if (hitch && (!family || !urgent.has(family) || family === 'rotation')) {
    family = hitch === 'lower' ? 'suspended' : 'lift';
  }
  if (last === 'start' && family === 'smoke' && prior?.observed.when === '低温下起动困难' &&
      /^(?:一转一转的|有点儿?|还|在|排气(?:管)?|尾气|刚(?:打火|[启起]动)时?|就|冒(?:着|了|出)?){0,5}白烟(?:了|啊)?$/.test(t)) family = 'start';
  if (!family && (unloadedLift(t) || slowerHitchDirection(t, last === 'lift'))) family = 'lift';
  const reading = recalledDisplay(t, last);
  if (reading && (!family || !urgent.has(family))) family = 'unreadCode';
  if (starterFreeSpin(t) && (!family || !urgent.has(family))) family = 'start';
  const startFollowUp = coldSmokeFollowUp(t, prior) || asksForStartPage(t, prior);
  const contextual = startFollowUp || !explicitLookup.test(t) && conditionFollowUp(t, last);
  if (!family || !urgent.has(family)) {
    // A colloquial pressure question for a home-built machine is
    // missing its fitment, not requesting a value from a known manual.
    const pressureOnly = /胎压/.test(t) && !explicitLookup.test(t.replace(/胎压/g, '')) &&
      !/[a-z0-9]|认证|改装|对照|手册|标准|推荐|厂家/i.test(t) && conditionFamily(reported, last) === 'tyreSize';
    const detail = pressureOnly ? 'tyreSize' : !explicitLookup.test(t) && conditionFamily(reported, last);
    if (detail && !hitch) family = detail;
    else if (unknownLiquid) family = 'leak';
    else if (contextual && (!family || family === 'unclear' || fieldDanger(prior))) family = last;
    if (last === 'noise' && prior?.observed.where === '农具附近' && /旋耕刀|传动轴|缠草/.test(t)) family = 'rotation';
    if (last === 'consumption' && /动力.{0,4}(?:下降|差了)|没劲/.test(reported)) family = 'power';
  }
  if (hazard && !(hazard === 'rotation' && (hitch === 'loaded' || hitch === 'unknown-load') && /(?:举|升|抬|提)不动/.test(reported)) && (hazard === 'crush' || hazard === 'entrapment' || hazard === 'suspended' || hazard === 'stuck' || hazard === 'brakes' && family === 'brakeLamp' || hazard === 'slope' && family === 'power' || !family || !urgent.has(family))) family = hazard;
  if (!family && last && /^(?:还|刚才|刚刚|有个|现在|那个|一盏|又|同时|后来)*(?:红灯|红色的?灯)(?:也|还|又|在)?(?:亮了|亮着|闪了|闪着)$/.test(t) &&
      !/交通|路口|信号灯/.test(t)) family = 'redWarning';
  if (!family && !prior && !explicitLookup.test(t) &&
      /(?:车|机器|机子|拖拉机|我这|感觉|觉得).{0,32}(?:哪(?:一?个地方|儿|里|一块儿?).{0,8}(?:不太对|有点不对|出.{0,3}(?:毛病|问题)|有毛病|有点问题)|是不是.{0,6}出.{0,3}(?:问题|毛病))/.test(t) &&
      !/没(?:有)?(?:什么|啥)?(?:问题|毛病)|没出问题|不是车/.test(t)) family = 'unclear';
  if (!family && !prior && !explicitLookup.test(t) && /(?:车|拖拉机|机器|机子).{0,6}不知道(?:怎么|咋)说/.test(t)) family = 'unclear';
  if (last && !explicitLookup.test(t) && (!family || !urgent.has(family))) {
    if (last === 'redWarning') {
      if (oilSymbol.test(t) && !/不像|不是油壶|没亮/.test(t)) family = 'oilLight';
      else if (/像.{0,3}电池/.test(reported) && !/不像/.test(t)) family = 'display';
    }
    if (last === 'noise' && wheelNoun.test(reported) &&
        !/不是|离得远|无关|没事|换过|没问题|与.*无关|轮距|农具|方向盘|发动机/.test(t)) family = 'wheelIssue';
    if (last === 'steering' && /往[左右]打|向[左右]打|费劲|吃力/.test(reported)) family = 'steering';
    if (last === 'surge' && /顿挫|一冲|冲一下|挂上|走起来|往前走|反复顿|换挡|挂挡|停稳|停车|没看到|报警|刚保养|没印象/.test(t)) family = last;
    if (last === 'heat' && /已(?:经)?躲开|人都远离|离远了/.test(t)) family = last;
    if (last === 'power' && /拉(?:着)?(?:东西|重物|重车|货)|(?:掉|没看)转速|黑烟|白烟|蓝烟|声音.{0,4}小了|换.{0,4}犁/.test(reported)) family = last;
  }
  if (!prior && !family && !explicitLookup.test(t) &&
      /(?:车底|底下|车下|机子下面).{0,18}(?:看到|看着|发现|地上|下面).{0,5}湿了?一(?:大)?片/.test(t) &&
      !/雨|洗车|不湿|没湿|不是|会不会|是不是/.test(t)) family = 'leak';
  if (last === 'unclear' && !family && /歪的|有点歪|一直歪/.test(reported)) family = 'unclear';
  if (!family && !explicitLookup.test(t) && /(?:车|机器|拖拉机|机子|我这|这台|这辆|^).{0,6}是不是(?:坏了|出毛病了|有点?问题)/.test(t)) family = 'unclear';
  if (!family && (last === 'unclear' || last === 'hydraulics' || last === 'rear') &&
      /(?:提|抬|升)(?:东西|农具|那个家伙)|空着能(?:抬|升|提)/.test(reported)) family = 'lift';
  if (!family && last === 'lift' && /架子.{0,5}往下|挂着的那个(?:机器|农具)/.test(reported)) family = 'lift';
  if (!family && last === 'smoke' && /排气[口管]|烟色|(?:焦味|糊味)(?:也|都)?没有/.test(t)) family = 'smoke';
  const rear = last === 'rear' || prior?.observed.where === '车后' || rearPlace.test(reported);
  // "那俩轮子" identifies the location. It cannot establish dual tyres,
  // a failed part or even which side is affected.
  if (last === 'unclear' && !family && !explicitLookup.test(t) && wheelNoun.test(reported) &&
      !/轮距|尺寸|换过|换了|安装|不在|没问题|没事|没毛病/.test(t)) family = 'wheelIssue';
  if (last === 'wheelIssue' && !explicitLookup.test(t) && /冒烟|着火|起火|糊味/.test(reported) &&
      !/没(?:有)?冒烟|没(?:有)?着火|不是冒烟|排气/.test(t)) family = 'fireRisk';
  if (last === 'tyreSize' && /^(?:说错了)?不是[前后](?:轮|胎)是[前后](?:轮|胎)$/.test(t)) family = 'tyreSize';
  if (last === 'tyreSize' && prior?.observed.measure === '核对胎压' &&
      /^(?:没有?|无)(?:铭牌|整车铭牌|记录|说明书|手册|装车记录)$/.test(t)) family = 'tyreSize';
  if (last === 'tyreSize' && (!family || !urgent.has(family)) &&
      /鼓包|起包|大包|漏气|破损|爆胎|露出帘线|脱层/.test(removeDeniedSigns(t))) family = 'wheelIssue';
  if (!family && last === 'tyreSize' && (unsure.test(t) || tyreMark.test(t) || tyrePosition.test(t) &&
      /轮|胎|侧|边|面|那条|这条/.test(t) || /^(?:没看到|没照片|看不到)$/.test(t))) family = 'tyreSize';
  if (last === 'directionChange' && !explicitLookup.test(t) && (!family || !urgent.has(family))) {
    if (shifting.test(reported)) family = 'shift';
    else if (!notSteering.test(t) && /转向|方向盘|打方向|转弯|拐弯/.test(reported)) family = 'steering';
  }
  if ((last === 'steeringCode' || last === 'unreadCode') && /^(?:没记住|记不清|记不得|没留意|没看清|忘了|不晓得|不知道|只有提示|没记下来|没有照片)(?:了)?$/.test(t)) family = last;
  if (last === 'smokeTerm' && /^(?:只是查手册|没有冒烟|只是查手册没有冒烟|记不清|排气管|别的部位)$/.test(t)) family = last;
  if (last === 'shift' && (notSteering.test(t) || /挂不进|挂不上|一冲|一窜|顿挫|过一会|半天才动|延迟|慢半拍/.test(t)) &&
      (!family || !urgent.has(family))) family = 'shift';
  if (!hitch && !deniedRotation && rear && (prior || /声|响|转不|不转|有问题|慢|有毛病|不对劲|不好使/.test(t)) && !explicitLookup.test(t) && !/轮子|车轮|方向盘|发动机|起动机|启动机|马达/.test(t) &&
      rotationPart.test(reported) && (!family || !urgent.has(family))) family = 'rotation';
  if ((last === 'rear' || last === 'hydraulics' || last === 'unclear') && !family && /提不起来|抬不起来|升不起来/.test(reported) && !/转速|速度|压力/.test(t)) family = 'lift';
  if (last === 'lift' && family === 'unclear' && /农具|旋耕机|犁/.test(t)) family = 'lift';
  if (last === 'smoke' && family === 'power' && /转速|转数/.test(t) && !/没劲|没力气/.test(t)) family = 'smoke';
  if (last === 'noise' && !family && /哒哒响|嗡嗡响|那边响/.test(t)) family = 'noise';
  if (last === 'rear' && !family && /升降完全不动|升得慢|抬不动|完全不动/.test(t)) family = 'lift';
  if (!explicitLookup.test(t) && !family && /^(?:后头|后边|后面|车后)(?:的|那个|那根|那块|有个){0,3}(?:转的|旋转的)(?:东西|轴|家伙|那个)(?:突然|怎么|自己|就|又){0,3}(?:不转了|停了|不动了|停转了)$/.test(t)) family = 'rotation';
  if (last === 'rear' && !family && rotationStopped(t)) family = 'rotation';
  // The conversation normalizer may already have removed “不是熄火，是”.
  // A bare change in speed must not dismiss an uncorrected stall.
  if ((last === 'stall' && /^(?:不是|没)(?:熄火|灭火)(?:是|就是)(?:发动机)?转速(?:往下)?(?:掉|下降)了?$/.test(t) ||
      /^(?:发动机)?转速(?:往下)?(?:掉|下降)了?(?:我说错了|刚才说错了)$/.test(t)) &&
      (!family || family === 'stall' || !urgent.has(family))) family = 'power';
  if (family === 'smoke' && last === 'power') family = 'power';
  if ((last === 'vibration' || last === 'steeringUncertain') && /方向盘/.test(t) && (!family || !urgent.has(family))) {
    if (uncertainty.test(t) || speculation.test(t)) family = 'steeringUncertain';
    else if (!/(?:不是|不在|并非).{0,3}方向盘|方向盘.{0,3}(?:没抖|不抖|没事)/.test(t)) family = 'steeringShake';
  }
  if (last === 'steering' && /有点重|发卡|卡一下|沉/.test(t) && !family) family = 'steering';
  if ((last === 'hot' || last === 'temperature') &&
      ((steam(t) || /(?:有|看到|像是?|好像|感觉|跑出|出现)(?:股|一股|是点)?(?:白烟|水蒸[气汽])/.test(t) &&
        !/没(?:有)?|并非|不是|未见/.test(t)) && !/排气管|尾气/.test(t) || last === 'hot' && hasRed(t)) &&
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
  const contact = t.replace(/(?:没(?:有)?|未|并未)(?:被(?:油液?|液压油)?)?(?:呲|喷|溅|射|扎|刺)(?:到|进|入|上|着|在|伤)?/g, ' ');
  if ((family === 'spray' || last === 'spray' || (last === 'leak' && /喷/.test(t))) && exposed.test(contact)) family = 'injury';
  if (last === 'display' && (!family || !urgent.has(family)) && prior?.observed.gauge === '仪表进红区' &&
    /水温|冷却液温度/.test(t) && !/不是水温|不亮/.test(t)) family = 'heat';
  const tracking = last === 'steering' || last === 'drift' || last === 'implementDrift';
  if (tracking && !explicitLookup.test(t) && (!family || !urgent.has(family))) {
    if (/车(?:是|走得?|开得?)直|农具偏|犁歪/.test(reported) && /农具|机具|犁/.test(reported)) family = 'implementDrift';
    else if (last !== 'implementDrift' && /(?:松开?|踩|制动|刹车).{0,6}(?:也会|也偏|才有|会偏|才偏)|不跟手/.test(reported)) family = 'steering';
  }
  if (last === 'steering' && !explicitLookup.test(t) && /^(?:都没有|刚保养过|方向盘沉|转向沉|发卡|也没换过轮胎|没留意)$/.test(t) && !family) family = 'steering';
  if (tracking && family === 'drift' && last !== 'drift') family = last;
  const incidentUpdate = tracking && !explicitLookup.test(t) && (sideways.test(t) ||
      /(?:之前|前两天|头两天|昨天|刚才|原来|上次|前几天|刚开始).{0,6}(?:好好的|还是好的|没事|没有|正常|没问题)|直线|直行|刹车|制动|开回|没踩|偏[了的]|才偏|也偏|农具偏|轮子|轮胎|入土|不跟手|发卡|方向|没看|空车上路|还是歪/.test(t)) ||
    last === 'wheelIssue' && !explicitLookup.test(t) && !/农具|提升器|发动机|悬挂|变速箱/.test(t) && /轮子|轱辘|轮胎|左边|右边|两边都有|后轮|前轮|左后|右后|左前|右前|晃|抖|瘪|漏气|爆胎|鼓包|怪响|怪声|异响|咔咔|哐哐|刹车时|脚刹|制动时|转弯时|停稳|停好|还没停|开回去|充气/.test(t) ||
    last === 'oilLight' && /报警|机油|油壶|灯|熄灭/.test(t) ||
    last === 'shift' && /档|挡|换向|操作|有个码|报警|灯|没看到|刚保养过|换了农具|停了很久/.test(t) ||
    last === 'fireRisk' && /人|远离|跑开|走开|离开|靠近|凑近|撤|看|盖|烟|灭|糊|焦|火|电瓶|浇|泼水|取东西|拿东西|线束|开机|启动|接着|再用|能用|没事了|上电|不烫了|没味了|还没/.test(t) ||
    last === 'rotation' && /转|响|声音|怪声|异声|慢得很|不动|没看到|灯|晃|抖|报警|护罩|摸|碰|停下来|靠近|过去/.test(t) ||
    last === 'steering' && /往一边|跑偏|沉|方向|在走|躲|转弯|跑起来|转不|开车/.test(t);
  if (last === 'unclear' && prior?.observed.motion === '车起不来' &&
      startedButStopped.test(reported)) family = 'power';
  const discussedHazard = (last === 'steering' || last === 'brakes' || last === 'rotation') &&
    asksIncidentCauses(t.replace(/^(?:我是|是|我这台是)?(?:[a-z]{1,5}\d{2,5}[a-z]?)?(?=想|请|手册|说明书|有啥|怎么|啥原因|什么原因)/i, ''));
  const brakeUpdate = last === 'brakeNoise' &&
    (/漏油|漏液|滴.{0,4}油|能不能开|能开吗|怎么修|怎么调|还在[走开]|重新开|又开|又动|往旁边跑|停不下|停下来|不大对|没啥别的|没别的|没其他|没注意别的/.test(t) ||
      prior?.observed.parked !== '已停稳' && /报警|报码|故障码|警告灯|显示.{0,10}\d{3}/.test(t)) &&
    !/手册|说明书|取消诊断|已解决|已经修好/.test(t);
  const dangerFollow = fieldDanger(prior) && (brakeUpdate || discussedHazard || contextual || incidentUpdate || (last === 'stall' && /热了|冷车|挂挡|熄火|钥匙|柴油机|打着|负荷|空车|怠速|干活|行驶/.test(t)) ||
    (last === 'pressure' && /压力|升降|提升|冷车|热车|有这个问题/.test(t)) || (last === 'hot' && /红区|水温|温度/.test(t)) || drivingFollowUp.test(t) || /一走就有|一走才|走起来|更厉害|越来越|人没事|还在抖/.test(t) || unsure.test(t) ||
    !explicitLookup.test(t) && t.length <= 26 && /还好|不严重|没事|不碍事|走两步|挪动|能动|可以吗|行吗|还能撑|继续干活|不行吗|不用管|不需要管|什么办|怎么办/.test(t));
  if (last === 'steering' && prior?.observed.parked !== '已停稳' && (!family || !urgent.has(family)) &&
      extraSound.test(t)) family = 'steering';
  if (last === 'steering' && prior?.observed.other === '另有异响' && (!family || !urgent.has(family)) &&
      brakingSound(statement, 'noise')) family = 'brakeNoise';
  if (last === 'pressure' && prior?.observed.parked !== '已停稳' && (family === 'lift' || family === 'leak')) family = 'pressure';
  if (dangerFollow && (!family || !urgent.has(family))) family = last;
  // Current danger and a specific risk in a follow-up precede a nameplate
  // or a request for another search. A reported injury still takes priority.
  if (!family || !urgent.has(family) || family === 'hot' || family === 'redWarning') {
    if (nearLoad || leftArea) family = 'suspended';
    else if (touch) family = 'spray';
    else if (capRequest || last === 'heat' && /水温|冷却液|熄火了|停机了/.test(t)) family = 'heat';
    else if (oilPicture(t, last)) family = 'oilLight';
    else if (adjusting) family = 'pressure';
  }
  if (last === 'injury' && dangerFollow) family = 'injury';
  if (family !== 'injury' && family !== 'acid' && family !== 'entrapment' && family !== 'crush' &&
      (reportedCasualty(fragments) || last === 'casualty' && /伤员|流血|出血|昏迷|意识|急救|还在车上|呼吸|救护车|没事吧|抬下来|搬下|救人|伤口/.test(t))) family = 'casualty';
  if (hazard === 'starterRunOn' && family !== 'fireRisk' && !possibleFire(t)) family = hazard;
  if (hazard === 'crush' || hazard === 'entrapment' || hazard === 'injury' || hazard === 'acid' || hazard === 'shock') family = hazard;
  const unconfirmedBrake = (last === 'noise' || !prior) && !explicitLookup.test(t) &&
    /^(?:我|这|车|还|现在|刚才|也|有点|其实|就|只有|当时){0,4}(?:不太确定|不确定|说不清|不清楚|不知道|没留意|没听清)?(?:是不是|是否|在|踩|踩下){0,3}(?:脚刹|刹车|制动)(?:踏板|时|的时候|的|有|会|是否|有没有|响不响|听不见|听不到|没听清|响|声音|异响|响声|吗|啊|过|了){1,7}$/.test(t) &&
    /不知道|不确定|不太确定|说不清|不清楚|没留意|没听清|是不是|是否|有没有|响不响|听不见|听不到|吗$/.test(t);
  if (unconfirmedBrake && (!family || !urgent.has(family))) family = last === 'noise' ? 'noise' : 'unclear';
  const correction = differentiatedComplaint(statement);
  if (correction && (!family || !urgent.has(family) || family === 'brakeNoise' && last === 'brakeNoise')) family = correction;
  // Brake noise is an incident even without a make or model. Do not
  // replace a wheel hazard, loss of braking or any other immediate risk.
  if ((!family || !urgent.has(family)) && last !== 'wheelIssue' &&
      !correction && !unconfirmedBrake && brakingSound(statement, last)) family = 'brakeNoise';
  if ((last === 'brakeNoise' || last === 'brakes') && (!family || !urgent.has(family) || family === 'brakeNoise') &&
      lostStop.test(reported) && !/没说|假设|举例|手册|并非|不是/.test(t)) family = 'brakes';
  if (!family && last === 'noise' && /^(?:我|车|车子|人和车|已经|已|现在|安全){0,5}停(?:下|稳|好)了$/.test(t)) family = 'noise';
  if (!family && last === 'lift' && engineOff.test(t)) family = 'lift';
  if (!family && last === 'lift' && /(?:升|抬|举)(?:起来?|上去).{0,6}(?:自己|自行).{0,3}[落掉溜]下去/.test(reported)) family = 'lift';
  if (!family && /^(?:就是|车子|车|那台车|这车|我那车){0,4}有(?:个|点)?毛病(?:一下有一下没有|时好时坏|了|啊|呀)?$/.test(t)) family = 'unclear';
  if (!family && !explicitLookup.test(t) && severalIssues(t)) family = 'unclear';
  if (last === 'noise' && !family && /报过.{0,3}码.{0,8}(?:记不住|不记得|没记住)/.test(t)) family = 'noise';
  if (last === 'parkingLever' && lostStop.test(reported) && (!family || !urgent.has(family))) family = 'brakes';
  if ((!family || !urgent.has(family)) && parkingLeverStuck(t)) family = 'parkingLever';
  // A request for a count can't supply the missing sound or location.
  // Keep that context only for a generic follow-up, never for a named row.
  if (prior?.family === 'noise' && !prior.observed.where && !prior.observed.when && (!family || family === 'noise') &&
      /^(?:那|这个|这种|这种情况|请问|在|查一下){0,3}(?:手册|说明书|故障表)(?:里|上|中|里边|里面)?(?:列了|写了|有|列出|说了){0,2}(?:几种|哪些|多少种|几条|几项)(?:可能的?)?原因(?:呢|吗|啊)?$/.test(t)) {
    return { ...prior, turns: prior.turns + 1, noiseTableRequest: true };
  }
  // Explicit engine-area leaks also take priority over power complaints.
  // Do not replace a braking, spray, injury or other urgent report.
  const engineLeak = engineAreaLeak && (!family || !urgent.has(family));
  if (engineLeak) family = 'leak';
  if (!engineLeak && !startFollowUp && explicitLookup.test(t) && hitch !== 'unknown-load' && !starterFreeSpin(t) && !dangerFollow && family !== 'tyreSize' && family !== 'unreadCode' && family !== 'smokeTerm' && (!family || !urgent.has(family))) return;
  if (!prior && !family && !explicitLookup.test(t) &&
      /(?:油壶|机油(?:压力)?)灯没(?:有)?亮|没(?:有)?冒烟/.test(t) && !/起火|闪烁|喷油|制动|刹车|发烫|压力低/.test(t)) family = 'unclear';
  const unidentified = /手搓|拼装|自己(?:攒|组装|拼|做的(?:小四轮|拖拉机|农用车))|自攒|自制|小厂|(?:没(?:有)?|无)铭牌|(?:型号|牌子).{0,5}(?:不知道|不清楚|看不清)|(?:不晓得|不清楚|不知道|没有|没)(?:整机|具体|啥|什么|原厂|这个|任何){0,3}(?:型号|牌子|厂牌)/;
  if (!family && !prior && unidentified.test(t) &&
      /小四轮|拖拉机|小厂|四轮车|手扶机|农用车|小型柴油机|我(?:家|这个|这台|这辆|的)车/.test(t) &&
      !/能不能|可不可以|能.{0,6}吗|规定|区别|一回事|能否|怎么(?:开|办|确定|操作|判断)|先辨|怎么辨|哪一种|故障码|报警|需要|什么油|油品|加油|轮胎|刹车|制动|气压|扭矩|保养|故障|异常|起动|启动|冬天|联锁|保护|配套|换农具|新农具|发火|转向|挂车|打火|下地|干活|后输出|漏油|熄火|烧保险|起步|起动绳|手摇|摇把|拉绳|旋耕机|刀轴|挂接|服药|疲劳|异味|异响|冬季|皮带|熔断|油底|三滤|火烤|水箱|油压|开锅|牵引|开动|危险|转速|为什么|多[大少]|怎么修|多少钱|行不行|注册|证照|[a-z0-9]/i.test(t)) {
    family = 'unidentified';
  }
  if (!family && !prior) return;
  const s: FieldReport = prior && (!family || family === last)
    ? { family: prior.family, observed: { ...prior.observed }, skipped: [...prior.skipped], turns: prior.turns + 1 }
    : { family: family!, observed: {}, skipped: [], turns: 1 };
  if (s.family === 'unreadCode') {
    if (unknownDisplay.test(t)) s.observed.where = '仪表上有数字';
    if (reading) s.observed.gauge = reading;
  }
  if (s.family === 'fireRisk' && chargingHazard(t, false) === 'smoke') s.observed.other = '电气设备有烟火风险';
  else if (s.family === 'fireRisk' && electricalArcing(t) && s.observed.other !== '电气设备有烟火风险') s.observed.other = '电气部件有火花';
  if (s.family === 'suspended' && beneath) s.precaution = 'beneath';
  else if (s.family === 'suspended' && leftArea) s.precaution = 'leftArea';
  if (s.family === 'spray' && touch) s.precaution = 'touch';
  if (s.family === 'heat' && capRequest) s.precaution = 'cap';
  if (s.family === 'pressure' && adjusting) s.precaution = 'pressure';
  if (s.family === 'oilLight' && (pressureDrop(t) || prior?.family === 'oilLight' && prior.lowOilPressure)) s.lowOilPressure = true;
  if (unconfirmedBrake && (s.family === 'noise' || s.family === 'unclear')) {
    s.brakeCorrection = true;
    s.observed.other = '尚未确认异响与制动有关';
  } else if (correction && s.family === correction) s.brakeCorrection = true;
  else if (prior?.brakeCorrection && last === 'power' && s.family === 'power' &&
      /^(?:是|也|只|只有|就是|在|下田|干活|地里|作业|犁地|拉着犁|拉犁|拉货|上坡|重载|时候|的时候|时|才|没劲|没力气|冒黑烟|了|啊){1,12}$/.test(t)) {
    s.brakeCorrection = true;
  }
  if (s.family === 'steering' && last === 'steering' && extraSound.test(t) && !s.observed.other) s.observed.other = '另有异响';
  if (s.family === 'brakeNoise' && last === 'steering') s.observed.symptom = '另有转向异常';
  if (s.family === 'noise' && /^(?:我|车|车子|人和车|已经|已|现在|安全){0,5}停下了$/.test(t)) s.observed.parked = '已停稳';
  if (s.family === 'lift' && engineOff.test(t)) s.observed.parked = '已停机';
  if (s.family === 'unclear' && severalIssues(t)) s.observed.other = '有几处异常';
  if (s.family === 'brakeNoise' && last === 'noise' && prior?.observed.parked === '已停稳') {
    s.observed.parked = '已停稳';
  }
  if (prior && last === 'noise' && s.family === 'wheelIssue') {
    if (prior.observed.when) s.observed.when = prior.observed.when;
    if (prior.observed.parked) s.observed.parked = prior.observed.parked;
    s.observed.wheelNoise = '车轮附近有异响';
  }
  if (last === 'rear' && prior?.observed.where === '车后' && s.family === 'lift') {
    s.observed.implement = '后面挂的农具';
  }
  if (last === 'unclear' && prior?.observed.where === '车后' && s.family === 'lift' && !/前面|铲斗|前装载机/.test(t)) s.observed.implement = '车后升降部分';
  if ((last === 'unclear' || last === 'hydraulics') && prior?.observed.where) s.observed.where = prior.observed.where;
  // Not having looked at a gauge is different from seeing no warning.
  const unknownSlot = uncertainObservation(t) ?? (/(?:没(?:有)?看(?:过)?表|表我没看)/.test(t) && (asked?.slot === 'speed' || asked?.slot === 'warning' || asked?.slot === 'gauge') ? asked.slot
    : /仪表.{0,4}(?:没看过|没注意|没留意)/.test(t) || /(?:没看(?:过)?表|表我没看)$/.test(t) && !/转速/.test(t) ? 'warning'
    : /(?:转速|转数).{0,4}(?:没看过|没看|没注意|没留意)|没看(?:过)?转速表/.test(t) ? 'speed'
      : previous && unsure.test(t) ? previous.slot : undefined);
  if (unknownSlot) {
    if (uncertainObservation(t) && !(unknownSlot === 'warning' && /符号|图案|灯的样子/.test(t))) delete s.observed[unknownSlot];
    if (!seen(s, unknownSlot)) s.skipped.push(unknownSlot);
  }
  if (s.family === 'power' && speculation.test(t) && /打滑|空转|刨土/.test(t)) s.askedAboutSlip = true;
  // Carry only shared reports when a vague location becomes specific.
  // No measurements, proposed component, hazard or machine ID is inferred.
  const narrowing = (last === 'unclear' || last === 'hydraulics' || last === 'rear') &&
    ['lift', 'leak', 'noise', 'rotation', 'rear', 'hydraulics', 'start', 'power', 'vibration'].includes(s.family);
  if (prior && narrowing && prior.family !== s.family) {
    for (const key of ['warning', 'change'] as const) {
      if (prior.observed[key]) s.observed[key] = prior.observed[key];
      if (prior.skipped.includes(key)) s.skipped.push(key);
    }
  }
  if (prior && (narrowing || prior.family === s.family || fieldDanger(prior) && fieldDanger(s))) {
    // Moving on to a different observation must not start a loop. Keep
    // safety advice even if a person ignored the parking question.
    s.offered = [...(prior.offered ?? [])];
    if (asked) s.offered.push(asked.text);
    if (fieldDanger(prior) && fieldDanger(s) && s.family !== 'fireRisk' && last !== 'fireRisk' && prior.observed.parked && !s.observed.parked) s.observed.parked = prior.observed.parked;
  }
  const asksClutch = s.family === 'power' && prior?.observed.motion === '车不往前走' && clutchQuestion.test(t);
  const proposedPart = asksClutch || s.family === 'power' && speculation.test(t) && /离合器|变速箱|供油|喷油嘴|油泵/.test(t);
  if (!asksClutch) capture(s, reported, engineLeak);
  if (s.family === 'brakes' && lostStop.test(reported) && !/没说|不是|并非|已经停稳|才停稳|手册/.test(t)) {
    s.observed.parked = '尚未确认停稳';
  }
  const correctedWheel = s.family === 'tyreSize' && /^.*不是[前后](?:轮|胎)是([前后])(?:轮|胎)$/.exec(t);
  if (correctedWheel) s.observed.wheel = correctedWheel[1] === '前' ? '前轮' : '后轮';
  // An observed tyre mark describes one wheel. It cannot be carried
  // across a corrected axle, even on an unlabelled machine.
  if (s.family === 'tyreSize' && prior?.family === 'tyreSize' && prior.observed.wheel &&
      s.observed.wheel && s.observed.wheel !== prior.observed.wheel) {
    delete s.observed.mark;
    delete s.observed.side;
    delete s.observed.pair;
    s.skipped = s.skipped.filter(slot => slot !== 'mark' && slot !== 'side');
    s.offered = s.offered?.filter(question => !/胎侧|双胎/.test(question));
  }
  captureConditions(s, reported, prior, statement);
  if (s.family === 'tyreSize' && /胎压|多少气|几个气|打啥气|打多大气|[打充]几(?:个)?压|(?:轮胎|车胎|[前后][轮胎]).{0,7}(?:充多少|打多少|气压|压力)/.test(t)) s.observed.measure = '核对胎压';
  if (s.family === 'start') {
    const o = s.observed;
    if (/绳拉|用绳|拉绳|绳子拉|[启起]动绳/.test(t) && !/(?:不(?:是|用)|没(?:有)?)(?:用)?(?:[启起]动绳|拉绳|绳)/.test(t)) o.starter = '拉绳起动';
    else if (/手摇|摇把|摇柄|手拐/.test(t) && !/不(?:是|用)(?:手摇|摇把)/.test(t)) o.starter = '手摇起动';
    else if (/电[启起]动|马达|起动机|拧钥匙/.test(t) && !/没(?:有)?(?:电[启起]动|马达|起动机|钥匙)/.test(t)) o.starter = '电起动';
    else if (!o.starter && !o.crank && (/手扶|小四轮|小型?拖拉机|单缸|自攒|手搓|小厂|自己攒|拼装/.test(t) ||
        last === 'unidentified' || /没(?:有)?(?:马达|起动机|钥匙)/.test(t))) o.starter = '起动方式未明';
    if (o.starter === '手摇起动' || o.starter === '拉绳起动') { delete o.engineSound; delete o.crank; }
    if (/停了很久|放了很久/.test(t) && !/没|不是/.test(t)) o.change = '长时间停放过';
    if (/只在冷车/.test(t)) o.when = '只在冷车时难起动';
    if (/冷热车都难|冷车热车都难|一直都难着/.test(t)) o.when = '冷车热车都难起动';
    if (o.starter === '起动方式未明' && unsure.test(t)) {
      delete o.starter;
      if (!s.skipped.includes('starter')) s.skipped.push('starter');
    }
  }
  if (s.family === 'oilAmount') {
    const o = s.observed;
    const liquid = /发动机(?:机)?油|机油|液压油|传动油|齿轮油|变速箱油?|前桥油?|后桥油?|柴油|燃油/.exec(t)?.[0];
    if (liquid && !/不是|并非/.test(t)) o.liquid = /机油/.test(liquid) ? '发动机机油' : liquid;
  }
  if (prior?.observed.assembly && (last === 'unidentified' || s.family === 'lift' || s.family === 'start') && !fieldDanger(s) && !/不是|并非|说错了/.test(t)) {
    s.observed.assembly = prior.observed.assembly;
  }
  if (s.family === 'stall' || !fieldDanger(s) && (s.family === 'unidentified' || s.family === 'lift' || s.family === 'unclear' || s.family === 'rear' || s.family === 'hydraulics' || s.family === 'start')) {
    const o = s.observed;
    if (/手搓|拼装|自己(?:攒|组装|拼|做的(?:小四轮|拖拉机|农用车))|自攒|自制/.test(t) && !/(?:不是|并非|没有)(?:拼装|手搓|自己|自攒|自制)/.test(t)) o.assembly = '自行组装';
    else if (/小厂(?:里|家)?(?:攒|组装|拼的)/.test(t) && !/不是小厂|并非小厂/.test(t)) o.assembly = '组装情况待核实';
    if (/(?:不是|并非|没有)(?:拼装|手搓|自己|自攒|自制)|不是小厂/.test(t)) delete o.assembly;
  }
  if (s.family === 'unidentified') {
    const o = s.observed;
    if (/手扶|扶着把|扶把走|跟着走/.test(t) && !/不是手扶|没把手/.test(t)) o.layout = '手扶式';
    else if (/坐着(?:用|开)|方向盘|小四轮/.test(t) && !/不是小四轮|没有方向盘/.test(t)) o.layout = /小四轮/.test(t) ? '小四轮' : '坐式操作';
    if (/旋耕机|旋耕刀/.test(t)) o.implement = '带旋耕机';
    else if (/带犁|挂犁|^犁$/.test(t)) o.implement = '带犁';
    else if (/空车|没带农具|没挂农具/.test(t)) o.implement = '空车';
  }
  if (s.family === 'noise' && correction === 'noise' && /(?:不踩|没踩)(?:脚刹|刹车|制动)/.test(t)) s.observed.when = '未踩制动也响';
  if (s.family === 'noise' && /报过.{0,3}码.{0,8}(?:记不住|不记得|没记住)/.test(t)) s.observed.warning = '出现过报码，原文不详';
  if (s.family === 'leak' && /记不准在哪|不清楚在哪|说不准哪边/.test(t) && !s.skipped.includes('where')) s.skipped.push('where');
  if (s.family === 'noSymptom') {
    delete s.observed.warning;
    delete s.observed.where;
    delete s.observed.parked;
  }
  if (s.family === last && !fieldDanger(s)) s.purpose = requestPurpose(t, prior);
  if (s.family === 'wheelIssue' && /没看清|不确定|记不清|分不清/.test(t) && /哪边|哪侧|左边|右边|左右/.test(t)) {
    delete s.observed.side;
    if (!s.skipped.includes('side')) s.skipped.push('side');
  }
  if (s.family === 'power' && prior?.reportedGrip && /没看.{0,4}(?:估计|猜)|是我猜的/.test(t)) {
    delete s.observed.grip;
    if (!s.skipped.includes('grip')) s.skipped.push('grip');
  }
  if (s.family === 'power' && s.observed.grip && prior?.observed.grip !== s.observed.grip) s.reportedGrip = true;
  if (s.family === 'lift' && (asked?.slot === 'implement' || previous?.slot === 'implement' && /挂着|挂的/.test(reported) || /挂的是/.test(reported))) {
    // Naming an implement is not a declaration of hitch type or position.
    const tool = /^(?:挂的是|挂的|挂着|就是|是|带的|那个|一台|一个|一把){0,3}(犁|铧犁|翻转犁|旋耕机|播种机|耙|打捆机|深松机|收割机)(?:啊|呀|呢|来着)?$/.exec(reported);
    if (tool) s.observed.tool = '农具是' + tool[1];
  }
  if (s.family === 'lift' && s.observed.motion === '提升过程中抖动') {
    if (s.observed.symptom === '空载时也有同样表现') delete s.observed.load;
    else if (/(?:挂|带).{0,6}才抖/.test(reported) && !/不是|并非/.test(t)) s.observed.load = '挂上农具才抖';
  } else if (s.observed.load === '挂上农具才抖') delete s.observed.load;
  if (/^(?:没|没有|没有啊|没有的|没啥|没啥报警)$/.test(t)) {
    if (asked?.slot === 'warning') s.observed.warning = '没看到报警';
    if (asked?.slot === 'change') s.observed.change = '没提到近期变化';
  }
  if (previous && prior?.family === s.family && !seen(s, previous.slot) && !fieldDanger(s) && !s.askedAboutSlip &&
      !(s.family === 'start' && s.observed.engineSound && !s.observed.crank) &&
      !(s.family === 'unclear' && prior.observed.where !== s.observed.where)) {
    // Don't ask the very same question again when a different useful report arrived.
    if (!(s.family === 'unclear' && s.observed.other === '有几处异常' && !prior.observed.other)) s.deferred = previous.slot;
  }
  const inputChanged = !prior || JSON.stringify(s.observed) !== JSON.stringify(prior.observed);
  // A new, unrelated turn must not inherit the last symptom. Merely asking
  // for help again cannot fabricate an observation or advance a repair plan.
  // Repeated support (e.g. “一带上犁就这样” after “干活没劲”)
  // can confirm an existing observation without changing any fields.
  const confirmation: FieldReport = { family: s.family, observed: {}, skipped: [], turns: 1 };
  if (!asksClutch) capture(confirmation, reported, engineLeak);
  captureConditions(confirmation, reported, undefined, statement);
  if (!family && !s.purpose && !unknownSlot && !s.askedAboutSlip && !proposedPart && !unsure.test(t) && !inputChanged && !Object.keys(confirmation.observed).length &&
    !(previous && seen(s, previous.slot) && previous.options.includes(t)) &&
    !/^(?:然后呢|那怎么办|还有呢|下一步呢|怎么弄|咋办|怎么办|那咋办|还有什么办法|是的)$/.test(t)) return;
  return s;
}

// Only symptoms explicitly reported; no guessed controller, configuration,
// failure cause, pressure or repair action is added to retrieval.
export function observationTopic(s: FieldReport) {
  const symptoms: Record<Family, string> = {
    starterRunOn: '起动机未停止', crushQuestion: '压夹救援常识', crush: '人员受压或被夹', ropeFailure: '拉绳装置异常', oilAmount: '核对加注量', starterType: '辨别起动方式',
    unidentified: '整机标识不全', fuseTrip: '保险熔断', axleIssue: '前桥传动部位异常', stuck: '车轮陷住', rescueQuestion: '卷缠救援常识', brakeLamp: '制动灯异常', noSymptom: '补充观察', entrapment: '人员卷缠危险', startUnsafe: '起动接线危险', consumption: '油耗增加', emission: '排放系统提示',
    surge: '行驶顿挫', redWarning: '红色仪表提示', wheelIssue: '车轮异常', tyreSize: '轮胎尺寸核对', directionChange: '换方向不顺', shift: '换挡异常', steeringCode: '转向报码咨询', unreadCode: '仪表报码咨询', smokeTerm: '冒烟一词的含义',
    fireRisk: '现场烟雾或燃烧风险', rear: '后方农具异常', rotation: '农具转动异常', temperature: '温度偏高', stall: '意外熄火', hot: '水温偏高', pressure: '液压压力异常', unclear: '', hydraulics: '液压', power: '动力不足', lift: '提升', start: '起动困难', noise: '异响',
    leak: '液体泄漏', display: '仪表', heat: '冷却系统高温风险', brakeNoise: '制动时有异响', parkingLever: '制动手柄无法释放', brakes: '制动失灵', shock: '有人可能触电', slope: '车辆可能溜滑', drift: '跑偏待确认', implementDrift: '农具走偏', steering: '转向异常',
    spray: '油液喷射', injury: '油液喷射', casualty: '现场有人受伤', acid: '蓄电池电解液接触', suspended: '农具无法下降', oilLight: '仪表报警',
    steeringUncertain: '抖动', steeringShake: '方向盘抖动', vibration: '抖动', smoke: '排烟',
  };
  if (s.precaution === 'beneath') return '设备下方有人';
  if (s.precaution === 'leftArea') return '防止车辆和机具意外移动';
  if (s.precaution === 'touch') return '徒手查漏风险';
  if (s.precaution === 'pressure') return '液压调压风险';
  if (s.family === 'suspended' && (s.observed.motion === '悬挂自行抬升' || s.observed.motion === '回中位后悬挂仍在动作')) return '悬挂意外动作';
  if (s.family === 'suspended' && s.observed.other) return '悬挂农具夹挤风险';
  return s.family === 'leak' && s.observed.symptom === '看到湿痕' && !s.observed.liquid ? '液体痕迹' : symptoms[s.family];
}

export function observedTerms(s: FieldReport) {
  const o = s.observed;
  return [observationTopic(s), s.family === 'wheelIssue' && o.wheel, s.family === 'wheelIssue' && o.side, o.wheelNoise, (s.family === 'lift' || s.family === 'noise' || s.family === 'consumption') && o.symptom, (o.speed === '转速下降' || o.speed === '转速有波动' || o.speed === '转速提不上去') && o.speed, o.grip && !o.grip.startsWith('未见') && o.grip, o.crank,
    o.motion, s.family === 'lift' && o.load === '挂上农具才抖' && o.load, o.implement, o.tool, o.engineSound, o.exhaust?.startsWith('冒') && o.exhaust, o.where, o.when].filter(Boolean).join(' ');
}

const reminders: Record<Family, string> = {
  crushQuestion: '如有人员受困，请立即联系当地消防救援和急救。',
  crush: '人员可能受困，立即联系当地消防救援和急救。',
  starterRunOn: '先安全停车停机，避免再次起动。',
  ropeFailure: '先停用拉绳起动装置，防止误起动。',
  oilAmount: '各部位的油品和加注量不同。要按实机配置和手册确认，别按外形、马力或别人的车估算。',
  starterType: '回忆平时的操作就行。原来用摇把的是手摇，用起动绳的是拉绳，靠起动机带转的是电起动。有的车不止一种方式，不用起动来验证。',
  unidentified: '说不清型号也可以，先根据外观和原来的表现缩小范围。不要用发动机型号猜整机型号或参数。',
  fuseTrip: '按本机规程安全停车、停机，防止误启动。保险熔断后不要反复通电、短接或换用更大额定电流的保险。请专业人员按本机电路图检查。',
  axleIssue: '前桥传动部位异常时，先按本机规程安全停车、停机，防止车辆移动。远离车轮和传动部件，不要钻到车底或自行拆卸。请专业人员现场检查。',
  brakeLamp: '先安全停车，核对制动灯状态。',
  noSymptom: '已记下你说的情况。这些信息没有指明具体故障。',
  stuck: '安全停车，远离车轮，请专业人员救援。',
  rescueQuestion: '如有人员卷缠，请联系当地急救和消防救援。',
  entrapment: '有人可能被卷缠，立即联系当地急救和消防救援。',
  startUnsafe: '不要搭线或短接起动。',
  emission: '安全停车后按仪表原文核对，不要屏蔽提示。',
  consumption: '先按相同作业条件比较单位油耗。',
  surge: '车身突然前冲或连续顿挫时有碰撞风险。让周围人避让，按本机规程安全停车、停机，不要继续开或试挂挡，请专业人员现场检查。',
  redWarning: '先停止作业，按本机规程安全停车、停机。红色提示的含义要按图标或提示文字核对，不要为了查看它重新启动。',
  wheelIssue: '先按本机规程安全停车、停机，人员远离车轮。不要继续行驶、充气或拆轮，请专业人员现场检查。',
  tyreSize: '要核对实车轮胎大小，最有用的是胎侧的完整标记。轮距不能当成轮胎尺寸。',
  directionChange: '先按本机规程安全停车，停稳后再说。不用来回换挡或转弯试车。',
  shift: '请按本机规程安全停车、停机，不要强行挂挡或再试车。请合格人员检查。',
  steeringCode: '要看仪表原文才能核对含义。若转向异常，请按本机应急规程安全停车并联系救援，不要继续行驶或为看码重新启动。',
  unreadCode: '先按仪表显示的原文找，记不全也可以。不用为了看码重新启动。',
  smokeTerm: '“冒烟”说的是有烟往外冒。要看它描述的是发动机排气，还是其他部位出现烟雾。',
  fireRisk: '烟雾或异常气味可能有起火风险。不要继续作业。能安全停机时按本机规程停机，立即远离机器和烟雾，提醒旁人撤离。不要靠近查找、开盖、插拔接头或重新启动。若有火焰、烟雾持续或情况不明，从安全位置联系当地消防救援。',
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
  heat: '高温冷却液或蒸汽有烫伤风险。先停止作业，按本机规程安全停机。不要在热机或带压时开盖或加冷水，远离蒸汽和风扇，请合格人员检查。',
  brakeNoise: '制动时有异响。提醒周围人避让，按本机应急规程安全停车、停机，不要再试刹或开回去。请维修人员到场检查。',
  parkingLever: '先按本机规程安全停车、停机，注意防止溜车。不要强扳手柄、强行起步或自行拆开制动机构。请合格维修人员到场处理。',
  shock: '不要直接拉人，立即联系当地急救和消防救援。',
  slope: '车辆有溜滑风险。立即提醒周围人避让，远离车前、车后和下坡方向。按本机应急规程安全停车，停稳后防止再次移动。没有确认车辆稳固前，不要下车垫轮、推车或让人拦车。请专业人员到场处置，若失控或危及人员立即报警。',
  brakes: '刹不住就不要继续开，也不要试刹。提醒周围人避让，按本机应急规程在安全位置停车，停稳后再安全停机。联系现场救援，请合格人员检查。',
  drift: '先停下作业。若车在走，提醒周围人避让，按本机应急规程安全停车，停稳后再安全停机。不要试车或继续行驶。',
  implementDrift: '农具走偏可能影响车的行进路线。请安全停车停机，远离悬挂和夹挤区域，不要带着农具试跑或自行调整。请合格人员检查。',
  steering: '转向异常有碰撞风险。不要继续行驶或试车，提醒周围人避让，按本机应急规程安全停车，停稳后再安全停机。联系现场救援。',
  spray: '有压力的液体能穿透皮肤。马上远离喷射区域，警示旁人，不要用手找漏点或松管接头。按本机规程安全停机，请专业人员处理。若可能喷入皮肤，立即急诊。',
  acid: '立即用大量清洁流动水持续冲洗接触部位。如溅入眼睛，撑开眼皮冲洗，不要揉眼或用其他液体中和。请旁人立即联系当地急救，说明是蓄电池电解液接触，尽快到急诊。不要等到疼痛加重。',
  casualty: '立即在安全位置联系当地急救（中国大陆拨 120），说明准确位置、伤者人数和情况。有人受困或起火时同时呼叫消防救援（中国大陆拨 119）。提醒旁人远离危险区域，只有确保自身安全时才按规程停机并防止误启动。不要冒险进入、倒车或拉拽伤者，按急救调度员的指示行动。',
  injury: '可能有高压液体注入伤。立刻远离喷射区域，立即联系当地急救并说明可能有高压液体注入。即使只有针眼或不痛也不要等，勿挤压伤口，勿自行拆管查漏。',
};

function focusAdvice(s: FieldReport) {
  const o = s.observed;
  if (s.family === 'parkingLever' && o.parked === '已停稳') {
    return '保持停机并防止溜车，不要强扳手柄或强行起步。请合格维修人员到场检查制动手柄和释放机构。';
  }
  if (locatedLeak(s)) {
    const stop = o.parked === '已停稳' ? '保持停机，不要用手摸、凑近闻或带压找漏点。' : reminders.leak;
    if (o.where === '发动机附近') {
      const power = o.motion === '动力不足' ? '报修时一并说明动力不足，暂不能据此判定两者有共同原因。' : '';
      const braking = o.other === '制动踏板偏软' ? '踏板偏软也要请人检查制动系统，不要试刹。' : '';
      return '发动机附近有漏油迹象。' + stop + '远离火源和高温部件，不要补油后继续开。请合格人员确认漏点和油液种类。' + braking + power;
    }
    return o.where + '有泄漏迹象，不要补油后继续开。' + stop + '请合格维修人员到场确认漏点和油量。';
  }
  if (s.family === 'oilLight' && o.when === '熄火后提示消失') {
    return '熄火后灯灭，不能说明运转时的报警已经解除。保持停机，防止溜车，不要重启。请合格人员核对灯号、机油压力和报警原因。';
  }
  if (s.family === 'display' && o.gauge === '指示灯看起来像齿轮') {
    return '先按本机规程安全停机，别再通电试。相似图标在不同仪表上的含义可能不同，仅凭形状不能判断变速箱损坏。';
  }
  if (s.family === 'start' && o.other === '油箱已满') {
    return '油箱有油不能确认供油正常。先别反复打火或松开油管，请维修人员结合起动转速核对供油和起动条件。';
  }
  if (s.family === 'power' && o.motion === '前进和后退都不走') {
    return '先按本机规程安全停机，防止突然移动，不要再来回挂挡或加油门试车。把两个方向都不走的情况告诉维修人员，先核对行驶许可和传动接合情况。';
  }
  if (s.family === 'start' && o.crank === '马达有转动，发动机是否跟转待确认') {
    return '马达转动并不能证明带动了发动机。先别重复起动或短接。';
  }
  if (s.family === 'start' && o.crank === '发动机跟着转但没着火') {
    return '能带动发动机，和马达完全不转的排查方向不同。先别反复打火或短接。向维修人员说明当时的转速表现和燃油情况，按本机资料核对起动条件与供油。';
  }
  if (s.precaution === 'cap') return '现在先别拧盖子。熄火后冷却系统仍可能高温带压，有烫伤风险。不要开盖或加冷水，远离蒸汽和风扇，按本机规程安全停机，请合格人员处理。';
  if (s.precaution === 'pressure') return '不要自行调压。单凭现象不能认定压力过低。按本机规程安全停机，远离悬起的农具和夹挤区，不要松接头、试压或用手找漏点，请合格维修人员核对机型和工况。';
  if (s.family === 'oilLight' && s.lowOilPressure) {
    return '机油压力低可能损伤发动机。按本机规程安全停车、关闭发动机，不要再启动。请合格人员核实实际油压和报警原因，不能只按缺油处理。';
  }
  if (s.family === 'hot' && s.risingGauge) {
    if (o.parked !== '已停稳') return '水温表在往上走，先停止作业，按本机规程安全停车、停机。远离蒸汽和风扇，热机或带压时不要开盖。';
    const gauge = o.gauge ? '你记得当时' + o.gauge + '。' : '';
    return gauge + '保持停机，热机或带压时不要开盖，不要重新启动看表。' +
      (o.gauge ? '把作业负荷和当时的表针位置告诉维修人员，核对冷却系统。' : '');
  }
  if (s.family === 'wheelIssue') {
    const facts = [o.wheel, o.side, o.motion, o.wheelNoise, o.when].filter(Boolean).join('，');
    const note = facts ? '你提到' + facts + '。' : '';
    if (o.parked !== '已停稳') return reminders.wheelIssue + note;
    return note + '保持停机，远离车轮，不要再开车、充气或拆轮。请专业人员现场检查。';
  }
  if (s.family === 'tyreSize' && o.measure === '核对胎压') return '气压要对照实际轮胎规格、轴荷和配套资料。仅凭车的俗称或发动机型号，不能确定充气值。不要照别的车充气。';
  if (s.family === 'tyreSize' && o.mark) return '这是你提供的胎侧标记。核对原配或替换规格还需要完整机型和对应手册。';
  if (s.family === 'lift' && o.motion === '挂上农具后提不起来') {
    return '空载表现能帮助区分负载下无力和完全不升。请安全停机，远离悬起的农具和夹挤区，别自行调压。';
  }
  if (s.family === 'power') {
    if (o.when === '空车正常，作业时没劲' && o.exhaust === '冒黑烟' && o.engineSound && !o.speed) {
      return '报修时把作业负荷、烟色和声音变化一起说明。声音变化不能代替转速读数，不必为了看表重新下地。';
    }
    if (o.motion === '车不往前走' && o.grip === '未见明显空转') {
      return '先停用，报修时请核对动力从发动机到驱动轮的传递情况。没看见车轮打滑，也不能据此断定是离合器。不要挂挡重试。';
    }
    if (o.motion === '车不往前走' && o.grip === '车轮打滑') {
      return '看见驱动轮刨土，说明当时轮胎在地面上打滑，不能据此认定离合器打滑。先安全停机，回忆当时的地面和负荷，不要挂挡重试。';
    }
    if (s.askedAboutSlip) return '如果当时驱动轮空转、车却走得慢，才支持打滑这个方向。只回想当时的表现，不要再试车。';
    if (o.speed === '转速下降' || o.speed === '转速提不上去') {
      return o.when === '带负荷时没劲' && o.exhaust?.startsWith('冒')
        ? '请把所带农具、转速变化和烟色一起告诉维修人员。先查带负荷时的动力表现，不要再带负荷试车。'
        : '先沿负荷和发动机转速变化查，不用再带负荷试车。';
    }
    if (o.grip === '车轮打滑' || o.grip === '轮子在转、车没走') return '先看地面附着和牵引情况，别据此认定发动机坏了。不要再试车。';
    if (o.grip === '轮子没怎么转') return '先分清动力传递和负荷的情况，仅凭车轮没怎么转不能锁定离合器。请停机，别靠试车或拆件猜原因。';
    if (o.speed === '转速或声音平稳') return '先看车轮有没有把动力传到地面，不用再试车。';
  }
  if (s.family === 'fireRisk' && o.other === '电气设备有烟火风险') return '电气设备有烟火风险。立即远离设备和烟雾，提醒旁人撤离。从安全位置立即联系当地消防救援。不要靠近、开盖、插拔接头或泼水。不要触碰、充电或重新上电。';
  if (s.family === 'fireRisk' && o.other === '电气部件有火花') {
    return '电气部件出现火花，有触电和起火风险。停止作业，提醒周围人立即远离。能从安全位置操作时，按本机应急规程停机。停机后也不要触碰、插拔、泼水或重新上电。若有烟火或无法确认安全，从安全位置报警，请专业人员到场。';
  }
  if (s.family === 'fireRisk' && o.parked === '人已远离') return '保持安全距离，不要返车取物或开盖。若有火焰、烟雾持续或情况不明，请立即联系当地消防救援。确认风险解除并由合格人员检查前不要靠近或启动。';
  if (s.family === 'steering' || s.family === 'implementDrift' || s.family === 'drift') {
    const summary = [!o.when && o.other === '制动时曾经跑偏' ? o.other : o.motion, o.when, o.change, o.warning].filter(Boolean).join('，');
    const recorded = summary ? '你提到' + summary + '。' : '';
    if (o.parked === '已停稳') {
      const focus = s.family === 'implementDrift' ? '让维修人员核对农具走偏和挂接情况，远离悬挂和夹挤区域。'
        : o.when === '制动时才出现' ? '报修时重点说明制动时跑偏，请专业人员检查制动与转向。'
        : !o.when && o.other === '制动时曾经跑偏' ? '把制动时的跑偏告诉维修人员，制动和转向都要核实。'
        : '把当时的表现告诉维修人员。';
      return recorded + '保持停机，不要再试车或开回去。' + focus;
    }
    return reminders[s.family] + recorded;
  }
  if (s.family === 'surge' && o.parked === '已停稳') {
    return (o.when ? '你提到' + o.when + '。' : '') + '保持停机，报修时说清是在挂挡瞬间还是行驶中反复出现，不要再试车。';
  }
  if (s.family === 'fuseTrip' && o.when) return '你提到' + o.when + '。' + reminders.fuseTrip;
  if (s.family === 'shift' && o.motion) return '你说的是' + o.motion + '。' + reminders.shift;
  if ((s.family === 'steeringCode' || s.family === 'unreadCode') && s.skipped.includes('gauge')) {
    return s.family === 'steeringCode' ? '不用重启找报码。若转向异常，请安全停车并联系救援。' : '记不住代码也可以，先从你见到的变化说起。';
  }
  if (s.family === 'rotation' && o.parked === '已停稳') {
    const report = o.motion ? '你提到' + o.motion + '。' : '';
    return '车已停稳，转动部件仍有卷入风险。按本机规程安全停机，防止意外启动。不要靠近传动轴或刀具，也不要重新接合试转。' +
      report + (o.speed === '发动机转速未明显变化' ? '当时发动机转速没变，报修时请专业人员重点核对动力输出和农具传动。'
        : o.speed === '发动机转速同时下降' ? '当时发动机也掉转速，请专业人员一起核对发动机出力和农具负载。'
        : '请专业人员核对转动部位。若当时挂着农具，报修时说明农具类型和转停情况。');
  }
  if (s.family === 'rotation' && o.motion) return '你提到' + o.motion + '。' + reminders.rotation;
  if (s.family === 'unidentified' && o.assembly === '组装情况待核实') return '先停用，核实整机来历和安全状态。价格或厂家规模不能判断车辆是否合法。只说已经知道的情况。';
  if (s.family === 'unidentified' && o.assembly) return '先停用并核实来历、登记和安全状态。非法拼装的拖拉机禁止使用。只按已有情况描述，不用发动或试车。';
  if (s.family === 'lift' && o.symptom === '耕深调节异常') {
    return '先区分入土深浅不稳定和调节没有响应。不要据此认定液压泵损坏，人要远离悬起的农具和连杆。';
  }
  if (s.family === 'lift' && o.motion === '升起后自行下沉' && o.when === '熄火后下沉') {
    return '停机后农具也可能下降。远离农具下方和连杆夹挤区，请维修人员核对位置保持情况，不要靠近托举或拆管。';
  }
  if (s.family === 'lift' && o.motion) {
    const focus = o.motion === '升起后自行下沉' ? '重点是农具升起后保持不住位置。'
      : o.motion === '空载能提升，带载提升异常' ? '请把负荷变化告诉维修人员，不用加挂农具试验。'
      : o.motion === '提升缓慢' ? '可以按提升速度异常向维修人员报修。'
      : o.motion === '完全不动' ? '报修时说明升降装置完全没有动作。' : '请按实际看到的升降表现报修。';
    return focus + '请远离悬起的农具和连杆，不要站到下面查看。';
  }
  if (s.family === 'unreadCode' && (o.gauge || o.where === '仪表上有数字')) {
    return '先分清是普通读数还是报警码。只凭数字不能锁定故障，不用为看清显示重新启动。';
  }
  if (s.family === 'power' && o.motion === '车不往前走' && (o.speed === '发动机转得快' || o.speed === '转速能升高') && !o.grip) {
    return '先安全停机。要分清是车轮在地面上打滑，还是动力没传到车轮。单凭发动机转速还不能判断离合器损坏，不用挂挡重试。';
  }
  if (s.family === 'start' && (o.starter === '起动方式未明' || s.skipped.includes('starter'))) return '只记下当时的起动表现。不同起动装置的检查方法不同，不用反复起动。';
  if (s.family === 'start' && o.starter === '拉绳起动') return '先别反复拉绳，更不要把绳子缠在手上。按实际起动装置和发动机型号请专业人员核查。';
  if (s.family === 'start' && o.starter === '手摇起动') return '先别反复摇车。手摇起动有反转伤手风险，不要靠溜坡、明火加热或向进气口灌油助起动。请专业人员按实际发动机核查。';
  if (s.family === 'start' && (o.crank === '响了一声，随后没动静' || o.crank === '只听到响声，没看到转动') && o.gauge === '灯光变暗') {
    return '把起动声和灯光同时变化的情况告诉维修人员，请优先核对起动供电。先不要反复打火、搭线或短接端子。';
  }
  if (s.family === 'unclear' && o.motion === '车起不来') return '先分清是起动还是行驶的问题。';
  if (s.family === 'start' && o.crank === '马达能转但未着火') {
    return '马达有转声，并不代表它已经带动发动机。';
  }
  if (s.family === 'start' && o.crank) {
    const focus = o.crank === '马达能带着发动机转' ? '先确认上次起动时，发动机有没有着过火。'
      : o.crank.includes('能转') ? '报修时说清“马达在转，发动机没着火”。'
      : o.crank.includes('待确认') ? '听到一声响还不能确定马达转没转。' : '请把上次拧钥匙时马达的表现告诉维修人员。';
    return focus + '不用再次试启动。';
  }
  return reminders[s.family];
}

export function fieldReply(s: FieldReport): DiagnosticReply {
  const q = next(s);
  const o = s.observed;
  const facts = [o.assembly, (o.starter === '手摇起动' || o.starter === '拉绳起动') && o.starter, o.layout, o.wheel, o.pair, o.side, o.mark, o.implement === '车后升降部分' || o.implement === '后悬挂农具' && o.where === '车后' ? undefined : o.where, (s.family === 'lift' || s.family === 'noise' || s.family === 'consumption') && o.symptom, o.gauge, o.implement, o.tool,
    o.when === '冷车能提升，热车时抬不动' && o.motion === '无法提升' ? undefined : o.motion, o.crank, o.when, o.speed, o.engineSound, o.grip, o.exhaust, o.liquid, o.load && o.motion !== '空载能提升，带载提升异常' && o.load, o.other, o.measure, o.warning, o.change, o.parked];
  const report = [...new Set(facts.filter(Boolean))].join('，');
  const branch = s.precaution === 'leftArea' ?
    '人离开后仍要保持安全距离，不要返回车辆下方或夹挤区。按本机应急规程确认车辆和农具停稳，防止误启动。未经专业人员排除危险，不要动车或操作升降。若有人受伤或仍被困，立即呼叫专业救援。' :
    s.precaution === 'beneath' ?
    '提醒下方人员立即撤离车辆下方和农具夹挤区，旁人保持安全距离。不要启动或移动车辆、操作升降、用手托扶或松油管。按本机应急规程安全停机并防止误动作。若有人被困、受伤或无法安全撤离，立即呼叫专业救援。' :
    s.precaution === 'touch' ?
      '不要伸手靠近漏点。高压油能穿透皮肤，即使戴着手套也不能用手探漏、堵漏或擦拭。先远离泄漏处并提醒旁人避开，按本机规程安全停机，交给专业人员处理。若油液可能已射入皮肤，即使伤口很小也应立即急诊，说明可能是高压液体注射伤。' :
      contrastAdvice(s) ?? focusAdvice(s);
  let understanding = report && !fieldDanger(s) ? '你提到' + report + '。' + branch : branch;
  if (s.noiseTableRequest) {
    understanding = '只知道有异响，还不能对应到手册里的一行。先确认声源或出现时机，再按机型查表，才能列出原因。不要为听声音再开车或靠近运动部件。';
  }
  if (o.assembly && s.family !== 'unidentified') {
    const caution = o.assembly === '组装情况待核实' ? '请先停用，核实整机来历和安全状态。' : '组装车安全状态未确认前请先停用。';
    understanding = fieldDanger(s) ? understanding + caution : caution + understanding.replace('先停用，远离', '远离');
  }
  if (s.family === 'stall' && o.when === '犁作业时熄火') {
    understanding += (o.load === '空载正常' ? '请把空车正常、放犁后熄火这两个情况一起告诉维修人员。' : '报修时说明是在带犁作业时熄火。') +
      '不要为判断负荷重新挂犁试车。';
  }
  if (s.family === 'tyreSize' && !q) {
    if (!o.mark) understanding += '待有胎侧标记或完整机型后再核对。';
    else if (o.measure === '核对胎压') understanding += '请让轮胎服务人员按实际轮胎、轮辋、载荷和用途核对厂家的压力表。';
  } else if (s.family === 'smokeTerm' && !q) understanding = '如果只查手册，可以直接贴那句话，我会按上下文解释。';
  else if (!q && !s.purpose && !fieldDanger(s) && s.family !== 'starterType' && s.family !== 'oilAmount') understanding += '先不追问了。以后有报警原文、已有照片或完整机型时，可以接着核对手册。';
  return {
    topic: observedTerms(s) || '异常表现', understanding, supportLevel: 'none', causes: [],
    suggestions: fieldDanger(s) && s.family !== 'shock' && s.family !== 'rescueQuestion' && s.family !== 'injury' && s.family !== 'casualty' && s.family !== 'acid' && s.family !== 'crushQuestion' && s.family !== 'crush' && s.family !== 'starterRunOn' && s.family !== 'entrapment' ? [{
      text: s.family === 'rotation' ? '不要自行拆检、调压或解除安全联锁。' : '停止危险作业，不安排试车、拆检或调压。',
      kind: 'professional', priority: 0, evidenceIds: [],
    }] : [],
    questions: q ? [{ text: q.text, options: q.options }] : [],
    sourceNote: s.family === 'smokeTerm' ? '通用词义，尚未定位原文。' : fieldDanger(s) ? '现场安全提示，未判定具体故障。' : '依据你的现场描述。',
  };
}

/** A device switch is still a rejected request. Do not attach the report to
 * the old record, consult old evidence, or reflect the incoming free text. */
export function deviceChangeNotice(current: string, separation: string) {
  const report = observeTurn(undefined, current);
  return report && fieldDanger(report) ? reminders[report.family] + '\n\n' + separation : separation;
}
