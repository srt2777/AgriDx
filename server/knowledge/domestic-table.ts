import type { KnowledgeChunk } from './types';

// Printed order in the Chinese application matrices. Indexes are stable
// lookup keys, not an ordering that can be reconstructed from a catalog.
const sixE = ['1004', '1204', '1204-P', '1404', '1404-P', '1404-L', '1404-PL', '1504-L', '1504-PL'];
const fiveE = ['850', '854', '904', '954', '1000', '1004', '1100', '1104', '1200', '1204'];
const sixB = ['JD954', 'JD1104', 'JD1204-A', 'JD1354-A', 'JD1404-A', 'JD1404-A'];
// OMSU54855 L1 cover. The last two columns are 4045 and 6068 respectively.
const firstSerial = [512125, 510023, 511589, 510201, 512891, 512911];
const wearNames = [
  '活塞o形挡圈(提升器活塞)', 'o形圈2.62×17.12(提升器油缸)',
  'o形圈2.62×18.72(制动泵)', 'o形圈2.62×26.64(制动泵)',
  'o形圈3.53×24.99(制动泵)', 'o形圈31.34×3.53(后吸油管和滤筒)',
  '前灯灯泡', '后灯灯泡',
  '无纺布', 'o形圈2.62×15.88(分动箱)',
  'o形圈3.53×98.02(提升器活塞)',
];
// Accepted read-only LF headings. Never mask free text such as a symptom,
// another vehicle, or a different edition when deriving the model scope.
const lfHeadings = new Set([
  '驱动型式', '动力输出轴功率下限', '最大牵引力', '整机长度',
  '整机宽度', '驾驶室车型高度', '安全架车型高度', '轴距',
  '前轮距范围和出厂值', '后轮距范围和出厂值', '离地间隙', '前配重最大质量',
  '后配重最大质量', '最小使用质量', '前轮质量分配', '后轮质量分配',
  '转向圆半径', '前进及倒退挡数', '原配柴油机型号', '柴油机气缸数',
  '柴油机缸径和行程', '柴油机12小时功率', '柴油机标定转速', '柴油机最大转矩及转速',
  '柴油机燃油消耗率', '柴油机机油消耗率', '离合器结构', '主副离合器操纵件',
  '变速箱换向结构', '主副变速结构', '中央传动齿轮', '差速器型式',
  '差速锁结构', '最终传动型式', '前驱动桥型式', '前中央传动齿轮',
  '前差速器型式', '前最终传动型式', '分动箱结构', '机架结构',
  '水田前轮胎规格', '水田后轮胎规格', '运输时轮胎气压', '耕地时轮胎气压',
  '前驱动桥传动轴布置', '前轮前束', '前轮外倾角', '主销内倾角',
  '主销后倾角', '前轴摆角', '转向形式', '转向油泵型号和旋向',
  '转向油泵排量', '转向泵恒流流量', '转向安全阀调定压力', '液压转向器型号',
  '转向油缸直径', '转向油缸行程', '前轮最大转角', '行驶制动器型式',
  '停车制动器型式', '液压系统型式', '耕深控制方式', '提升泵型号及旋向',
  '提升主油缸直径和行程', '提升液压系统安全阀调定压力', '提升油缸安全阀开启压力', '系统最大提升力指标',
  '悬挂机构类别', '液压输出阀选择', '液压快换接头规格和数量', '液压输出流量',
  '动力输出轴型式', '动力输出轴720转对应的发动机转速', '动力输出轴可选转速', '540转动力输出轴轴径和花键',
  '720转动力输出轴轴径和花键', '动力输出轴轴头离地高度', '动力输出轴旋向', '牵引装置型式',
  '牵引销直径', '牵引销位置尺寸', '可调式牵引挂钩高度挡数', '牵引挂钩销直径',
  '电器系统电压与搭铁极性', '蓄电池型号和额定容量', '起动电机电压和功率', '交流发电机型号和输出参数',
  '前照灯规格与数量', '前停车灯规格与数量', '前转向灯规格与数量', '后停车灯规格与数量',
  '后转向灯规格与数量', '制动灯规格与数量', '仪表配置', '冷起动装置',
  '挂车插座孔数', '驾驶室前工作灯规格与数量', '驾驶室后工作灯规格与数量', '修理工作灯规格与数量',
  '水箱散热器灌注容量', '燃油箱标准及选装容量', '柴油机油底壳灌注容量', '液压转向用油灌注容量',
  '制动器用油灌注容量', '传动系灌注容量', '前驱动桥中央传动灌注容量', '前驱动桥每侧最终传动灌注容量',
]);
const names: Record<string, string> = {
  车长: '整机长度', 车宽: '整机宽度', 长度: '整机长度', 宽度: '整机宽度',
  发动机型号: '原配柴油机型号', 发动机额定转速: '柴油机标定转速',
  变速箱挡数: '前进及倒退挡数', 油箱容量: '燃油箱标准及选装容量', 燃油箱容量: '燃油箱标准及选装容量',
  机油底壳容量: '柴油机油底壳灌注容量', 电瓶型号: '蓄电池型号和额定容量',
  前轮距: '前轮距范围和出厂值', 后轮距: '后轮距范围和出厂值',
  手刹型式: '停车制动器型式', 脚刹型式: '行驶制动器型式',
};
const specificationNames = new Set([
  '整机长度', '整机宽度', '16.9-34后胎驾驶室顶高', '18.4-34后胎驾驶室顶高',
  '18.4-38后胎驾驶室顶高', '20.8-38或520/85R38后胎驾驶室顶高', '14.9-24和18.4-38型R-2轮胎驾驶室顶高', '轴距',
  '共用前轮距', '共用后轮距', 'DANAAG105桥12.4-24前胎差速器底部离地间隙', 'DANAAG105桥13.6-24前胎差速器底部离地间隙',
  'DANAAG105桥14.9-24前胎差速器底部离地间隙', 'DANAAG105桥14.9-24R-2前胎差速器底部离地间隙', 'DANAAG105桥420/85R24或16.9-24前胎差速器底部离地间隙', 'DANA733桥12.4-24前胎差速器底部离地间隙',
  'DANA733桥13.6-24前胎差速器底部离地间隙', 'DANA733桥14.9-24前胎差速器底部离地间隙', 'DANA733桥14.9-24R-2前胎差速器底部离地间隙', 'DANA733桥420/85R24或16.9-24前胎差速器底部离地间隙',
  'SRI825后胎牵引板销底部离地间隙', '最小工作重量', '标准前配重', '标准后配重',
  '分离制动器前驱开关关闭时最小转弯半径', '分离制动器前驱开关接通时最小转弯半径', '燃油箱容量', '含滤清器的曲轴箱容量',
  '机械前轮驱动车桥壳体容量', '机械前轮驱动每侧轮毂容量', '冷却系统容量', '空调制冷剂规格和质量',
  '发动机型式', '发动机型号', '发动机进气型式', '发动机冷却型式',
  '气缸数', '缸径和冲程', '发动机排量', '额定转速时发动机功率',
  '额定发动机转速', '发动机最大扭矩', '最大扭矩时的转速', '低怠速',
  '高怠速', '空气滤清器型式', '电瓶电压', '转向系统型式',
  '转向机构型式', '悬挂架型式', '悬挂架类别', '液压系统压力',
  '液压输出装置', '610毫米位置的提升能力', '前后轮胎数量', '轮胎气压范围',
  '选装件I动力输出轴外花键规格', '选装件I动力输出轴转速', '选装件I动力输出轴传动比', '选装件II动力输出轴外花键规格',
  '选装件II动力输出轴转速', '选装件II动力输出轴传动比', '选装件III动力输出轴外花键规格', '选装件III动力输出轴转速',
  '选装件III动力输出轴传动比', '选装件IV动力输出轴外花键规格', '选装件IV动力输出轴转速', '选装件IV动力输出轴传动比',
  '选装件V动力输出轴外花键规格', '选装件V动力输出轴转速', '选装件V动力输出轴传动比', '动力输出轴输出功率下限',
  '驾驶室式整机宽度', 'ROPS式整机宽度', '驾驶室顶部高度', 'ROPS顶部高度',
  '前桥壳体底部离地间隙', '驾驶室式最小工作重量', 'ROPS式最小工作重量', '最大前配重',
  '最大后配重', '最小转弯半径', '变速箱壳体容量', 'ROPS式牵引板最大力',
  '驾驶室式牵引板最大力', '牵引板最大功率', '驾驶室式最大后配重', '安全起动型式',
  '制动系统型式', '前进及倒退挡数', '液压系统型式', '液压油泵型式',
  '液压控制模式', '动力输出轴型式', '动力输出轴外花键直径', '动力输出轴转速',
  '动力输出轴传动比', '三点悬挂架类别', '下拉杆型式', '横向摆动控制',
  '驾驶室式液压输出装置', 'ROPS式液压输出装置', '12.4-24前胎差速器底部离地间隙', '14.9-24前胎差速器底部离地间隙',
  '16.9-34后胎牵引板销底部离地间隙', '18.4-34后胎牵引板销底部离地间隙', '18.4-38后胎牵引板销底部离地间隙', '牵引板最大力',
  '转向泵型式', '选项1前进及倒退挡数', '选项2前进及倒退挡数', '选项3前进及倒退挡数',
  '选项4前进及倒退挡数', '选项5前进及倒退挡数', '选项6前进及倒退挡数', '选项1液压控制模式',
  '选项2液压控制模式', '提升油缸直径', '下压力选装范围', '动力输出轴外花键规格',
  '选项1动力输出轴外花键规格', '选项1动力输出轴转速', '选项1动力输出轴传动比', '选项2动力输出轴外花键规格',
  '选项2动力输出轴转速', '选项2动力输出轴传动比', '70毫米油缸在610毫米位置的提升能力', '80毫米油缸在610毫米位置的提升能力',
  '牵引板型式',
]);
const specificationAliases: Record<string, string> = {
  长度: '整机长度', 车长: '整机长度', 总长度: '整机长度', 宽度: '整机宽度', 车宽: '整机宽度', 总宽度: '整机宽度',
  柴油箱: '燃油箱容量', 油箱: '燃油箱容量', 油箱容量: '燃油箱容量', 燃油箱: '燃油箱容量', 柴油箱容量: '燃油箱容量',
  柴油机型号: '发动机型号', 排量: '发动机排量', 缸数: '气缸数', 发动机气缸数: '气缸数',
  发动机额定转速: '额定发动机转速', 发动机额定功率: '额定转速时发动机功率', 额定功率: '额定转速时发动机功率',
  发动机最大转矩: '发动机最大扭矩', 最大扭矩: '发动机最大扭矩', 最大转矩: '发动机最大扭矩',
  发动机机油容量: '含滤清器的曲轴箱容量', 机油容量: '含滤清器的曲轴箱容量', 冷却液容量: '冷却系统容量',
  电池电压: '电瓶电压', 蓄电池电压: '电瓶电压', 最小工作质量: '最小工作重量',
  刹车型式: '制动系统型式', 发动机低怠速: '低怠速', 发动机高怠速: '高怠速',
  发动机进气方式: '发动机进气型式', 发动机冷却方式: '发动机冷却型式', 液压泵型式: '液压油泵型式',
};

