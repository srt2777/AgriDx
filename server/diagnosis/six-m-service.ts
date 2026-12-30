import { sixMApplication, septemberFilterEnglish } from '../../shared/six-m-application';
import { serviceTitles } from './service-language';
import { augustLocator, augustSource, sixMTopics as topics } from '../../shared/service-topics';
import { anatomy } from '../../shared/section-links';
import { sixM } from '../../shared/deere-6m-dimensions';
import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { hasIndexedReference, referenceVerification } from '../knowledge/evidence';
import { archiveApplicability, archiveModelKey, canonicalBrand, resolveScope, serialIsInEdition, type RetrievalContext } from '../knowledge/scope';
import type { KnowledgeChunk } from '../knowledge/types';

/**
 * Read a single identified section. The selected exhibit and the printed
 * start of a serial range are never a declaration about a user's tractor.
 * No repair settings live in the UI. Read the two independent fasteners
 * from the checked body only when the issue, pages and design all match.
 */
type Topic = keyof typeof topics;
const prompts = {
  valve: '从现有照片或资料看，外接油缸是由选择控制阀（SCV）驱动的吗？',
  crank: '回想上次打火时，马达没转、转得慢，还是发动机也跟着转但没着火？',
  plate: '手边资料上写的完整型号和随车手册编号是什么？请连同型号后缀一起说。',
  manual: '随车手册封面的 OM 编号是什么？',
  serial: '已有记录里，这台车的整机序列号是多少？',
  box: '已有照片或记录里，电源连接盒的标记是 PLB-U 吗？',
  housing: '按已有照片或记录，滤清器是可拆外壳换滤芯，还是整个旋下更换？',
};
type Choice = {
  key: Topic;
  book: 'OMAL232272' | 'OMAL249104';
  label: string;
  question: string;
  query: string;
  entryId: string;
  reply?: undefined;
};
type Prompt = { reply: DiagnosticReply; question?: undefined; query?: undefined };
const compact = (s: string) => s.normalize('NFKC').toUpperCase().replace(/^补充:/, '')
  .replace(/[\s,。、!?:；;]/g, '').replace(/[‑–—]/g, '-')
  .replace(/^(?:换一台|另外一台|另一台|换辆)(?:车|拖拉机)?(?:是)?(?=(?:约翰迪尔|迪尔|JD)?6M-?\d{4})/, '');
const machine = /6M-?(1654|1854|2104)(?:\(G4\)|G4)?/g;
const exact = /^(?:6m)(1654|1854|2104)(g4)?$/;
const filter = /液压(?:油)?滤(?:清器|油器|芯)|液压过滤器/;
const cartridge = /可拆(?:式|卸)?(?:的)?[外壳]|可拆[外壳]|拆壳|筒式|换滤芯|可换芯|壳体.{0,4}(?:放油塞|排(?:放|油)塞)|放油塞.{0,4}壳体/;
const spinOn = /旋装|旋拧|整体更换|整[个体](?:直接)?旋下|整只换/;
const danger = /起火|冒烟|蒸汽|开锅|漏|受伤|红区|红灯|刹车|制动|拖救|短接|带压|压力|试车|搭线|强[行制]|开盖|拆卸|怎么(?:拆|修|换)|在开|行驶中|正在|不停机|未停机|开着|还在|跳动|异味|异响|高压|喷射|急救|故障码|报码|安全|报警|绕过|调压|扭断|触电/;
const hot = '先停止作业，按本机规程安全停机。不要在热机或带压时开盖，远离蒸汽、风扇和皮带。';
const fluid = '先停用，远离悬起的农具和夹挤区。不要试举、拆接软管、徒手查漏或自行调压。';
const caution = '不要为核对信息反复打火、搭线或短接。';

