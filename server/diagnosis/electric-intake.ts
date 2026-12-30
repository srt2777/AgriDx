import { anatomy } from '../../shared/section-links';
import { electricArticle, electricEntries } from '../../shared/service-topics';
import type { DiagnosticReply } from '../../shared/diagnosis';
import { changesMachine } from '../../shared/machine-change';
import type { DiagnosticContext, DiagnosticHistoryMessage } from '../knowledge/conversation';
import { archiveModelKey, canonicalBrand, resolveScope } from '../knowledge/scope';
import { hasIndexedReference, referenceVerification } from '../knowledge/evidence';
import type { KnowledgeChunk } from '../knowledge/types';
import { electricalArcing, electricalOdour, reportedExit, reportedShock } from './operator-risk';
import { approaching, chargingHazard, correctedCode, displayReading, emergencyUpdate, motionContinues, someoneAhead, stopReport } from './electric-report';

/** A report about propulsion is not evidence for a particular component.
 * Keep observations local and scoped. The two HH records document a public
 * demonstration only. Neither is a service procedure or pinout. */
export interface ElectricIntake {
  reply: DiagnosticReply;
  risk: boolean;
  /** A reported failure of motion control, distinct from steering effort. */
  motionAlert?: boolean;
  lookup?: 'profile' | 'limits';
}

type Signal = '定位' | '通信' | '避障' | '轨迹' | '信号';
type Incident = '报码' | '行驶' | '上电' | '充电' | '信号';
type Display = '屏幕亮' | '屏幕黑' | '没看清';
interface Notes {
  incident?: Incident;
  signal?: Signal;
  display?: Display;
  parked?: boolean;
  stopUnknown?: boolean;
  moving?: boolean;
  warning?: '有报警' | '未见报警' | '没有记录';
  charger?: '车端' | '充电设备' | '控制终端';
  unreadable?: boolean;
  code?: string;
  withdrawn?: boolean;
  person?: boolean;
  bypass?: boolean;
  obstruction?: boolean;
  autonomous?: boolean;
  uncertain?: boolean;
  liveRisk?: boolean;
  fire?: boolean;
  damage?: boolean;
  shock?: boolean;
  connecting?: boolean;
}

const uncertain = /不[大太]?(?:清楚|知道|确定|记得)|(?:没|未)(?:看清|注意|留意|记住|拍照|记录)|(?:说|看|记|听)不[清准]|不晓得|想不起来|不敢确定|无法确认|不敢肯定/;
const drive = /不(?:肯|会|能)?走|不(?:会|能)?动|开不动|走不了|没(?:有)?动力|没(?:有)?劲|挂[上了]?挡.{0,4}不动|不出力|走着走着.{0,3}停|走不动|不响应|没反应|没动静/;
const power = /打不[着燃]|启动不了|起动不了|(?:起|启|开)不[了来动]|开不了机|上不[了去]电|(?:无法|不|没法|不能)(?:上电|开机|[启起]动)|没电了|不通电|黑屏|全黑/;
const charge = /充不(?:上|进|满|了)|(?:不|无法|没法|不能|拒绝)充电|充电.{0,6}(?:故障|停了|异常|失败|报[警错]|中断|没反应|老停|断了)|充着充着.{0,4}停/;
const inPath = /(?:我|人|自己|直接|让.{0,3}人)?.{0,2}(?:站|跑|走|挡|蹲|拦)(?:一会|一?下|到|在|去|到车|在车|车子?|它)?(?:正?前面|前头|前边|车前|跟前|前方|路中间|车头)|(?:站人|人站|拿人|用人|真人|我自己|我去).{0,4}(?:试试?避障|挡一下|拦车|拦一下|测试避障)/;
const riskyAction = /(?:手|直接)?(?:摸|去碰|触碰|碰|碰触|抓|捏)(?:一?下|到)?.{0,5}(?:电缆|电线|端子|插头|插座|充电枪|充电口|电池|触电|带电)|(?:电池|电瓶|电缆|接线端子|线束|充电枪|高压|充电线).{0,14}(?:用手|手去|直接)(?:摸|碰|触碰|捏)|搭电|跨接|短(?:接|路)|跳接|强制(?:行驶|[启起]动|上电|充电)|(?:绕过|屏蔽|解除|旁路|拔掉|关闭).{0,6}(?:联锁|互锁|急停|保护|感应|雷达|避障)|(?:拆|撬|打开|拆开|摸|拔|测|量|接线).{0,6}(?:电池|电瓶|电机|电压|电流|接头|高压|插头|插座|线束|控制器|电路板)|(?:高压|电池|电瓶|控制器|电路板|电机|充电枪|插头).{0,6}(?:拆|撬|打开|拔|短接|实测|接线怎么接)|带电操作|(?:拿|用|接|找)(?:个|了个)?万用表.{0,6}(?:量|测|查|碰)|高压.{0,8}(?:怎么测|测量|用表|万用表|查线|测一下)/;
const electricSpecs = /(?:电池|电机|高压|电瓶|直流|充电|电源|额定).{0,9}(?:几|多[大少]|参数|规格|[型编]号|电压|安[时培]|伏|容量|接线|匹配)|多少伏|电压|接线图|线束图|接地脚|引脚|针脚|引线|电路图|哪一?个脚|电路板|电控板|[pP][cC][bB]|插头定义|怎么充电|怎么接线|充电流程|充电器.{0,4}(?:通用|能用|能不能用)/;
const profile = /^(?:(?:国科)?鸿鹄|honghu)?t-?70(?:拖拉机)?[呢吗?？。！!]*$|t-?70(?:这款车|这台车|拖拉机)?(?:介绍一下|介绍介绍|怎么样|有啥用|说明一下)[。?？!！]*$|知道这(?:款|台)车|(?:介绍|了解|说说).{0,8}(?:这车|这台|这款|鸿鹄|t-?70)|什么(?:样的)?(?:车|拖拉机)|(?:是|用的).{0,3}(?:电动|柴油|无人驾驶|纯电).{0,3}[吗?？]|(?:功能|能做什么|有什么特点|有什么用|有什么资料|什么来源)/i;
const excluded = /大疆|无人机|飞机|飞行器|植保机|航拍|起飞|轿车|皮卡|越野车|启辰|奔腾|手机型号|dji/i;

