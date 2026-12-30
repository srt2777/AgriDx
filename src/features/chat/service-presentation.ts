import type { ChatKnowledgeSource } from '../../../shared/chat';
import { septemberFilterEnglish, sixMApplication } from '../../../shared/six-m-application';
import { electricArticle, electricEntries } from '../../../shared/service-topics';

// Only exact local readouts qualify. Retain any new condition, configuration
// or exception by default. EvidenceReview always has the original two lines.
const names = '6M-1654(G4)、6M-1854(G4)、6M-2104(G4)';
const cover = '仅约翰迪尔天津中国版 OMAL249104 所列 ' + names + '，封面序列号从100001起。核对整机铭牌、原始配装和软件。';
const issue = '约翰迪尔（天津）中国版 OMAL249104（15SEP2026）。整机序列号从 100001 起。适用 ' + names + '。';
const panel = '约翰迪尔天津中文操作手册 OMAL249104（15SEP2026），适用于 ' + names + '，整机序列号从 100001 起。';
const filter = '实车为图 LX696059、LX696051、LX696052 可拆壳体式液压滤清器，按 210B 节同次更换变速箱及液压两滤。';
const filterLine = '只适用于图 LX696059、LX696051、LX696052 所示的可拆壳体式液压滤清器。两处都要更换涂清洁油的新 O 形圈。按 210B 节，变速箱和液压两滤同次更换。以上力矩不能套用到变速箱滤清器或整体旋装滤芯。';

const qualifiers = new Map<string, string>([
  [filter, filterLine],
  ['对应通过选择控制阀驱动的外接油缸。', '手册对 SCV 驱动的外接油缸列出六项。'],
  ['核对选择控制阀型式以及所持册的具体版本。', '请维修人员按实装的选择控制阀型式核对流量控制。'],
  ['仅针对动作方向与预期不符。', '外接油缸方向相反，手册列出的可能原因是油缸软管接反。'],
  ['针对起动电机失灵并匹配起动保护及报码配置。', '请维修人员按实车起动保护及报码配置核对。'],
  ['针对起动马达转速慢。', '起动机转得慢，先请维修人员核对电瓶电量、电缆连接和接头氧化情况。'],
  ['发动机难起动或无法起动。防盗、电热塞和寒冷天气辅助装置各按实车配备。', '防盗和辅助装置按实车配备核对。'],
  ['装有本表所指电磁硅油风扇和相应冷却装置。', '对装有本表所列电磁硅油风扇的车辆，冷却后请维修人员分项核对'],
]);

const englishQualifiers = new Map<string, string>([
  [filter, septemberFilterEnglish],
  ['对应通过选择控制阀驱动的外接油缸。', 'For an SCV-driven external cylinder'],
  ['核对选择控制阀型式以及所持册的具体版本。', 'Have a technician verify flow control for the fitted selective control valve.'],
  ['仅针对动作方向与预期不符。', 'The manual lists reversed cylinder hoses as a possible cause of reversed motion.'],
  ['针对起动电机失灵并匹配起动保护及报码配置。', 'Have a technician verify the protection and code configuration fitted.'],
  ['针对起动马达转速慢。', 'Have a technician check battery charge, cable connections and terminal oxidation first.'],
  ['发动机难起动或无法起动。防盗、电热塞和寒冷天气辅助装置各按实车配备。', 'Verify which immobiliser and starting aids are fitted.'],
  ['装有本表所指电磁硅油风扇和相应冷却装置。', 'For the listed electronically controlled viscous fan'],

  ['限上述 6M G4 的 PLB-U 布置。可拆下上车踏板和盖接近该单元。须对照实车位号。回路定位本身不能确诊起动机或继电器已坏。',
    'The listed access is via the entry step and cover. Leave access to qualified service personnel.'],
]);