function subject(text: string): Topic | 'start' | undefined {
  if (text.length > 186 || danger.test(text) || /改装|不是|不确定|不知道|不清楚|不能用|除外|[0-9](?:N|牛)/.test(text)) return;
  const q = text.replace(machine, '').replace(/OMAL\d{6}|15SEP2026|100001起|(?:拖拉机|整机)?序列号(?:是|为)?\d+|整机(?:编)?号(?:是|为)?\d+/g, '')
    .replace(/(?:请问|麻烦|帮忙|请帮我|帮我|我要|我想问|我想知道|怎么回事|咋回事|怎么查|如何查|什么原因|啥原因|怎么办|该怎样查|故障表|查一下|查查|给我看看|告诉我|能不能查|说明书|随车|手册|封面|中文版|中国版|约翰迪尔|迪尔|JD|拖拉机|这台车?|我的|这车|上面的|的|是|呀|呢|吗|了|啊)/g, '');
  if (filter.test(q) && /力矩|扭矩|拧.*(?:牛|紧|多)|多少牛|上多大劲/.test(q)) {
    const remaining = q.replace(/液压(?:油)?滤(?:清器|油器|芯)|液压过滤器|可拆卸?|可换|筒式|整体|旋装式?|壳体|外壳|壳|排放塞|放油塞|排油塞|螺塞|那个|这个|(?:拧|上)多大劲儿?|与|和|跟|还有|两个部位|分别|各|要|应该|用|多[大少]|紧固|拧紧?|扭矩|力矩|牛顿米|牛米|N[·.]?M/g, '');
    if (!remaining) return 'filter';
    return;
  }
  if (/(?:[启起]动(?:机|马达|电机)?|打火|马达|PLB-?U).{0,9}(?:保险|继电器)/.test(q) &&
      /哪里|哪儿|哪[只个路一]|在哪|槽号|位置|几号|怎么找|多少安|多大/.test(q) &&
      !q.replace(/PLB-?U|[启起]动(?:机|马达|电机)?|马达|打火|那个|那只|保险(?:丝|片)?|继电器|和|跟|与|各自|分别|对应|用|图中|上|槽位|位置|槽号|号|大概|在|哪|里|儿|[只个路一]|怎么找|几|多大|多少安培?/g, '')) return 'distribution';
  const plain = q.replace(/^(?:我车|它|车子?|那个|就|该|已经|出现|发动机故障){0,4}/, '');
  const cylinder = /^(?:(?:选择控制阀|SCV)(?:驱动|带动)?)?(?:外接|外置)(?:液压)?油缸(?:接上以后|接上后|它|就)?(.+)$/.exec(plain)?.[1];
  if (cylinder) {
    if (/^(?:抬不动|举不动|提不起(?:来)?|升不起(?:来)?|不(?:能|会)提升)(?:农具|重物|负荷|犁)?$/.test(cylinder)) return 'lift';
    if (/^(?:动作|伸出|伸展|伸缩|伸得|升得)(?:过|太|很|特别|有点|比较)?(?:缓慢|慢|快)$/.test(cylinder)) return 'speed';
    if (/^(?:动作)?方向(?:相反|反|反过来|不对|不正确)$/.test(cylinder)) return 'direction';
    return;
  }
  if (/^(?:我?车|发动机|柴油机)?(?:打不着火?|打不燃|[启起]动不了|[启起]不来|没法[启起]动|不好[启起]动|[启起]动困难)$/.test(plain)) return 'start';
  if (/^(?:[启起]动(?:马达|电机|机)|马达)(?:一直|完全|根本|就)?(?:没(?:有)?反应|不转动?|没(?:有)?转|失灵|没动静|不动)$/.test(plain)) return 'stopped';
  if (/^(?:[启起]动(?:马达|电机|机)|马达)(?:转动?|转速)(?:得|很|挺|特别|太|比较|有点){0,3}(?:慢|缓慢)$/.test(plain)) return 'slow';
  if (/^(?:(?:[启起]动机|马达)(?:能)?带(?:着|动))?(?:发动机|柴油机)(?:能|也|跟着|在)?转(?:动)?(?:但|就是|却|可)?(?:没着火?|打不着火?|没[有]?着车)$/.test(plain)) return 'crank';
  if (/^(?:发动机|柴油机)?(?:水温(?:很|过|偏|太)?高|冷却液温度(?:过|偏)?高|过热)$/.test(plain)) return 'hot';
}

