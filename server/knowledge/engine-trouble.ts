import type { KnowledgeChunk } from './types';
import { archiveApplicability, type ResolvedScope } from './scope';
import { hasIndexedReference, referenceVerification } from './evidence';

// One cause can have several remedies, depending on the publication. Index
// only the view for that book. No symptoms, values or remedies are inferred
// from other models or copied into the index.
export const TROUBLE_LIMIT = 24;
const key = /^KB-JD-OM[A-Z]+\d+-(?:[A-Z]\d|\d{2}[A-Z]{3}\d{4})-ENGINE-([A-Z]+)-P\d+-\d{3}$/;
const chapters = /^(?:OMRE340554|OMSU31337|OMSJ23691|OMSJ15763|OMSJ11436|OMPY0146|OMSU48342|OMSJ13235|OMSU40378|OMP72191|OMSJ13644|OMRE317040|OMSJ14615|OMER441477|OMSJ10070)$/;
const tableRow = /^KB-JD-OM[A-Z]+\d+-OMV-TS-[A-Z0-9-]+-S\d{8}-T\d+-R\d+-C2$/;
export const isEngineRow = (c: KnowledgeChunk) => !!c.entryId && (c.entryId.includes('-ENGINE-') && key.test(c.entryId) ||
  c.entryId.includes('-OMV-TS-') && tableRow.test(c.entryId));