// Only a complete field caption or an explicit synonym can collapse a
// question to table selectors. Never strip symptoms or conflicting values.
function specificationName(text: string) {
  const field = /^的?(.+?)(?:是?(?:多少(?:升|米|毫米|千瓦|伏|转|公斤)?|几升|几伏|多大|多长|多宽|多重|什么|哪种)|能装多少升|能加多少升|有多宽|有多长)$/.exec(text)?.[1];
  if (!field) return;
  const canonical = specificationAliases[field] ?? field;
  if (specificationNames.has(canonical)) return canonical;
}

// Read-only captions. Keep the rest of the utterance intact. A new
// edition, another model, a modification or a symptom must never disappear.
const measurements: Record<string, string> = {
  轴距: '轴距', 车长: '整机长度', 总长: '整机长度', 整机长度: '整机长度', 整车长度: '整机长度',
  车宽: '整机宽度', 整机宽度: '整机宽度', 整车宽度: '整机宽度', 离地间隙: '离地间隙',
  前轮距: '前轮距范围和出厂值', 后轮距: '后轮距范围和出厂值',
};

export function measurementField(value: string) {
  const found = /^(轴距|车长|总长|整机长度|整车长度|车宽|整机宽度|整车宽度|离地间隙|前轮距|后轮距)(?:是|有)?(?:多少(?:毫米|厘米|米|MM|CM|M)?|几米|多长|多宽|多大|多高|呢|多长啊)?$/.exec(value);
  if (found) return measurements[found[1]];
  if (/^有?多长$/.test(value)) return '整机长度';
  if (/^有?多宽$/.test(value)) return '整机宽度';
}