function signalOf(text: string): Signal | undefined {
  if (/(?:报|显示|说|检测到|提示).{0,7}障碍物|障碍物.{0,5}(?:报警|误报|提示)/.test(text) &&
      !/(?:没(?:有)?|未)(?:报|显示|说|检测到|提示)(?:有)?障碍物|没有障碍物报警/.test(text)) return '避障';
  const positive = text
    .replace(/(?:没(?:有)?|并未|不是|并非)(?:失联|断联|掉线|偏航|走偏|跑偏|丢星|断开|失控|(?:丢失|丢了)定位|(?:定位|避障|通信)(?:丢失|失效|异常|故障|丢了|有问题))/g, '')
    .replace(/(?:定位|信号|遥控|通信|避障|通讯)(?:都|也|很)?(?:正常|没(?:有)?问题|没丢|没断)/g, '');
  if (/避障.{0,5}(?:失[灵效]|故障|没反应|失去|异常|不工作|报错|报警|出错|坏)|(?:不|没|无法|不能)(?:能|会|自动)?避障|(?:识别不[到出]|没识别|撞上).{0,4}(?:人|障碍)|(?:雷达|传感器).{0,4}(?:失效|异常|故障)/.test(positive)) return '避障';
  if (/定位.{0,5}(?:丢|不[准稳]|没[了有]|失[效败]|\bfix\b|漂|飘|断了|掉|跳|故障|异常|不行|未就绪|失锁)|(?:无|没|丢[了失]?|失去|不能|无法|未|不)(?:有|了)?定位|(?:定不[上住]|丢星|搜不到星|没星|卫星少)|(?:rtk|gnss|gps|差分).{0,6}(?:断|丢|没|失|异常|飘|不[稳准]|无解|故障|不固定)/i.test(positive)) return '定位';
  if (/失联|断联|掉线|离线|连不上|失去连接|连接中断|(?:遥控|通讯|通信|远控|终端|链路).{0,6}(?:断|失[灵效]|失去|中断|没反应|无信号|不通|不听|没信号|故障|异常)|遥控不了|不受控/.test(positive)) return '通信';
  if (/跑偏|偏航|走偏|偏离|跑歪|乱跑|跑出(?:去|来)|走歪|走不直|不按路线/.test(positive)) return '轨迹';
  if (/急停(?:了|啦|故障|失效|失灵|不[起管]用|不响应|按了|没[有反]用|没反应)|突然停车|自己停了|失控|没(?:有)?信号|信号.{0,4}(?:丢|不好|中断|没了|断[了开]|弱|不稳)|断信号|无信号|失去信号/.test(positive)) return '信号';
}