const follow = /(?:我这台|我这辆|我是|我|这车|这台|是|写的|铭牌|上面|上|的|随车|型号|拖拉机|封面|手册|编号|整机|序列号|整机号|为|PLB-?U|SCV|选择控制阀|国四|G4|15SEP2026|约翰迪尔|迪尔|JD|6M-?(?:1654|1854|2104)(?:\(G4\)|G4)?|OMAL\d{6}|\d{5,6}|可拆|式|壳体|外壳|换滤芯|壳|筒式|整体|旋装|整个旋下更换|可拆外壳换滤芯)/g;

export function sixMInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext,
  vehicleStart?: number): Choice | Prompt | undefined {
  // Apply the same change boundary as conversation replay, including
  // model corrections. Never combine an old symptom with a new serial.
  if (vehicleStart !== undefined) history = history.slice(vehicleStart);
  if (!history.length) return;
  const model = scope.model && exact.exec(archiveModelKey(scope.model));
  if (!model || scope.brand && canonicalBrand(scope.brand) !== '约翰迪尔' ||
      scope.engineModel || scope.faultCodes?.length || scope.machineType && !/^(?:拖拉机|tractor)$/i.test(scope.machineType)) return;
  // Follow-up fields are accepted only after this specific question. The
  // values themselves always come from the user's side of the transcript.
  let first = history.length - 1;
  while (first >= 2 && history.length - first <= 9 && history[first - 1].role === 'assistant' &&
         Object.values(prompts).some(q => history[first - 1].content.includes(q))) first -= 2;
  if (first < 0 || history[first].role !== 'user') return;
  const initial = compact(history[first].content);
  if (vehicleStart !== undefined) {
    // Also accept the operator's immediately preceding, model-only
    // correction. Never use a serial or configuration from that turn.
    const fromPlate = first === 2 && history[0].role === 'user' && history[1].role === 'assistant' &&
      history[1].content.includes('上一台车的报码和配置不沿用');
    const declaration = fromPlate ? compact(history[0].content) : initial;
    if (![...declaration.matchAll(machine)].some(m => m[1] === model[1])) return;
  }
  let key = subject(initial);
  if (!key) return;
  const hydraulic = key === 'lift' || key === 'speed' || key === 'direction';
  let title = key === 'start' ? '起动困难' : topics[key].title;
  const label = '6M-' + model[1] + (model[2] ? '(G4)' : '');
  const prompt = (understanding: string, name?: keyof typeof prompts): Prompt => ({
    reply: { topic: title, understanding: (key === 'hot' ? hot : hydraulic ? fluid : '') + understanding +
        (key === 'hot' || key === 'filter' || hydraulic ? '' : caution),
      supportLevel: 'none', causes: [], suggestions: [], questions: name ? [{ text: prompts[name],
        ...(name === 'housing' ? { options: ['可拆外壳换滤芯', '整个旋下更换', '没看清'] } :
          name === 'valve' ? { options: ['是 SCV', '不是 SCV', '没看清'] } :
          name === 'box' ? { options: ['是 PLB-U', '不是 PLB-U', '没看清'] } :
          name === 'crank' ? { options: ['马达没有转', '马达转得慢', '发动机跟着转但没着火', '没看清'] } : {}) }] : [],
      sourceNote: '请以实车配置和对应版次为准。' },
  });
  const statements = [initial];
  for (let i = first + 2; i < history.length; i += 2) {
    if (history[i].role !== 'user' || history[i].content.length > 115) return;
    const text = compact(history[i].content);
    if (/^(?:没看清|看不清|没有记录|不清楚|不知道|找不到|没带手册|记不清|不方便说)$/.test(text)) {
      return prompt('先保留问题。等有铭牌或随车资料再核对，不用为此靠近机器、开机或拆件。');
    }
    if (key === 'start' && history[i - 1].content.includes(prompts.crank)) {
      const detail = subject(text) ?? subject('马达' + text) ?? subject('发动机' + text);
      if (detail !== 'stopped' && detail !== 'slow' && detail !== 'crank') return;
      key = detail;
      title = topics[detail].title;
      continue;
    }
    if (hydraulic && history[i - 1].content.includes(prompts.valve) && !/^(?:是|写的|上面是)?(?:SCV|选择控制阀)$/.test(text)) {
      if (/^(?:不(?:是|对)|没有)(?:SCV|选择控制阀)?$/.test(text)) return prompt('请按实际驱动机构另查对应资料，不能套用选择控制阀的故障表。');
      return;
    }
    if (key === 'distribution' && history[i - 1].content.includes(prompts.box) && !/^(?:是|写的|上面是)?PLB-?U$/.test(text)) {
      if (/^(?:不(?:是|对)|没有)(?:PLB-?U)?$/.test(text)) return prompt('请按实车盒盖标记核对对应的配电图，其他布置不能套用 PLB-U 的槽号。');
      return;
    }
    if (key === 'filter' && history[i - 1].content.includes(prompts.housing) &&
        /^(?:是|就是|看着是|一个|个|铁罐子|那种|这种){0,5}(?:一整个|整个|整只|整体)(?:直接)?(?:拧|旋)(?:下|下来)(?:换|换掉|更换)?(?:的|那种|这种)?$/.test(text)) {
      return prompt('整只旋下更换的滤芯不能套用可拆壳体的紧固值。请按实装件号核对对应说明，不用拆开确认。');
    }
    if (!text || text.replace(follow, '')) return;
    if (/^\d{5,6}$/.test(text) && history[i - 1].content.includes(prompts.serial)) statements.push('整机序列号' + text);
    else statements.push(text);
  }
  if (key === 'start') return prompt('先分清马达是否带动了发动机。只说当时听到或看到的现象就行。', 'crank');
  const record = topics[key];
  const all = statements.join('。');
  const asked = history.slice(first).filter(m => m.role === 'assistant').map(m => m.content);
  const need = (message: string, name: keyof typeof prompts) =>
    prompt(message, asked.some(t => t.includes(prompts[name])) ? undefined : name);
  if ([...all.matchAll(machine)].some(match => match[1] !== model[1])) return;
  const books = new Set(all.match(/OMAL\d{6}/g));
  if (books.size > 1) return prompt('记录里有不止一个手册编号。请先确认本机随车的那一本，不能把各版的页码和参数混用。');
  const book = books.has('OMAL232272') ? 'OMAL232272' : 'OMAL249104';
  if (books.size && !books.has(book)) {
    // A direct question about another book still goes through ordinary
    // retrieval. In an active clarification, never silently change editions.
    if (statements.length === 1) return;
    return prompt('你提供的手册编号与当前可逐页核对的版次不符。请保留原编号，按随车手册核对该项，不套用其他版本的参数。');
  }
  if (!model[2]) {
    if (books.size && /G4/.test(all) && !/6M-?(?:1654|1854|2104)\(?G4/.test(all)) {
      return need('型号和手册需要配套。请用完整型号确认铭牌上的 G4 后缀，避免与同名早期车混用。', 'plate');
    }
    return need('同名 6M 有不同版本。请按铭牌核对有无 G4 后缀，以及手册封面编号。', 'plate');
  }
  if (!books.size) return need('已记下 ' + label + '。同一型号有不同版次，先核对随车手册再查' + title + '。', 'manual');
  if (book === 'OMAL232272' && !augustLocator(key)) {
    if (statements.length === 1) return;
    return prompt('这项数据目前只能逐页核对 OMAL249104。你提供的是 OMAL232272，请按随车手册和实装件号核对，不套用另一版的数据。');
  }
  const serials = new Set([...all.matchAll(/(?:(?:整机|拖拉机)?序列号|整机(?:编)?号)(?:是|为)?(\d{5,6})(?!\d|起(?!动))/g)].map(m => m[1]));
  if (book === 'OMAL249104' && !serials.size) return need('OMAL249104 标注的 100001 起是覆盖范围。还需按实车序列号确认是否适用，不用到运行中的设备旁查看。', 'serial');
  const [serial] = serials;
  if (serials.size > 1 || book === 'OMAL249104' && !serialIsInEdition(serial, String(sixM.g4.minimumSerial))) {
    return prompt('整机序列号与这版手册覆盖范围不一致或有多个号码。请重新核对整机铭牌和随车手册。');
  }
  if (hydraulic && !/SCV|选择控制阀/.test(all)) return need('先区分外接油缸与拖拉机自身的提升机构。', 'valve');
  if (key === 'distribution' && !/PLB-?U/.test(all)) {
    return need('先核对是哪一个电源连接盒。不要为此拆盖或带电检查。', 'box');
  }
  if (key === 'filter') {
    if (spinOn.test(all)) return prompt('可拆壳体的紧固值不能用于整体旋装滤芯。请按实装滤清器件号核对对应说明。');
    if (!cartridge.test(all)) return need('同一系统可能有不同滤清器结构。先区分壳体和滤芯的形式，不要拆开确认。', 'housing');
  }
  const question = history[first].content;
  const query = label + ' 随车手册 ' + book + (serial ? '，整机序列号 ' + serial : '') + '。' + record.subject;
  const resolved = resolveScope(query, scope);
  if (resolved.ambiguous || resolved.identityConflict || resolved.machineSerial !== serial) return;
  return { key, book, label, question, query, entryId: record.id };
}

function reading(topic: Topic, body: string, boundary: string, english: boolean, august: boolean) {
  const avoidStarting = ' Do not repeat start attempts, jump-start or bridge connections to check.';
  const hold = 'Stop using the machine. Keep clear of suspended implements and pinch points. Do not test-lift, disconnect or connect hoses, search for leaks by hand or adjust pressure.\n';
  if (topic === 'lift' && boundary.includes('选择控制阀驱动的外接油缸') &&
      ['缺少流量', '负荷太重', '油缸软管接错', '油缸规格不适合', 'SCV 锁定按钮', '软管接头规格不对或已经损坏'].every(s => body.includes(s))) {
    if (english) return hold + 'For an SCV-driven external cylinder, have a technician check for insufficient flow, excessive load, incorrect hose connections, an unsuitable cylinder size, the SCV lock state, and incorrect or damaged couplers. Failure to lift alone does not establish pump failure.';
    return fluid + '\n手册对 SCV 驱动的外接油缸列出六项。请维修人员核对流量是否不足、提升负荷是否过大、软管是否接错、油缸规格是否匹配、SCV 锁定状态，以及软管接头的规格和损伤情况。不能由抬不动直接判定油泵损坏。';
  }
  if (august && topic === 'speed' && boundary.includes('选择控制阀型式') &&
      ['机械式 M-SCV 调流量控制阀', '电子式选择控制阀按本版在 CommandCenter 上调流量', '伸展过快或过慢', '流量不合适'].every(s => body.includes(s))) {
    if (english) return hold + 'The August edition points to flow for both fast and slow extension. Have a technician verify the installed valve. It identifies a flow-control valve for mechanical M-SCV and CommandCenter for electronic SCV. These controls are configuration-specific.';
    return fluid + '\n这版手册把外接油缸伸展过快或过慢都指向流量。请维修人员先核实阀型，机械式 M-SCV 对应流量控制阀，电子式选择控制阀在本版对应 CommandCenter。两种配置不能混用。';
  }
  if (!august && topic === 'speed' && boundary.includes('选择控制阀型式') &&
      ['流量控制阀', '伸展过快或过慢', '流量不合适', '该版此处未说明电子阀屏幕操作'].every(s => body.includes(s))) {
    if (english) return hold + 'For excessive or insufficient speed, the manual points to flow. Have a technician verify flow control for the fitted selective control valve. This page does not give screen instructions for electronic valves.';
    return fluid + '\n外接油缸动作太快或太慢，手册把检查方向指向流量。请维修人员按实装的选择控制阀型式核对流量控制。该页没有给出电子阀的屏幕操作步骤。';
  }
  if (topic === 'direction' && boundary.includes('动作方向与预期不符') && body.includes('油缸软管接反')) {
    if (english) return hold + 'The manual lists reversed cylinder hoses as a possible cause of reversed motion. Have a technician check the actual circuits and ports. The illustration cannot establish hose routing.';
    return fluid + '\n外接油缸方向相反，手册列出的可能原因是油缸软管接反。请维修人员按实装油路和对应接口核对，不能凭示意图判断实际接法。';
  }
  if (topic === 'distribution') {
    if (!boundary.includes('限上述 6M G4 的 PLB-U 布置')) return;
    const matches = [...body.matchAll(/^- 手册要点：在与本车相符的 PLB-U 布置上，起动马达保险丝是 (F18_PLBU)（(\d+ A)）。起动机继电器 1 是 (K02_PLBU)，继电器 2 是 (K08_PLBU)，均标 (\d+ A)。相邻的 (F19_PLBU) 也是 (\d+ A)，供给发动机控制单元 A021\/A5505。/gm)];
    if (matches.length !== 1) return;
    const [, fuse, rate, one, two, relay, other, ecu] = matches[0];
    if (english) return 'With the matching PLB-U layout, the starter fuse is ' + fuse + ' (' + rate + '). Starter relays 1 and 2 are ' + one + ' and ' + two + ' (' + relay + ' each).' +
      '\nAdjacent fuse ' + other + ' (' + ecu + ') supplies engine controller A021/A5505. Verify the slot and circuit name. Rating alone cannot identify the circuit, and location cannot prove a fault. Never bridge a fuse or increase its rating.' + (boundary.includes('可拆下上车踏板和盖接近该单元') ? ' The listed access is via the entry step and cover. Leave access to qualified service personnel.' : '');
    return 'PLB-U 的起动马达保险丝是 ' + fuse + '（' + rate + '）。起动机继电器 1 和 2 分别是 ' + one + ' 和 ' + two + '（均为 ' + relay + '）。' +
      '\n相邻的 ' + other + '（' + ecu + '）供发动机控制单元 A021/A5505。按槽号和回路名称核对，不能凭额定值区分。位置不能证明部件已坏。切勿短接或加大额定值。';
  }
  if (topic === 'filter') {
    if (!boundary.includes('LX696059、LX696051、LX696052 可拆壳体式液压滤清器，按 210B 节同次更换变速箱及液压两滤。')) return;
    const matches = [...body.matchAll(/^- 手册要点：.*?壳体用 (\d+ mm) 套筒紧到 (\d+ N·m)，放油塞用 (\d+ mm) 内六角紧到 (\d+ N·m)。/gm)];
    if (matches.length !== 1 || !body.includes('壳体与放油塞换上涂清洁油的新 O 形圈')) return;
    const [, socket, housing, hex, plug] = matches[0];
    if (english) return 'Hydraulic filter bowl ' + housing + ' (' + socket + ' socket). Drain plug ' + plug + ' (' + hex + ' hex key).' +
      '\n' + septemberFilterEnglish;
    return '液压滤清器壳体 ' + housing + '（' + socket + ' 套筒），放油塞 ' + plug + '（' + hex + ' 内六角）。' +
      '\n只适用于图 LX696059、LX696051、LX696052 所示的可拆壳体式液压滤清器。两处都要更换涂清洁油的新 O 形圈。按 210B 节，变速箱和液压两滤同次更换。以上力矩不能套用到变速箱滤清器或整体旋装滤芯。';
  }
  if (topic === 'stopped' && ['电缆连接松动或氧化', '电瓶电量不足', '保险丝熔断', '没有咔哒声', '起动过热保护的倒计时', '起动机控制故障码', '起动电机本体损坏'].every(s => body.includes(s))) {
    if (english) return 'The manual lists loose or oxidised cable connections, low battery charge, an open fuse, starter protection, control faults and starter damage. If there was no click, check existing records for a starter overheat countdown. Save the full code if a control fault was displayed. Have a technician verify the protection and code configuration fitted.' + avoidStarting;
    return '起动机不转时，手册列出电缆松动或氧化、电瓶电量不足、保险丝熔断、起动保护、控制故障及起动机本体损坏。' +
      '如果当时连咔哒声都没有，留意已有记录中的起动过热保护倒计时。若有控制故障码，保留完整报码。请维修人员按实车起动保护及报码配置核对。' + caution;
  }
  if (topic === 'slow' && ['电瓶电量不足', '连接电缆松动或接头氧化', '起动电机受损'].every(s => body.includes(s))) {
    if (english) return 'Have a technician check battery charge, cable connections and terminal oxidation first. The manual also lists starter damage, which needs professional confirmation.' + avoidStarting;
    return '起动机转得慢，先请维修人员核对电瓶电量、电缆连接和接头氧化情况。手册也列出起动电机受损，需由服务人员确认。' + caution;
  }
  if (topic === 'crank' && ['保险丝', '钥匙开关不匹配', '燃油箱已空', '燃油系统进空气', '燃油泵没有运转', '环境寒冷', '燃油滤清器脏污', '机油黏度过高', '电热塞故障'].every(s => body.includes(s))) {
    if (english) return 'For an engine that turns but does not fire, the manual lists three groups. Check fuel level, air ingress, fuel pump and fuel filter. Electrical items include fuses and immobiliser key matching. In cold weather consider starting aids, oil viscosity and glow plugs. Verify which immobiliser and starting aids are fitted. Refer these checks to a technician. Do not open fuel lines.' + avoidStarting;
    return '发动机被带动却不着火，手册列出的方向有三组。' +
      '\n供油要核对油量、进气、燃油泵和燃油滤清器。电气要核对保险丝与防盗钥匙匹配。低温下还要考虑起动辅助装置、机油黏度和电热塞。' +
      '防盗和辅助装置按实车配备核对。请维修人员处理，不要拆油管。' + caution;
  }
  if (topic === 'hot' && ['冷却液不足', '泄漏', '风扇皮带', '电磁硅油风扇', '冷却系统受到污染', '油冷却器或防护网', '节温器损坏'].every(s => body.includes(s))) {
    if (english) return 'Stop work and shut down safely following the machine procedure. Do not open the cap while hot or pressurised. Keep clear of steam, fans and belts.\nFor the listed electronically controlled viscous fan, once cool have a technician check coolant level and leaks, fan belt, fan dirt or damage, cooling system contamination, oil cooler or screen blockage and thermostat faults.';
    return hot + '\n对装有本表所列电磁硅油风扇的车辆，冷却后请维修人员分项核对冷却液不足或泄漏、风扇皮带、风扇积尘或损坏、冷却系统污染、油冷却器和防护网堵塞、节温器故障。';
  }
}

export function sixMReadout(choice: Choice, rows: readonly KnowledgeChunk[], scope: RetrievalContext, english = false) {
  const record = topics[choice.key];
  const resolved = resolveScope(choice.query, scope);
  const august = choice.book === 'OMAL232272';
  if (resolved.manualNumbers?.length !== 1 || resolved.manualNumbers[0] !== choice.book) return;
  const locator = august ? augustLocator(choice.key) : record.locator;
  if (!locator) return;
  const hits = rows.filter(row => row.entryId === record.id && row.locator === locator &&
    row.sourceId === (august ? augustSource : sixM.g4.source) &&
    (august ? row.version === 'OMAL232272；03AUG2026；中文中国版本' && row.scopeBoundary?.includes('须核PIN、六缸发动机、变速箱及选装配置')
      : row.requiredManualNumber === 'OMAL249104' && row.minimumMachineSerial === String(sixM.g4.minimumSerial) &&
        row.scopeBoundary?.includes('OMAL249104（15SEP2026）')) &&
    row.applicability === 'matched' && archiveApplicability(row, resolved) === 'matched' &&
    !row.trialSample && !row.retrieval?.referenceOnly && row.retrieval?.recall !== 'vector' &&
    hasIndexedReference(row) && referenceVerification(row.status) === 'verified');
  if (hits.length !== 1) return;
  const [row] = hits;
  const conditions = row.text.match(/^- 适用条件：约翰迪尔（天津）中国版 OMAL232272（03AUG2026）。封面未给出整机序列号段。适用 6M-1654\(G4\)、6M-1854\(G4\)、6M-2104\(G4\)。(.*)$/gm);
  const points = row.text.match(/^- 手册要点：.+$/gm);
  if (!points || points.length !== 1 || august && conditions?.length !== 1) return;
  const text = reading(choice.key, august ? points[0] : row.text,
    august ? conditions![0] : row.scopeBoundary!, english, august);
  if (!text) return;
  const applicability = sixMApplication(choice.label, august, english);
  const reply: DiagnosticReply = {
    ...(choice.label === '6M-2104(G4)' ? { illustration: anatomy[choice.key] } : {}),
    topic: english ? serviceTitles[record.title] : record.title,
    understanding: text + '\n' + applicability,
    supportLevel: 'reference_only', causes: [], suggestions: [], questions: [],
    sourceNote: choice.book + ' · ' + row.locator + ' ' + row.entryId,
  };
  return { row, reply };
}

/** Bind a spoken suffix to a previously stated base model, never a menu
 * selection. A changed make, safety question, or unrelated turn does not fit. */
export function sixMSuffix(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext) {
  const match = scope.model && exact.exec(archiveModelKey(scope.model));
  if (!match || match[2] || history.length < 3 || scope.brand && canonicalBrand(scope.brand) !== '约翰迪尔') return;
  const [report, prompt, last] = history.slice(-3);
  if (report.role !== 'user' || prompt.role !== 'assistant' || last.role !== 'user' ||
      !prompt.content.includes(prompts.plate)) return;
  // The symptom can itself have taken two user turns. Tie a short
  // “转得慢” only to the exact starter question on this same 6M.
  if (!subject(compact(report.content))) {
    const [initial, ask] = history.slice(-5);
    const detail = subject('马达' + compact(report.content)) ?? subject('发动机' + compact(report.content));
    if (history.length < 5 || initial.role !== 'user' || ask.role !== 'assistant' ||
        !ask.content.includes(prompts.crank) || subject(compact(initial.content)) !== 'start' ||
        !compact(initial.content).includes('6M-' + match[1]) && !compact(initial.content).includes('6M' + match[1]) ||
        detail !== 'slow' && detail !== 'stopped' && detail !== 'crank') return;
  }
  const answer = compact(last.content);
  if (/^(?:我这台|我这辆|我|这台)?(?:型号|铭牌上?)?(?:是|写的|后缀是)?G4(?:(?:随车)?手册(?:编号)?(?:是)?)?(?:OMAL\d{6})?(?:(?:整机序列号|整机编号)(?:是|为)?\d{6})?$/.test(answer)) {
    return '6m' + match[1] + 'g4';
  }
}