/** The source is a dated online chapter, with no separate printed issue. */
export function isElectronicEngineRow(c: KnowledgeChunk, number = c.requiredManualNumber) {
  return !!number && chapters.test(number) && !c.requiredManualIssue &&
    c.sourceId === 'SRC-JD-' + number + '-19-OMVIEW' && !!c.sourceUrl?.startsWith('https://manuals.deere.com/omview/' + number + '_19/') &&
    !!c.entryId && tableRow.test(c.entryId) && !!c.locator?.startsWith('电子手册第 ');
}
const fold = (s: string) => s.normalize('NFKC').toUpperCase().replace(/[\s,。?!、:]/g, '');
// The site needs a small routing vocabulary before downloading the right
// manual part. Only an exact, verified card for the question may answer.
const webTopics = new Set([
  '发动机难启动或打不着火、不好启动、打不着火、起动困难、发动机打不着、怎么都打不着、打不着',
  '打不着车、发动机难启动、发动机打不着火、启动困难、启动不了、发动机启动困难、起动不了',
  '打不着火了、打不起火来、发动机敲击异响、发动机敲缸、发动机哒哒响、发动机有敲击声、发动机运转不稳或频繁熄火',
  '干活老熄火、转速忽高忽低、发动机运转不稳、老是熄火、老熄火、经常熄火、发动机温度偏低',
  '发动机水温上不去、水温低、油门加到底转速仍上不去、给油转速上不去、油门踩到底转速也上不去、发动机动力不足、拖拉机没劲',
  '发动机没劲、没力气、带不动农具、动力不够、没劲、动力不足、爬坡没劲',
  '干活没劲、没劲儿、发动机无力、没劲了、机油压力低、机油压力太低、机油压力不足',
  '机油消耗过快、烧机油、机油少得快、机油耗得快、发动机过热、水温高、发动机开锅',
  '水温太高了、发动机发烫、过热、发动机水温高、油耗偏高、费油、油耗高',
  '柴油用得快、变速箱油过热、变速箱油温高、变速箱油发烫、IVT/AutoPowr变速箱外部通气口漏油、无级变速箱通气口漏油、出现变速箱警告',
  '变速箱报警、变速箱警告灯亮、变速箱油压低、变速箱压力不足、变速箱油压力低、换挡迟缓且方向盘沉、换挡慢方向重',
  '挂挡慢方向盘重、IVT/AutoPowre23或CommandQuad起步速度过快或过慢、起步太冲、起步过慢、TouchSet深度控制不正常、作业深度不对、深度控制失效',
  '钥匙接通发动机未启动时显示蓄电池电压低、未启动就报电压低、开钥匙电瓶电压低、发动机运转时电压符号亮并闪烁维修警示充电电压低、充电电压低报警、电压符号亮并闪烁维修警示充电电压过高、充电电压过高报警',
  '转向灯工作时侧控制台发出啾啾声、侧边控制台有啾啾声、蓄电池充不进电、电瓶充不上电、蓄电池充不上电、电池不充电、电瓶充不进电',
  '启动机不转、启动电机不转、起动机不工作、打火马达不转、钥匙拧了马达没动静、马达不转、启动机没反应',
  '启动机不工作、起动机不转、启动机转得慢、启动无力、起动机转得慢、马达转得慢、仅照明不工作',
  '灯不亮其他正常、只有车灯不工作、车上全部电器失效、全车没电、整车都没电、电器全部没反应、鼓风机运转异常',
  '驾驶室风机异常、鼓风机不能阻止驾驶室进灰、驾驶室进灰、驾驶室进土、鼓风机风量小、鼓风机风小、出风口风很小',
  '暖风关不掉、暖风一直开着、空调不制冷、空调不凉、空调不冷、空调不出冷风、空调没冷风',
  '空调间歇性制冷、空调一会凉一会不凉、空调时冷时热、驾驶室车顶漏水、驾驶室顶漏水、车顶滴水、座椅悬架卡滞',
  '座椅卡住、座椅避震卡住、座椅悬架不起作用、座椅不减震、收音机不工作、收音机没反应、拖拉机颠簸跳动',
  '拖拉机跳动、轮跳、车子一跳一跳的、发动机冒白烟、排气冒白烟、白烟大、冷车冒白烟',
  '冒白烟、冒白烟了、发动机冒黑烟或灰烟、排气管冒黑烟、排气冒灰烟、冒黑烟、冒灰烟',
  '黑烟大、冒黑烟了、发动机关不掉、熄不了火、发动机停不了、液压系统不工作、液压失灵',
  '液压没反应、液压不工作、液压油过热、液压油温高、液压油发烫、制动踏板发软、刹车软',
  '刹车踏板软、踩刹车发软、制动踏板踩下后明显下沉、踩刹车踏板往下沉、制动踏板行程过大、刹车行程长、制动踏板踩得太深',
  '行驶时制动拖滞、刹车拖滞、刹车不回、运输时机具离地间隙不足、运输时机具离地太低、农具离地高度不够、悬挂下降慢',
  '提升器落得慢、农具下降太慢、悬挂提升慢或升不起来、提升器升不起来、悬挂升不起来、农具升不起来、提升臂抬不动',
  '悬挂升得慢、悬挂不升、提升慢、三点悬挂抬不起来、农具抬不起来、机具达不到作业深度、耕不深',
  '农具下不到位、作业深度不够、悬挂对负载变化反应不足、悬挂对负载没有反应、悬挂波动大、悬挂上下波动、悬挂下降过快',
  '悬挂降得太快、农具落得太快、外接油缸运动方向反了、外接油缸方向反了、液压软管接不上、油管接不上、液压管插不进去',
  '液压缸带载升不起来、液压缸举不动、发动机运转时充电指示灯亮、充电灯亮、发动机启动后电瓶灯还亮、继电器不工作、继电器没反应',
  '变速箱卡在空挡或各挡均难挂入、卡在空挡、挂不上挡、流量调节旋钮拧不动、流量旋钮卡死、外接油缸运动过快或过慢、外接缸运动过慢',
  '外接油缸伸得太快、SCV操纵杆定位不住或过早释放、多路阀操纵杆定位不住、SCV操纵杆不释放、多路阀手柄不释放、制动踏板下沉、刹车踏板往下沉',
  '运输时制动拖滞、运输时刹车拖滞、悬挂对牵引阻力反应不足、悬挂力控制反应差、悬挂反应过于灵敏、悬挂太敏感、提升轴控制手柄过松自行移位',
  '提升手柄松、提升手柄自己跑、停车熄火后悬挂下沉过快、熄火后农具自己往下掉、停车后悬挂下沉、熄火后悬挂下降太快、外接油缸带载升不起来',
  '外接油缸带载顶不起来、第二组SCV外接油缸运动方向反了、二号多路阀方向反了、继电器卡滞失效或反复损坏、继电器老是坏、继电器粘住、驾驶室全部电气开关失效',
  '驾驶室开关全失灵、鼓风机只在PURGE档工作、风机只有净化档能用、暖风不工作、暖风不热、暖风不出热风、空调不工作',
  '空调开不了、空调没反应、驾驶室有穿堂风、驾驶室漏风、驾驶室送风量不足、驾驶室出风量小、蒸发器芯体室漏水或滴水',
  '蒸发器滴水、驾驶室内有异味、驾驶室有臭味、驾驶室里有怪味、空调管路局部结霜结露且制冷差、空调管结霜制冷差、蒸发器吹出冰屑',
  '空调吹冰渣、膨胀阀发出嘶嘶声、空调膨胀阀异响、雨刮和清洗器均不工作、雨刮和喷水都不工作、泛光灯不亮、泛光灯不工作',
  '驾驶室顶灯不亮、车内顶灯不亮、工作灯不亮、工作灯没反应、QRL快速升降开关不起作用、快速升降按钮失灵、三点悬挂对QRL开关无反应',
  '快升快降开关按了悬挂不动、QRL电机不转、快速升降电机不工作、QRL故障时指示灯没有提示、快速升降指示灯不亮、EH PTO指示灯每秒闪三次、PTO灯一秒闪三次',
  'EH PTO指示灯亮灭时间各半、PTO灯亮灭各一半、EH PTO指示灯每秒闪五次、PTO灯一秒闪五次、EH PTO指示灯常亮、PTO灯一直亮、高于怠速时STOP图标常亮且蜂鸣器长响',
  'STOP灯亮蜂鸣器一直响、启动机能带动发动机但打不着火、马达转但打不着、能转就是不着车、充电不足、充电不够、启动机与小时计正常但其余电器失效',
  '位置与力控制手柄过松自行移位、流量调节或定位旋钮拧不动、豪华型进油段SCV操纵杆定位不住、豪华型进油段SCV操纵杆过早释放、SCV进油段不工作、发动机低转速时可变风扇驱动转速波动、低速时风扇忽快忽慢',
  'PST变速箱与发动机连接叉之间通气口漏油、AutoPowr变速箱外通气口漏油、PST变速箱跳过挡位、PST跳挡、换油后变速箱打滑换挡粗暴或顿挫、换油后换挡顿挫、换油后变速箱打滑',
  '变速箱起步速度过高或过低、起步速度不对、悬挂不随操纵杆动作、悬挂不跟手柄走、悬挂位置控制不准、悬挂位置不准、悬挂不动且包括后部升降开关在内的控制失效',
  '后升降开关和控制手柄都失灵、外部升降开关不能操纵悬挂、外部升降按钮不管用、SCV定位不住或过早释放、机具不工作或运转不正常、前桥悬架下沉、前桥悬架自己下沉',
  '前桥悬架不能调平、前桥悬架调不平、悬挂装置工作时前桥悬架不锁止、前桥悬架不能锁止、前桥悬架阻尼过大或不解锁、前桥悬架锁死、收音机显示NO CD',
  '收音机显示NO PLAYABLE DISC、收音机显示NO MUSIC FILES、收音机显示Front AUX UNPLUGGED、收音机显示iPod NOT SUPPORTED、收音机显示USB NOT SUPPORTED、收音机播放CD-R时音质差跳轨选曲或进退碟困难、收音机播放CD-R时音质差',
  '跳轨、选曲或进退碟困难、第二组SCV操纵杆不自动回中且外接缸运动方向反了、EQRL电动快速升降开关不起作用、电动快升快降开关不工作、三点悬挂对EQRL开关无反应、电动快速升降没反应',
  'EQRL电机不转、电动快升电机不转、EQRL故障时指示灯没有提示或机具开关不工作',
].flatMap(line => line.split('、').map(fold)));
const markets: Record<string, string> = {
  北美版: 'NA', 欧洲版: 'EU', 英文出口版: 'EXPORT', 澳洲版: 'AU', 澳大利亚版: 'AU',
  阿根廷版: 'AR', 南美洲版: 'SA', 墨西哥及出口版: 'MX',
};