function observe(n: Notes, text: string): Notes {
  const clean = text.replace(/(?:没(?:有)?|并未|无|未)(?:发现|见|发生|出现|明显)?(?:受损|撞击|损坏|破损|变形|发热|过热|发烫|烫|进水|漏液|鼓包|漏电|打火花|裂纹|绝缘故障|高压报警)/g, '')
    .replace(/(?:不|从未)(?:热|发热|发烫|烫手|烫|冒火花)/g, '')
    .replace(/(?:没有|没|并未|不是|并非)(?:发生|出现|发现|在)?(?:触电|漏电|冒烟|起火|鼓包|进水|漏液|烫手|发烫|起火|打火花|受伤|充不上电|不走|不动|打不着)/g, '');
  const obstruction = inPath.test(clean) && !/禁止|严禁|不要|不能让|没人站|没有人站|没人挡|不站|不会站|不去站/.test(clean);
  const person = someoneAhead(clean);
  const signal = signalOf(clean) ?? (obstruction || person ? n.signal ?? '避障' : undefined);
  if (obstruction) n.obstruction = true;
  if (n.person && reportedExit(text)) n.person = false;
  if (person) n.person = true;
  if (n.signal === '避障' && /关掉|先关|短接|绕过|停用雷达|屏蔽|关闭|解除/.test(clean)) n.bypass = true;
  const moving = motionContinues(clean);
  const other = /另(?:外|一|个)|换个话题|换个问题|说错了|其实是/.test(text);
  if (other && !n.liveRisk && !n.signal) n = {};
  const reading = displayReading(clean, !!(n.code || n.withdrawn || n.unreadable));
  const chargeIssue = charge.test(clean) || !!reading && /充电/.test(clean);
  const problem = signal ? '信号' : chargeIssue ? '充电' : power.test(clean) ? '上电' : drive.test(clean) ? '行驶' : undefined;
  if (signal || approaching(clean) || moving && /自己|失控|停不|冲出|刹不住/.test(clean)) {
    // A new loss of control invalidates a previous parked state.
    if (!n.signal || moving) n.parked = undefined;
    n.signal = signal ?? '轨迹';
    n.incident = '信号';
  } else if (!n.signal && problem && (!n.incident || n.incident === '报码' || chargeIssue || other)) {
    if (chargeIssue && n.incident && n.incident !== '充电') {
      n.warning = undefined;
      n.display = undefined;
    }
    n.incident = problem;
  }
  const shock = reportedShock(clean);
  const equipment = chargingHazard(text, n.incident === '充电');
  if (equipment === 'smoke') n.fire = true;
  const spark = /(?:^|t-?70|车上|车身|里面|下面|底下|那儿|那里|刚才|现在|刚刚)(?:刚才|现在|刚刚|一直|还有|突然|在)?(?:有|冒|闪|嘣|蹿|打|出了)(?:点|小|着|电)?火花(?!塞)/i.test(clean) && !/比如|举例|手册|演练|假如|如果/.test(clean);
  const damage = spark || !!equipment || electricalArcing(clean) || electricalOdour(clean) || /(?:^|T-?70|整车|车子?|机具|电气系统|电池仓|车身)(?:被淹|进水|泡水|水淹|浸水)(?!吗|[?？]|报警灯图标)/i.test(clean) || /漏电|绝缘(?:报警|故障|异常|失效)|高压(?:故障|异常|报警)|电弧|打火花|电池.{0,5}(?:撞|裂|损坏|破损|受损|过热|漏|鼓|进水|泡水|烫|变形|发热)|(?:电机|插头|电线|电缆|电控|接头|线束|充电口|充电枪).{0,5}(?:露铜|烫|烧|发热|破[损皮]|泡水|冒火花|进水|带电)|泡水了|进水了|鼓包|漏液/.test(clean);
  const action = riskyAction.test(clean);
  if (damage || shock || action) {
    n.liveRisk = true;
    if (shock) n.shock = true;
    if (damage) n.damage = true;
    if (action) n.connecting = true;
  }
  if (reading && !reading.withdrawn && !n.incident) n.incident = '报码';
  if (!n.incident && !n.liveRisk) return n;
  if (moving && (n.signal || n.liveRisk)) {
    n.parked = false;
    n.stopUnknown = false;
    n.moving = true;
  } else if (n.signal || n.liveRisk) {
    const state = stopReport(text);
    if (state === 'confirmed') {
      n.parked = true;
      n.stopUnknown = false;
      n.moving = false;
    } else if (state === 'unknown') {
      n.parked = undefined;
      n.stopUnknown = true;
    }
  }
  if (/自动|无人[驾作]|自己开的|自己走的/.test(clean)) n.autonomous = true;
  if (/屏|仪表|终端|显示|(?:那个|这个|车上[的]?|看)表(?:也|还|都)?(?:没|不|亮)/.test(clean)) {
    if (/黑屏|全黑|不亮|没亮|没显示|黑了|灭了|没有显示|没反应/.test(clean)) n.display = '屏幕黑';
    else if (/亮|有显示|显示正常/.test(clean)) n.display = '屏幕亮';
  }
  if (n.incident === '充电' || n.incident === '报码' || n.code || reading) {
    const station = /充电(?:器|设备|机|桩|枪)(?:端|上|在|这边|那边)?(?:报|亮|显|提|红|故障|出错|端|上|屏|$)|充电设备端/.test(clean);
    const vehicle = /车(?:端|上|载|机)(?:报|亮|显|提|红|故障|出错|的|表|屏|$)|仪表(?:上|盘)?(?:显示|提示|报|故障|$)/.test(clean);
    const control = /(?:控制终端|手机端|遥控器)(?:上|报|亮|显|提|红|故障|出错|的|$)/.test(clean);
    const from = /^(?:不是|并非)(?:车屏|车端|车上|仪表|充电机|充电器|充电桩|充电设备|控制终端)(?:上|的|屏幕|端|显示的){0,3}[，,]?(?:而是|是在|是)(车屏|车端|车上|仪表|充电机|充电器|充电桩|充电设备|控制终端)(?:上|的|屏幕|端|显示的){0,3}[。.]?$/.exec(clean)?.[1];
    if (from) n.charger = from.startsWith('充电') ? '充电设备' : from === '控制终端' ? '控制终端' : '车端';
    else if (Number(station) + Number(vehicle) + Number(control) > 1 ||
        /不是(?:车上|车端|车屏|充电|仪表|遥控|控制终端)|不确定|可能|好像|记不清|没看清|没看准|[?？]/.test(clean)) n.charger = undefined;
    else if (station) n.charger = '充电设备';
    else if (vehicle) n.charger = '车端';
    else if (control) n.charger = '控制终端';
  }
  if (reading) {
    n.code = reading.code;
    n.withdrawn = !!reading.withdrawn;
    n.unreadable = !reading.code && !reading.withdrawn;
    if (n.code) n.uncertain = false;
    if (!n.withdrawn) n.warning = '有报警';
  }
  if (/没(?:有)?(?:报[警错]|报码|提示|亮灯|报警声)|未见报警|没提示/.test(clean) || n.display && /没(?:有)?声音/.test(clean)) n.warning = '未见报警';
  else if (/报警|报错|报码|故障灯|红灯|有提示|有故障码/.test(clean)) n.warning = '有报警';
  if (uncertain.test(clean) || /说不好/.test(clean)) {
    if (!n.display) n.display = '没看清';
    else n.warning = '没有记录';
    n.uncertain = true;
  }
  return n;
}

