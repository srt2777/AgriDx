import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from './conversation';

const assembled = /拼装|手搓|小厂拼|自己(?:拼|攒|组装)|自制|自攒|改装|换装|移植|改过|改成|换过发动机|配错/;
export const customBuildMentioned = (text: string) => assembled.test(text);

const engineFamilies = [
  { tractor: /^ME30[04]$/i, engines: ['JD390', 'ZN390T'] },
  { tractor: /^ME32[04]$/i, engines: ['TY395'] },
  { tractor: /^ME35[04]$/i, engines: ['SL3100ABT'] },
];

// ME30/35, page 8. The names in a comparison or a correction
// cannot by themselves identify which engine is installed.
export function matchingCompactEngine(machine: string, supplied: readonly string[]) {
  const variants = engineFamilies.find(group => group.tractor.test(machine));
  return !!variants && new Set(supplied).size === 1 && variants.engines.includes(supplied[0]);
}

/** A donor model identifies a reference, never the configuration of a
 * different vehicle. This handles parts selection only, not a live fault. */
export function nonstandardPartQuestion(text: string, model?: string): DiagnosticReply | undefined {
  const t = text.normalize('NFKC').replace(/\s/g, '');
  if (/不是(?:拼装|改装|手搓|自制)|没(?:有)?改|异常|不动|升不|抬不|举不|漏|喷|伤|烫|失灵|失控|被压|抖|响|冒烟|发热|怎么装|怎么改|调压|拆|失火|方向|刹车|故障码|报警/.test(t)) return;
  const custom = customBuildMentioned(t);
  if (custom && /螺栓|力矩|扭矩|油品|机油|液压油|润滑油/.test(t) &&
      !/油泵/.test(t) && /扭矩|力矩|规格|什么油|黏度|粘度|加多少/.test(t)) {
    return {
      topic: '实装部件核对', supportLevel: 'none', causes: [], suggestions: [],
      understanding: '改装或拼装后，原车手册的用油或紧固参数可能已不适用。请先按实装总成的标识和装配记录核对，不要套用相近机型的数值。非法拼装的拖拉机禁止使用。',
      questions: [{ text: '要核对的是哪个部位，现有资料里能看到该总成的厂牌和型号吗？' }],
      sourceNote: '通用安全提示，实装配置待核对。',
    };
  }
  if (!/(?:液压|提升)油?泵/.test(t) ||
      !/型号|旋向|能不能用|能用吗|通用|配哪|配什么|选什么|用什么|照搬|行不行|照着|参照|选哪/.test(t)) return;
  if (!custom) {
    const engines = t.toUpperCase().match(/(?<![A-Z0-9_-])(?:JD390|ZN390T|TY395|SL3100ABT)(?![A-Z0-9_-])/g);
    if (!model || !/^ME3[025][04]$/i.test(model) || !engines?.length || matchingCompactEngine(model, engines)) return;
    return {
      topic: '液压泵配置', supportLevel: 'none', causes: [], suggestions: [],
      understanding: '所报发动机和整车型号无法对应到唯一的原配液压泵。不要按相似型号选泵或试装。',
      questions: [{ text: '请核对已有照片或装配记录，实装的发动机完整型号是什么？' }],
      sourceNote: '实装配置待核对。',
    };
  }
  return {
    topic: '实装液压泵核对', supportLevel: 'none', causes: [], suggestions: [], questions: [],
    understanding: '先不要照搬另一台车的液压泵型号。即使发动机相同，也要核实泵的旋向、轴端、安装接口和液压系统要求。请把已有的发动机、旧泵铭牌照片和装配记录交给维修人员核对。不要试装、启动或拆管。非法拼装的拖拉机禁止使用。',
    sourceNote: '通用安全提示，实装配置待核对。',
  };
}

// ME300 and ME304 each have two possible engines in the same manual.
// Ask for the installed engine before looking up a pump or rotation. A bare
// engine code is accepted only as the direct reply to this one question.
const pumpPrompt = '发动机铭牌上完整的型号是什么？';
const pumpLabel = (machine: string) => machine + ' 液压泵';
export function compactPumpInquiry(history: readonly DiagnosticHistoryMessage[], machine: string) {
  const last = history.at(-1);
  if (last?.role !== 'user') return;
  const prev = history.at(-2);
  const label = pumpLabel(machine);
  const answering = prev?.role === 'assistant' && prev.content.includes(pumpPrompt) && prev.content.includes(label);
  const request = answering ? history.at(-3) : last;
  if (request?.role !== 'user') return;
  const clean = (v: string) => v.normalize('NFKC').toUpperCase().replace(/[，,。\s?！!:：]/g, '');
  const topic = clean(request.content).replace(/^(?:请问|查下|查一下|帮我查一下)?(?:东方红|YTO)?/, '').replace(new RegExp('^' + machine), '');
  const id = '(?:ZN390T|JD390)';
  const engine = new RegExp('^(?:配|配套|装的|装|搭载)?(?:发动机|柴油机)?(?:铭牌)?(?:上)?(?:型号)?(?:为|是)?(' + id + ')(?:发动机|柴油机)?');
  // Anchored positive vocabulary keeps actual leaks, repairs, aftermarket
  // substitutions and mixed-machine questions with the ordinary safety route.
  const unsure = /^(?:(?:柴油机|发动机)(?:型号|铭牌)?|铭牌)(?:不清楚|不知道|不确定|看不清|没看清|没了)/;
  const target = topic.replace(unsure, '').replace(engine, '');
  if (!/^(?:的|这台车的|原配的?|手册里?的?)?(?:用的?|配的?|装的?|配什么|用什么|配哪种|用哪种)?(?:液压泵|液压油泵|提升泵|提升油泵)(?:是|的|用|用的|配|配的)?(?:什么型号|型号|哪种型号|用哪种|哪一款|哪种|旋向|向哪边转|左旋还是右旋|转向|编号)?(?:是多少|是什么|多少|是啥|是哪种|是哪个|吗|呢|啊)?$/.test(target)) return;
  const initial = topic.match(engine)?.[1];
  const answer = answering && !initial ? clean(last.content).match(new RegExp(engine.source + '$'))?.[1] : undefined;
  if (unsure.test(topic) || answering && !answer) {
    if (!unsure.test(topic) && !/^(?:(?:JD390|ZN390T)(?:还是|或)(?:JD390|ZN390T))?(?:分不清|不知道|不清楚|没看到|没看清|看不清|没有铭牌|铭牌没了|铭牌看不清|不确定|随便给一个|不用问随便给一个|不知道啊)$/.test(clean(last.content))) return;
    const reply: DiagnosticReply = {
      topic: label, supportLevel: 'none', causes: [], suggestions: [], questions: [],
      understanding: '先不要按整车型号买泵。请用已有发动机铭牌照片、随车资料或维修记录核实型号，再让维修人员比对泵的旋向和轴端。无需开机试验。',
      sourceNote: '配套柴油机尚未确认。',
    };
    return { reply };
  }
  const selected = initial ?? answer;
  if (!selected) {
    const reply: DiagnosticReply = {
      topic: label, understanding: label + '要按配套柴油机区分型号和旋向。只看整车型号还不能选泵。',
      supportLevel: 'none', causes: [], suggestions: [], questions: [{ text: pumpPrompt }],
      sourceNote: '按已有铭牌记录核对，无需起动或拆机。',
    };
    return { reply };
  }
  const question = '东方红 ' + machine + ' 配 ' + selected + ' 发动机的液压泵型号和旋向';
  return { query: question, question };
}