// Only route a complete symptom heading or its spoken equivalent. Part
// names like 发动机 also occur in speed, displacement and maintenance
// questions. Never use a token inside such a question as a symptom.
// This is a routing vocabulary only. The selected edition's card must
// independently contain the exact term and verified evidence.
const symptoms = new Set([
  '发动机冒烟、冒烟、排气冒烟、排气管冒烟、车冒烟',
  '发动机冒白烟、冒白烟、排气冒白烟、排气管冒白烟、排白烟、发动机冒白烟了、车冒白烟、吐白烟、冒白色的烟、冒白烟了、排气管白烟',
  '发动机冒黑烟或灰烟、冒黑烟、冒灰烟、冒黑烟了、冒灰烟了、发动机冒黑烟、发动机冒灰烟、排气管冒黑烟、排气管冒灰烟、排气冒黑烟、排气冒灰烟、车冒黑烟、排黑烟、吐黑烟、黑烟大、老是冒黑烟、黑烟多、烟筒冒黑烟、排气管黑烟、排气管灰烟',
  '发动机动力不足、没劲、没有劲、没力气、没力、没劲儿、动力不足、发动机没劲、干活没劲、发动机无力、发动机没力、出力不足、没力气了、干活没力、发动机功率不足、没劲了、车没劲、车没力、车没劲了、感觉没劲、爬坡没劲',
  '发动机敲击、发动机有敲击声、发动机敲缸、发动机敲击声、发动机敲缸响、敲缸、发动机里有敲击声',
  '发动机机油压力低、机油压力低、机油压力太低、机油压力不足、机油压力偏低、机油压力过低、机油压力不够、发动机机油压力不足、机油压力小',
  '发动机机油消耗过高、机油消耗大、机油消耗过多、机油消耗高、费机油、机油用得快、耗机油、耗机油多、机油消耗快、机油消耗过高、机油消耗量大、机油掉得快、机油耗得快',
  '发动机温度低于正常、发动机温度低、发动机温度过低、发动机温度上不来、发动机温度太低、发动机温度偏低',
  '发动机能被带动但不起动、马达转但打不着、启动机转但打不着、马达能转就是不着火、能转但是打不着、起动机带动发动机但不着火、发动机转但是打不着、发动机转但不着火、能盘车但不起动、转得动打不着、转得动但打不着、马达转不着火',
  '发动机起动困难、发动机不容易起动、启动费劲、起动费劲、很难打火',
  '发动机过热、发动机高温、水温高、水温太高、水温过高、发动机温度高、发动机温度过高、冷却液温度过高、发动机过热了、水温高了、老是高温、发动机发热、水温偏高、发动机水温高、车高温',
  '发动机运转不平稳或熄火、运转粗暴或熄火、运转粗糙、发动机熄火、发动机转得不稳',
  '发动机运转不稳或频繁熄火、老熄火、频繁熄火、经常熄火、运转不稳、发动机老熄火、发动机经常熄火、发动机运转不稳、发动机老是熄火、发动机不稳定、发动机运转不平稳、老是熄火、运转不平稳',
  '发动机运转时充电系统指示灯亮、着车后充电灯亮、发动机运转时充电灯亮、发动后充电指示灯亮、车着了充电灯还亮、启动后充电灯还亮',
  '发动机难起动或无法起动、不好打火、发动机难启动、发动机难起动、启动困难、起动困难、打不着火、不好启动、启动不了、发动机打不着、发动机打不着火、打不着、点不着火、发动机启动不了、发动机起动不了、无法启动、不能启动、打不起来火、着不了车、打不着车、车打不着、车打不着火',
  '整车电气系统不工作、整车没电、全车没电、全车没反应、全车不通电、整车不通电、整个电气系统不工作、整车都没电、全车都没电、整车电路不工作',
  '油门无法使发动机达到全转速、油门到底转速上不去、油门加到头达不到最高转速、满油门转速上不去、加满油门也到不了最高转速',
  '燃油消耗过高、油耗高、费油、柴油用得快、耗油量大、燃油消耗大、油耗太大、耗油高、很费油、费柴油、柴油耗得快、油耗突然变高、油耗变高了',
  '电气系统充电不足、充电不足、整车充电不足、充不满电',
  '蓄电池不能充电、电瓶充不进电、电瓶不充电、电瓶充不上电、电瓶充不进去电、蓄电池不充电、蓄电池充不上电、蓄电池充不进电、电瓶充不进去、电瓶不进电、蓄电池无法充电',
  '蓄电池耗水过多、电瓶水消耗快、电瓶耗水多、蓄电池耗水量大、电瓶掉水快',
  '起动机不工作、起动机不转、启动机不转、马达不转、启动机不工作、起动机没反应、启动机没反应、马达没反应、启动马达不转、起动马达不转、马达不动、启动机不动、起动机不动、启动马达没反应、打火马达不转、打火时马达不转、打火马达没反应、马达不工作',
  '起动机转动缓慢、起动机转得慢、启动机转得慢、马达转得慢、马达转得很慢、起动机转速低、马达转速慢、马达转不快、马达转得特别慢、启动机转速低、马达转得慢没劲、启动马达转得慢、起动机转动慢、启动机转动慢、开机马达转得慢、打火马达转得慢',
].flatMap(line => line.split('、')));

