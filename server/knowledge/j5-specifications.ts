import type { ServiceOption } from './types';

/** Specifications in OMRE579770 J5 separate engine ratings, emissions,
 * axle series and transmission options. A model name alone cannot select
 * a fuel tank or an installed filter. The machine/issue checks are separate. */
export function j5SpecificationOptions(text: string, model: string): ServiceOption[] {
  const q = text.normalize('NFKC').toLowerCase();
  const matches = (name: RegExp) => name.test(q);
  if (!/^7(?:210|230|250|270|290|310)r$/.test(model)) return [];
  // An explicit 'without brakes/weights/reservoir/stops' selects a printed
  // column. Other negative or undecided configurations cannot select a value.
  const assertion = q
    .replace(/(?:无|不带)(?:前制动|制动|刹车|辅助储油箱|摆动限位|摆动止挡)/g, ' ')
    .replace(/(?:无|不装|不含|没有)前配重|无级变速/g, ' ');
  if (/不确定|可能是|未确定|不清楚|不详|尚未|不明|没确认|未确认|未知|不是|并非|未装|没装|未安装|没有|未配|不配|不带|不含|不装|无|已拆|拆除|未选|是否装|是否配|还是|或|假设/.test(assertion) ||
      /\b(?:not|no|without|maybe|unknown|either|or)\b/.test(assertion)) return [];

  const small = /^72[13]0r$/.test(model);
  const large = /^7(?:290|310)r$/.test(model);
  const final4 = matches(/\b(?:epa\s*)?final\s*tier\s*(?:4|iv)\b|\bft4\b|\bstage\s*iv\b/);
  const tier2 = matches(/\btier\s*(?:2|ii)\b|\bstage\s*ii\b/);
  const other = q.replace(/\b(?:final\s*tier\s*(?:4|iv)|ft4|tier\s*(?:2|ii)|stage\s*(?:ii|iv))\b/g, '');
  if ((tier2 && (!small || final4)) || /\b(?:tier|stage|it4|t[34])|国[三四]|中期|过渡期/.test(other)) return [];
  const size68 = matches(/(?<![.\d])6\.8\s*(?:l\b|升)/);
  const size90 = matches(/(?<![.\d])9(?:\.0)?\s*(?:l\b|升)/);
  if ((large && size68) || (!large && size90)) return [];
  const ec = matches(/\b97\s*\/\s*68\s*\/?\s*ec\b/);
  const ece = matches(/\bece\s*-?\s*r\s*-?\s*24\b/);
  const cq = matches(/\bcommandquad\b/);
  const ivt = matches(/\b(?:ivt|autopowr)\b/);
  const e23 = matches(/\be23\b/);
  const transmission = Number(cq) + Number(ivt) + Number(e23) === 1 &&
    !matches(/\b(?:pst|powershift|autoquad|powrquad)\b/) && (ivt || !matches(/无级变速/));
  const tls = matches(/\btls\s*(?:plus\b|\+)/);
  const lock = matches(/差速锁|全锁/);
  const limited = matches(/限滑/);
  const frontDrive = !matches(/两驱|二驱|[两二]轮驱动|\b2wd\b/);
  const rigid = matches(/\bmfwd\b|机械前轮驱动/);
  const sprung = matches(/\btls\b|悬浮前桥/);
  const mfwd = frontDrive && rigid && !sprung;
  const series1150 = matches(/\b1150\b/), series1300 = matches(/\b1300\b/);
  const suspension = frontDrive && sprung && !rigid;
  const frontBrakes = matches(/(?<!不|没|未)(?:带|装有|配有)前制动/);
  const plain = matches(/不带前制动|无前制动/);
  const acs = matches(/\bacs\b|\bactive\s*command\s*steering\b|主动指令转向/);
  const hydrostatic = matches(/静液压(?:动力)?转向/);
  const diameter = [...q.matchAll(/(?<![.\d])(100|110|120)\s*(?:mm\b|毫米)/g)];
  const axle = diameter.length === 1 && matches(/后桥|后轴/) ? diameter[0][1] : '';
  const hub = matches(/轮毂/);
  const noBrake = matches(/无制动|无刹车|不带制动/);
  const brake = matches(/(?<!不|没|未)(?:带制动|有制动|配有制动)/);
  const groups = q.match(/\bg\s*\d+\b/g);
  const size = groups?.length === 1 ? groups[0].replace(/\s/g, '') : '';
  const g47or48 = size === 'g48' || (size === 'g47' && model !== '7310r');
  // Group 49 on 7250R and group 47 on 7310R are disputed across 180-4 and 180-9.
  const g49 = size === 'g49' && !small && model !== '7250r';
  const pumps = [...q.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:cc\b|毫升|立方厘米)/g)];
  const front = matches(/前(?:置)?\s*(?:scv|选择控制阀)/);
  const rear = matches(/后(?:置)?\s*(?:scv|选择控制阀)/);
  const frontPower = matches(/前(?:置)?\s*(?:pto|动力输出轴)/);
  const rearPower = matches(/后(?:置)?\s*(?:pto|动力输出轴)/);
  const powerSpeeds = [...q.matchAll(/(?<![.\d])(\d+)\s*(e\b|rpm\b|转)/g)];
  const speed = powerSpeeds.length === 1 && /^(540|1000)$/.test(powerSpeeds[0][1]) ? powerSpeeds[0][2] : '';
  const terminal = q.match(/\b\d{4}\b/g);
  const processor = terminal?.length === 1 ? terminal[0] : '';
  const quick = matches(/快换接头|快速接合器/) && !matches(/钩形|钩端|钩式/);
  const standard = matches(/标配|标准/);
  const optional = matches(/选装|选配/);
  const intervals = [...q.matchAll(/(?<![.\d])(\d+)\s*(?:小时|h\b)/g)];
  const hours = intervals.length === 1 ? intervals[0][1] : '';
  const withAux = matches(/(?<!不|未|没)(?:带|装有)辅助储油箱/);
  const withoutAux = matches(/无辅助储油箱|不带辅助储油箱/);
  const options: [ServiceOption, boolean][] = [
    ['deere_j5_spec_aux_cq_yes', transmission && cq && small && withAux && !withoutAux],
    ['deere_j5_spec_aux_cq_no', transmission && cq && small && withoutAux && !withAux],
    ['deere_j5_spec_aux_iv_yes', transmission && ivt && withAux && !withoutAux],
    ['deere_j5_spec_aux_iv_no', transmission && ivt && withoutAux && !withAux],
    ['deere_j5_spec_aux_e23_yes', transmission && e23 && withAux && !withoutAux],
    ['deere_j5_spec_aux_e23_no', transmission && e23 && withoutAux && !withAux],
    ['deere_j5_spec_service_50', hours === '50'],
    ['deere_j5_spec_service_250', hours === '250'],
    ['deere_j5_spec_service_500', hours === '500'],
    ['deere_j5_spec_service_1000', hours === '1000'],
    ['deere_j5_spec_service_1500', hours === '1500'],
    ['deere_j5_spec_service_2000', hours === '2000'],
    ['deere_j5_spec_service_3000', hours === '3000'],
    ['deere_j5_spec_service_4500', hours === '4500'],
    ['deere_j5_spec_service_5000', hours === '5000'],
    ['deere_j5_spec_service_6000', hours === '6000'],
    ['deere_j5_spec_front_power', frontPower && !rearPower && !matches(/\b540|\b1000e\b/)],
    ['deere_j5_spec_rear_eco', !frontPower && rearPower && speed === 'e' &&
      matches(/三速|3速/) && !matches(/普通挡|标准挡|常规挡|两速|2速/)],
    ['deere_j5_spec_rear_standard', !frontPower && rearPower && (speed === 'rpm' || speed === '转') &&
      matches(/普通挡|标准挡|常规挡/) && !matches(/经济|增速|\d+e\b/)],
    ['deere_j5_spec_4100', processor === '4100'],
    ['deere_j5_spec_4600', processor === '4600'],
    ['deere_j5_spec_quick_100_std', quick && axle === '100' && small && standard && !optional],
    ['deere_j5_spec_quick_100_optional', quick && axle === '100' && small && !standard && optional],
    ['deere_j5_spec_quick_110', quick && axle === '110' && !small && model !== '7250r' && !optional],
    ['deere_j5_spec_quick_120', quick && axle === '120' && !small && model !== '7250r' && !optional],
    ['deere_j5_spec_maint_axle', mfwd || (suspension && tls)],
    ['deere_j5_spec_maint_tls', suspension && tls],
    ['deere_j5_spec_stabiliser', matches(/豪华(?:型)?稳定器/)],
    ['deere_j5_spec_wagon', matches(/货车挂钩|货车牵引装置|wagon\s*hitch/) && !matches(/拾取|pick[ -]?up/)],
    ['deere_j5_spec_pickup', matches(/拾取式(?:挂钩|牵引装置)|pick[ -]?up\s*hitch/) && !matches(/货车|wagon/)],
    ['deere_j5_spec_separator', matches(/选装(?:型)?(?:燃油)?(?:油)?水分离器/)],
    ['deere_j5_spec_cab_suspension', matches(/驾驶室悬[挂架]/) && !matches(/非悬浮|不带悬挂|无悬挂/)],
    ['deere_j5_spec_radar', matches(/双(?:波)?束雷达/)],
    ...dimensionOptions(q, size, mfwd, suspension),
    ...drawbarOptions(q),
    ['deere_j5_spec_fixed', mfwd && (!series1150 || (!series1300 && model === '7210r')) &&
      (!series1300 || model !== '7210r')],
    ['deere_j5_spec_legal', /\b2010[-/]52[-/]eu\b|2010年载荷表/.test(q) &&
      !matches(/当前|实际允许|实车允许|上路|超载|继续|能带|能拉|超速|改装|可以拉|能拖|能否/)],
    ['deere_j5_spec_pump_63', pumps.length === 1 && pumps[0][1] === '63'],
    ['deere_j5_spec_pump_85', pumps.length === 1 && pumps[0][1] === '85'],
    ['deere_j5_spec_front_scv', front && !rear],
    ['deere_j5_spec_rear_scv', rear && !front],
    ['deere_j5_spec_supported', true],
    ['deere_j5_spec_ec', ec && !ece && !matches(/pto|动力输出/)],
    ['deere_j5_spec_ece', ece && !ec && !matches(/pto|动力输出/)],
    ['deere_j5_spec_f4', final4],
    ['deere_j5_spec_t2', tier2],
    ['deere_j5_spec_68', size68],
    ['deere_j5_spec_90', size90],
    ['deere_j5_spec_cq', transmission && cq && small],
    ['deere_j5_spec_e23', transmission && e23],
    ['deere_j5_spec_iv', transmission && ivt],
    ['deere_j5_spec_cq_f4', transmission && cq && final4 && small && g47or48],
    ['deere_j5_spec_cq_t2', transmission && cq && tier2 && g47or48],
    ['deere_j5_spec_iv_f4', transmission && ivt && final4 && (g47or48 || g49)],
    ['deere_j5_spec_iv_t2', transmission && ivt && tier2 && g47or48],
    // The quick table also names G47. The detailed e23 row only names G48.
    ['deere_j5_spec_e23_f4', transmission && e23 && final4 && (size === 'g48' || g49)],
    ['deere_j5_spec_e23_t2', transmission && e23 && tier2 && g47or48],
    ['deere_j5_spec_1150', mfwd && series1150 && !series1300 && model === '7210r'],
    ['deere_j5_spec_long_100', axle === '100' && small && !matches(/特长|超长|短轴|短型/)],
    ['deere_j5_spec_axle_100', axle === '100' && small],
    ['deere_j5_spec_axle_110', axle === '110' && !small && model !== '7250r'],
    ['deere_j5_spec_axle_120', axle === '120' && !small && model !== '7250r'],
    ['deere_j5_spec_1300', mfwd && !series1150 && series1300 && model !== '7210r'],
    ['deere_j5_spec_tls', suspension],
    ['deere_j5_spec_tls_braked', suspension && frontBrakes && !plain],
    ['deere_j5_spec_tls_plain', suspension && plain && !frontBrakes],
    ['deere_j5_spec_acs', acs && !hydrostatic],
    ['deere_j5_spec_hydrostatic', hydrostatic && !acs],
    ['deere_j5_spec_1300_f4', mfwd && !series1150 && series1300 && final4 && model !== '7210r'],
    ['deere_j5_spec_1300_t2', mfwd && !series1150 && series1300 && tier2 && model === '7230r'],
    ['deere_j5_spec_tls_lock', suspension && tls && lock && !limited && !matches(/无差速锁|不带差速锁/)],
    ['deere_j5_spec_tls_slip', suspension && tls && !lock && limited && final4 && !matches(/非限滑|无限滑|不带限滑/)],
    ['deere_j5_spec_hub_plain', hub && noBrake && !brake],
    ['deere_j5_spec_hub_brake', hub && brake && !noBrake],
  ];
  return options.filter(([, allowed]) => allowed).map(([option]) => option);
}

