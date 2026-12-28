import { cabRimEdition, cabRimModel } from '../knowledge/cab-rims';
import type { DiagnosticReply } from '../../shared/diagnosis';
import type { DiagnosticHistoryMessage } from '../knowledge/conversation';
import { clusterFields, clusterHint, withoutClusterNote, clusterQuestion, clusterSubjects, nextClusterField, type ClusterField } from '../knowledge/rim-cluster';
import { canonicalBrand, resolveScope, type RetrievalContext } from '../knowledge/scope';

const prompts: Record<ClusterField, DiagnosticReply['questions'][number]> = {
  book: { text: '随车手册的编号和印次是什么？请照抄封面的 OM 编号及旁边的 ISSUE 代号或出版日期。' },
  issue: { text: '手册封面上写的是哪一版？请照抄 ISSUE 后的字符或 OM 编号旁的完整出版日期。' },
  frame: { text: '车桥总览中，这台车的车架代号怎么写？请看同一机型那一行的 Frame Version。' },
  axle: {
    text: '要查哪种车桥？后桥请看法兰螺栓孔分布圆，别用轴径代替。',
    options: ['三段式前桥版本 2', '法兰后桥分布圆 203 mm', '法兰后桥分布圆 275 mm', '不清楚'],
  },
  standard: { text: '前轮表只适用于标准轮辋。已有记录能确认是标准轮辋吗？', options: ['标准轮辋', '不清楚'] },
  tyre: { text: '已有轮胎记录里的完整规格是什么？请保留字母、斜杠和后缀。' },
  part: { text: '轮距表同一行的 Part Number 是什么？请把字母和数字一并发来。' },
  diagram: { text: '这一行的 Rim Cluster 图组代号是什么？同一位置号在不同图里装法不同。' },
  position: { text: '图上要查的是几号位置？照抄位置号即可，不用拆轮查看。' },
};

function response(step: ClusterField | undefined, label: string, message: string) {
  return {
    reply: {
      topic: label, understanding: label + '。' + message,
      supportLevel: 'none' as const, causes: [], suggestions: [],
      questions: step ? [prompts[step]] : [], sourceNote: '依据你提供的查表条件。',
    },
  };
}