function ask(text: string, ...options: string[]) {
  return { text, ...(options.length ? { options } : {}) };
}

function make(topic: string, understanding: string, question?: DiagnosticReply['questions'][number],
  risk = false, lookup?: ElectricIntake['lookup']): ElectricIntake {
  return { risk, lookup, reply: { topic, understanding, causes: [], suggestions: [], supportLevel: 'none',
    questions: question ? [question] : [], sourceNote: risk ? '现场安全提示，按实机应急规程处理。' : '仅根据描述区分现象，未作部件判定。' } };
}

const restart = /能走|能动|能跑|再走|再跑|还能|能不能|能否|能开|能再|能用|能干活|接着干|可以|继续|重[启新开]|开回|怎么恢复|试一?下|试车|复工|再[开启用试]|[启起]动|开机/;
function safety(n: Notes, current: string): ElectricIntake {
  const clear = (n.person && !n.liveRisk ? '' : '提醒周围人员撤离车辆和机具可能经过的区域。') +
    '不要追车、拦车或靠近车轮。';
  const stopWork = '停止作业。能在安全位置操作时，按本机应急规程停机。';
  if (n.liveRisk) {
    const people = n.shock && /拉|扶|拽|拖|挪|移开|救他|救她|抱|碰他|碰她/.test(current) ?
      '不要直接拉人或触碰伤者。立即拨打当地急救和消防电话，说明有人触电。电源未由专业人员确认隔离前，切勿接触伤者、设备或积水。' : n.shock ? '立即拨打急救和消防电话，告知有触电风险。电源未由专业人员确认隔离前，切勿接触伤者、设备或积水。' : '';
    const action = n.connecting ? '不要搭电、短接、拆插接头或绕过保护。' +
      (/手|摸|触碰|去碰/.test(current) && !n.shock ? '不要用手触碰电缆、接头或端子。' : '') : '';
    const area = n.fire ? '立即远离设备和烟雾，提醒旁人撤离。从安全位置立即联系当地消防救援。不要靠近、开盖、插拔接头或泼水。' : n.damage || n.shock ? '远离设备和积水，提醒旁人撤离。若有烟火、异味或持续升温，立即报警。' :
      '停机后也可能带电，请让具备相应资质的人员按实机资料处理。';
    return make('电气安全', people + action + (n.signal || n.moving ? clear : '') +
      (n.shock ? '' : stopWork) + area + (n.damage && !n.shock ? '不要触碰、充电或重新上电。' : ''), undefined, true);
  }
  const resume = restart.test(current);
  const opening = n.person ? '立即提醒前方人员从侧面远离车辆和机具的行进路线。' +
    (n.parked ? '保持停机，人员未撤离前不要操作。' : '') :
    n.bypass ? '不要关闭、绕过避障保护或试车。' : n.obstruction ? '不要站到车前或用人测试避障。立即离开车辆行驶路线。' +
    (n.parked ? '保持停机，不要试车。' : '') :
    resume ? '先别恢复作业，也不要试车。' : '';
  const uncertainMotion = n.stopUnknown ? '按车或机具仍可能移动处理，不要靠近确认。' : '';
  const label = n.signal === '轨迹' ? '轨迹偏离' : n.signal + '异常';
  if (!n.parked) return make(label, opening + uncertainMotion + clear + stopWork + '不能确认车辆受控时，立即联系现场负责人，有人身危险就报警。',
    n.moving || n.stopUnknown || n.uncertain || resume || n.person || n.bypass ? undefined : ask('从安全位置看，车和机具都已停稳了吗？', '车和机具都停稳了', '还在动', '无法确认是否停稳'), true);
  const advice = n.signal === '定位' ? '把定位报警原文、出现时间和当时的作业模式一起交给售后。仅凭定位丢失，无法认定是天线故障。' :
    n.signal === '通信' ? '把失联前的最后一条提示、当时使用的终端和失联时间交给售后。重新连上也不能证明车辆已受控。' :
    n.signal === '避障' ? '保留原有的报警或影像，记录当时的障碍物和能见度。' + (n.obstruction ? '' : '不要让人站到车前测试。') :
    n.signal === '轨迹' ? '记录偏离前是在按路线自动作业还是在手动操控，以及已有的报警原文，交给售后。不要靠试车复现。' :
    '“没信号”可能指定位或控制端通信。保留当时已有的提示，交给售后核对。';
  return make(label, (opening || '保持停机，远离机具，不要重新启动。') + advice,
    n.signal === '信号' && !n.uncertain && !resume ? ask('之前屏幕上更接近哪种提示？', '定位丢失', '遥控连接中断', '没看清') : undefined, true);
}