/** The rear housing, drawbar, crop and off-centre front axle use different
 * measuring points. Turning radius additionally requires tyre, tread and angle. */
function dimensionOptions(q: string, group: string, mfwd: boolean, suspension: boolean): [ServiceOption, boolean][] {
  const compact = q.replace(/\s/g, '');
  const tyre = compact.match(/\d{3}\/\d{2}r\d{2}/g) ?? [];
  const markings = [...compact.matchAll(/第(\d{2})组/g)];
  const size = group && !markings.length ? group :
    !/g\d/.test(compact) && markings.length === 1 ? 'g' + markings[0][1] : '';
  const rear = /后轮|后胎/.test(compact) && !/前轮胎|前胎/.test(compact);
  const front = /前轮|前胎/.test(compact) && !/后轮|后胎/.test(compact);
  const offset = front && (mfwd || suspension) && /(?<![\d.])30(?:英寸|in)/.test(compact);
  const without = /无前配重|不装前配重|不含前配重|没有前配重/.test(compact);
  const withWeight = /(?<!不)含前配重|(?<!不)带前配重|(?<!未)装有前配重|加装前配重/.test(compact);
  const angles = [...compact.matchAll(/(?<![\d.])(\d+)(?:度|°)/g)];
  const turning = mfwd && tyre.length === 1 && angles.length === 1 && /(?<![\d.])60(?:英寸|in)/.test(compact)
    && /无摆动限位|无摆动止挡|不带摆动限位/.test(compact) && !/装有摆动|带有摆动|拆卸|拆除|取消/.test(compact);
  return [
    ['deere_j5_spec_nose_off', without && !withWeight],
    ['deere_j5_spec_nose_on', !without && withWeight],
    ['deere_j5_spec_rear_g47', rear && size === 'g47'],
    ['deere_j5_spec_rear_g48', rear && size === 'g48'],
    ['deere_j5_spec_rear_g49', rear && size === 'g49'],
    ['deere_j5_spec_mfwd_g47', mfwd && rear && size === 'g47'],
    ['deere_j5_spec_mfwd_g48', mfwd && rear && size === 'g48'],
    ['deere_j5_spec_mfwd_g42', mfwd && front && size === 'g42' && !tyre.length],
    ['deere_j5_spec_mfwd_g43', mfwd && front && size === 'g43' && (!tyre.length || tyre[0] === '420/85r34')],
    ['deere_j5_spec_mfwd_g44', mfwd && front && size === 'g44' && (!tyre.length || tyre[0] === '420/85r38')],
    ['deere_j5_spec_offset_g42', offset && size === 'g42' && !tyre.length],
    ['deere_j5_spec_offset_g43', offset && size === 'g43' && tyre.length === 1 && tyre[0] === '420/85r34'],
    ['deere_j5_spec_offset_g44', offset && size === 'g44' && tyre.length === 1 && tyre[0] === '420/85r38'],
    ['deere_j5_spec_turn_31', turning && tyre[0] === '420/90r30' && angles[0][1] === '31'],
    ['deere_j5_spec_turn_34', turning && tyre[0] === '380/85r34' && angles[0][1] === '34'],
    ['deere_j5_spec_turn_47', turning && tyre[0] === '420/90r30' && angles[0][1] === '47'],
  ];
}

