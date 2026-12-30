import inspection from '../../shared/inspection-models.json' with { type: 'json' };
import { cutawayInquiry } from './cutaway-inquiry';
import type { DiagnosticReply } from '../../shared/diagnosis';
import { assemblyLabel, chinese, english, exhibitDimensions, exhibitQuestion, hallAssets,
  type DeviceId, type Dimension } from '../../shared/equipment-reference';
import { dimensionCitation, sixM } from '../../shared/deere-6m-dimensions';

interface Selection { id: DeviceId; zh: boolean; part?: string; dimension?: Dimension }
let gallery: Map<string, Selection> | undefined;

const normalized = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').replace(/\s+的(?=[\u4e00-\u9fff])/g, '的').trim();

function drafts() {
  const choices = new Map<string, Selection>();
  for (const id of Object.keys(hallAssets) as DeviceId[]) {
    for (const zh of [true, false]) {
      choices.set(exhibitQuestion(id, zh), { id, zh });
      for (const part of id === 'a2' ? inspection['6m'].assemblies : hallAssets[id].assemblies) {
        choices.set(exhibitQuestion(id, zh, part), { id, zh, part });
        if (zh) choices.set(chinese[id] + '的' + assemblyLabel(part, true, id)[0] + '，有哪些需要核对的资料？',
          { id, zh, part });
      }
      for (const dimension of exhibitDimensions[id]?.measurements ?? []) {
        choices.set(exhibitQuestion(id, zh, undefined, dimension), { id, zh, dimension });
      }
    }
  }
  // Older bookmarks used an unverified manufacturer label. Resolve
  // only those exact exhibit drafts. Never use it to select a manual.
  for (const [text, choice] of [...choices]) {
    if (choice.id !== 'b1' || choice.dimension) continue;
    const old = choice.zh ? '沃得 2BF-24' : 'World 2BF-24';
    choices.set(text.replace(choice.zh ? chinese.b1 : english.b1, old), choice);
  }
  return new Map([...choices].map(([key, selection]) => [normalized(key), selection]));
}

function checkFor(part: string, zh: boolean) {
  if (part === 'engine' || part === 'radiator') {
    return zh ? '核对发动机铭牌、整机序列号和手册版次。实机检查前要停机、隔离动力，等风扇停稳和冷却系统降温。勿打开热的压力盖。' :
      'Check the engine plate, tractor serial number and manual edition. Before inspection shut down, isolate power, wait for the fan to stop and allow the system to cool. Never remove a hot pressure cap.';
  }
  if (['front', 'rear', 'wheel', 'tracks'].includes(part)) {
    return zh ? '核对铭牌和行走装置规格。轮胎看胎侧完整标记及单双轮，履带看型号。' :
      'Check the model plate and running gear. Record full sidewall markings and single or dual fitment, or the track model.';
  }
  if (['threshing', 'feeder', 'knife', 'drive', 'reel', 'header'].includes(part)) {
    return zh ? '核对整机、割台或机具型号和防护配置。先停机、隔离动力并等运动部件停稳，保持远离切割和卷入区域。' :
      'Check the machine, attachment and guarding. Shut down, isolate power and wait for all motion to stop. Stay clear of cutting and entanglement zones.';
  }
  if (['hitch', 'frontHitch', 'opener', 'meter'].includes(part)) {
    return zh ? '记录主机和农具型号、安装位置及连接方式。不要进入悬起的农具下方。' :
      'Note the tractor and implement models, mount location and connection type. Stay clear of raised implements.';
  }
  if (['interior', 'display', 'guidance', 'receiver', 'cable', 'sensor'].includes(part)) {
    return zh ? '核对设备或终端型号、软件版本和屏幕上的完整提示。' :
      'Record the device model, software version and complete on-screen message.';
  }
  return zh ? '查手册时对照实机铭牌、出厂序列号、选装件和手册版次。' :
    'Match the machine plate, serial number, installed options and manual edition.';
}

/** Exact gallery requests describe a rendered assembly or cite the
 * displayed specification. They never create simulated diagnostic facts. */
export function exhibitInquiry(question: string): DiagnosticReply | undefined {
  if (question.length > 180 || !/农机大厅|gallery|有哪些需要核对的资料/.test(question)) return;
  const cutaway = cutawayInquiry(question);
  if (cutaway) return cutaway;
  const selection = (gallery ??= drafts()).get(normalized(question));
  if (!selection) return;
  const { id, zh, part, dimension } = selection;
  const lang = zh ? 0 : 1;
  const title = (zh ? chinese : english)[id];
  const layout = exhibitDimensions[id];
  const reply: DiagnosticReply = {
    topic: title, supportLevel: 'none', understanding: '', causes: [], suggestions: [], questions: [],
    sourceNote: zh ? '农机大厅 · 展示模型。实机配置以铭牌和随车手册为准。' :
      'Equipment gallery · illustrative model. Verify the actual machine plate and operator manual.',
  };
  if (dimension && layout) {
    const value = (zh ? dimension.zh : dimension.en) + ' ' + dimension.mm + (zh ? ' 毫米。' : ' mm. ');
    const display = layout.referenceModel || layout.illustrative ? layout.variant[lang] : title;
    reply.understanding = display + ' · ' + value + layout.scope[lang];
    reply.supportLevel = 'reference_only';
    if (id === 'a2') {
      reply.topic = '6M-2104 · 外形尺寸';
      reply.sourceNote = dimensionCitation(sixM.g4) + ' · ' + sixM.g4.source +
        (zh ? '\n车型与轮胎组合见 10-1、80-10（PDF 第 35、155 页）。' : '\nModel and tires on 10-1 and 80-10 (PDF pp. 35, 155).');
    } else {
      reply.sourceNote = layout.source[lang] + ' · ' + layout.links.map(link => link.title).join(' / ');
    }
  } else if (part) {
    if (id === 'a2' && (part === 'engine' || part === 'radiator')) {
      reply.illustration = part === 'engine' ? { machine: '6m', section: 'engine', piece: 'block' } :
        { machine: '6m', section: 'cooling', piece: 'radiator' };
    }
    const [label, description] = assemblyLabel(part, zh, id);
    reply.understanding = title + ' · ' + label + '\n' + description + '\n' + checkFor(part, zh);
  } else {
    const parts = hallAssets[id].assemblies.map(key => assemblyLabel(key, zh, id)[0]).join(zh ? '、' : ', ');
    reply.understanding = zh ? title + ' 可分区查看' + parts + '。\n点选一个部件可聚焦，单独显示可看清轮廓。分解视图只说明相对位置。' :
      title + ' includes ' + parts + '.\nSelect a part to focus, or isolate it to see its shape. Exploding the model illustrates relative placement.';
    if (id === 'a2') reply.understanding += zh ? '\n切到精细模型，可打开机罩，分别查看发动机和散热器。' :
      '\nSelect Fine to lift the hood and inspect the engine and radiator.';
    if (layout) reply.understanding += '\n' + layout.scope[lang];
  }
  return reply;
}