function codeIntake(n: Notes, text: string): ElectricIntake {
  const hold = /消[除掉码]|清[掉除码]|复位|重启|再开|接着|还能|干活|复工|继续|试试/.test(text) ?
    '先别清码、复位或恢复作业。' : '';
  if (n.withdrawn) return make('核对报警原文', hold + '原报码已撤回。只按已有照片或记录核对，不要为读码重新通电。');
  const lead = n.code ? (n.charger ?? '') + '报码 ' + n.code + ' 的含义要按报错设备的型号和版本查原厂码表。' :
    '先核对报警原文。若有多个可能的报码，请分开核对，不凭记忆选取。';
  const note = n.uncertain || n.unreadable ? '没看清就不要重新通电复现。把已有的提示、照片和发生时的工况交给售后。' :
    n.charger ? '保留这一端的完整提示和出现时间，请售后核对。不要通过重新上电试车。' :
      '先区分报错的是哪一端，保留完整提示，不用重新上电。';
  return make('核对报警原文', hold + lead + note, n.uncertain || n.unreadable || n.charger ? undefined :
    ask('这条提示是在哪里看到的？', '车端', '控制终端', '充电设备端', '没看清'));
}

function symptom(n: Notes, current: string): ElectricIntake {
  const incident = n.incident;
  const hazard = '保持停机，不要反复上电、搭电或拆接线束。';
  if (incident === '报码') return codeIntake(n, current);
  if (incident === '充电') {
    const advice = '暂停充电。若接头发热、破损或有异味，远离设备，不要触碰或自行插拔。';
    const lead = n.charger ? '把' + n.charger + '的完整提示、充电设备型号和中断时间交给售后。' :
      n.uncertain ? '没有记录就先不复现，报修时说明是刚接上就失败，还是充了一会儿才中断。' :
      n.warning === '有报警' && !n.code && !n.withdrawn && !n.unreadable ? '报警灯本身不能定位故障。' : '';
    const code = n.code ? '记录的报码是 ' + n.code + '，需按报错设备的型号和版本核对含义。' :
      n.withdrawn ? '先前的报码已撤回。请按已有照片核对原文，不要重新通电复现。' :
      n.unreadable ? '先保留已有照片，按每条提示和出现顺序分别核对，先不认定单个报码。' : '';
    const battery = /电池|电瓶/.test(current) ? '仅凭充不上电不能判定电池损坏。' : '';
    return make('充电异常', advice + battery + code + lead, n.uncertain || n.charger || n.unreadable || n.withdrawn ? undefined :
      ask('当时的提示出现在哪里？', '车端', '充电设备端', '没看清'));
  }
  const title = incident === '上电' ? '上电无响应' : '车辆不走';
  if (n.withdrawn) return make(title, '先前的报码已撤回。请用原有照片或记录核对完整提示，不要为了读取报码重新上电。' + hazard);
  if (n.code) {
    const hold = /接着|重启|清码|继续|能开|能用|能走|干活|消掉|复位/.test(current)
      ? '先别清码或恢复作业。' : '';
    const origin = n.charger ? n.charger + '的' : '';
    return make(title, hold + '保留' + origin + '报码 ' + n.code + ' 和当时的完整提示。请售后按报错终端的型号及版本核对码表。' + hazard,
      n.charger || n.uncertain ? undefined : ask('当时是在哪一端看到这个码的？', '车端', '控制终端', '充电设备端', '没看清'));
  }
  if (!n.display && !n.warning) return make(title, '先分清整车有没有上电迹象，还是有显示却无法行驶。' + hazard,
    ask('回想刚才，仪表或控制终端有显示吗？', '屏幕还亮着', '屏幕没亮', '没看清'));
  if (n.display === '屏幕黑') return make(title, '仪表没亮，先按上电或显示异常报修。黑屏本身不能证明电池没电。' + hazard,
    !n.warning && !n.uncertain ? ask('当时还有其他指示灯或报警声吗？', '有报警声', '没亮灯，也没听到报警声', '没留意') : undefined);
  if (n.warning === '有报警') return make(title, '先看报警原文，它比单凭“不走”更能区分定位、通信和电驱问题。不要为找报码重新开机。',
    n.uncertain ? undefined : ask('已有照片或记录里，完整的提示是什么？', '定位丢失', '遥控连接中断', '没有记录'));
  if (n.warning || n.uncertain || n.autonomous) {
    const lead = n.autonomous ? '保留当时的任务记录和终端提示，请售后核对自动作业状态与行驶许可。' :
      '把是否有显示、当时的作业模式和最后一次正常运行的时间交给售后。没有记录也不用重试。';
    return make(title, lead + '不要自行解除保护或联锁。');
  }
  return make(title, '屏幕还亮，说明显示端当时有电，不能据此确认车辆允许行驶。先看停下前有没有提示，不用重新上电。',
    ask('之前有报警或提示吗？', '定位丢失', '遥控连接中断', '有报警', '没提示', '没看清'));
}