/** Do not read a dimension or load without an unambiguous position.
 * A PTO dimension depends on splines and speed. A load uses a different
 * pair of columns for the regular and heavy-duty drawbars. */
function drawbarOptions(q: string): [ServiceOption, boolean][] {
  const compact = q.replace(/\s/g, '');
  const pto = /pto|动力输出轴/.test(compact);
  const types = [...compact.matchAll(/(?<!\d)([1-3])型|型式([1-3])(?!\d)/g)];
  const shield = pto && types.length === 1 ? (types[0][1] ?? types[0][2]) : '';
  const bar = /牵引杆|牵引板/.test(compact) && !/前牵引|2类|二类|4类|四类/.test(compact);
  const positions = [/短位|后孔|全缩回/, /中位|中孔|中间位置/, /长位|前孔|伸出位置/]
    .map((re, pos) => (re.test(compact) ? pos : -1)).filter(pos => pos !== -1);
  const position = bar && positions.length === 1 ? positions[0] : -1;
  const rpm = [...compact.matchAll(/(?<![\d.])(\d+)(?:rpm|转)/g)];
  const teeth = [...compact.matchAll(/(?<![\d.])(\d+)(?:花键|齿)/g)];
  const shaft = pto && rpm.length === 1 && teeth.length === 1 &&
    !/英寸|毫米|\dmm|″|[⅜¾]|\//.test(q) ? rpm[0][1] + '/' + teeth[0][1] : '';
  const table = /分位置表|分位置静载|按孔位/.test(compact) &&
    !/欧盟|法规|实测|允许牵引|最高车速|行驶|运输|作业|km\/h|公里|千米/.test(compact);
  const standard = /(?:3|三)类标准|(?:标准|普通)3类/.test(compact);
  const heavy = /(?:3|三)类(?:hd|重型)/.test(compact);
  const regular = table && standard && !/重型|hd|加强/.test(compact);
  const hd = table && heavy && !/普通|标准/.test(compact);
  return [
    ['deere_j5_spec_guard_1', shield === '1'],
    ['deere_j5_spec_guard_2', shield === '2'],
    ['deere_j5_spec_guard_3', shield === '3'],
    ['deere_j5_spec_bar_6_0', position === 0 && shaft === '540/6'],
    ['deere_j5_spec_bar_20_0', position === 0 && shaft === '1000/20'],
    ['deere_j5_spec_bar_21_0', position === 0 && shaft === '1000/21'],
    ['deere_j5_spec_bar_6_1', position === 1 && shaft === '540/6'],
    ['deere_j5_spec_bar_20_1', position === 1 && shaft === '1000/20'],
    ['deere_j5_spec_bar_21_1', position === 1 && shaft === '1000/21'],
    ['deere_j5_spec_bar_6_2', position === 2 && shaft === '540/6'],
    ['deere_j5_spec_bar_20_2', position === 2 && shaft === '1000/20'],
    ['deere_j5_spec_bar_21_2', position === 2 && shaft === '1000/21'],
    ['deere_j5_spec_load_std_0', position === 0 && regular],
    ['deere_j5_spec_load_hd_0', position === 0 && hd],
    ['deere_j5_spec_load_std_1', position === 1 && regular],
    ['deere_j5_spec_load_hd_1', position === 1 && hd],
    ['deere_j5_spec_load_std_2', position === 2 && regular],
    ['deere_j5_spec_load_hd_2', position === 2 && hd],
  ];
}