// Called only for an identified tractor after the ordinary safety and
// context checks. Reparse user text, never a number from a previous answer.
export function clusterInquiry(history: readonly DiagnosticHistoryMessage[], scope: RetrievalContext, model: string) {
  const vehicle = model.replace(/\s+/g, '');
  // A 6xxxM serial family can be covered by both a cab manual and
  // an open station manual. Resolve it from the supplied book each turn.
  const cabModel = /^6(?:(?:MH?|R)\d{2,3}|155MH)$/.test(vehicle);
  const label = model + ' 轮距图组';
  let start = history.length - 1;
  while (start >= 2 && history.length - start < 17 &&
      history[start - 1].role === 'assistant' && history[start - 1].content.includes(label) &&
      history[start - 2].role === 'user') start -= 2;
  if (start < 0 || history[start].role !== 'user') return;
  let text = history[start].content;
  if (!clusterHint.test(text) || !/轮距/.test(text) || !cabModel && !/^6\d{3}M$/.test(model)) return;
  for (let i = start; i < history.length; i += 2) {
    const info = clusterFields(text);
    if (!info) return;
    const stated = resolveScope(text, scope);
    const edition = info.book && cabRimEdition(info.book);
    if (info.book && cabModel && !edition) return;
    const cab = cabModel || !!edition;
    if (cab && info.book && edition) {
      const spec = cabRimModel(info.book, model);
      if (!spec || info.frame && !spec.frame.toLowerCase().startsWith(info.frame) ||
          info.issue && info.issue !== edition.issue ||
          (edition.market === 'EU' ? stated.otherMarketEdition : stated.incompatibleNorthAmericanMarket)) return;
    }
    if (stated.ambiguous || stated.identityConflict || stated.nonEnglishManual || stated.customBuild ||
        stated.models.length !== 1 || stated.models[0] !== vehicle.toLowerCase() ||
        (cab ? stated.cabExcluded || stated.configurations.includes('ROPS') : stated.configurations.includes('CAB')) || stated.engineModels?.length ||
        stated.manualNumbers?.some(n => n !== info.book) || stated.manualIssues?.some(issue => issue !== info.issue)) return;
    if (info.book === 'OMAL232873' && (stated.otherMarketEdition || info.issue && info.issue !== 'J5') ||
        info.book === 'OMAL232870' && (stated.incompatibleNorthAmericanMarket || info.issue && info.issue !== 'K5')) return;
    const step = nextClusterField(info);
    if (!step) {
      if (i !== history.length - 1) return;
      // Do not silently turn an unconfirmed manual number into an
      // on-board manual, or switch to another regional printing.
      if (!stated.matchedOnboardManual && !stated.europeanEdition && !stated.northAmericanEdition) return;
      if (start === i && /轮辋|轮圈|钢圈/.test(text) && clusterSubjects(text, scope.model).size) return { question: text };
      const question = clusterQuestion(info);
      if (question && clusterSubjects(question, scope.model).size) return { question };
      return;
    }
    if (i === history.length - 1) {
      const answer = response(step, label, '先核对原表条件，避免把其他装配位置的数值套过来。');
      if (step === 'axle' && (info.frame?.startsWith('mr') || info.frame === 'mw' && info.book?.startsWith('OMAL234'))) {
        answer.reply.questions = [{ ...prompts.axle,
          options: ['三段式前桥版本 2', '法兰后桥分布圆 275 mm', '法兰后桥分布圆 335 mm', '不清楚'] }];
      }
      return answer;
    }
    if (i + 2 >= history.length || !history[i + 1].content.includes(prompts[step].text)) return;
    let supplied = history[i + 2].content.normalize('NFKC').trim().replace(/[。!?]+$/, '');
    if (supplied.startsWith('补充:') && (prompts[step].options?.includes(supplied.slice(3).trim()) ||
        step === 'axle' && supplied.slice(3).trim() === '法兰后桥分布圆 335 mm')) supplied = supplied.slice(3).trim();
    if (/^(?:不太清楚|不清楚|不知道|不确定|没看清|没有照片|没有手册|跳过)$/.test(supplied) && i + 3 === history.length) {
      return response(undefined, label, '先不报轮距。有随车资料后再按车架、胎号、零件号、图组及位置核对，无需开车或拆轮。');
    }
    if (step === 'position' && /^(?:[1-9]|[12]\d|3[0-2])号?$/.test(supplied)) supplied = '位置 ' + supplied.replace(/号$/, '');
    if (step === 'diagram' && /^(?:wf8|i8|li16|rf16|l32)[x×][1-9]$/i.test(supplied)) supplied = '图组 ' + supplied;
    if (step === 'book' && /^OMAL\d{6}/i.test(supplied)) supplied = '随车手册 ' + supplied;
    const next = text + '，' + supplied;
    const parsed = clusterFields(next);
    if (!parsed?.[step]) return;
    text = next;
  }
}