// The whole utterance must be a lookup. Never extract a fragment from a
// denial, a second machine, an incident or a proposed repair operation.
export function engineRequest(question: string, scope: ResolvedScope) {
  if (question.length > 200 || scope.brand !== '约翰迪尔' || scope.models.length !== 1 ||
      scope.ambiguous || scope.customBuild || scope.nonEnglishManual || scope.identityConflict ||
      scope.engineModels?.length || scope.manualNumbers?.length !== 1) return;
  const model = scope.models[0];
  const number = scope.manualNumbers[0];
  const web = chapters.test(number);
  if (web ? scope.manualIssues?.length || scope.regionalManualMarket : scope.manualIssues?.length !== 1) return;
  const issue = web ? '' : scope.manualIssues![0];
  if (!/^OM[A-Z]+\d+$/.test(number) || !web && !/^(?:[A-Z]\d|\d{2}[A-Z]{3}\d{4})$/.test(issue)) return;
  let text = fold(question).replace(/^(?:请问|帮我查一下|查一下)?(?:约翰迪尔|迪尔|JOHNDEERE|JD)?/, '');
  if (text.startsWith(fold(model))) text = text.slice(fold(model).length);
  const serial = /^(?:整机序列号|拖拉机序列号|整机号)(?:是|为)?([A-Z]{0,2}\d{6})(?!\d)/.exec(text);
  if (serial?.[1] !== scope.machineSerial) return;
  text = text.slice(serial?.[0].length ?? 0).replace(/^(?:随车)?(?:操作手册|手册|说明书)?/, '');
  if (!text.startsWith(number)) return;
  text = text.slice(number.length);
  if (!web) text = text.replace(/^(?:版次|印次)/, '');
  if (!text.startsWith(issue)) return;
  text = text.slice(issue.length);
  const market = Object.keys(markets).find(name => text.startsWith(name));
  if (market && web) return;
  if (market) text = text.slice(market.length);
  text = text.replace(/^(?:故障表|排查表|手册)(?:里|上|中)?/, '');
  const factor = web ? Array.from(text.matchAll(/(?=[和跟与](.{2,68}?)(?:有关系|有关|有没有关系)(?:吗|么)?$)/g)).find(m => webTopics.has(text.slice(0, m.index)))
    : /(?:和|跟|与)(.{2,68}?)(?:有关系|有关)(?:吗|么)?$/.exec(text);
  const reason = /(?:可能的?原因(?:是什么|有哪些)?|都有哪些原因|是?什么原因|是?啥原因|咋回事|怎么回事|怎么了|有哪些可能|为啥|怎么排查|怎么查|是咋了|呢)$/.exec(text);
  const subject = text.slice(0, (factor ?? reason)?.index ?? text.length);
  if (!(web ? webTopics : symptoms).has(subject)) return;
  return { model, number, issue, subject, factor: factor?.[1], market: market && markets[market] };
}

