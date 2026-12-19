import assert from 'node:assert/strict';
import type { ServiceOption } from '../../server/knowledge/types';
import { faultCodeKey, requestedFaultCodes } from '../../server/knowledge/fault-codes';

// A positive retrieval fixture must supply the market and installed configuration printed in the manual.
export function marketContext(source?: { required_market?: string; required_manual_issue?: string }): string {
  if (!source?.required_market) return '';
  const markets: Record<string, string> = { EU: '欧洲版', JP: '日本版', AU: '澳大利亚版', US: '美国版', NA: '北美版', CN: '中国版',
    AR: '阿根廷版', MX: '墨西哥及出口版', SA: '南美洲版', EXPORT: '英文出口版' };
  const region = markets[source.required_market];
  assert.ok(region, '未登记检索核验地区：' + source.required_market);
  return region + '，' + (source.required_manual_issue ? '版次 ' + source.required_manual_issue + '，' : '');
}

export function equipmentContext(title: string, content: string): string {
  if (!content.includes('- 报码所需配置：')) return '';
  const requested = new Set(requestedFaultCodes(title, []).filter(code => code.controller)
    .map(code => code.controller + ' ' + faultCodeKey(code.number)));
  const equipment = new Set<string>();
  for (const line of content.split('\n')) {
    if (!line.startsWith('- 报码所需配置：')) continue;
    const [codes, names] = line.slice('- 报码所需配置：'.length).split('｜');
    if (codes.split('、').some(code => requested.has(faultCodeKey(code)))) {
      for (const name of names.split('、')) equipment.add(name);
    }
  }
  return equipment.size ? '实机装有' + [...equipment].join('、') + '，' : '';
}

