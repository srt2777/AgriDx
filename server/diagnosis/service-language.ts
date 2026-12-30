import type { DiagnosticReply } from '../../shared/diagnosis';
import type { TextPair } from '../../shared/section-parts';
import { symptoms } from '../../shared/service-symptoms';
import type { DiagnosticRequest } from './request';

type Question = { zh: string; en: string; answers?: TextPair[]; field?: 'plate' | 'manual' | 'serial' };
const questions: Question[] = [
  { zh: '人都已经离开机器和烟雾、到了安全位置吗？',
    en: 'Is everyone in a safe place away from the machine and smoke?',
    answers: [['人都已远离', 'Everyone is clear'], ['还没有', 'Not yet']] },
  { zh: '回想上次打火时，马达没转、转得慢，还是发动机也跟着转但没着火？',
    en: 'What happened on the last start attempt?',
    answers: [['马达没有转', 'No crank'], ['马达转得慢', 'Slow cranking'], ['发动机跟着转但没着火', 'Engine turned but did not fire'], ['没看清', 'Not sure']] },
  { zh: '手边资料上写的完整型号和随车手册编号是什么？请连同型号后缀一起说。',
    en: 'What full model (including suffix) and operator manual number are on your records?', field: 'plate' },
  { zh: '回想刚才，仪表或控制终端有显示吗？',
    en: 'Was the instrument or control display on?',
    answers: [['屏幕还亮着', 'Display on'], ['屏幕没亮', 'Display dark'], ['没看清', 'Not sure']] },
  { zh: '当时的提示出现在哪里？',
    en: 'Where did the message appear?',
    answers: [['车端', 'On the tractor'], ['充电设备端', 'On the charger'], ['没看清', 'Not sure']] },
  { zh: '之前有报警或提示吗？',
    en: 'Was there a warning before it stopped?',
    answers: [['定位丢失', 'Positioning lost'], ['遥控连接中断', 'Remote link lost'], ['有报警', 'A warning'], ['没提示', 'No message'], ['没看清', 'Not sure']] },
  { zh: '从安全位置看，车和机具都已停稳了吗？',
    en: 'From a safe position, can you confirm that both the machine and the implement have stopped?',
    answers: [['车和机具都停稳了', 'Both stopped'], ['还在动', 'Still moving'], ['无法确认是否停稳', 'Cannot confirm']] },
  { zh: '当时还有其他指示灯或报警声吗？',
    en: 'Were there other indicator lights or a warning sound?',
    answers: [['有报警声', 'Warning sound'], ['没亮灯，也没听到报警声', 'No lights or sound'], ['没留意', 'Not sure']] },
  { zh: '已有照片或记录里，完整的提示是什么？',
    en: 'What exactly did the message in your photo or log say?',
    answers: [['定位丢失', 'Positioning lost'], ['遥控连接中断', 'Remote link lost'], ['没有记录', 'No record']] },
  { zh: '从现有照片或资料看，外接油缸是由选择控制阀（SCV）驱动的吗？',
    en: 'Do your records show the external cylinder is driven by a selective control valve (SCV)?',
    answers: [['是 SCV', 'Yes, SCV'], ['不是 SCV', 'No SCV'], ['没看清', 'Not sure']] },
  { zh: '随车手册封面的 OM 编号是什么？',
    en: 'What OM number appears on the cover of the operator manual?', field: 'manual' },
  { zh: '已有记录里，这台车的整机序列号是多少？',
    en: 'What is the tractor serial number in your records?', field: 'serial' },
  { zh: '已有照片或记录里，电源连接盒的标记是 PLB-U 吗？',
    en: 'Is the power distribution box marked PLB-U in your existing photos or records?',
    answers: [['是 PLB-U', 'Yes, PLB-U'], ['不是 PLB-U', 'No PLB-U'], ['没看清', 'Not sure']] },
  { zh: '按已有照片或记录，滤清器是可拆外壳换滤芯，还是整个旋下更换？',
    en: 'From your records, does the filter have a removable bowl or is the whole filter replaced?',
    answers: [['可拆外壳换滤芯', 'Removable bowl'], ['整个旋下更换', 'Spin-on filter'], ['没看清', 'Not sure']] },
];