const speed = /^(?:挡的?|的)?(?:(?:表列|理论|行驶)?(?:行驶速度|车速|速度|表速|挡速)是?(?:多少|多快)|(?:理论上)?能跑多快|跑多快)$/;
const id = (value: string) => value.replace(/[^a-z0-9]/gi, '').toLowerCase();

function selector(model: string, manual: string, key: string, config: string, engine?: string) {
  const brand = manual ? '约翰迪尔' : '东方红';
  return { brand, model, key: '中版查表' + key.toLowerCase(), config, engine,
    identity: [brand, model, manual].filter(Boolean).join(' ') };
}

/** Accept a single table question. Never infer gearbox, serial number, tyre,
 * side, pressure or direction from a neighbouring row or a default option. */
export function domesticRequest(query: string) {
  if (query.length > 260 || !/(?:LF|OMTR|OMS[UJ])/i.test(query.normalize('NFKC'))) return;
  const q = query.normalize('NFKC').toUpperCase().trim().replace(/\s/g, '')
    .replace(/^(?:请问|帮我查一下|帮我查查|查一下)?(?:我这台|我的|这台)?/, '')
    .replace(/[?。!]+$/, '').replace(/[呢啊呀]$/, '').replace(/档/g, '挡');
  const lf = /^(?:东方红|YTO)?(LF(?:804|904|954)S)(?:拖拉机)?(?:2017年0?1月版|2017-01版)?的?(.+)$/.exec(q);
  if (lf) {
    const [, model, item] = lf;
    const lookup = (key: string) => selector(model, '', key, '按 2017 年 1 月版原厂配置');
    const measure = measurementField(item);
    if (measure) return lookup('参' + model + measure);
    const gear = /^([LHR][LMH][1-4])(.+)$/.exec(item);
    if (gear && speed.test(gear[2])) return lookup('速' + model + '挡' + gear[1]);
    const wear = /^上?(.+?)的?(?:编号和表列数量|零件号(?:和数量)?|件号)(?:是?多少)?$/.exec(item);
    if (wear) {
      const row = wearNames.indexOf(wear[1].toLowerCase().replace(/x/g, '×'));
      if (row >= 0) return lookup('参' + model + '易损件第' + (row + 1) + '项');
    }
    const field = /^(.+?)(?:是?(?:什么|多少|多大|多长|多宽|多高|多重|几升|哪种))$/.exec(item)?.[1];
    if (!field) return;
    const title = names[field] ?? field;
    if (lfHeadings.has(title) || /^易损件第(?:[1-9]|1[01])项$/.test(title)) return lookup('参' + model + title);
    return;
  }
  const jd = q.replace(/^(?:约翰迪尔|迪尔)/, '');
  const spec = /^(6E-?(\d{4}(?:-P?L|-P)?)(?:\(G4\)|G4|国四)OMTR115296D6|5E-?(\d{3,4})OMSJ34997D0)(.+)$/.exec(jd);
  if (spec) {
    const field = specificationName(spec[4]);
    if (field && spec[2] && sixE.includes(spec[2])) {
      return selector('6E-' + spec[2] + ' (G4)', 'OMTR115296 D6', '规6e' + sixE.indexOf(spec[2]) + field, '中国版 G4');
    }
    if (field && spec[3] && fiveE.includes(spec[3])) {
      const drive = ['850', '1000', '1100', '1200'].includes(spec[3]) ? '两驱' : '机械前轮驱动';
      return selector('5E-' + spec[3], 'OMSJ34997 D0', '规5e' + fiveE.indexOf(spec[3]) + field, drive);
    }
  }
  const e = /^6E-?(\d{4}(?:-P?L|-P)?)(?:\(G4\)|G4|国四)OMTR115296D6选项([IVX]{1,4})SRI(\d{3})(前进|倒车|倒退)(常规|爬行)挡([A-D][1-3][HL]?|R[A-D][1-3]?|C[AB][1-3])(.+)$/.exec(jd);
  if (e) {
    const [, type, option, sri, direction, range, gear, tail] = e;
    const model = sixE.indexOf(type);
    if (model < 0 || !speed.test(tail)) return;
    return selector('6E-' + type + ' (G4)', 'OMTR115296 D6',
      '速6e' + model + '选' + option + '胎' + sri + direction[0] + range[0] + gear, '选项 ' + option);
  }
  const f = /^5E-?(\d{3,4})OMSJ34997D0(12F\/(4|12)R)后(?:轮)?胎(1\d(?:\.\d)?-\d{2})([A-D][1-3]|R[1-4]|R[A-D][1-3])(.+)$/.exec(jd);
  if (f) {
    const [, type, box, reverse, tyre, gear, tail] = f;
    const model = fiveE.indexOf(type);
    if (model < 0 || !speed.test(tail)) return;
    return selector('5E-' + type, 'OMSJ34997 D0',
      '速5e' + model + '箱' + reverse + '胎' + id(tyre) + '挡' + gear, box + '、后胎 ' + tyre);
  }
  const b = /^(JD(?:954|1104|1204-A|1354-A|1404-A))(?:整机号|整机序列号|序列号)(\d{6})(?:发动机(4045|6068))?OMSU54855L1(.+)$/.exec(jd);
  if (!b) return;
  const [, model, serial, engine, item] = b;
  const index = sixB.indexOf(model) + (engine === '6068' ? 1 : 0);
  if ((model === 'JD1404-A') !== !!engine || Number(serial) < firstSerial[index]) return;
  const read = (key: string, config: string) => selector(model, 'OMSU54855 L1', key,
    [config, engine && '发动机 ' + engine, '整机号自 ' + firstSerial[index] + ' 起'].filter(Boolean).join('、'), engine);
  const field = specificationName(item);
  if (field) return read('规6b' + index + field, '');
  const tyre = /^(前轮|后轮)(1\d\.\d-\d{2}(?:PR-1|R-2)?)([012](?:\.\d)?)BAR(?:表列)?最大(?:负荷|载荷|承载量)(?:是?多少)?$/.exec(item);
  if (tyre) {
    return read('载6b机' + index + tyre[1] + id(tyre[2]) + '压' + Math.round(Number(tyre[3]) * 10), '');
  }
  const row = /^选项([1-6])30K后(?:轮)?胎(1\d\.\d-\d{2})(前进常规|倒车常规|前进爬行)挡([A-D][1-3]H?|[A-D]R(?:[LH1-3])?|CA[1-3])(.+)$/.exec(item);
  if (!row) return;
  const [, option, rear, range, gear, tail] = row;
  const mode = gear.includes('R') ? '倒车常规' : gear.startsWith('CA') ? '前进爬行' : '前进常规';
  if (mode !== range || !speed.test(tail)) return;
  return read('速6b' + index + '选' + option + '胎' + id(rear) + gear, '选项 ' + option);
}