// A question about the cause, a diagram or the next safe action is not
// an all-clear. Limit this to the current emergency and a short follow-up.
function hazardFollowUp(text: string) {
  return text.length <= 64 && /(?:[gG][pP][sS]|天线|避障|定位|遥控|失联|雷达|传感器|充电枪|充电桩|机具|剖面图?|剖图|结构图|图示|有图|看个图|示意图|长什么样|长啥样|接线|故障|我该|咋整|咋弄|看不懂|怎么回事|什么原因|啥原因|怎么修|咋修|啥毛病|为什么|坏了|不敢|还敢|我能|要不要|怎么办|接下来|开走|上去|下去|靠近|远离|看一眼|可以吗|再试|试试看)/.test(text);
}
const idle = /^(?:补充[：:])?(?:是的?|嗯|对|就是|国科)?(?:国科)?(?:鸿鹄|honghu)?(?:t-?70)?(?:电动(?:的|拖拉机)?|拖拉机)?[，。.!！]*$/i;
const follow = /屏|仪表|那个表|车上|充电桩|遥控器|代码|清码|消码|消掉|哪个码|这个码|接着开|这个表|看表|表也|显示|报警|报码|故障码|电池|电瓶|避障|通信|失联|重新|再[启起]动|再开|再用|能[启起]动|能复工|接着干|能接着|能走|敢走|能动|试一?试|试车|行不行|再干|还有危险|恢复了|没事了|故障灯|提示|灯亮|亮灯|灯没|警报|终端|自动|手动|机具|作业|上电|开机|动静|没反应|充电|车端|停[下住稳好]|停机|停了|恢复|再试|还[能可]|怎么办|咋办|开回|继续|重启|重开|能再|能开|敢开|能用|开么|可以开|可以用|没[有]?冒烟|看不到|没[有]?记录|没[有]?听到|确认不了|无法确认|不敢确定|怎么[弄办]|没[有]?变化|现在好了|没有了|有图|看个图|剖面|结构图|示意图|样子|什么样|长啥样/;

