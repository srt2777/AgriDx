import type { ServiceOption } from './types';

/** Phrases used both for a single, grounded question and its short replies.
 * A label is never evidence that an option is installed. */
const equipment: Partial<Record<ServiceOption | 'front_hitch' | 'front_axle_suspension', string>> = {
  deere_powershift: 'PowerShift 动力换挡变速箱', deere_l3_manual: '手动换挡变速箱',
  front_axle_suspension: '前桥悬架',
  deere_autopowr: 'AutoPowr 变速箱', deere_sco: '辅助液压控制单元 SCO', deere_scu: '豪华液压控制单元 SCU',
  deere_active_seat: '主动座椅', deere_rear_pto: '后动力输出轴', rear_hitch: '后部悬挂', front_hitch: '前置三点悬挂',
  deere_starfire: 'StarFire 接收器', deere_l3_rtk: 'StarFire RTK', deere_jdlink: 'JDLink 远程信息系统',
  deere_autotrac: 'AutoTrac 自动转向系统', deere_l3_front_brakes: '前制动器', deere_l3_trailer_brakes: '拖车制动器',
  deere_l3_trailer_lights: '拖车灯具', deere_l3_itec: 'iTEC', deere_l3_joystick: '单手柄控制',
  deere_l3_filter: '排气滤清器', deere_l3_scv: '选择控制阀', deere_l3_ims: '农具管理系统 IMS',
  deere_f5_climatrak: 'ClimaTrak', deere_f5_powrquad: 'PowrQuad', deere_f5_front_brakes: '前制动器',
  deere_f5_tls: '三连杆悬架', deere_f5_optional_scv: '选装的选择控制阀', deere_ivt: 'IVT',
};
export const detailLead = (code: string) => '已记下 ' + code + ' 和随车手册版本，先核对这台车的适用条件。';
export const serialQuestion = '这台车的整机序列号是哪六位？保留开头的 0，手边没有就说“不清楚”。';
const optionPrompt = (name: string) => '这台车实际装有' + name + '吗？';
/** A table heading, online listing or hearsay does not describe this unit.
 * Leave a later, separately stated observation available for confirmation. */
export function equipmentObservation(text: string) {
  return text.replace(/(?:(?:说明书|手册|目录|资料|网页|网上)(?:上面?|里面?|中)?(?:写|提|列|说|注明|标|看到|看见|显示|有|介绍|讲|提到)|听(?:别人|人家|他们|师傅|人)?说|别人说|据说|\b(?:the )?manual (?:says|lists|mentions|shows)\b)[^。！？?!；;\n]*/gi, ' ');
}

export function equipmentQuestion(key: ServiceOption | 'front_hitch' | 'front_axle_suspension', query: string) {
  const name = equipment[key];
  if (!name || /没(?:有)?(?:装|配)|未装|未配|并非|不(?:是|确定|清楚)|说不准|可能|记不清|不晓得|不知道|还没核对/.test(query)) return;
  if (/(?:PowerShift|手动换挡变速箱|IVT|PowrQuad)/i.test(name) &&
      /(?:PowerShift|IVT|AutoPowr|手动换[档挡]|动力换[档挡]|无级变速|PowrQuad|AutoQuad|CommandQuad|e23|e19)/i.test(equipmentObservation(query))) return;
  if (key === 'deere_autopowr' && /PowerShift|手动换[档挡]|动力换[档挡]|PowrQuad|AutoQuad|CommandQuad|e23|e19/i.test(equipmentObservation(query))) return;
  return { text: optionPrompt(name), options: ['实车配备' + name, '没有配备' + name, '不清楚'] };
}

const names = [...new Set([...Object.values(equipment), 'PowerShift', '全动力换挡变速箱', 'AutoPowr', '无级变速箱',
  'AutoTrac', 'StarFire', 'JDLink', 'SCV', 'IMS', '前轮制动器', '后悬挂', '前悬挂', '主动式座椅'])];
// A front linkage can be a second independent condition on a controller row.
function optionField(label: string) {
  return /^(?:前置三点悬挂|前悬挂)$/.test(label) ? 'attachment' : 'option';
}
const normal = (s: string) => s.replace(/\s/g, '').replaceAll('档', '挡').toLowerCase();

/** Only a user-reported detail can qualify an earlier controller code.
 * A bare reply is meaningful only directly after its own single question. */
export function controllerDetailAnswer(raw: string, code: string, previous?: string) {
  const prompt = previous?.includes(detailLead(code)) ? previous : undefined;
  const text = raw.normalize('NFKC').trim().replace(/[。!]+$/, '')
    .replace(/^(?:说错了|更正一下|更正|我看了下|我看了|刚看了|确认了|查到了|刚确认过|就是那个)[,\s]*/, '');
  const serial = /^(?:整机序列号|整机编号|拖拉机序列号|整机号|序列号)\s*(?:是|为|:)?\s*(\d{6})$/.exec(text);
  if (serial) return { field: 'serial', value: '整机序列号 ' + serial[1] } as const;
  if (prompt?.includes(serialQuestion) && /^(?:是|就是|上面写的是|上面写着|写着|看清了是)?\s*\d{6}$/.test(text)) {
    return { field: 'serial', value: '整机序列号 ' + text.slice(-6) } as const;
  }
  const asked = prompt ? names.filter(name => prompt.includes(optionPrompt(name))) : [];
  if (asked.length === 1 && /^(?:嗯[,\s]*)?(?:有|有的|装了|是的|是|配了|确定有|配了这个|有装这个)$/.test(text)) {
    return { field: optionField(asked[0]), value: '实车配备' + asked[0] } as const;
  }
  const detail = text.replace(/^(?:有的|有|对|是的)[,\s]*/, '')
    .replace(/^(?:这台车|实车|车上|我这台)?(?:确认|确实)?(?:配备|配有|装有|安装了|装了|装的是|配的是|是|有)?(?:的|的是)?\s*/, '');
  const label = names.find(name => normal(name) === normal(detail));
  if (label) return { field: optionField(label), value: '实车配备' + label } as const;
  if (asked.length === 1 && /^(?:没有|没装|没配|不是|没装这个|没这个)$/.test(text)) {
    return { field: optionField(asked[0]), value: '', declined: true } as const;
  }
  const negative = /^(?:我|这台车|实车|车上)?(?:不清楚|不知道|记不清|不确定|未确认|不是|没有|未装|没装|未配备|没配)(?:是否|是不是|有没有|配备|装有|装)?\s*/.exec(text);
  const denied = negative && names.find(name => normal(name) === normal(text.slice(negative[0].length)));
  if (denied) return { field: optionField(denied), value: '', declined: true } as const;
  if (prompt?.includes(serialQuestion) && /^(?:好像|大概|看着|可能|估计|不确定|应该)(?:是|是不是)?\s*\d{6}(?:吧)?$/.test(text)) {
    return { field: 'serial', value: '', declined: true } as const;
  }
}