// The browser selects just the parts containing this symptom, including
// each edition of a shared cause. Selection is never a match by itself.
export function engineTerms(text: string): string[] {
  const title = /^- 故障现象：(.+)$/m.exec(text)?.[1];
  const aliases = /^- 检索同义问法：(.+)$/m.exec(text)?.[1];
  return title && aliases ? [title, ...aliases.split('、')].map(fold) : [];
}

type Request = NonNullable<ReturnType<typeof engineRequest>>;
export function engineFact(c: KnowledgeChunk, req: Request, scope: ResolvedScope) {
  if (req.number === 'OMTR145064' && scope.machineSerial) {
    const first = fold(req.model) === '5090EN' ? '087000' : '000002';
    if (!/^\d{6}$/.test(scope.machineSerial) || scope.machineSerial < first) return;
  }
  if (scope.machineSerial && /^OMAL22596[69]$/.test(req.number)) return;
  const web = !req.issue && chapters.test(req.number);
  if (web && !isElectronicEngineRow(c, req.number)) return;
  if (!isEngineRow(c) || c.requiredManualNumber !== req.number || !web && c.requiredManualIssue !== req.issue ||
      req.market && c.requiredMarket !== req.market || c.brand !== scope.brand ||
      !c.models?.some(model => fold(model) === fold(req.model)) || c.entryType !== '维护/故障知识' ||
      !c.sourceId || !c.locator || !c.scopeBoundary || !hasIndexedReference(c) ||
      referenceVerification(c.status) !== 'verified' || archiveApplicability(c, scope) !== 'matched') return;
  const title = /^- 故障现象：(.+)$/m.exec(c.text)?.[1];
  const aliases = /^- 检索同义问法：(.+)$/m.exec(c.text)?.[1];
  if (!title || !aliases || ![title, ...aliases.split('、')].some(term => fold(term) === req.subject)) return;
  const value = /^- 原表可能原因：(.+)$/m.exec(c.text)?.[1];
  const action = /^- 原文处理方向：(.+)。$/m.exec(c.text)?.[1];
  const group = web ? 'WEB' : key.exec(c.entryId!)?.[1];
  if (!value || !action || !group || !c.text.includes(value + '。对应核查方向为' + action + '。')) return;
  return { title, value, action, group };
}

/** Never return a top-K subset as a whole group, or combine two editions. */
export function engineRows(candidates: KnowledgeChunk[], request: Request, scope: ResolvedScope, limit: number) {
  const filtered = candidates.filter(c => engineFact(c, request, scope));
  if (request.factor && !filtered.some(c => fold(engineFact(c, request, scope)!.value) === request.factor)) return [];
  if (filtered.length > Math.min(limit, TROUBLE_LIMIT) ||
      new Set(filtered.map(c => c.sourceId)).size !== 1 ||
      new Set(filtered.map(c => c.entryId)).size !== filtered.length) return [];
  return filtered;
}