const serviceOptions: Record<ServiceOption, string> = {
  deere_1_family_beacon: '驾驶室已装有旋转警示灯',
  deere_1_family_cruise: '已装有巡航控制',
  direct_drive: 'Direct Drive',
  powrquad_plus: 'PowrQuad Plus',
  autoquad_plus: 'AutoQuad Plus',
  rated_50_kmh: '额定50 km/h',
  rear_hitch: '后部悬挂',
  premium_front_hitch: '增强型前悬挂',
  e19_powershift: 'e19 PowerShift',
  deere_ivt: '实车配备 IVT 无级变速箱',
  deere_ptq: '实车配备 CommandQuad 变速箱',
  deere_rear_pto: '实车配备后动力输出轴',
  deere_starfire: '实车装有 StarFire 接收器',
  deere_active_seat: '实车配备 ActiveSeat 主动座椅',
  deere_jdlink: '实车配备 JDLink 远程信息系统',
  deere_k5_standard_tires: '配标准轮胎',
  deere_k5_cab_dimensions: '配驾驶室和标准轮胎',
  deere_k5_oos_dimensions: '配 OOS 开放式操作台和标准轮胎',
  deere_k5_front_load: '10.5/80-18 轮胎，最大轮距 1200 毫米，车速 8 公里/小时',
  deere_k5_cab: '实车配备驾驶室',
  deere_k5_oos: '实车配备 OOS 开放式操作台',
  deere_k5_mfwd: '实车配备 MFWD 机械前轮驱动',
  deere_j5_mfwd: '实车配备 MFWD 机械前轮驱动',
  deere_j5_lighting_b: '实车配备 B 版照明',
  deere_j5_flanged: '实车配备法兰式车桥',
  deere_j5_light_mfwd: '实车配备 MFWD',
  deere_j5_heavy_tls: '实车配备 TLS',
  deere_j5_air_trailer: '实车配备挂车气制动',
  deere_j5_tread_rigid: '实车配备 1300 MFWD 前桥',
  deere_j5_tread_tls_plus: '实车配备 TLS Plus 前桥',
  deere_j5_weight_mfwd: '实车配备 1300 MFWD',
  deere_j5_weight_pair_mfwd: '实车配备 1150 MFWD',
  deere_j5_weight_tls: '实车配备 TLS',
  deere_k5_12_12: '实车配备 12/12 PowrReverser 变速箱，常规挡，发动机 2100 转/分，轮胎滚动半径 650 毫米',
  deere_k5_12_12_creeper: '实车配备 12/12 PowrReverser 变速箱，爬行挡，发动机 2100 转/分，轮胎滚动半径 650 毫米',
  deere_k5_24_12: '实车配备 24/12 PowrReverser 变速箱，常规挡，发动机 2100 转/分，轮胎滚动半径 650 毫米',
  deere_k5_24_12_creeper: '实车配备 24/12 PowrReverser 变速箱，爬行挡，发动机 2100 转/分，轮胎滚动半径 650 毫米',
  deere_l4_9f_3r: '发动机 2200 转/分，实车配备 9F×3R 变速箱',
  deere_l4_18f_6r: '发动机 2200 转/分，实车配备 18F×6R 变速箱',
  deere_g8_hst: '实车配备 HST 变速箱',
  deere_g8_prt: '实车配备 PRT 变速箱',
  deere_g8_cab: '实车配备驾驶室',
  deere_g8_oos: '实车配备 OOS 开放式操作台',
  deere_powershift: '实车配备 PowerShift 全动力换挡变速箱',
  deere_autotrac: '实车配备 AutoTrac 自动转向系统',
  kubota_wsm_gear: '机械变速',
  kubota_wsm_hst: 'HST',
  open_platform: '踏板平台型',
  mf300_cab: '驾驶室型',
  mf300_heated_cab: '实车装有封闭式驾驶室，实车装有暖风系统',
  mf300_dry_air_filter: '干式空气滤清器',
  mf300_oil_bath_air_filter: '油浴式空气滤清器',
  mf300_single_clutch: '单级离合器',
  mf300_dual_clutch: '双级离合器',
  mf300_clutch_305: '305毫米离合器',
  mf300_clutch_330: '330毫米离合器',
  mf300_12_speed: '十二挡变速器',
  mf300_single_clutch_305: '305毫米单级离合器',
  mf300_mki_8_speed: '八挡非同步变速器',
  mf300_mki_8_speed_dual_clutch: '八挡非同步变速器双级离合器',
  mf300_zf_mki_8_speed: '八挡ZF同步变速器',
  mf300_mki_8_speed_either: '八挡非同步变速器',
  mf300_6_speed_mechanical_shuttle: '六挡机械换向变速器',
  mf300_mkii_12_speed: '十二挡同步MK II变速器',
  mf300_mkii_12_multi_power: '十二挡Multi-Power变速器',
  mf300_rear_axle_standard: '普通型后桥',
  mf300_rear_axle_heavy: '加强型后桥',
  mf300_pavt_rear_wheels: '装有PAVT后轮',
  mf300_hydraulic_trailer_brake: '装有液压拖车制动分配阀',
  mf300_concentric_brakes: '同心式制动',
  mf300_tangential_brakes: '切向式制动',
  mf300_single_speed_pto: '单速动力输出轴',
  mf300_ground_speed_540_pto: '单速540地速式动力输出轴',
  mf300_two_speed_pto: '双速动力输出轴',
  mf300_either_speed_pto: '单速动力输出轴',
  mf300_two_speed_mechanical_pto: '双速机械动力输出',
  mf300_two_speed_independent_pto: '双速独立动力输出',
  mf300_independent_pto: '独立动力输出',
  mf300_single_speed_independent_pto: '单速独立动力输出',
  mf300_mechanical_pto_cover: '双速机械动力输出',
  mf300_front_wheel_2wd: '两驱前轮',
  mf300_front_wheel_4wd: '四驱前轮',
  mf300_front_autolock: '四驱 Autolock 前差速器',
  mf300_front_hydralock: '四驱 Hydralock 前差速器',
  mf300_pressed_front_wheel_disc: '两驱前轮冲压轮盘',
  mf300_flat_front_wheel_disc: '两驱前轮平式轮盘',
  mf300_standard_rear_wheels: '标准型后轮',
  mf300_lift_assist_cylinder: '装有辅助提升缸',
  mf300_steering_without_auxiliary_hydraulics: '四驱，没有安装辅助液压',
  mf300_steering_with_auxiliary_hydraulics: '四驱，装有辅助液压',
  mf300_steering_combined_pump_reservoir: '转向泵与油箱一体',
  mf300_steering_sundstrand: '转向泵配备 Sundstrand 泵',
  mf300_steering_bendix: '转向泵配备 Bendix Hydraquip 泵',
  mf300_auxiliary_standard_pump_combined_flow: '标准流量泵，单速动力输出轴，合流模式',
  mf300_auxiliary_high_pump_combined_flow: '大流量泵，双速动力输出轴，合流模式',
  mf300_multi_power_solenoid: '实车装有 Multi-Power 电磁阀',
  mf300_auxiliary_distributor_detent: '实车装有带定位锁止的分配阀',
  mf300_auxiliary_cold_start_valve: '实车装有外置辅助泵冷启动阀',
  mf300_auxiliary_cessna_pump: '实车装有 Cessna 辅助液压泵',
  mf300_auxiliary_bosch_pump: '实车装有 Bosch 辅助液压泵',
  mf300_auxiliary_sundstrand_pump: '实车装有 Sundstrand 辅助液压泵',
  mf300_auxiliary_combined_flow: '实车装有辅助液压合流回路',
  mf300_hitch_interchangeable_no_assist: '实车装有可换球头下拉杆，没有辅助提升油缸',
  mf300_hitch_interchangeable_one_assist: '实车装有可换球头下拉杆，实车装有一支辅助提升油缸',
  mf300_hitch_fixed_or_hook_no_assist: '实车装有固定球头下拉杆，没有辅助提升油缸',
  mf300_hitch_fixed_or_hook_one_assist: '实车装有固定球头下拉杆，实车装有一支辅助提升油缸',
  mf300_hitch_hook_two_assist: '实车装有挂钩端下拉杆，实车装有高载悬挂，实车装有两支辅助提升油缸',
  mf300_hitch_interchangeable_standard: '实车装有可换球头下拉杆，标准车身，标准悬挂',
  mf300_hitch_fixed_standard: '实车装有固定球头下拉杆，标准车身，标准悬挂',
  mf300_hitch_hook_standard: '实车装有挂钩端下拉杆，标准车身，标准悬挂',
  mf300_hitch_pivot_end: '实车装有摆动端下拉杆',
  mf300_hitch_pivot_standard: '实车装有摆动端下拉杆，标准车身',
  mf300_hitch_pivot_low: '实车装有摆动端下拉杆，低矮车身',
  mf300_hitch_telescopic_end: '实车装有伸缩端下拉杆，标准车身',
  mf300_hitch_fixed_high: '实车装有固定球头下拉杆，实车装有高载悬挂',
  mf300_hitch_hook_high: '实车装有挂钩端下拉杆，实车装有高载悬挂',
  mf300_drawbar_swinging: '实车装有摆动牵引杆',
  mf300_drawbar_telescopic_hook: '实车装有伸缩牵引杆挂钩',
  mf300_drawbar_telescopic_clevis: '实车装有伸缩牵引杆叉耳',
  mf300_drawbar_auto_hook: '实车装有自动挂钩',
  mf300_open_drawbar_auto_hook: '台阶式平台，没有驾驶室，实车装有自动牵引挂钩',
  mf300_cab_tow_hook: '实车装有封闭式驾驶室，实车装有牵引挂钩',
  mf300_drawbar_swinging_heavy: '实车装有加强型摆动牵引杆',
  mf300_drawbar_auto_hook_normal: '实车装有普通作业型自动牵引挂钩',
  mf300_electrical_3_4_cylinder: '实车装有三缸发动机',
  mf300_electrical_6_cylinder: '实车装有六缸发动机',
  mf300_electrical_early: '整机序列号 V52267',
  mf300_electrical_early_cab: '整机序列号 V52267，实车装有封闭式驾驶室',
  mf300_electrical_early_platform: '整机序列号 V52267，台阶式平台，没有驾驶室',
  mf300_fuse_early_global: '整机序列号 V52267，实车装有全球版配线',
  mf300_fuse_early_global_cab: '整机序列号 V52267，实车装有全球版配线，实车装有封闭式驾驶室',
  mf300_fuse_early_na: '整机序列号 V52267，实车装有北美版配线',
  mf300_fuse_early_na_cab: '整机序列号 V52267，实车装有北美版配线，实车装有封闭式驾驶室',
  mf300_wiring_legend_early: '整机序列号 V52267，查早期配线图例',
  mf300_wiring_legend_late: '整机序列号 V52268，查后期配线图例',
  mf300_electrical_3_cylinder: '实车装有三缸发动机',
  mf300_electrical_4_6_cylinder: '实车装有四缸发动机',
  mf300_electrical_global: '实车装有全球版配线',
  mf300_electrical_na: '实车装有北美版配线',
  mf300_electrical_inline: '实车装有全球版配线',
  mf300_fuse_late_main_common: '整机序列号 V52268，实车装有全球版配线',
  mf300_fuse_late_na_platform: '整机序列号 V52268，实车装有北美版配线，台阶式平台，没有驾驶室',
  mf300_fuse_late_global_cab: '整机序列号 V52268，实车装有全球版配线，实车装有封闭式驾驶室',
  mf300_fuse_late_na_cab: '整机序列号 V52268，实车装有北美版配线，实车装有封闭式驾驶室',
  mf300_battery_original_platform_or_black_cab: '整机序列号 N12069，实车装有黑色驾驶室',
  mf300_battery_low_cold: '实车装有低矮驾驶室，实车用于寒冷气候',
  mf300_battery_low_silver_temperate: '整机序列号 N12070，实车装有银色低矮驾驶室，实车用于温和气候',
  mf300_battery_hiline_temperate: '整机序列号 N11006，实车装有HiLine驾驶室，实车用于温和气候',
  mf300_battery_low_temperate: '实车装有低矮驾驶室，实车用于温和气候',
  mf300_battery_low_temperate_or_cold: '实车装有低矮驾驶室，实车用于温和气候',
  mf300_battery_hiline_temperate_or_cold: '实车装有HiLine驾驶室，实车用于寒冷气候',
};

export function serviceOptionContext(option: ServiceOption | undefined, manualNumber?: string, model?: string): string {
  if (option === 'deere_j5_tread_rigid' && model?.toUpperCase() === '7210R') return '实车配备 1150 MFWD 前桥';
  if (option === 'deere_j5_weight_pair_mfwd' && model?.toUpperCase() === '7230R') return serviceOptions.deere_j5_weight_mfwd;
  if (option === 'deere_ptq' && manualNumber === 'OMAR232114') return '实车配备 PowrQuad Plus 变速箱';
  return option ? serviceOptions[option] : '';
}