// Rejected wheel-chart lookups must not turn into a request to generate
// a dimension. Only handle form-like inputs here. Extra text about a fault,
// operation or another task continues through the ordinary safety router.
export function standaloneCluster(text: string, scope: RetrievalContext):
    { reply: DiagnosticReply; question?: undefined } | { question: string; reply?: undefined } | undefined {
  const t = text.normalize('NFKC');
  if (!clusterHint.test(t) || !/轮距/.test(t) || !/轮辋|轮圈|钢圈/.test(t) ||
      !/图组|图号|零件号|\bAL\d{6}\b/i.test(t) || !/车架|OMAL(?:23287[03]|(?:229|234|243)\d{3})/i.test(t)) return;
  const unrelated = withoutClusterNote(t).replace(
    /随车|说明书|原表|操作|手册|欧洲|出口|北美|英文|版本|版次|印次|标准|三段式|法兰|螺栓|分布圆|节圆|直径|轴径|前|后|轮辋|轮圈|钢圈|车架|车桥|车轴|轮胎|零件|件号|图组|图号|位置|第|个|列|多少|什么|多大|多宽|怎么查|查看|读数|数值|查表|查一下|约翰迪尔|迪尔|拖拉机|(?:小厂|自制|拼装|改装)(?:车|机)?|手搓(?:车|机|的)?|无驾驶室|没有驾驶室|不带驾驶室|驾驶室|驾驶台|封闭式|开放式|年款|毫米|[带有非孔式桥胎款轮号位距组表版的为是]|[0-9a-z\s.,。、:?!/()×-]/gi, '');
  if (unrelated || /\b(?!(?:issue|rim|cluster|pcd)\b)[a-z]{3,}\b/i.test(t)) return;
  const local = (message: string) => response(undefined, '轮距查表', message);
  // Only a chart-only request reaches this point. A report of wheel
  // damage or a request to change a fitting still goes to the safety router.
  if (/改装|拼装|自制|小厂|手搓/.test(t)) {
    return local('这张轮距表只适用于原厂配置。先核对车桥铭牌、轮辋零件号和胎侧规格。缺少匹配的装配图时，不能照搬同型号的位置和轮距。');
  }
  const fields = clusterFields(t);
  const edition = fields?.book && cabRimEdition(fields.book);
  const cab = !!edition || /^6(?:(?:MH?|R)\s*\d{2,3}|155MH)$/i.test(scope.model ?? '');
  if (cab && /开放式|无驾驶室|没有驾驶室|不带驾驶室/.test(t)) {
    return local('这些表只覆盖原厂带驾驶室的车型。请先核对车辆配置，不能按同名车型直接套用。');
  }
  if (!cab && /驾驶室/.test(t)) {
    return local('这两册的表限原厂开放式驾驶台。请先核实实车的车架、车桥和轮辋资料，不能按相近车型套用。');
  }
  if (/(?:年款|MY\s*\d{2})/i.test(t)) return local('请先确认车辆在随车手册所列年款和配置范围内。');
  if (canonicalBrand(scope.brand) !== '约翰迪尔' || !cab && !/^6\d{3}M$/i.test(scope.model ?? '')) {
    return local('请核对铭牌品牌、完整机型和本机随车资料。不同车型即使用相同胎号，也可能对应不同轮距。');
  }
  if (!cab && scope.model?.toUpperCase() === '6145M') {
    return local('目前还不能确认这张表适用于 6145M。请按整机编号向经销商核实车架版本。');
  }
  const doc = resolveScope(text, scope);
  const expected = cab ? (edition && edition.issue) : fields?.book === 'OMAL232870' ? 'K5' : fields?.book === 'OMAL232873' ? 'J5' : undefined;
  if (fields) {
    if (!expected || fields.issue !== expected ||
        !doc.matchedOnboardManual && !doc.europeanEdition && !doc.northAmericanEdition ||
        (expected === 'J5' || edition && edition.market === 'EU' ? doc.otherMarketEdition : doc.incompatibleNorthAmericanMarket)) {
      return local('请核对随车手册的编号、封面印次和销售地区。目录日期或相近版次不足以确定轮距。');
    }
    if (!nextClusterField(fields) && !doc.ambiguous && !doc.identityConflict && !doc.customBuild &&
        !doc.nonEnglishManual && (cab ? !doc.cabExcluded && !doc.configurations.includes('ROPS') : !doc.configurations.includes('CAB')) && clusterSubjects(text, scope.model).size) {
      return { question: text };
    }
  } else if (cab) {
    return local('请核对手册编号、封面出版日期、车架、轮胎全称、件号、图组和位置。');
  } else if (!/OMAL23287(?:0\s*K5|3\s*J5)\b/i.test(t)) {
    return local('请从随车手册封面核对编号和 ISSUE 代号，不能用目录日期代替。');
  }
  return local('请核对车架、车桥、胎侧后缀、轮辋零件号和同一图组的位置号。不同图组的同号位置不能通用。');
}
