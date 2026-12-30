import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { archiveModelKey, canonicalBrand, type RetrievalContext } from '../knowledge/scope';
import { choices, cutawayQuestion, titles, type SectionMachine } from '../../shared/cutaway-guide';
import { partGuide, type PartGuide, type Section } from '../../shared/section-parts';
import { aliases } from '../../shared/illustration-names';
import { sixMInquiry } from './six-m-service';
import { sixMTopics } from '../../shared/service-topics';
import { anatomy, type Illustration } from '../../shared/section-links';
import { cutawayInquiry } from './cutaway-inquiry';

// Exact noun phrases only. The gallery's fuzzy symptom search is deliberately
// broader. "看看电池接线图" or a real fault appended to a request for a
// picture must still go through risk, evidence and applicability checks.
const compact = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\s․.，,。·、:！!?？“”"'’()\-‐‑–—]/gu, '');
type Target = { section: Section; piece?: PartGuide };
const names = new Map<SectionMachine, Map<string, Target | null>>();

function namesFor(machine: SectionMachine) {
  const known = names.get(machine);
  if (known) return known;
  const map = new Map<string, Target | null>();
  function register(term: string, node: Target) {
    const key = compact(term);
    const prior = map.get(key);
    const clash = prior !== undefined && (prior?.section !== node.section || prior?.piece !== node.piece);
    map.set(key, clash ? null : node);
  }
  for (const section of choices[machine]) {
    const assemblies = [...titles[section], ...aliases(section)].map(compact);
    for (const term of assemblies) register(term, { section });
    for (const piece of Object.values(partGuide[section])) {
      for (const term of [...piece.label, ...aliases(section, piece.id)]) register(term, { section, piece });
    }
  }
  names.set(machine, map);
  return map;
}

function locate(machine: SectionMachine, noun: string) {
  const index = namesFor(machine);
  if (index.has(noun)) return index.get(noun);
  // A full assembly disambiguates names shared by two parts (e.g. 活塞).
  for (const section of choices[machine]) {
    for (const term of [...titles[section], ...aliases(section)]) {
      const base = compact(term);
      if (!noun.startsWith(base)) continue;
      const short = noun.slice(base.length).replace(/^(?:里面|里边|里|上)?的?/, '');
      const found = Object.values(partGuide[section]).filter(p =>
        [...p.label, ...aliases(section, p.id)].some(word => compact(word) === short));
      if (found.length === 1) return { section, piece: found[0] };
    }
  }
}

const picture = /剖面图?|剖视图|剖图|结构图|分解图|拆解图|爆炸图|三维图|示意图|cutaway|explodedview|diagram/;
const looking = /有(?:没有)?(?:照片|图示|图看|相关图|图吗|图么)|给我看|帮我看|我想看|能看|看看|看一下|看下|长啥样|长什么样|里面是?(?:什么|啥)样|有图吗|showme|cani(?:see|have)/;
const opener = /^(?:嗯|就是|这个|那个|能不能|能|可以|给|帮|我想|我|请|麻烦|一下|下|看一看|看看|看|想|来个|来一张|展示|打开|看个|的|这台|那台|这辆|这款|please|showme|canisee|canihave|the)/;
const closer = /(?:的|里面|里边|那个|在哪儿?|是什么样子?|是啥样|什么样子?|啥样|样子|长啥样|长什么样子?|呀|呢|呗|嘛|吗|啊|吧|给个|给我看一下|给我看看|给我看|能不能|能看看|能看|看看|看一下|有没有图|有图|有照片|有图示|有图看|有相关图|么|please)$/;
function strip(text: string) {
  // Bounded passes only. No fuzzy removal of safety language or qualifiers.
  for (let i = 0; i < 12; i++) {
    const next = text.replace(opener, '').replace(closer, '');
    if (text === next) break;
    text = next;
  }
  return text;
}

const deere = /(?:(?:约翰)?迪尔|johndeere)?6m2104(?:g4)?(?![0-9])/;
const honghu = /(?:国科)?(?:鸿鹄|honghu)t(?:70|七[零〇])(?![0-9])/;

function currentMachine(text: string, scope: RetrievalContext) {
  if (scope.engineModel || scope.faultCodes?.length ||
    scope.machineType && !/拖拉机|新能源|无人农机|tractor|electric|autonomous/i.test(scope.machineType)) return;
  const brand = canonicalBrand(scope.brand);
  const model = archiveModelKey(scope.model ?? '');
  if (honghu.test(text) || model === 't70' && brand === '鸿鹄') {
    if ((!brand || brand === '鸿鹄') && (!model || model === 't70')) return 't70';
  } else if ((deere.test(text) || /^6m2104(?:g4)?$/.test(model)) &&
      (!brand || brand === '约翰迪尔') && (!model || /^6m2104(?:g4)?$/.test(model))) return '6m';
}