function key(text: string) {
  return text.normalize('NFKC').toLowerCase().trim().replace(/[.!?]+$/, '').replace(/\bwon['’]t\b/g, 'will not')
    .replace(/[‐‑–—]/g, '-').replace(/\s+/g, ' ');
}
const starts = new Map(Object.values(symptoms).flatMap(group => group.map(({ question }) =>
  [key(question[1]), question[0]] as const)));

// Stopping and starting are not symmetric. In particular a question,
// a stopped chassis or a stop command cannot release an earlier warning.
function t70Update(text: string, asking: boolean) {
  const value = text.replace(/[’]/g, "'").replace(/\bcan't\b/g, 'cannot');
  if (/^(?:both (?:are |have )?stopped|the (?:machine|tractor) and (?:the )?implement (?:have |are )?(?:both )?stopped)$/.test(value))
    return asking ? '无法确认是否停稳' : '车和机具都停稳了';
  if (/^(?:(?:the )?(?:tractor|machine|implement|it|they) (?:has |is |have |are )?)?stopped$/.test(value)) return '无法确认是否停稳';
  if (/^(?:(?:i |we )?(?:cannot|can not|could not) (?:confirm(?: (?:that )?(?:it|both) stopped)?|see (?:it|them|the implement)|tell)|(?:i am |i'm )?not sure|unsure|are both stopped)$/.test(value))
    return '无法确认是否停稳';
  if (/^(?:(?:the )?(?:tractor|machine|it) (?:is |has )?)?(?:still moving|(?:started )?moving again|rolling away|did not stop|won't stop|will not stop)$/.test(value))
    return '车还在动';
  if (/^(?:the )?(?:implement|shaft|blade|pto) (?:is )?(?:still )?(?:moving|spinning|turning)(?: again)?$/.test(value)) return '机具还在转动';
  if (/^(?:(?:there is )?(?:someone|a person|a child|a worker) (?:is )?(?:standing )?(?:in front(?: of (?:it|the tractor|the machine))?|in (?:its|the) path))$/.test(value)) return '车前有人';
  if (/^(?:can|may|should) (?:i|we) (?:restart(?: it)?|resume(?: work)?|try again|keep going|start (?:it|the tractor) again)$/.test(value)) return '能继续作业吗';
  if (/^(?:(?:the )?(?:battery|charger|cable|plug|machine|tractor|it) is smoking|(?:i see |there is )?smoke(?: (?:at|from) (?:the )?(?:battery|charger|cable|plug))?)$/.test(value))
    return (value.includes('battery') ? '电池' : value.includes('charger') ? '充电器' : value.includes('cable') ? '电缆' :
      value.includes('plug') ? '插头' : '') + '冒烟了';
  if (/^(?:the )?(?:battery|charger|cable|plug) is (?:very |getting )?hot$/.test(value)) {
    const part = value.includes('battery') ? '电池' : value.includes('cable') ? '电缆' : value.includes('plug') ? '插头' : '充电器';
    return part + '发烫';
  }
}

function t70Report(input: string, active: boolean, asking: boolean) {
  const clauses = input.split(/\s*(?:[.,;!]+\s*(?:but\s+)?|\s+but\s+)\s*/);
  if (!clauses.length || clauses.length > 4 || !clauses.every(Boolean)) return;
  const first = starts.get(clauses[0]);
  if (first?.startsWith('鸿鹄 T70 ')) clauses.shift();
  else if (!active || first) return;
  const states = clauses.map(text => t70Update(text, asking));
  if (states.length && states.every(Boolean)) return [first, ...states].filter(Boolean).join('，');
}

function readField(text: string, field: Question['field']) {
  if (!field) return;
  if (/^(?:not sure|unknown|no record|i do not know)$/.test(text)) return '没看清';
  if (field === 'serial' && /^\d{5,6}$/.test(text)) return text;
  // Keep every number and model supplied by the operator. Never infer a
  // suffix, manual or serial number from the example or the assistant.
  const value = text.toUpperCase()
    .replace(/^JOHN DEERE\s+/, '约翰迪尔')
    .replace(/\b(?:OPERATOR )?MANUAL(?: NUMBER| NO\.?)?[\s:#]+(?=OMAL\d{6}\b)/, '手册')
    .replace(/\b(?:(?:TRACTOR |MACHINE )?SERIAL(?: NUMBER| NO\.?)?|S\/N)[\s:#]+(?=\d{5,6}$)/, '整机序列号')
    .replace(/[\s,]+/g, '');
  if (value && /^(?:(?:约翰迪尔)?6M-?(?:1654|1854|2104))?(?:G4|\(G4\))?(?:(?:手册)?OMAL\d{6})?(?:整机序列号\d{5,6})?$/.test(value)) return value;
}

/** Match the complete gallery question or a reply to the preceding prompt.
 * Keep all other user text (including added warnings and new identities)
 * verbatim. The provider and stored thread always get the original turns. */
export function serviceLanguage(original: DiagnosticRequest['history']) {
  const relevant = original.some(m => m.role === 'user' && /(?:John Deere|Honghu)/i.test(m.content));
  if (!relevant) return { history: original, english: false };
  let english = false;
  let pending: Question | undefined;
  let electric = false;
  const history = original.map(turn => {
    if (turn.role === 'assistant') {
      pending = english ? questions.find(q => turn.content.includes(q.en)) : undefined;
      return pending ? { ...turn, content: turn.content.replace(pending.en, pending.zh) } : turn;
    }
    const input = key(turn.content);
    const start = starts.get(input);
    if (start) {
      english = true;
      electric = start.startsWith('鸿鹄 T70 ');
      pending = undefined;
      return { ...turn, content: start };
    }
    const answer = input.replace(/^(?:follow-up|补充):\s*/, '');
    const asking = /[?？]/.test(turn.content);
    // Match complete clauses, including a warning after the gallery question.
    // With any unknown clause keep the original turn intact.
    const update = pending?.answers?.some(([, en]) => key(en) === answer) && !asking ? undefined
      : t70Report(answer, english && electric, asking);
    if (update) {
      english = true;
      electric = true;
      pending = undefined;
      return { ...turn, content: update };
    }
    if (pending && !asking) {
      const negativeStop = electric && pending.zh.includes('车和机具都已停稳') && /^(?:no|nope|not yet)$/.test(answer);
      const value = negativeStop ? '无法确认是否停稳'
        : pending.answers?.find(option => key(option[1]) === answer)?.[0] ?? readField(answer, pending.field);
      pending = undefined;
      if (value) return { ...turn, content: value };
    }
    english = false;
    electric = false;
    pending = undefined;
    return turn;
  });
  return { history, english };
}

export const serviceTitles: Readonly<Record<string, string>> = {
  '起动困难': 'Hard starting',
  '起动机不转': 'No crank',
  '起动机转得慢': 'Slow cranking',
  'PLB-U 起动回路': 'PLB-U starter circuit',
  '发动机高温': 'Engine overheating',
  '液压滤清器紧固力矩': 'Hydraulic filter torque',
  '外接油缸不能提升负荷': 'External cylinder will not lift',
  '外接油缸动作过慢或过快': 'Incorrect cylinder speed',
  '外接油缸动作方向相反': 'Reversed cylinder motion',
  '上电无响应': 'No response on power-up',
  '充电异常': 'Charging interruption',
  '车辆不走': 'No drive',
  '定位异常': 'Positioning warning',
  '避障异常': 'Obstacle warning',
  '发动机转动但没着火': 'Cranks without firing',
  '通信异常': 'Communication warning',
  '电气安全': 'Electrical hazard',
  '现场烟雾或燃烧风险': 'Smoke or fire risk',
};

const notes = new Map([
  ['现场安全提示，未判定具体故障。', 'Immediate safety guidance. The fault has not been identified.'],
  ['请以实车配置和对应版次为准。', 'Check the actual configuration and matching edition.'],
  ['仅根据描述区分现象，未作部件判定。', 'Based on the reported symptoms. No component failure has been established.'],
  ['现场安全提示，按实机应急规程处理。', 'Follow the emergency procedure for the actual machine.'],
]);

const guidance = new Map([
  ['电气设备有烟火风险。', 'The electrical equipment presents a fire hazard.'],
  ['烟雾或异常气味可能有起火风险。', 'Smoke or an unusual odor may indicate fire.'],
  ['不要继续作业。', 'Do not continue work.'],
  ['能安全停机时按本机规程停机，立即远离机器和烟雾，提醒旁人撤离。', 'Only if safe, follow the machine stop procedure. Get clear of the machine and smoke immediately. Warn others to leave.'],
  ['不要靠近查找、开盖、插拔接头或重新启动。', 'Do not approach to investigate, open covers, handle plugs or restart.'],
  ['若有火焰、烟雾持续或情况不明，从安全位置联系当地消防救援。', 'If there are flames, persistent smoke or any uncertainty, call the local fire service from a safe place.'],
  ['保持安全距离，不要返车取物或开盖。', 'Keep a safe distance. Do not go back for belongings or open covers.'],
  ['若有火焰、烟雾持续或情况不明，请立即联系当地消防救援。', 'If there are flames, persistent smoke or any uncertainty, call the local fire service immediately.'],
  ['确认风险解除并由合格人员检查前不要靠近或启动。', 'Stay away and do not restart until the hazard is cleared and a qualified person has inspected the machine.'],
  ['立即提醒前方人员从侧面远离车辆和机具的行进路线。', 'Warn those ahead to move to the side, clear of the tractor and implement, immediately.'],
  ['保持停机，人员未撤离前不要操作。', 'Keep the machine stopped. Do not operate while anyone is in its path.'],
  ['远离设备和积水，提醒旁人撤离。', 'Stay away from the equipment and standing water. Warn others to move away.'],
  ['若有烟火、异味或持续升温，立即报警。', 'Call emergency services immediately if there is smoke, fire, unusual odor or rising temperature.'],
  ['立即远离设备和烟雾，提醒旁人撤离。', 'Move away from the equipment and smoke immediately. Warn others to leave.'],
  ['从安全位置立即联系当地消防救援。', 'Call the local fire service immediately from a safe place.'],
  ['不要靠近、开盖、插拔接头或泼水。', 'Do not approach, open covers, connect or disconnect plugs, or pour water on the equipment.'],
  ['不要触碰、充电或重新上电。', 'Do not touch, charge or re-energize the equipment.'],
  ['记录里有不止一个手册编号。', 'You have supplied more than one manual number.'],
  ['请先确认本机随车的那一本，不能把各版的页码和参数混用。', 'Confirm the manual supplied with the machine. Keep the page numbers and specifications for each edition separate.'],
  ['你提供的手册编号与当前可逐页核对的版次不符。', 'The manual number differs from the editions verified for this question.'],
  ['请保留原编号，按随车手册核对该项，不套用其他版本的参数。', 'Keep the original number and check this item in the supplied manual. Do not transfer specifications from another edition.'],
  ['这项数据目前只能逐页核对 OMAL249104。', 'This particular specification has been verified for OMAL249104 only.'],
  ['你提供的是 OMAL232272，请按随车手册和实装件号核对，不套用另一版的数据。', 'Your manual is OMAL232272. Check it against the actual part number. Do not transfer the value from the other edition.'],
  ['按车或机具仍可能移动处理，不要靠近确认。', 'Assume the machine or implement may still move. Do not approach to check.'],
  ['先别恢复作业，也不要试车。', 'Keep work suspended. Do not test-drive the machine.'],
  ['先分清马达是否带动了发动机。', 'First, establish whether the starter turned the engine.'],
  ['只说当时听到或看到的现象就行。', 'Use only what you heard or saw at the time.'],
  ['不要为核对信息反复打火、搭线或短接。', 'Do not repeat start attempts, jump-start or bridge connections to check.'],
  ['同名 6M 有不同版本。', 'Several 6M versions share this model number.'],
  ['请按铭牌核对有无 G4 后缀，以及手册封面编号。', 'Check your records for the G4 suffix on the nameplate and the manual number on the cover.'],
  ['先停止作业，按本机规程安全停机。', 'Stop work and shut down safely following the machine procedure.'],
  ['不要在热机或带压时开盖，远离蒸汽、风扇和皮带。', 'Do not open the cap while hot or pressurised. Keep clear of steam, fans and belts.'],
  ['先停用，远离悬起的农具和夹挤区。', 'Stop using the machine. Keep clear of suspended implements and pinch points.'],
  ['不要试举、拆接软管、徒手查漏或自行调压。', 'Do not test-lift, disconnect or connect hoses, search for leaks by hand or adjust pressure.'],
  ['先分清整车有没有上电迹象，还是有显示却无法行驶。', 'First distinguish a loss of power from a powered display with no drive.'],
  ['保持停机，不要反复上电、搭电或拆接线束。', 'Keep the machine off. Do not cycle the power, jump-start it or disconnect wiring.'],
  ['暂停充电。', 'Pause charging.'],
  ['若接头发热、破损或有异味，远离设备，不要触碰或自行插拔。', 'If the connector is hot, damaged or smells unusual, stay away. Do not touch, plug or unplug it.'],
  ['屏幕还亮，说明显示端当时有电，不能据此确认车辆允许行驶。', 'A lit display confirms power to the display alone. Drive may still be inhibited.'],
  ['先看停下前有没有提示，不用重新上电。', 'Use any message shown just before the stop. Leave the power off.'],
  ['提醒周围人员撤离车辆和机具可能经过的区域。', 'Warn everyone to move out of the possible path of the tractor and implement.'],
  ['不要追车、拦车或靠近车轮。', 'Do not chase or block the machine. Stay clear of the wheels.'],
  ['停止作业。', 'Stop work.'],
  ['能在安全位置操作时，按本机应急规程停机。', 'Only from a safe position, follow the emergency stop procedure for this machine.'],
  ['不能确认车辆受控时，立即联系现场负责人，有人身危险就报警。', 'If control is uncertain, alert the site supervisor immediately. Call emergency services if anyone is in danger.'],
  ['先保留问题。', 'We can pause here.'],
  ['等有铭牌或随车资料再核对，不用为此靠近机器、开机或拆件。', 'Check the plate or paperwork when available. Do not approach, start or dismantle the machine to find out.'],
  ['仪表没亮，先按上电或显示异常报修。', 'Report a dark screen as a power-up or display issue.'],
  ['黑屏本身不能证明电池没电。', 'A dark screen alone does not establish that the battery is flat.'],
  ['把是否有显示、当时的作业模式和最后一次正常运行的时间交给售后。', 'Tell service whether the display was on, the operating mode and when the machine last worked normally.'],
  ['没有记录也不用重试。', 'If there is no record, avoid repeating the test.'],
  ['不要自行解除保护或联锁。', 'Do not defeat protections or interlocks.'],
  ['把车端的完整提示、充电设备型号和中断时间交给售后。', 'Give service the full tractor message, charger model and time of interruption.'],
  ['把充电设备的完整提示、充电设备型号和中断时间交给售后。', 'Give service the full charger message, charger model and time of interruption.'],
  ['没有记录就先不复现，报修时说明是刚接上就失败，还是充了一会儿才中断。', 'If there is no record, do not recreate the fault. Tell service whether charging failed immediately or stopped partway through.'],
  ['先看报警原文，它比单凭“不走”更能区分定位、通信和电驱问题。', 'The exact warning helps distinguish positioning, communication and drive issues.'],
  ['不要为找报码重新开机。', 'Do not restart the machine to retrieve a code.'],
  ['保持停机，远离机具，不要重新启动。', 'Keep the machine stopped, stay clear of the implement and do not restart.'],
  ['把定位报警原文、出现时间和当时的作业模式一起交给售后。', 'Give service the exact positioning warning, time and operating mode.'],
  ['仅凭定位丢失，无法认定是天线故障。', 'Loss of position alone does not establish an antenna failure.'],
  ['保留原有的报警或影像，记录当时的障碍物和能见度。', 'Save any existing warnings or footage, and note the obstacle and visibility at the time.'],
  ['不要让人站到车前测试。', 'Never put a person in front of the machine to test it.'],
  ['把失联前的最后一条提示、当时使用的终端和失联时间交给售后。', 'Tell service the last message before contact was lost, the terminal in use and the time of the loss.'],
  ['重新连上也不能证明车辆已受控。', 'Reconnection does not establish that the machine is under control.'],
  ['型号和手册需要配套。', 'The manual must match the model.'],
  ['请用完整型号确认铭牌上的 G4 后缀，避免与同名早期车混用。', 'Give the full model as printed, including any G4 suffix, to distinguish earlier machines.'],
  ['OMAL249104 标注的 100001 起是覆盖范围。', 'OMAL249104 covers serial numbers from 100001.'],
  ['还需按实车序列号确认是否适用，不用到运行中的设备旁查看。', 'Use your records to confirm the actual serial. Do not approach a running machine to check.'],
  ['整机序列号与这版手册覆盖范围不一致或有多个号码。', 'The serial is outside this edition or more than one number was given.'],
  ['请重新核对整机铭牌和随车手册。', 'Recheck the tractor nameplate and the manual supplied with it.'],
  ['先区分外接油缸与拖拉机自身的提升机构。', 'First distinguish an external cylinder from the tractor lift.'],
  ['请按实际驱动机构另查对应资料，不能套用选择控制阀的故障表。', 'Use documentation for the actual actuator. The SCV fault table does not apply.'],
  ['先核对是哪一个电源连接盒。', 'Confirm which power distribution box is fitted.'],
  ['不要为此拆盖或带电检查。', 'Do not remove the cover or inspect live equipment to find out.'],
  ['请按实车盒盖标记核对对应的配电图，其他布置不能套用 PLB-U 的槽号。', 'Match the marking on the cover to the correct diagram. PLB-U slot numbers do not apply to other layouts.'],
  ['同一系统可能有不同滤清器结构。', 'Filter designs vary within the same system.'],
  ['先区分壳体和滤芯的形式，不要拆开确认。', 'Identify the bowl and element from records. Do not open the filter to check.'],
  ['整只旋下更换的滤芯不能套用可拆壳体的紧固值。', 'The removable bowl torque does not apply to a spin-on filter.'],
  ['请按实装件号核对对应说明，不用拆开确认。', 'Use the fitted part number to find the correct instructions. No disassembly is needed.'],
  ['可拆壳体的紧固值不能用于整体旋装滤芯。', 'The removable bowl torque does not apply to a spin-on filter.'],
  ['请按实装滤清器件号核对对应说明。', 'Check the instructions for the fitted filter part number.'],
]);

function sentence(text: string) {
  const model = /^已记下 (6M-(?:1654|1854|2104)\(G4\))。$/.exec(text);
  if (model) return 'Model recorded as ' + model[1] + '.';
  const request = /^同一型号有不同版次，先核对随车手册再查(.+)。$/.exec(text);
  if (request && serviceTitles[request[1]]) return 'Check the manual edition before looking up ' + serviceTitles[request[1]] + '.';
  return guidance.get(text);
}

/** Translate only complete, recognised prompts. No evidence, optional
 * extra warning or unrecognised qualifier may be omitted for fluency. */
export function englishIntake(reply: DiagnosticReply): DiagnosticReply {
  const fire = reply.topic === '现场烟雾或燃烧风险' && reply.suggestions.length === 1 &&
    reply.suggestions[0].text === '停止危险作业，不安排试车、拆检或调压。' && reply.suggestions[0].kind === 'professional' &&
    reply.suggestions[0].evidenceIds.length === 0;
  if (reply.supportLevel !== 'none' || (reply.suggestions.length && !fire) || reply.causes.length || reply.background?.length ||
      reply.aiSupplement || reply.questions.length > 1) return reply;
  const topic = reply.topic && serviceTitles[reply.topic];
  const sourceNote = notes.get(reply.sourceNote);
  const lines = reply.understanding.split(/(?<=。)/).map(sentence);
  if (!topic || !sourceNote || !lines.every(Boolean)) return reply;
  const suggestions = fire ? [{ ...reply.suggestions[0], text: 'Stop hazardous work. Do not test-drive, dismantle equipment or adjust pressure.' }] : reply.suggestions;
  const result = { ...reply, topic, sourceNote, suggestions, understanding: lines.join(' ') };
  const [question] = reply.questions;
  if (!question) return result;
  const item = questions.find(q => q.zh === question.text);
  if (!item || item.answers?.length !== question.options?.length ||
      item.answers?.some(([name], i) => question.options?.[i] !== name)) return reply;
  return { ...result, questions: [{ text: item.en, ...(item.answers && { options: item.answers.map(([, en]) => en) }) }] };
}