const augustScope = `仅封面6M-1654(G4)、6M-1854(G4)、6M-2104(G4)及中国版本；G4后缀保留原文，整册排放法规未独立确认；PIN、发动机、变速、选装与后续改装须匹配；CAB/ROPS、2WD/4WD整册范围未全面核验；不扩展2023报告裸6M-2104或非G4版；操作及日常维护信息不替代详细技术维修手册；仅所列证据页核对，未全书、厂家或实车验证
- 仅适用：仅本册中国版三个完整G4后缀型号，须核PIN、六缸发动机、变速箱及选装配置；不扩展裸6M或其他版本。
- 资料性质：操作、日常维护及故障候选的独立概述，不是整册翻译或技术维修手册。
- 整理日期：2026-10-13（上海）；新增120条，旧知识卡和原件保留。
仅本册中国版三个完整G4后缀型号，须核PIN、六缸发动机、变速箱及选装配置；不扩展裸6M或其他版本。仅实际配备原文所指系统、附件及相应机构时使用。`;

export function serviceFinding(text: string, scope?: string, august = false) {
  const end = text.lastIndexOf('\n');
  if (end < 1 || !scope) return;
  const applicability = text.slice(end + 1);
  const label = applicability.match(/6M-(?:1654|1854|2104)\(G4\)/)?.[0];
  const english = !applicability.startsWith('适用于');
  if (!label || applicability !== sixMApplication(label, august, english)) return;
  const content = text.slice(0, end);
  if (august) return scope === augustScope ? { applicability, remaining: '', body: content, torques: undefined } : undefined;
  if (!scope.startsWith(cover + '\n')) return;
  const line = scope.slice(cover.length + 1);
  const prefix = line.startsWith(issue) ? issue : line.startsWith(panel) ? panel : undefined;
  if (!prefix) return;
  const condition = line.slice(prefix.length);
  const repeats = (english ? englishQualifiers : qualifiers).get(condition);
  const remaining = repeats && content.includes(repeats) ? '' : condition;
  if (english) {
    const row = !remaining && condition === filter && content.endsWith('\n' + septemberFilterEnglish) &&
      /^Hydraulic filter bowl (\d+ N·m) \((\d+ mm socket)\)\. Drain plug (\d+ N·m) \((\d+ mm hex key)\)\.$/.exec(content.split('\n')[0]);
    const torques = row && content.split('\n').length === 2 ?
      [{ name: 'Hydraulic filter bowl', value: row[1], tool: row[2] }, { name: 'Drain plug', value: row[3], tool: row[4] }] : undefined;
    return { applicability, remaining, torques, body: torques ? septemberFilterEnglish : content };
  }
  const pair = !remaining && condition === filter && content.endsWith('\n' + filterLine) &&
    /^液压滤清器壳体 (\d+ N·m)（(\d+ mm 套筒)），放油塞 (\d+ N·m)（(\d+ mm 内六角)）。$/.exec(content.split('\n')[0]);
  const torques = pair && content.split('\n').length === 2 ?
    [{ name: '液压滤清器壳体', value: pair[1], tool: pair[2] }, { name: '放油塞', value: pair[3], tool: pair[4] }] : undefined;
  return { applicability, remaining, torques, body: torques ? filterLine : content };
}

const articleIntro = '仅用于机型识别及应用背景，不用于操作/维修参数。尚未取得正式说明书。\n';
const profileScope = articleIntro + '正式用户手册、配置/软件版本、性能参数待核实；报道不作为维修依据。';
const workScope = articleIntro + '不得用普通柴油机启动/充电流程替代；不能据报道认定能在所有地形或无人监护下作业。';

/** A web article is a description, never a service manual. Do not shorten
 * unfamiliar wording, new editions, pending checks or combined sources. */
export function articleCaution(source: ChatKnowledgeSource, citation: string) {
  const profile = source.entryId === electricEntries.profile;
  if ((!profile && source.entryId !== electricEntries.limits) ||
      source.sourceId !== electricArticle.id || source.version !== electricArticle.date ||
      source.locator !== (profile ? electricArticle.profile : electricArticle.limits) ||
      !source.sourceIndexed || source.referenceVerification !== 'verified' || source.applicability !== 'matched' ||
      source.status !== '已对照网页正文；未厂家复核/实车验证' ||
      citation !== [electricArticle.publisher, source.version, source.locator].join(' · ') + ' ' + source.entryId) return;
  if (profile && source.scopeBoundary === profileScope) {
    return '尚未取得正式手册，配置、软件版本和性能参数待核实。请勿把报道当作操作或维修依据。';
  }
  if (!profile && source.scopeBoundary === workScope) {
    return '尚未取得正式手册，不能套用柴油机启动或充电流程。报道未证实全地形适用或无人监护作业。';
  }
}