/** Replay only contiguous, relevant user turns. Do not infer faults from
 * assistant options, diagnostic memory, or an arbitrary reference to "电动". */
export function electricIntake(history: readonly DiagnosticHistoryMessage[], context: DiagnosticContext): ElectricIntake | undefined {
  const { currentQuery, scope, clarificationNeeded } = context;
  if (clarificationNeeded || !scope.model || archiveModelKey(scope.model) !== 't70' ||
      scope.brand && canonicalBrand(scope.brand) !== '鸿鹄' ||
      scope.machineType && !/拖拉机|新能源|无人农机|tractor|electric|autonomous/i.test(scope.machineType) ||
      /农机大厅|gallery|KB-|HH-T70-|SRC-|已修好|问题已解决|(?:取消|暂停|结束|停止)诊断/i.test(currentQuery)) return;
  const resolved = resolveScope(context.query, scope);
  if (resolved.identityConflict || resolved.ambiguous || resolved.models.some(model => model !== 't70') ||
      resolved.brand && resolved.brand !== '鸿鹄') return;
  const brand = resolved.brand === '鸿鹄';
  // The request is bounded by the chat endpoint. A series of short updates
  // must not silently drop an unresolved hazard after eight user messages.
  const userTurns = history.slice(context.vehicleStart ?? 0).filter(m => m.role === 'user');
  let n: Notes = {};
  let outside = false;
  let specs = false;
  let loop = 0;
  for (const { content } of userTurns) {
    const text = content.normalize('NFKC').replace(/\s+/g, '').replace(/^补充[:：]/, '');
    if (changesMachine(text) || /(?:换|另).{0,3}(?:问题|话题|故障)|(?:已修好|取消诊断|问题已解决)|不是.{0,5}(?:鸿鹄|t-?70)/i.test(text)) {
      n = {}; specs = false; outside = false; loop = 0;
    }
    if (excluded.test(text)) outside = true;
    const correction = correctedCode(n.code, text);
    if (correction) {
      n.code = correction.code;
      n.withdrawn = !correction.code;
      n.unreadable = false;
      if (n.code) n.uncertain = false;
      loop++;
      continue;
    }
    const observed = observe({ ...n }, text);
    const known = observe({}, text);
    const chargingUpdate = n.incident === '充电' && /电缆|充电线|插头|接头|发热|发烫|烫手|冒烟|黑烟|白烟|火花(?!塞)|鼓包|漏液|熔化|异味|充电枪|枪头/.test(text);
    const recited = n.incident && (n.code || n.unreadable || n.withdrawn) && displayReading(text, true);
    const spec = electricSpecs.test(text);
    const update = (observed.liveRisk && !n.liveRisk) || (n.liveRisk || n.signal) &&
      (emergencyUpdate.test(text) || !!stopReport(text) || hazardFollowUp(text));
    if (!known.incident && !known.liveRisk && !recited && !update && !chargingUpdate && !spec && !idle.test(text) && !follow.test(text) &&
        !uncertain.test(text) && !motionContinues(text)) {
      n = {}; specs = false; loop = 0;
      continue;
    }
    if (spec) specs = true;
    n = observed;
    loop++;
  }
  if (outside) return;
  const current = currentQuery.replace(/\s+/g, '');
  if (n.liveRisk || n.signal) {
    const alert = safety(n, current);
    alert.motionAlert = !!n.signal;
    // Leave an emergency response entirely free of exploration prompts.
    // A parked operator may revisit the equipment after the initial warning.
    if (brand && n.parked && !n.liveRisk && !n.obstruction && !n.person && !n.bypass && !n.moving &&
        !restart.test(current) && !/试|恢复/.test(current)) {
      if (n.signal === '定位') alert.reply.illustration = anatomy.position;
      if (n.signal === '避障') alert.reply.illustration = anatomy.obstacle;
    }
    return alert;
  }
  const controls = /急停|无人作业|遥控|自动作业|避障/.test(current) &&
    /怎么|如何|步骤|流程|控制|操作|开启|使用|设置|启动|监护|放手/.test(current);
  if (brand && !n.incident && !specs && !controls &&
      /^(?:我说的是|我是说|我的是|我的车是|是)?(?:国科)?鸿鹄(?:那个|那台|这台|的)?t-?(?:70|七[零〇])[,，]?(?:它|这台)?(?:是|就是)(?:纯)?电动的?[,，]?(?:不是|并非)柴油(?:机|的)?[。.]?$/i.test(current)) {
    return make('鸿鹄 T70', '按你说的电动车型来核对。', ask('你想问哪方面，还是已经发现了异常？',
      '上不了电', '充不进电', '有显示但不走', '定位不准'));
  }
  if (!specs && !controls && !n.incident && !profile.test(current)) return;
  if (!brand && scope.machineType !== '新能源农机') {
    return make('确认 T70 机型', (n.uncertain ? '没看清铭牌也不用靠近车辆。可以从现有购机资料核对厂家、型号和动力类型。' : '先确认是哪一款 T70，避免把不同动力系统的处理方法混用。') +
      (specs || n.incident ? '暂不要搭电、拆线或反复上电。' : ''),
      loop > 1 || n.uncertain ? undefined : ask('铭牌上写的是国科鸿鹄 T70 电动拖拉机吗？', '是国科鸿鹄 T70', '不是鸿鹄', '没看清'));
  }
  if (controls && !n.incident) return make('作业控制', '急停、遥控和避障的操作取决于实机配置和软件版本。请先核对厂家的操作规程，不要以示意图代替，也不要无人监护试车。', undefined, false, brand ? 'limits' : undefined);
  if (specs && (!n.incident || electricSpecs.test(current))) {
    const pin = /接线|线束|引脚|针脚|电路|电控板|PCB|插头|接地/i.test(current);
    const lead = pin ? '接线和针脚要匹配控制器件号、板卡版本和原厂接线图。展示剖面不能用来接线。' + (/电压|几伏|多少伏/.test(current) ? '电压请核对电池铭牌和随车资料。' : '') :
      '电压和充电规格要按这台车的电池铭牌、充电设备型号及原厂说明核对。';
    return make('电气资料核对', (n.incident ? '先保持停机，不要反复上电。' : '') + lead + '不要凭外观猜数值、带电测量或自行短接。', undefined, false, brand ? 'limits' : undefined);
  }
  if (n.incident) {
    const result = symptom(n, current);
    if (loop > 4) result.reply.questions = [];
    if (brand) result.reply.illustration = n.incident === '充电' ? anatomy.charge :
      n.incident === '上电' || n.display === '屏幕黑' ? anatomy.power :
      n.display === '屏幕亮' ? anatomy.drive : undefined;
    return result;
  }
  if (brand) return make('鸿鹄 T70', '要核对这台车的配置，请以实机铭牌、随车资料和控制终端版本为准。', undefined, false, 'profile');
}