const sensors = ['想看哪一处的结构示意？', 'Which sensor illustration do you want?'] as const;
const brandCheck = ['T70 有同名设备。你说的是哪家厂商的 T70？', 'Which manufacturer made this T70?'] as const;
function clarification(zh: boolean, brand: boolean): DiagnosticReply {
  return {
    topic: zh ? '选择结构示意' : 'Choose an illustration',
    understanding: brand ? (zh ? '先核对厂家，避免把不同设备的图混在一起。' : 'Check the manufacturer before opening a drawing.') :
      (zh ? '鸿鹄 T70 的定位天线和前向雷达是两处不同的部件。' : 'The positioning antenna and front radar on the Honghu T70 are separate assemblies.'),
    supportLevel: 'none', causes: [], suggestions: [],
    questions: [{ text: (brand ? brandCheck : sensors)[zh ? 0 : 1],
      ...(!brand && { options: zh ? ['定位天线', '前向雷达'] : ['Positioning antenna', 'Front radar'] }) }],
    sourceNote: zh ? '农机大厅 · 结构示意。' : 'Equipment gallery · illustrative model only.',
  };
}

function requestedNoun(raw: string) {
  const text = compact(raw).replace(/^(?:换个车|换一台车|另外一台|换个拖拉机|换个机器|补充)/, '');
  return picture.test(text) || looking.test(text) ? text : '';
}

export function drawingRequest(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext,
  prior?: Illustration, vehicleStart?: number) {
  const current = history.at(-1);
  if (!current || current.role !== 'user' || current.content.length > 112) return;
  let text = requestedNoun(current.content);
  const previous = history.at(-2);
  const request = history.at(-3);
  // The operator must supply the name. The preceding question tells us
  // what was being clarified, and cannot supply a machine by itself.
  if (!text && previous?.role === 'assistant' && request?.role === 'user') {
    const answer = compact(current.content).replace(/^(?:补充|followup)/, '');
    if (brandCheck.some(prompt => previous.content.includes(prompt)) &&
        /^(?:(?:国科)?鸿鹄|honghu)(?:t70)?(?:的|拖拉机|tractor)?$/.test(answer)) {
      text = requestedNoun(request.content).replace(/t70/, 'honghut70');
    } else if (sensors.some(prompt => previous.content.includes(prompt)) &&
        /^(?:定位天线|前向雷达|雷达|天线|positioningantenna|frontradar)$/.test(answer) &&
        honghu.test(compact(request.content))) {
      text = answer + 'cutaway';
    }
  }
  if (!text) return;
  const machine = currentMachine(text, scope);
  const zh = /[\u3400-\u9fff]/.test(text);
  if (!machine) {
    if (!scope.brand && !scope.engineModel && !scope.faultCodes?.length && (!scope.machineType || /拖拉机|tractor/i.test(scope.machineType)) &&
        archiveModelKey(scope.model ?? '') === 't70' && !honghu.test(text) &&
        locate('t70', strip(text.replace('t70', '').replace(picture, '')))) return clarification(zh, true);
    return;
  }
  const noun = strip(text.replace(machine === '6m' ? deere : honghu, '').replace(picture, ''));
  if (machine === 't70' && /^(?:传感器|感应器|sensor)$/.test(noun)) return clarification(zh, false);
  if (!noun && !deere.test(text) && !honghu.test(text) && !prior &&
      machine === '6m' && previous?.role === 'assistant' && request?.role === 'user') {
    // Re-evaluate the user's own preceding issue, never an arbitrary part
    // name contained in a model response. No diagram is repair evidence.
    const earlier = sixMInquiry(history.slice(0, -2), scope, vehicleStart);
    if (earlier && !earlier.reply) prior = anatomy[earlier.key];
    else if (earlier?.reply?.questions.length) {
      const named = (['stopped', 'slow', 'crank'] as const).find(key => sixMTopics[key].title === earlier.reply?.topic);
      if (named) prior = anatomy[named];
    }
  }
  if (!noun && prior?.machine === machine && !deere.test(text) && !honghu.test(text)) {
    const piece = Object.values(partGuide[prior.section]).find(item => item.id === prior.piece);
    if (!prior.piece || piece) return cutawayInquiry(cutawayQuestion(machine, prior.section, zh, piece));
    return;
  }
  const target = noun && locate(machine, noun);
  if (!target) return;
  return cutawayInquiry(cutawayQuestion(machine, target.section, zh, target.piece));
}