export function isDomesticEntry(row: KnowledgeChunk) {
  const entry = row.entryId ?? '';
  switch (row.sourceId) {
    case 'SRC-JD-6E-G4-OMTR115296': return /^KB-JD-6E-OMTR115296-D6-(?:SRI|SPEC)-P/.test(entry);
    case 'SRC-JD-5E-D0-OMSJ34997': return /^KB-JD-5E-OMSJ34997-D0-(?:SPD|SPEC)-P/.test(entry);
    case 'SRC-JD-6B-L1-OMSU54855': return /^KB-JD-6B-OMSU54855-L1-(?:SPD|TYRE|SPEC)-P/.test(entry);
    case 'SRC-YTO-LF-MANUAL': return entry.startsWith('KB-YTO-LF-1701-');
    default: return false;
  }
}

export function domesticCell(row: KnowledgeChunk) {
  if (!isDomesticEntry(row) || row.entryType !== '机型资料') return;
  const field = /^- 图表查值：([^｜\r\n]+)｜([^｜\r\n]+)$/m.exec(row.text);
  if (!field) return;
  const keys = field[1].toLowerCase().split('、');
  if (keys.every(key => key.startsWith('中版查表'))) return { keys, value: field[2] };
}

export function domesticReading(query: string, row: KnowledgeChunk) {
  const cell = domesticCell(row);
  const req = cell && domesticRequest(query);
  if (!req || !cell?.keys.includes(req.key) || row.brand !== req.brand || !row.models?.includes(req.model)) return;
  const factory = row.scopeBoundary?.match(/前后胎 [^。\n]+/)?.[0];
  const condition = row.entryId?.includes('-SPEC-P') ? '限本册列示配置，仅供查阅。规格值不能代替调整或加注程序。'
    : req.brand === '东方红' ? '限原厂配置，改款和改装车另核。'
    : factory ? factory + '。请按实车配置核对，表速不代表实地速度。'
    : '对照原册查值，不据此判断排放阶段。';
  let text = (req.config ? req.config + '，' : '') + cell.value;
  if (req.brand === '东方红' && /(?:轴距|整机长度|整机宽度|离地间隙)$/.test(req.key)) {
    const unit = /(?:多少|几)\s*(厘米|米|cm|m)(?!m)/i.exec(query.normalize('NFKC'))?.[1].toLowerCase();
    const mm = [...cell.value.matchAll(/(?<![\d.])(\d+)\s*mm\b/gi)];
    if (unit && mm.length === 1) {
      const cm = unit === '厘米' || unit === 'cm';
      text += '按表中数值换算为 ' + (Number(mm[0][1]) / (cm ? 10 : 1000)) + (cm ? ' 厘米。' : ' 米。');
    }
  }
  return { model: req.model, condition, text };
}

/** Prefetch a small superset. Keep all gears for the chosen option and
 * tyre, or all pressures for a tyre. Only the full key can authorize a hit. */
export function domesticBand(key: string) {
  return /^(?:中版查表速6e\d选[ivx]+胎\d{3}|中版查表速6b\d选\d胎\d+|中版查表速5e\d箱\d+胎\d+|中版查表[速参]lf\d+s|中版查表载6b机\d[前后]轮[^压]+)/.exec(key)?.[0] ?? key;
}