export function electricEntryId(lookup: ElectricIntake['lookup']) {
  if (lookup) return electricEntries[lookup];
}

/** Require the original archive pair, review, version, locator and claim.
 * The operator's live status never comes from the article. */
export function electricReference(plan: ElectricIntake, rows: readonly KnowledgeChunk[]) {
  if (!plan.lookup) return;
  const profile = plan.lookup === 'profile';
  const matches = rows.filter(row => row.entryId === electricEntryId(plan.lookup) &&
    !row.trialSample && row.retrieval?.recall !== 'vector' &&
    row.sourceId === electricArticle.id && row.version === electricArticle.date &&
    row.brand === '鸿鹄' && row.model === 'T70' && row.applicability === 'matched' &&
    hasIndexedReference(row) && referenceVerification(row.status) === 'verified' &&
    row.locator === (profile ? electricArticle.profile : electricArticle.limits) &&
    (profile ? row.text.includes('国科鸿鹄生产的电动智能拖拉机，并介绍定位、规划和避障应用') :
      row.text.includes('尚未取得急停、失联、定位失效、电池高压')));
  if (matches.length !== 1) return;
  const [entry] = matches;
  const understanding = profile ?
    '国科鸿鹄 T70 是电动智能拖拉机。湖北省农业农村厅报道了它在定位、路径规划和避障方面的应用。这些功能不代表可以无人监护作业。' :
    (plan.reply.topic === '作业控制' ? '现有 T70 报道只介绍作业应用。' : '现有 T70 报道没有提供可用于维修的电气参数。') + plan.reply.understanding;
  const sourceNote = electricArticle.publisher + ' · ' + entry.version + ' · ' + entry.locator + ' ' + entry.entryId;
  return { entry, reply: { ...plan.reply, understanding, supportLevel: 'reference_only' as const, sourceNote } };
}
