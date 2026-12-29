import { oilComparison } from '../../shared/manual-reference';
import type { RetrievalContext } from '../knowledge/scope';

const make = /^(?:约翰迪尔|迪尔|JD|John\s*Deere)$/i;
const identifyBook = '请先核对前桥铭牌，暂缓加注。随车手册封面的编号和印次是什么？两个都发来，我可以核对同册不同页的记载。';
const identifyIssue = '请先核对前桥铭牌，暂缓加注。OMSJ16422 封面上的印次是什么？';
const identifyPart = '你问的是前桥壳体，还是单侧前轮轮毂？这两处的油量要分开核对，先别加油。';

function partId(part: string) {
  if (/^(?:前桥壳体|前驱桥桥壳|前驱桥壳体|前桥桥壳)$/.test(part)) return oilComparison.housing;
  if (/^(?:单侧|一侧|每侧)?(?:前轮轮毂|前桥轮毂|前驱轮毂)$/.test(part)) return oilComparison.hub;
}

// Consume the whole question. Symptoms, incompatible editions and other
// operations must stay in triage. Never choose a filling amount here.
function subject(text: string, selected: RetrievalContext) {
  const words = text.normalize('NFKC').trim().replace(/[ \t]/g, '').replace(/[?。!]+$/, '');
  const vehicle = /^(?:请问|帮我查下|帮我查一下|查一下|我这台|我的)?(约翰迪尔|迪尔|JD|JOHNDEERE)?(1054)?(?:型)?(?:拖拉机)?的?[:,]?/i.exec(words)!;
  if (!(vehicle[1] || selected.brand) || !(vehicle[2] || selected.model)) return;
  const book = /^(?:(?:操作手册|手册|说明书)(?:上|中|里|是|编号|号)?[:为]?)?(OMSJ16422)?(L4)?(?:版)?(?:手册|说明书)?(?:上|中|里)?的?[:,]?/i.exec(words.slice(vehicle[0].length))!;
  const query = words.slice(vehicle[0].length + book[0].length);
  const part = /^(?:机械前轮驱动|MFWD)?的?(.{2,8}?)的?(?:到底|应该|要)?(?:(?:加注量|油量|容量)(?:到底)?(?:是?多少升?油?|是?几升|怎么写的|怎么规定的|是啥)?|(?:加|用)(?:多少|几)升?油?)(?:呢|啊|呀)?$/i.exec(query);
  if (!part) return;
  const entryId = partId(part[1]);
  if (!entryId && part[1] !== '前桥' && part[1] !== '前驱桥') return;
  return { entryId, number: !!book[1], issue: !!book[2] };
}

export function printedOilTurn(history: { role: string; content: string }[], selected: RetrievalContext) {
  if (![1, 3, 5, 7].includes(history.length) || history[0].role !== 'user' || history[0].content.length > 140 ||
      (selected.machineType && !/^(拖拉机|tractor)$/i.test(selected.machineType.trim())) ||
      selected.engineModel || selected.faultCodes?.length || (selected.brand && !make.test(selected.brand.trim())) ||
      (selected.model && selected.model.trim() !== '1054')) return;
  const request = subject(history[0].content, selected);
  if (!request) return;
  // Only resume an immediately preceding, matching clarification. Re-read
  // the active snapshot after confirmation, never trust values from chat.
  let turn = 1;
  function answer(prompt: string) {
    const prior = history[turn], next = history[turn + 1];
    if (prior.role !== 'assistant' || prior.content !== prompt || next.role !== 'user' || next.content.length > 50) return;
    turn += 2;
    return next.content.normalize('NFKC').trim().replace(/[。!]+$/, '');
  }
  let entryId = request.entryId;
  if (!entryId) {
    if (turn === history.length) return { clarification: identifyPart };
    entryId = partId(answer(identifyPart)?.replace(/^(?:是|我问的是)/, '') ?? '');
    if (!entryId) return;
  }
  if (!request.number || !request.issue) {
    let number = request.number, issue = request.issue;
    const identifyNumber = '印次为 L4。请补充随车手册封面上的手册号，确认前先别加油。';
    while (!number || !issue) {
      const clarification = number ? identifyIssue : issue ? identifyNumber : identifyBook;
      if (turn === history.length) return { clarification };
      const followUp = answer(clarification);
      if (!followUp) return;
      const confirmation = /^(?:不是\s*[A-Z]\d{1,2}\s*[,。]?\s*)?(?:手册号?|印次|是)?\s*(OM[A-Z]{2}\d{5,6})?\s*([A-Z]\d{1,2})?(?:版)?$/i.exec(followUp);
      if (!confirmation || !(confirmation[1] || confirmation[2])) return;
      const book = confirmation[1]?.toUpperCase(), printing = confirmation[2]?.toUpperCase();
      if ((book && book !== 'OMSJ16422') || (printing && printing !== 'L4')) {
        if (turn !== history.length) return;
        return { clarification: '仍按约翰迪尔 1054 核对。这组编号和印次的两处油量还没核实，请勿套用其他版本。先别加油，请核对前桥铭牌和厂家的对应技术资料。' };
      }
      number ||= !!book;
      issue ||= !!printing;
    }
  }
  if (turn === history.length) return { entryId };
}
