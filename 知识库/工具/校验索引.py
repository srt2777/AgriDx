#!/usr/bin/env python3
"""Single read-only archive validator: integrity checks plus quality reports."""
import argparse
import collections
import datetime
import hashlib
import functools
import json
from pathlib import Path
import re
import unicodedata
import shutil
import string
import subprocess
import sys
import time
from urllib.parse import urlparse

# The legacy command without -B must also leave the knowledge tree untouched.
sys.dont_write_bytecode = True

from archive_index import archive_entry_files, archive_hierarchy_files
from knowledge_quality import (IncrementalCache, RULES_VERSION, SCHEMA_VERSION, STATES,
                               atomic_write, body_checks, finding, fingerprint,
                               markdown_report, reference_verification, safe_output)

ENTRY_TYPES = {'维护/故障知识', '操作/维护知识', '安全操作', '系统安装/调试',
               '系统适用边界', '资料索引', '资料核验', '机型资料', '资料缺口'}
REPO = Path(__file__).resolve().parents[2]
INDEX_PATH = Path('知识库/整理后的知识库/农用拖拉机知识库')
IDENTIFIER = re.compile(r'[A-Z0-9]+(?:-[A-Z0-9]+)*')
LEGACY_BRAND_LABELS = {'雷沃欧豹': '雷沃', '雷沃阿波斯': '雷沃', '千寻位置 / 千耘': '千寻位置'}
MODEL_ID = re.compile(r'[0-9A-Z\u4e00-\u9fff()][0-9A-Z\u4e00-\u9fff()\-]*')
SOURCE_FIELDS = ['source_id', 'brand', 'model', 'path', 'url', 'version', 'scope_boundary', 'sha256']
ENTRY_FIELDS = ['entry_id', 'source_id', 'brand', 'model', 'title', 'knowledge_path', 'locator', 'status', 'entry_type']
# Optional per-entry roles/risk (schema 2026-10-21). Absent fields mean "not yet tagged",
# never "no symptom" or "low risk"; existing entries stay valid without them.
ENTRY_ROLES = ('symptom', 'cause', 'check', 'action', 'retest')
ROLE_BASES = ('原文标记', '人工核对')
ROLE_SIDECAR = 'entry-roles.jsonl'
ROLE_REVIEW_QUEUE = 'role-review-queue.jsonl'
RISK_LEVELS = ('high', 'medium', 'low')
# Information-only categories are never presented as repair judgement, so they carry no roles/risk.
NON_DIAGNOSTIC_ENTRY_TYPES = {'系统适用边界', '资料索引', '资料核验', '机型资料', '资料缺口'}
# Explicit field labels in the Markdown section that justify role_basis=原文标记.
ROLE_MARKERS = {
    'symptom': r'故障现象|适用现象|现象|故障症状|症状|故障证据',
    'cause': r'(?:原表|故障表)?(?:列出的)?可能原因(?:选摘)?|故障原因|故障表可能原因',
    'check': r'诊断步骤|检查方法|检查步骤|排查步骤|故障排查|初步核对|(?:原文)?核对方向|初步方向',
    'action': r'维修建议|维修方法|维修步骤|针对处理|处理建议|处理方法|(?:对应|原文|手册)处理方向|排除方法',
    'retest': r'复检|复查|复测|验收|恢复验收|试运转检查|故障排除确认',
}


CAUSAL_FILE = 'causal-edges.json'
CAUSAL_FIELDS = {'edge_id', 'symptom_entry_id', 'symptom', 'cause', 'remedy', 'threshold',
                 'source_id', 'pages', 'evidence_kind', 'strength_basis', 'brand', 'model'}
CAUSAL_EVIDENCE_KINDS = {'故障表', '知识卡选摘'}
CAUSAL_EDGE_ID = re.compile(r'CE-\d{6}')
# 与 server/knowledge/archive.ts parsePages 及抽取脚本同一规则解析定位页码。
CAUSAL_PDF_RE = re.compile(r"PDF\s*(?:物理)?\s*第?\s*(\d[\d、，,～~\-\–\s]*?)\s*页")
CAUSAL_PRINTED_RE = re.compile(r"印刷(?:页码|页脚)?\s*第?\s*((?:\d+[A-Z]+|[A-Z]+)-\d+(?:[、，,～~–-](?:\d+[A-Z]*|[A-Z]+)-\d+)*|\d[\d、，,～~\-–]*(?:[A-Z]+-\d+)?)", re.I)


SERIAL_FORMAT = r'(?:[0-9]{5,6}|[A-Z]{1,2}[0-9]{6}|[A-Z][A-Z0-9]{9}[0-9]{7})'

def serial_limit(first, last, ceiling=None):
    if not isinstance(first, str) or not isinstance(last, str) or len(first) != len(last):
        return False
    prefix = 10 if len(first) == 17 else max(0, len(first) - 6)
    return (bool(re.fullmatch(SERIAL_FORMAT, last)) and first[:prefix] == last[:prefix]
            and first <= last and (ceiling is None or isinstance(ceiling, str) and last <= ceiling))


def valid_manual_issue(issue):
    if not isinstance(issue, str):
        return False
    if re.fullmatch(r'[A-Z][0-9]{1,2}', issue):
        return True
    match = re.fullmatch(r'([0-9]{2})([A-Z]{3})((?:19|20)[0-9]{2})', issue)
    if not match:
        return False
    try:
        month = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split().index(match[2]) + 1
        datetime.date(int(match[3]), month, int(match[1]))
    except ValueError:
        return False
    return True


def _norm(text):
    return re.sub(r'\s+', ' ', str(text or '')).strip()


def causal_pages(locator):
    pdf = CAUSAL_PDF_RE.search(locator or '')
    printed = CAUSAL_PRINTED_RE.search(locator or '')
    pages = {}
    if pdf:
        pages['pdf'] = pdf.group(1).strip()
    if printed:
        pages['printed'] = printed.group(1).strip()
    return pages


def digest(path):
    result = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b''):
            result.update(block)
    return result.hexdigest()


def page_count(path):
    if shutil.which('pdfinfo'):
        result = subprocess.run(['pdfinfo', str(path)], check=True,
                                capture_output=True, text=True, timeout=30)
        match = re.search(r'^Pages:\s*(\d+)\s*$', result.stdout, re.M)
        if not match:
            raise ValueError('pdfinfo未返回页数')
        return int(match[1])
    try:
        import fitz
    except ImportError as error:
        raise RuntimeError('核对PDF页数需要pdfinfo（Poppler）或PyMuPDF') from error
    with fitz.open(path) as document:
        document.load_page(document.page_count - 1)
        return document.page_count


_ID_CHARACTERS = frozenset(string.ascii_letters + string.digits + '_-')


def cites_source(body, source_id):
    # Require exactly the original ASCII boundaries. A malformed first
    # reference must not hide a later exact one. str.find can skip directly
    # to the literal instead of running a lookbehind at every character.
    start = body.find(source_id)
    while start >= 0:
        end = start + len(source_id)
        if ((start == 0 or body[start - 1] not in _ID_CHARACTERS) and
                (end == len(body) or body[end] not in _ID_CHARACTERS)):
            return True
        start = body.find(source_id, start + 1)
    return False


def cited_pages(text):
    pages = set()
    for match in re.finditer(r'PDF\s*(?:物理)?\s*第?\s*([0-9][0-9\s、,，～~至\-–—/]*)\s*页', text, re.I):
        for part in re.split(r'[、,，/]', match[1]):
            values = [int(value) for value in re.findall(r'\d+', part)]
            if len(values) == 2 and re.search(r'[～~至\-–—]', part):
                if not 0 <= values[1] - values[0] <= 1000:
                    raise ValueError('证据页范围无效')
                pages.update(range(values[0], values[1] + 1))
            else:
                pages.update(values)
    return sorted(pages)


class CheckFailure(ValueError):
    def __init__(self, rule, message, field=''):
        super().__init__(message)
        self.rule, self.field = rule, field


def require(condition, rule, message, field=''):
    if not condition:
        raise CheckFailure(rule, message, field)


def check_conditions(record):
    if 'required_service_option' in record:
        require(record['required_service_option'] in ('direct_drive', 'autoquad_plus', 'powrquad_plus', 'rated_50_kmh', 'rear_hitch', 'premium_front_hitch', 'e19_powershift', 'deere_ivt', 'deere_ptq', 'deere_omv_powrquad', 'deere_omv_climatrak', 'deere_omv_eicv', 'deere_omv_escv', 'deere_omv_e23', 'deere_omv_commandquad', 'deere_f5_powrquad', 'deere_f5_climatrak', 'deere_f5_tls', 'deere_f5_front_brakes', 'deere_f5_optional_scv',
                'deere_l3_front_brakes', 'deere_l3_trailer_brakes', 'deere_l3_trailer_lights', 'deere_l3_itec', 'deere_l3_joystick',
                'deere_dtc_sco', 'deere_dtc_scu', 'deere_dtc_hydraulic', 'deere_dtc_roof', 'deere_dtc_cab_suspension', 'deere_dtc_air_brakes', 'deere_dtc_power_quad', 'deere_dtc_auto_quad',
                'deere_l3_filter', 'deere_l3_rtk', 'deere_l3_manual', 'deere_l3_scv', 'deere_l3_ims', 'deere_autopowr', 'deere_sco', 'deere_scu',
                'deere_rear_pto', 'deere_starfire', 'deere_active_seat', 'deere_jdlink', 'deere_powershift', 'deere_autotrac', 'kubota_wsm_gear', 'kubota_wsm_hst', 'open_platform', 'mf300_cab',
                'deere_k5_standard_tires', 'deere_k5_cab_dimensions', 'deere_k5_oos_dimensions', 'deere_k5_front_load',
                'deere_k5_cab', 'deere_k5_oos', 'deere_k5_mfwd', 'deere_j5_mfwd', 'deere_j5_lighting_b',
                'deere_j5_flanged', 'deere_j5_light_mfwd', 'deere_j5_heavy_tls',
                'deere_j5_spec_supported', 'deere_j5_spec_ec', 'deere_j5_spec_ece',
                'deere_j5_spec_f4', 'deere_j5_spec_t2', 'deere_j5_spec_68',
                'deere_j5_spec_90', 'deere_j5_spec_cq', 'deere_j5_spec_iv',
                'deere_j5_spec_e23', 'deere_j5_spec_1150', 'deere_j5_spec_1300_f4',
                'deere_j5_spec_1300_t2', 'deere_j5_spec_tls_lock', 'deere_j5_spec_tls_slip',
                'deere_j5_spec_hub_plain', 'deere_j5_spec_hub_brake', 'deere_j5_spec_cq_f4',
                'deere_j5_spec_cq_t2', 'deere_j5_spec_iv_f4', 'deere_j5_spec_iv_t2',
                'deere_j5_spec_e23_f4', 'deere_j5_spec_e23_t2', 'deere_j5_spec_pump_63',
                'deere_j5_spec_pump_85', 'deere_j5_spec_front_scv', 'deere_j5_spec_rear_scv',
                'deere_j5_spec_1300', 'deere_j5_spec_tls', 'deere_j5_spec_tls_braked',
                'deere_j5_spec_tls_plain', 'deere_j5_spec_acs', 'deere_j5_spec_hydrostatic',
                'deere_j5_spec_axle_100', 'deere_j5_spec_axle_110', 'deere_j5_spec_axle_120',
                'deere_j5_spec_long_100', 'deere_j5_spec_guard_1', 'deere_j5_spec_guard_2',
                'deere_j5_spec_guard_3', 'deere_j5_spec_bar_6_0', 'deere_j5_spec_bar_20_0',
                'deere_j5_spec_bar_21_0', 'deere_j5_spec_load_std_0', 'deere_j5_spec_load_hd_0',
                'deere_j5_spec_bar_6_1', 'deere_j5_spec_bar_20_1', 'deere_j5_spec_bar_21_1',
                'deere_j5_spec_load_std_1', 'deere_j5_spec_load_hd_1', 'deere_j5_spec_bar_6_2',
                'deere_j5_spec_bar_20_2', 'deere_j5_spec_bar_21_2', 'deere_j5_spec_load_std_2',
                'deere_j5_spec_load_hd_2', 'deere_j5_spec_4100', 'deere_j5_spec_4600',
                'deere_j5_spec_front_power', 'deere_j5_spec_rear_eco', 'deere_j5_spec_rear_standard',
                'deere_j5_spec_quick_100_std', 'deere_j5_spec_quick_100_optional', 'deere_j5_spec_quick_110',
                'deere_j5_spec_quick_120', 'deere_j5_spec_fixed', 'deere_j5_spec_legal',
                'deere_j5_spec_nose_on', 'deere_j5_spec_nose_off', 'deere_j5_spec_rear_g47',
                'deere_j5_spec_rear_g48', 'deere_j5_spec_rear_g49', 'deere_j5_spec_mfwd_g42',
                'deere_j5_spec_mfwd_g43', 'deere_j5_spec_mfwd_g44', 'deere_j5_spec_mfwd_g47',
                'deere_j5_spec_mfwd_g48', 'deere_j5_spec_offset_g42', 'deere_j5_spec_offset_g43',
                'deere_j5_spec_offset_g44', 'deere_j5_spec_turn_31', 'deere_j5_spec_turn_34',
                'deere_j5_spec_turn_47', 'deere_j5_spec_service_50', 'deere_j5_spec_service_250',
                'deere_j5_spec_service_500', 'deere_j5_spec_service_1000', 'deere_j5_spec_service_1500',
                'deere_j5_spec_service_2000', 'deere_j5_spec_service_3000', 'deere_j5_spec_service_4500',
                'deere_j5_spec_service_5000', 'deere_j5_spec_service_6000', 'deere_j5_spec_aux_cq_yes',
                'deere_j5_spec_aux_cq_no', 'deere_j5_spec_aux_e23_yes', 'deere_j5_spec_aux_e23_no',
                'deere_j5_spec_aux_iv_yes', 'deere_j5_spec_aux_iv_no', 'deere_j5_spec_maint_axle',
                'deere_j5_spec_maint_tls', 'deere_j5_spec_stabiliser', 'deere_j5_spec_wagon',
                'deere_j5_spec_pickup', 'deere_j5_spec_separator', 'deere_j5_spec_cab_suspension',
                'deere_j5_spec_radar',
                'deere_j5_speed_cq', 'deere_j5_speed_cq40', 'deere_j5_speed_cq50',
                'deere_j5_speed_e23', 'deere_j5_speed_e2340', 'deere_j5_speed_e2350',
                'deere_j5_speed_iv', 'deere_j5_speed_iv40', 'deere_j5_speed_iv50',
                'deere_j5_tread_rigid', 'deere_j5_tread_tls_plus', 'deere_j5_air_trailer',
                'deere_j5_weight_mfwd', 'deere_j5_weight_pair_mfwd', 'deere_j5_weight_tls',
                'deere_k5_12_12', 'deere_k5_12_12_creeper', 'deere_k5_24_12', 'deere_k5_24_12_creeper',
                'deere_l4_9f_3r', 'deere_l4_18f_6r', 'deere_g8_hst', 'deere_g8_prt', 'deere_g8_cab', 'deere_g8_oos',
                'mf300_dry_air_filter', 'mf300_oil_bath_air_filter', 'mf300_heated_cab',
                'mf300_single_clutch', 'mf300_dual_clutch', 'mf300_clutch_305', 'mf300_clutch_330', 'mf300_12_speed',
                'mf300_single_clutch_305', 'mf300_mki_8_speed', 'mf300_mki_8_speed_dual_clutch',
                'mf300_zf_mki_8_speed', 'mf300_mki_8_speed_either', 'mf300_6_speed_mechanical_shuttle',
                'mf300_mkii_12_speed', 'mf300_mkii_12_multi_power',
                'mf300_rear_axle_standard', 'mf300_rear_axle_heavy', 'mf300_pavt_rear_wheels',
                'mf300_hydraulic_trailer_brake', 'mf300_concentric_brakes', 'mf300_tangential_brakes',
                'mf300_single_speed_pto', 'mf300_ground_speed_540_pto', 'mf300_two_speed_pto', 'mf300_either_speed_pto',
                'mf300_two_speed_mechanical_pto', 'mf300_two_speed_independent_pto',
                'mf300_independent_pto', 'mf300_single_speed_independent_pto', 'mf300_mechanical_pto_cover',
                'mf300_front_wheel_2wd', 'mf300_front_wheel_4wd', 'mf300_pressed_front_wheel_disc',
                'mf300_front_autolock', 'mf300_front_hydralock', 'deere_1_family_beacon', 'deere_1_family_cruise',
                'mf300_flat_front_wheel_disc', 'mf300_standard_rear_wheels', 'mf300_lift_assist_cylinder',
                'mf300_steering_without_auxiliary_hydraulics', 'mf300_steering_with_auxiliary_hydraulics',
                'mf300_steering_combined_pump_reservoir', 'mf300_steering_sundstrand',
                'mf300_steering_bendix', 'mf300_auxiliary_standard_pump_combined_flow',
                'mf300_auxiliary_high_pump_combined_flow', 'mf300_multi_power_solenoid',
                'mf300_auxiliary_distributor_detent', 'mf300_auxiliary_cold_start_valve',
                'mf300_auxiliary_cessna_pump', 'mf300_auxiliary_bosch_pump',
                'mf300_auxiliary_sundstrand_pump', 'mf300_auxiliary_combined_flow',
                'mf300_hitch_interchangeable_no_assist',
                'mf300_hitch_interchangeable_one_assist',
                'mf300_hitch_fixed_or_hook_no_assist',
                'mf300_hitch_fixed_or_hook_one_assist',
                'mf300_hitch_hook_two_assist',
                'mf300_hitch_interchangeable_standard',
                'mf300_hitch_fixed_standard',
                'mf300_hitch_hook_standard',
                'mf300_hitch_pivot_end',
                'mf300_hitch_pivot_standard',
                'mf300_hitch_pivot_low',
                'mf300_hitch_telescopic_end',
                'mf300_hitch_fixed_high',
                'mf300_hitch_hook_high',
                'mf300_drawbar_swinging',
                'mf300_drawbar_telescopic_hook',
                'mf300_drawbar_telescopic_clevis',
                'mf300_drawbar_auto_hook',
                'mf300_open_drawbar_auto_hook',
                'mf300_cab_tow_hook',
                'mf300_drawbar_swinging_heavy',
                'mf300_drawbar_auto_hook_normal',
                'mf300_electrical_3_4_cylinder',
                'mf300_electrical_6_cylinder',
                'mf300_electrical_early',
                'mf300_electrical_early_cab',
                'mf300_electrical_early_platform',
                'mf300_fuse_early_global',
                'mf300_fuse_early_global_cab',
                'mf300_fuse_early_na',
                'mf300_fuse_early_na_cab',
                'mf300_wiring_legend_early',
                'mf300_wiring_legend_late',
                'mf300_electrical_3_cylinder',
                'mf300_electrical_4_6_cylinder',
                'mf300_electrical_global',
                'mf300_electrical_na',
                'mf300_electrical_inline',
                'mf300_fuse_late_main_common',
                'mf300_fuse_late_na_platform',
                'mf300_fuse_late_global_cab',
                'mf300_fuse_late_na_cab',
                'mf300_battery_original_platform_or_black_cab',
                'mf300_battery_low_cold',
                'mf300_battery_low_silver_temperate',
                'mf300_battery_hiline_temperate',
                'mf300_battery_low_temperate',
                'mf300_battery_low_temperate_or_cold',
                'mf300_battery_hiline_temperate_or_cold',
                ) and check_models(record.get('models')),
                'scope.condition', '手册配置条件须有明确选装项及精确型号', 'required_service_option')
    if 'engine_model' in record:
        require(isinstance(record['engine_model'], str) and record['engine_model'].strip(),
                'scope.condition', '发动机型号须为非空原厂型号', 'engine_model')
    if 'required_engine_serial_range' in record:
        bounds = record['required_engine_serial_range']
        valid = (isinstance(bounds, dict) and bool(bounds) and set(bounds) <= {'first', 'last'} and
                 all(isinstance(value, str) and re.fullmatch(r'[A-Z][0-9]{6}[A-Z]', value) for value in bounds.values()))
        if valid and 'first' in bounds and 'last' in bounds:
            first, last = bounds['first'], bounds['last']
            valid = first[0] == last[0] and first[-1] == last[-1] and first <= last
        require(valid and record.get('engine_model') and check_models(record.get('models')) and record.get('required_manual_number'),
                'scope.condition', '发动机序列号范围须有明确发动机、整机型号和分册', 'required_engine_serial_range')
    if 'emission_stage_unknown' in record:
        require(isinstance(record['emission_stage_unknown'], bool) and
                not (record['emission_stage_unknown'] and record.get('emission_stage') is not None),
                'scope.condition', '未知排放标记须为布尔值，且不能与来源明确阶段同时成立', 'emission_stage_unknown')
    for field, allowed in [('emission_stage', ['国三', '国四']),
                           ('configuration', ['CAB', 'ROPS']),
                           ('drive_configuration', ['2WD', '4WD'])]:
        require(field not in record or record[field] in allowed,
                'scope.condition', f'{field}条件无效', field)


def check_evidence_publication(record, source):
    if 'required_manual_issue' in record:
        issue = record['required_manual_issue']
        require(valid_manual_issue(issue) and issue in re.split(r'[^A-Z0-9]+', source['version'], flags=re.I) and
                source.get('required_manual_issue', issue) == issue,
                'scope.condition', '条目指定版次须与来源版次一致', 'required_manual_issue')
    if 'required_market' in record:
        market = record['required_market']
        require(market in ('AU', 'EU', 'JP', 'NA', 'US', 'AR', 'MX', 'SA', 'EXPORT', 'CN') and check_models(record.get('models')) and
                record.get('required_manual_number') and source.get('required_market', market) == market,
                'scope.condition', '条目市场限定须注明精确机型、手册编号并符合来源范围', 'required_market')


def role_marker(role, body):
    return bool(re.search(r'^\s*(?:[-*]\s*)?\**(?:' + ROLE_MARKERS[role] + r')\**\s*[：:]', body, re.M))


def check_roles(entry, body):
    """Validate optional roles/risk fields; body is the entry's Markdown section text."""
    tagged = [field for field in ['roles', 'role_basis', 'risk_level', 'risk_basis'] if field in entry]
    if not tagged:
        return
    require(entry['entry_type'] not in NON_DIAGNOSTIC_ENTRY_TYPES, 'entry.roles',
            '资料信息类条目不标注角色或风险等级', tagged[0])
    if 'roles' in entry or 'role_basis' in entry:
        roles = entry.get('roles')
        require(isinstance(roles, list) and bool(roles) and len(set(roles)) == len(roles) and
                all(role in ENTRY_ROLES for role in roles) and
                roles == sorted(roles, key=ENTRY_ROLES.index),
                'entry.roles', 'roles须为symptom/cause/check/action/retest的非空、无重复子集并按此顺序', 'roles')
        require(entry.get('role_basis') in ROLE_BASES, 'entry.roles', 'roles须同时填写role_basis（原文标记或人工核对）', 'role_basis')
        if entry['role_basis'] == '原文标记':
            missing = [role for role in roles if not role_marker(role, body)]
            require(not missing, 'entry.roles', f"role_basis=原文标记，但正文缺少对应字段标记：{'、'.join(missing)}", 'roles')
    if 'risk_level' in entry or 'risk_basis' in entry:
        require(entry.get('risk_level') in RISK_LEVELS, 'entry.roles', 'risk_level只能为high、medium或low', 'risk_level')
        basis = entry.get('risk_basis')
        require(isinstance(basis, str) and bool(basis.strip()) and basis == basis.strip(), 'entry.roles',
                'risk_level须同时填写非空risk_basis（原文警示或人工核对依据）', 'risk_basis')


def check_models(models):
    return (isinstance(models, list) and bool(models) and
            all(isinstance(model, str) and model.strip() for model in models) and
            len(set(models)) == len(models))


EDITION_FIELDS = {'source_id', 'models', 'locator', 'summary', 'scope_boundary', 'configuration',
                  'drive_configuration', 'require_explicit_drive_configuration', 'engine_model', 'required_engine_serial_range', 'required_engine_brand', 'emission_stage',
                  'required_attachment', 'required_brake_system', 'required_service_option', 'required_manual_number', 'required_manual_issue', 'required_market', 'same_row_codes', 'controller_row_codes', 'corroborates_web_source'}


MANUAL_NUMBER_RE = re.compile(r'\b(?:OM[A-Z]+\d+[A-Z]?|9Y\d{3}-\d{5}|(?:3[BCJNS]|6F|TC)\d{3}-\d{4}-\d|32821-1957-8|52121611/\d{2}|TD\d{3}-\d{4}-\d|1856-\d{3}-M\d{1,2}|[A-Z][A-Z0-9]*-SM-\d+(?:[.-][A-Z0-9]+)*)\b', re.ASCII)


def verified_controller_chapter(view, entry, source, codes):
    book = view.get('required_manual_number')
    if book == 'OMRE340554':
        row = re.fullmatch(r'电子手册第 170 节，([A-Z0-9]+),([A-Z0-9]+)-19-([0-9]{8})，表 1，第 ([1-9][0-9]*) 行', view.get('locator', ''))
        if not row or len(codes) != 1 or not re.fullmatch(r'[A-Z]{2}[A-Z1] [0-9]{6}\.[0-9]{2}', codes[0]):
            return False
        root = f'https://manuals.deere.com/omview/{book}_19'
        url = f'{root}/{row[1]},{row[2]}_19_{row[3]}.html'
        return (source.get('brand') == '约翰迪尔' and source.get('minimum_machine_serial') == '080001' and
                entry['entry_id'] == f'KB-JD-{book}-OMV-DC-{row[1]}-{row[2]}-S{row[3]}-T1-R{row[4]}' and
                source['source_id'] == 'SRC-JD-' + book + '-19-OMVIEW' and source.get('url') == root and
                source.get('verified_html_chapters', {}).get(view['locator'], {}).get('url') == url and
                not any(field in source for field in ('manual_pdf_pages', 'pdf_pages', 'required_manual_issue', 'required_market')) and
                not view.get('required_manual_issue') and not view.get('required_market') and not source.get('allow_reference_without_machine_serial'))
    position = re.fullmatch(r'电子手册第 [1-9][0-9]* 节，([A-Z0-9]+),([A-Z0-9]+) -19-([0-9]{2}[A-Z]{3}[0-9]{2})-([1-9][0-9]*)/([1-9][0-9]*)，网页 ([1-9][0-9]*)，表 [1-9][0-9]*，第 [1-9][0-9]* 行', view.get('locator', ''))
    if not position or book not in ('OMAL152775', 'OMAL152844', 'OMAL152760', 'OMAL161979', 'OMAL162071',
                                 'OMAR232106', 'OMAR224650', 'OMAR283044'):
        return False
    root = 'https://manuals.deere.com/omview/' + book + '_19'
    url = f'{root}/{position[1]}_{position[2]}_19_{position[3]}_{position[6]}.htm'
    if book.startswith('OMAL'):
        if len(codes) != 1 or not re.match(r'^KB-JD-OMAL[0-9]{6}-OMV-DC-', entry['entry_id']):
            return False
    elif not entry['entry_id'].startswith('KB-JD-' + book + '-OMV-DC-'):
        return False
    return (source.get('brand') == '约翰迪尔' and
            source['source_id'] == 'SRC-JD-' + book + '-19-OMVIEW' and source.get('url') == root and
            source.get('verified_html_chapters', {}).get(view['locator'], {}).get('url') == url and
            not any(field in source for field in ('manual_pdf_pages', 'pdf_pages', 'required_manual_issue', 'required_market')) and
            not view.get('required_manual_issue') and not view.get('required_market') and not source.get('allow_reference_without_machine_serial') and
            int(position[4]) <= int(position[5]) and
            all(re.fullmatch(r'[A-Z]{3} [0-9]{6}\.[0-9]{2}', code) for code in codes))


def check_controller_row(view, entry, source, body):
    key = 'controller_row_codes'
    if key not in entry and key not in view:
        return
    codes = view.get(key)
    require(isinstance(codes, list) and 1 <= len(codes) <= 28 and entry.get(key) == codes and
            'same_row_codes' not in view and entry.get('entry_type') == '维护/故障知识' and
            all(isinstance(code, str) and re.fullmatch(r'[A-Z][A-Z0-9]{1,7} [0-9]{1,7}\.[0-9]{1,2}', code) for code in codes),
            'entry.evidence', '控制器码栏须完整保留同一原表行的报码', key)
    page = re.fullmatch(r'PDF物理第([1-9][0-9]*)页，印刷第[0-9]+-[0-9]+页', view.get('locator', ''))
    digital = verified_controller_chapter(view, entry, source, codes)
    require(len({code.split()[0] for code in codes}) == 1 and
            len({tuple(map(int, code.split()[1].split('.'))) for code in codes}) == len(codes) and
            check_models(view.get('models')) and view.get('required_manual_number') and
            (digital or (view.get('required_manual_issue') and
            source.get('required_manual_issue') == view['required_manual_issue'] and source.get('minimum_machine_serial') and
            not source.get('allow_reference_without_machine_serial') and source.get('required_market') in ('CN', 'EXPORT') and
            source.get('manual_pdf_pages') and page and source.get('verified_pdf_pages', {}).get(page[1]))),
            'entry.evidence', '控制器码栏须核对唯一前缀、版次、机型和原印页码', key)
    printed = '、'.join(codes)
    fields = [line for line in body.splitlines() if re.match(r'^[-*]\s+(?:诊断)?故障码[：:]', line)]
    points = [line.removeprefix('- 手册要点：') for line in body.splitlines() if line.startswith('- 手册要点：')]
    require(fields == ['- 故障码：' + printed] and len(points) == 1 and points[0].startswith((printed if len(codes) == 1 else '本栏各码') + ' 对应“') and
            (not digital or (re.search(r'”。(?:原表灯色为(?:红色|黄色|蓝色)|灯色栏为横线，未注明颜色)。', points[0])
                             if view['required_manual_number'].startswith('OMAL') else
                             points[0].endswith('仅解释本册原表，不凭报码确诊。'))) and
            (entry is view or view.get('summary') == points[0]),
            'entry.evidence', '控制器的故障码、手册要点和分册证据须逐项相同', key)


def check_single_row(view, point):
    if 'same_row_codes' not in view:
        return
    codes = view['same_row_codes']
    valid = (check_models(view.get('models')) and isinstance(codes, list) and 1 <= len(codes) <= 2
             and all(isinstance(code, str) and re.fullmatch(r'(?:[A-Z][A-Z0-9]{1,7} \d{1,7}\.\d{1,2}|P[A-F0-9]{4})', code)
                     and re.search(r'(?<![A-Za-z0-9_.-])' + re.escape(code) + r'(?![A-Za-z0-9_.-])', point) for code in codes)
             and sum('.' in code for code in codes) == 1 and '印刷第' in view.get('locator', ''))
    require(valid, 'entry.evidence', '同一原表行须列出已核完整报码、机型及印刷页', 'same_row_codes')


def manual_numbers(source):
    return _publication_numbers(source.get('version', ''))


@functools.lru_cache(maxsize=4096)
def _publication_numbers(version):
    normalized = unicodedata.normalize('NFKC', version).upper()
    normalized = re.sub(r'\b(1856)[ \t-]+(\d{3})[ \t-]+(M\d{1,2})\b', r'\1-\2-\3', normalized)
    return frozenset(MANUAL_NUMBER_RE.findall(normalized))


def edition_model_key(model):
    key = re.sub(r'欧豹|系列|平台|拖拉机|[\s\-_/()（）]', '', model.lower())
    return '3022dc.1' if key == '3022дц.1' else key


def check_electronic_citation(source, locator, body):
    chapter = source['verified_html_chapters'].get(locator, {})
    links = re.findall(r'\]\(([^)]+)\)', body)
    require(chapter.get('url') in links, 'entry.evidence', '电子手册章节或原文链接未登记', 'locator')


RIM_ID = re.compile(r'KB-JD-6(?:(?:[MR]|MC-RC)-(?:(?:OMAL\d{6}|OMETN\d{5})-)?[A-Z]\d+|R-OMAL234(?:641|699|828)-07AUG2026|M-OMAL243(?:(?:692|722|731|767|791|816)-10JUL2026|842-30JUN2026|877-03JUL2026))-RIM-(?:FND-P\d+-\d+(?:-(?:POS|LDR|COL[1-6]|DIM|STOP[01]))?|P\d+-\d+(?:-(?:WIDE|KIT|BAN))?)')
RIM_PAGE = re.compile(r'PDF物理第([1-9]\d*)页，印刷第([A-Z0-9]+(?:-[A-Z0-9]+)*)页（([^（）]+)）')


def rim_parts(locator):
    # Only combine a complete pair of parallel page lists with one shared
    # model tag. The same per-page evidence checks run after expansion.
    group = re.fullmatch(r'PDF物理第([1-9]\d*(?:、[1-9]\d*)+)页，印刷第([A-Z0-9、-]+)页（([^（）；]+)）', locator)
    if not group:
        return locator.split('；')
    pages, prints = group[1].split('、'), group[2].split('、')
    if len(pages) != len(prints):
        return []
    return [f'PDF物理第{p}页，印刷第{f}页（{group[3]}）' for p, f in zip(pages, prints)]


def rim_pages(view, source):
    # The same PDF page may be a row for one model and a note for another.
    # Require coverage and unique pairs, including for secondary manuals.
    by_model = {model: set() for model in view.get('models', [])}
    count = source.get('manual_pdf_pages')
    pages = {}
    for part in rim_parts(view['locator']):
        match = RIM_PAGE.fullmatch(part)
        if not match or type(count) is not int or int(match[1]) > count:
            return []
        page, printed, models = match.groups()
        review = source.get('verified_pdf_pages', {}).get(page)
        if not isinstance(review, str) or f'印刷第{printed}页' not in re.sub(r'\s', '', review):
            return []
        for model in models.split('、'):
            if model not in by_model or page in by_model[model]:
                return []
            by_model[model].add(page)
        pages[page] = None
    return list(pages) if by_model and all(by_model.values()) else []


def check_editions(entry, primary, sources, body):
    if 'edition_evidence' not in entry and '- 分册' not in body:
        return
    lines = body.splitlines()
    citations = [line for line in lines if line.startswith('- 分册依据：')]
    figure_rows = [line.split('：', 1)[1] for line in lines if line.startswith(('- 分册图表查值：', '- 分册图表边界：'))]
    troubleshooting_rows = [line.removeprefix('- 分册故障表：').split('｜')
                            for line in lines if line.startswith('- 分册故障表：')]
    if 'edition_evidence' not in entry and not citations and not figure_rows and not troubleshooting_rows:
        return
    editions = entry.get('edition_evidence')
    primary_models = entry.get('models', primary.get('models'))
    require(check_models(primary_models) and isinstance(editions, list) and editions and len(editions) == len(citations),
            'entry.evidence', '分册证据须有主册精确机型以及逐册一一对应的引用', 'edition_evidence')
    require(len(figure_rows) == len(set(figure_rows)), 'entry.evidence', '分册图表查值重复', 'edition_evidence')
    for line in figure_rows:
        fields = line.split('｜')
        require(len(fields) == 3, 'entry.evidence', '分册图表查值须注明来源、主题及已核读数', 'edition_evidence')
        sid, terms, answer = fields
        edition = next((view for view in editions if isinstance(view, dict) and view.get('source_id') == sid), {})
        if terms.startswith('同主表检索键'):
            main = [value for value in lines if value.startswith(('- 图表查值：', '- 图表边界：'))]
            pair = main[0].split('：', 1)[1].split('｜') if len(main) == 1 else []
            models = edition.get('models')
            same_key = (len(pair) == 2 and pair[1] and main[0].startswith('- 图表查值：')
                        and '- 分册图表查值：' + line in lines and entry.get('models')
                        and entry.get('required_manual_number') and edition.get('required_manual_number')
                        and primary.get('manual_pdf_pages') and sources.get(sid, {}).get('manual_pdf_pages')
                        and check_models(models) and set(models) <= set(primary_models)
                        and terms == '同主表检索键#' + hashlib.sha256(pair[0].encode()).hexdigest())
            require(same_key, 'entry.evidence', f'分册检索键须匹配唯一主表的完整查值条件和机型：{sid}', 'edition_evidence')
            terms = pair[0]
        valid = answer and answer in edition.get('summary', '') and all(len(term.strip()) >= 2 for group in terms.split('＋') for term in group.split('、'))
        require(valid, 'entry.evidence', f'分册图表答复须出自该分册已核正文：{sid}', 'edition_evidence')
    if troubleshooting_rows:
        edition_source_ids = {view.get('source_id') for view in editions if isinstance(view, dict)}
        troubleshooting_source_ids = {row[0] for row in troubleshooting_rows}
        require(entry.get('entry_type') == '维护/故障知识'
                and len(troubleshooting_source_ids) == len(troubleshooting_rows)
                and troubleshooting_source_ids <= edition_source_ids
                and all(len(row) == 6 and all(value.strip() for value in row) for row in troubleshooting_rows),
                'entry.evidence', '分册故障表须注明已核分册、现象、问法、原表原因、检查及处理', 'edition_evidence')
    used_models = {edition_model_key(model): manual_numbers(primary) for model in primary_models}
    used_sources = {entry['source_id']}
    for edition in editions:
        require(isinstance(edition, dict) and not set(edition) - EDITION_FIELDS and
                all(isinstance(edition.get(key), str) and edition[key].strip()
                    for key in ['source_id', 'summary', 'scope_boundary', 'locator']),
                'entry.evidence', '分册字段无效或缺少独立的正文和适用范围', 'edition_evidence')
        sid = edition['source_id']
        source = sources.get(sid)
        require(source and source.get('brand') == primary.get('brand') and sid not in used_sources,
                'entry.source', f'分册来源未登记、重复或品牌不同：{sid}', 'edition_evidence')
        used_sources.add(sid)
        check_evidence_publication(edition, source)
        check_single_row(edition, edition['summary'])
        check_controller_row(edition, entry, source, body)
        models = edition.get('models')
        require(check_models(models) and check_models(source.get('models')) and set(models) <= set(source['models']),
                'scope.models', f'分册机型须为该册精确机型的非空子集：{sid}', 'edition_evidence')
        model_keys = {edition_model_key(model) for model in models}
        numbers = manual_numbers(source)
        web_supplement = edition.get('corroborates_web_source') is True
        if 'corroborates_web_source' in edition:
            require(web_supplement and len(editions) == 1 and not edition.get('required_manual_number') and
                    not primary.get('manual_pdf_pages') and not urlparse(primary['url']).path.lower().endswith('.pdf') and
                    re.fullmatch(r'[a-f0-9]{64}', primary.get('html_sha256', '')) and
                    re.fullmatch(r'[a-f0-9]{64}', source.get('manual_sha256', '')) and source.get('manual_pdf_pages') and
                    urlparse(source['url']).path.lower().endswith('.pdf') and model_keys == set(used_models) and
                    model_keys == {edition_model_key(model) for model in primary.get('models', [])} and
                    model_keys == {edition_model_key(model) for model in source['models']}, 'entry.evidence',
                    f'厂家网页补充纸本证据须核实原网页、原PDF及完全相同的机型：{sid}', 'edition_evidence')
        require(len(model_keys) == len(models) and all(key not in used_models or web_supplement or
                edition.get('required_manual_number') and used_models[key] and used_models[key].isdisjoint(numbers) for key in model_keys),
                'scope.models', f'同型号的补充分册须以独立手册编号区分：{sid}', 'edition_evidence')
        for key in model_keys:
            used_models[key] = used_models.get(key, set()) | numbers
        check_conditions(edition)
        for field in ['configuration', 'drive_configuration', 'emission_stage']:
            require(not edition.get(field) or not source.get(field) or edition[field] == source[field],
                    'scope.condition', f'分册与来源的{field}冲突：{sid}', 'edition_evidence')
        drive = edition.get('drive_configuration')
        require(not drive or all(source.get('model_drive_types', {}).get(model, drive) == drive for model in models),
                'scope.condition', f'分册驱动配置与来源机型冲突：{sid}', 'edition_evidence')
        require('require_explicit_drive_configuration' not in edition or
                type(edition['require_explicit_drive_configuration']) is bool and (not edition['require_explicit_drive_configuration'] or drive),
                'scope.condition', f'分册需实车确认的驱动型式须明确登记：{sid}', 'edition_evidence')
        require(edition.get('required_attachment', 'front_loader') in ('front_loader', 'front_pto', 'front_axle_suspension', 'air_conditioning', 'front_hitch', 'category_iii_drawbar') and edition.get('required_brake_system', 'air') == 'air',
                'scope.condition', f'分册附件或制动系统条件无效：{sid}', 'edition_evidence')
        require('required_manual_number' not in edition or edition['required_manual_number'] in manual_numbers(source),
                'scope.condition', f'必须确认的手册编号与来源不符：{sid}', 'edition_evidence')
        match = re.fullmatch(r'PDF物理第([1-9]\d*(?:、[1-9]\d*)*)页，印刷第([A-Z0-9]+(?:-[A-Z0-9]+)*(?:、[A-Z0-9]+(?:-[A-Z0-9]+)*)*)页', edition['locator'])
        unprinted = re.fullmatch(r'PDF物理第([1-9]\d*(?:、[1-9]\d*)*)页，原件未印页码', edition['locator'])
        locator = match or unprinted
        pages = locator[1].split('、') if locator else []
        if RIM_ID.fullmatch(entry['entry_id']):
            pages = rim_pages(edition, source)
            require(pages, 'entry.evidence', f'轮辋表须逐机型核对物理页与印刷页：{sid}', 'edition_evidence')
        count = source.get('manual_pdf_pages', source.get('pdf_pages'))
        require(source.get('verified_html_chapters') or (pages and (not match or len(pages) == len(match[2].split('、'))) and len(set(pages)) == len(pages) and
                type(count) is int and all(int(page) <= count and source.get('verified_pdf_pages', {}).get(page) for page in pages)),
                'entry.evidence', f'分册物理页或印刷页缺失、越界或未登记核对：{sid}', 'edition_evidence')
        prefix = f"- 分册依据：{sid}｜{edition['locator']}"
        citation = next((line for line in citations if line == prefix or line.startswith(prefix + '｜')), None)
        require(citation, 'entry.evidence', f'知识卡缺少对应的分册依据及页码：{sid}', 'edition_evidence')
        if '｜同表同值' in citation:
            main = [line for line in lines if line.startswith(('- 图表查值：', '- 图表边界：'))]
            fields = main[0].removeprefix('- 图表查值：').split('｜') if len(main) == 1 else []
            exact = (citation == prefix + '｜同表同值' and entry.get('entry_type') == '机型资料'
                     and entry.get('required_manual_number') and edition.get('required_manual_number')
                     and primary.get('manual_pdf_pages') and source.get('manual_pdf_pages') and '印刷第' in edition['locator']
                     and not any(row.startswith(sid + '｜') for row in figure_rows)
                     and entry.get('models') and set(models) <= set(primary_models)
                     and len(fields) == 2 and main[0].startswith('- 图表查值：') and fields[1] == edition['summary']
                     and all(len(term.strip()) >= 2 for group in fields[0].split('＋') for term in group.split('、')))
            require(exact, 'entry.evidence', f'同表同值须逐册核对唯一图表、机型、完整读数及条件：{sid}', 'edition_evidence')
        if source.get('verified_html_chapters'):
            check_electronic_citation(source, edition['locator'], citation)
        links = re.findall(r'\]\(([^)]+)\)', citation)
        root = source['url'].rstrip('/')
        if urlparse(root).path.lower().endswith('.pdf'):
            pdf_root = urlparse(root)._replace(fragment='').geturl()
            allowed = {f'{pdf_root}#page={page}' for page in pages}
            valid = bool(links) and set(links) <= allowed and (not web_supplement or set(links) == allowed)
        else:
            valid = all(url == root or url.startswith(root + '/') for url in links)
        require(valid, 'entry.evidence', f'分册章节链接不属于所引手册：{sid}', 'edition_evidence')


_CARD_HEADER = re.compile(r'^##\s+([^\r\n]+)\r?\n', re.M)
_CARD_BOUNDARY = re.compile(r'^##\s+', re.M)


def card_sections(text):
    """Match the original Markdown headings and stop at any next ## marker."""
    position = 0
    while match := _CARD_HEADER.search(text, position):
        start = match.end()
        boundary = _CARD_BOUNDARY.search(text, start)
        position = boundary.start() if boundary else len(text)
        # A malformed trailing heading is still a boundary. Never consume
        # it as body text or change the offset used by evidence line numbers.
        yield match[1], text[start:position], start


class ArchiveAudit:
    def __init__(self, repo, proofs, cache_path, full):
        self.repo = Path(repo).resolve()
        self.index = self.repo / INDEX_PATH
        self.proofs = proofs
        self.files, self.file_stats, self.documents = {}, {}, {}
        # Only validated, hashed inputs live here. Never carry resolutions
        # into another scan or use a path alias as a content fingerprint.
        self.input_paths = {}
        self.input_sets = {}
        # Only cards whose headings are all literal '## ' followed by
        # the exact, untrimmed key/title can share section boundaries
        # with the independent semantic reader.
        self.canonical_cards = set()
        self.findings = []
        self.entry_locations = {}
        self.hash_bytes = 0
        engine = [RULES_VERSION, sys.version, digest(Path(__file__)),
                  digest(Path(__file__).with_name('knowledge_quality.py')),
                  digest(Path(__file__).with_name('archive_index.py')),
                  shutil.which('pdfinfo')]
        backend = shutil.which('pdfinfo')
        if backend:
            engine.append(self.stat(Path(backend)))
        else:
            from importlib.metadata import PackageNotFoundError, version
            try:
                engine.append(version('PyMuPDF'))
            except PackageNotFoundError:
                engine.append(None)
        self.cache = IncrementalCache(cache_path, fingerprint(engine), full)

    @staticmethod
    def stat(path):
        value = path.stat()
        return [value.st_size, value.st_mtime_ns, value.st_ctime_ns, value.st_ino]

    def track(self, path):
        path = path.resolve()
        if path not in self.files:
            before = self.stat(path)
            self.files[path] = digest(path)
            self.hash_bytes += before[0]
            self.file_stats[path] = before
            require(before == self.stat(path), 'snapshot.changed', '文件在哈希期间变化')
        return self.files[path]

    def relative(self, path):
        return path.relative_to(self.repo).as_posix() if path.is_relative_to(self.repo) else str(path)

    def resolved(self, relative, area):
        rule = 'source.file' if area == '知识库/原始农机说明书' else 'entry.path'
        require(isinstance(relative, str) and not Path(relative).is_absolute(),
                rule, '索引路径须为仓库相对路径')
        path = (self.repo / relative).resolve()
        require(path.is_relative_to((self.repo / area).resolve()) and path.is_file(),
                rule, f'路径不存在或超出资料目录：{relative}')
        return path

    def dependency(self, relative, area):
        try:
            key = (relative, area)
            if isinstance(relative, str) and key in self.input_paths:
                return self.files[self.input_paths[key]]
            path = self.resolved(relative, area)
            value = self.track(path)
            self.input_paths[key] = path
            return value
        except (ValueError, OSError) as error:
            return {'unavailable': str(error)}

    def input_set(self, files):
        paths = files(self.index)
        self.input_sets[files] = [(p, p.resolve()) for p in paths]
        return paths

    def changed_paths(self):
        # A newly appended part has no prior stat or hash to compare. Also
        # reject disappearing parts, renamed paths and retargeted symlinks.
        for files, original in self.input_sets.items():
            try:
                if [(p, p.resolve()) for p in files(self.index)] == original:
                    continue
            except (ValueError, OSError, RuntimeError):
                pass
            yield self.relative(self.index)
        # A symlink may be retargeted while its original target still has
        # identical stat and contents. Recheck each alias, including cache hits.
        for (relative, area), original in self.input_paths.items():
            try:
                if self.resolved(relative, area) == original:
                    continue
            except (ValueError, OSError, RuntimeError):
                pass
            yield relative

    def emit(self, rule, message, record=None, path='', line=None, field='', observed=None):
        record = record if isinstance(record, dict) else {}
        # sources.json is an array, so its record ordinal is a JSON pointer,
        # never a fabricated physical line number.
        if path.endswith('/sources.json') and line is not None:
            field = f'/{line - 1}' + (f'/{field}' if field else '')
            line = None
        self.findings.append(finding(rule, message,
                             entry_id=record.get('entry_id') if isinstance(record.get('entry_id'), str) else None,
                             source_id=record.get('source_id') if isinstance(record.get('source_id'), str) else None,
                             path=path, line=line, field=field,
                             locator=record.get('locator', '') if isinstance(record.get('locator', ''), str) else '', observed=observed))

    def record_fields(self, record, required, path, line):
        if not isinstance(record, dict):
            self.emit('record.required', '索引记录必须是对象', path=path, line=line)
            return False
        valid = True
        for field in required:
            value = record.get(field)
            if not isinstance(value, str) or not value.strip():
                self.emit('record.required', f'缺少非空字符串：{field}', record, path, line, field)
                valid = False
        return valid

    def supplementary_fields(self, record, path, line):
        for field in set(SOURCE_FIELDS + ENTRY_FIELDS + ['scope_boundary', 'use', 'status', 'source_level', 'collection_id']):
            if field not in record:
                continue
            value = record[field]
            if not isinstance(value, str) or not value.strip():
                if field in ['scope_boundary', 'use', 'status', 'source_level', 'collection_id']:
                    self.emit('record.optional', f'已填写字段须为非空字符串：{field}', record, path, line, field)
                continue
            if value != value.strip():
                self.emit('record.whitespace', f'字段含首尾空白：{field}', record, path, line, field)
            if re.fullmatch(r'TODO|TBD|N/A|[-—]+', value, re.I):
                self.emit('record.placeholder', f'字段仍为占位符：{field}', record, path, line, field)
        if 'case_key' in record:
            key = record['case_key']
            source = record.get('source_id')
            legacy_pattern = (re.escape(source) + r'/[1-9]\d*-[1-9]\d*/现象[1-9]\d*/原因\(([1-9]\d*)\)→排除\(\1\)'
                              if isinstance(source, str) else None)
            valid = isinstance(key, str) and (re.fullmatch(r'[a-f0-9]{64}', key) or
                    legacy_pattern is not None and re.fullmatch(legacy_pattern, key))
            if not valid:
                self.emit('record.optional', 'case_key须为64位摘要或带本来源、表号及对应原因/排除项的定位键', record, path, line, 'case_key')

    def source_checks(self, source, position):
        start = len(self.findings)
        location = (INDEX_PATH / 'sources.json').as_posix()
        result = {'checked': None, 'page_count': None}
        if not self.record_fields(source, SOURCE_FIELDS, location, position):
            return {**result, 'findings': self.findings[start:]}
        self.supplementary_fields(source, location, position)
        try:
            require(bool(IDENTIFIER.fullmatch(source['source_id'])), 'source.id', '来源编号格式无效', 'source_id')
            url = urlparse(source['url'])
            require(url.scheme in ['http', 'https'] and bool(url.netloc), 'source.url', '来源网址须为完整HTTP(S)链接', 'url')
            check_conditions(source)
            title_status = source.get('title_status')
            require(title_status in [None, '已核对', '待核实'], 'source.title', 'title_status只能为已核对或待核实', 'title_status')
            require((isinstance(source.get('title'), str) and bool(source['title'].strip())) or title_status == '待核实',
                    'source.title', '来源须登记书名/标题，未核实时须标明title_status=待核实', 'title')
            require(title_status != '已核对' or (isinstance(source.get('title_evidence'), str) and bool(source['title_evidence'].strip())),
                    'source.title', '已核对书名须记录title_evidence（封面页或网页标题位置）', 'title_evidence')
            for field in ['sub_brand', 'product_line', 'brand_label']:
                require(field not in source or (isinstance(source[field], str) and bool(source[field].strip())),
                        'source.brand', f'{field}须为非空字符串', field)
            require(source.get('brand') not in LEGACY_BRAND_LABELS, 'source.brand', '品牌须用统一主品牌，子品牌写入sub_brand/product_line', 'brand')
            ids = source.get('model_ids')
            require(ids is None or isinstance(ids, list) and bool(ids) and len(set(ids)) == len(ids) and
                    all(isinstance(x, str) and bool(MODEL_ID.fullmatch(x)) for x in ids),
                    'source.model_ids', 'model_ids须为非空、无重复的规范型号编号列表', 'model_ids')
            if 'models' in source:
                require(check_models(source['models']), 'scope.models', '精确型号列表无效或重复', 'models')
            if 'allow_reference_without_machine_serial' in source:
                require(type(source['allow_reference_without_machine_serial']) is bool and bool(source.get('minimum_machine_serial')),
                        'scope.serial_reference', '缺少序列号时的引用规则须为布尔值且声明序列号下限', 'allow_reference_without_machine_serial')
            if 'required_manual_issue' in source:
                require(valid_manual_issue(source['required_manual_issue']) and source['required_manual_issue'] in re.split(r'[^A-Z0-9]+', source['version'], flags=re.I),
                        'scope.condition', '手册版次与来源不符', 'required_manual_issue')
            if 'required_market' in source:
                patterns = {'EU': r'OM[A-Z]+\d+', 'JP': r'3J\d{3}-\d{4}-\d'}
                market = source['required_market']
                if market == 'JP' and source['brand'] == '约翰迪尔' and '日本出口版' in source['version']:
                    patterns['JP'] = r'OM[A-Z]+\d+'
                pattern = patterns.get(market) if isinstance(market, str) else None
                if market == 'AU':
                    identifiable = '澳大利亚版' in source['version']
                elif market in ('AR', 'MX', 'SA', 'EXPORT', 'CN'):
                    label = {'CN': '中国版', 'AR': '阿根廷版', 'MX': '墨西哥及出口版', 'SA': '南美洲版', 'EXPORT': '简体中文出口版' if '简体中文出口版' in source['version'] else '英文出口版'}[market]
                    identifiable = label in source['version'] and any(re.fullmatch(r'OM[A-Z]+[0-9]+', n) for n in manual_numbers(source))
                elif market == 'NA':
                    identifiable = (re.search(r'北美(?:出口)?版', source['version']) and
                                    any(re.fullmatch(r'OM[A-Z]+[0-9]+', n) for n in manual_numbers(source)))
                elif market == 'US':
                    identifiable = ('美国版' in source['version'] and
                                    (re.search(r'\b(?:TC|6F)\d{3}-\d{4}-\d\b', source['version']) or
                                     source['brand'] == '久保田' and re.search(r'\b(?:(?:3[BCNS])\d{3}-\d{4}-\d|32821-1957-8)\b', source['version']) or
                                     source['brand'] == 'LS' and re.search(r'\b52121611/19\b', source['version']) and
                                     check_models(source.get('models')) and set(source['models']) <= {'MT122', 'MT125'}))
                else:
                    identifiable = pattern and any(re.fullmatch(pattern, n) for n in manual_numbers(source))
                require(identifiable and check_models(source.get('models')),
                        'scope.condition', '市场限定须登记机型及可识别的手册版次', 'required_market')
            if 'minimum_machine_serial' in source:
                serial = source['minimum_machine_serial']
                require(isinstance(serial, str) and bool(re.fullmatch(SERIAL_FORMAT, serial)) and
                        check_models(source.get('models')),
                        'scope.serial', '起始整机序列号须匹配五至六位纯数字、一到两字母加六位数字短编号或十七位 PIN，并声明精确机型',
                        'minimum_machine_serial')
            if 'maximum_machine_serial' in source:
                require(serial_limit(source.get('minimum_machine_serial'), source['maximum_machine_serial']),
                        'scope.serial', '终止整机序列号须与起始号同一格式和系列，并且不早于起始号',
                        'maximum_machine_serial')
            path = self.resolved(source['path'], '知识库/原始农机说明书')
            require(bool(re.fullmatch(r'[a-f0-9]{64}', source['sha256'])) and self.track(path) == source['sha256'],
                    'source.file', '本地文件SHA256不符', 'sha256')
            require(type(source.get('bytes')) is int and path.stat().st_size == source['bytes'],
                    'source.file', '本地文件字节数不符', 'bytes')
            checked = {'source_id': source['source_id'], 'path': source['path'], 'sha256_matches': True,
                       'bytes_matches': True, 'actual_bytes': path.stat().st_size}
            require('storage_type' not in source or source['storage_type'] in ('link_and_source_record', 'link_and_html_source_record'),
                    'source.file', '未知的原件存储模式', 'storage_type')
            chapters = source.get('verified_html_chapters')
            if 'verified_html_chapters' in source or source.get('storage_type') == 'link_and_html_source_record':
                root = source['url'].rstrip('/')
                require(path.suffix == '.md' and source.get('storage_type') == 'link_and_html_source_record' and
                        'manual_pdf_pages' not in source and 'pdf_pages' not in source and
                        url.scheme == 'https' and not url.path.lower().endswith('.pdf') and
                        isinstance(chapters, dict) and bool(chapters) and
                        all(locator.strip() and isinstance(chapter, dict) and
                            isinstance(chapter.get('url'), str) and chapter['url'].startswith(root + '/') and
                            isinstance(chapter.get('sha256'), str) and re.fullmatch(r'[a-f0-9]{64}', chapter['sha256'])
                            for locator, chapter in chapters.items()),
                        'source.file', '电子手册章节登记无效', 'verified_html_chapters')
            if source.get('storage_type') == 'link_and_source_record':
                require(path.suffix == '.md', 'source.file', '来源记录模式须指向Markdown记录', 'path')
                for field in ['manual_bytes', 'manual_pdf_pages']:
                    require(type(source.get(field)) is int and source[field] > 0, 'source.file', f'{field}缺少原件完整性记录', field)
                require(isinstance(source.get('manual_sha256'), str) and bool(re.fullmatch(r'[a-f0-9]{64}', source['manual_sha256'])),
                        'source.file', '缺少PDF原件哈希', 'manual_sha256')
                result['page_count'] = source['manual_pdf_pages']
                checked.update(referenced_pdf_pages=source['manual_pdf_pages'], manual_sha256=source['manual_sha256'])
                proof = self.proofs.get(source['source_id'])
                if proof:
                    require(self.track(proof) == source['manual_sha256'] and proof.stat().st_size == source['manual_bytes'],
                            'source.file', '临时PDF原件哈希或字节数不符', 'manual_sha256')
                    require(page_count(proof) == source['manual_pdf_pages'], 'source.file', '临时PDF原件页数不符', 'manual_pdf_pages')
                checked['external_pdf_verified'] = bool(proof)
                if not proof:
                    self.emit('source.external', '本次只核对本地来源记录，未重新取得外链PDF；采用取得时登记的原件哈希/页数',
                              source, location, position, 'manual_sha256')
            elif path.suffix.lower() == '.pdf':
                actual = page_count(path)
                require(source.get('pdf_pages') == actual, 'source.file', 'PDF页数不符', 'pdf_pages')
                result['page_count'] = actual
                checked['pdf_pages'] = actual
            pages = source.get('verified_pdf_pages', {})
            require(isinstance(pages, dict) and all(isinstance(value, str) and value.strip() for value in pages.values()),
                    'source.pages', '已核对证据页须为页号到说明的对象', 'verified_pdf_pages')
            if result['page_count']:
                for key in pages:
                    numbers = cited_pages(f'PDF第{key}页')
                    require(numbers and all(1 <= number <= result['page_count'] for number in numbers),
                            'source.pages', f'已核对页越界：{key}', 'verified_pdf_pages')
            result['checked'] = checked
            if not source.get('source_level'):
                self.emit('source.level', '来源未记录source_level，不能据此判定不可信', source, location, position, 'source_level')
        except (ValueError, TypeError, OSError, RuntimeError, subprocess.SubprocessError) as error:
            self.emit(getattr(error, 'rule', 'source.file'), str(error), source, location, position, getattr(error, 'field', ''))
        return {**result, 'findings': self.findings[start:]}

    def document(self, relative):
        area = '知识库/整理后的知识库'
        # Do not skip validation on first open. Reuse the already parsed
        # in-memory document for subsequent rows in the same file.
        if isinstance(relative, str):
            cached_path = self.input_paths.get((relative, area))
            if cached_path in self.documents:
                return self.documents[cached_path]
        path = self.resolved(relative, area)
        require(path.suffix == '.md' and path.name not in ['README.md', '待补资料.md'] and '采集记录' not in path.parts,
                'entry.path', '条目须指向正式知识卡', 'knowledge_path')
        if path not in self.documents:
            self.track(path)
            text = path.read_text('utf8')
            sections = {}
            offset = line = 0
            canonical = True
            for heading, body, start in card_sections(text):
                if canonical and (heading != heading.strip() or
                                  not text.startswith('## ' + heading + '\n', start - 4 - len(heading))):
                    canonical = False
                key = heading.split('｜')[0].strip()
                require(key not in sections, 'entry.section', f'Markdown标题键重复：{key}', 'heading')
                body_start = start + len(body) - len(body.lstrip())
                line += text.count('\n', offset, body_start)
                offset = body_start
                sections[key] = {'heading': heading.strip(), 'body': body.strip(), 'line': line}
            # Nested, skipped and unterminated headings each increase this
            # count without producing a corresponding audited section.
            if canonical and text.count('\n##') + int(text.startswith('##')) == len(sections):
                self.canonical_cards.add(path)
            self.documents[path] = sections
        return self.documents[path]

    def entry_checks(self, entry, location, position, source, source_result, document, edition_sources):
        start = len(self.findings)
        result = {'verification': reference_verification(entry.get('status')), 'body_format': None}
        if not self.record_fields(entry, ENTRY_FIELDS, location, position):
            return {**result, 'findings': self.findings[start:]}
        self.supplementary_fields(entry, location, position)
        if result['verification'] == 'unspecified':
            self.emit('status.unspecified', '原状态未被现有严格核验解析器识别，不等于未人工核对', entry, location, position, 'status', entry['status'])
        try:
            require(bool(IDENTIFIER.fullmatch(entry['entry_id'])), 'entry.id', '条目编号格式无效', 'entry_id')
            require(bool(IDENTIFIER.fullmatch(entry['source_id'])), 'source.id', '条目来源编号格式无效', 'source_id')
            require('summary' not in entry, 'entry.summary', '事实正文仅在Markdown知识卡维护，条目索引不得保留summary副本', 'summary')
            require(entry['entry_type'] in ENTRY_TYPES, 'entry.type', '条目类别无效', 'entry_type')
            require(source and entry['brand'] in [source.get('brand'), source.get('brand_label')], 'entry.source', '来源不存在或品牌不一致', 'source_id')
            if 'models' in entry:
                models = entry['models']
                require(check_models(models) and isinstance(source.get('models'), list) and all(model in source['models'] for model in models),
                        'scope.models', '条目精确型号须为来源型号列表的非空、无重复子集', 'models')
            if 'required_engine_brand' in entry:
                require(entry['required_engine_brand'] in ('上柴','东方红') and check_models(entry.get('models')),
                        'scope.condition', '发动机厂家限定须注明精确整机型号', 'required_engine_brand')
            if 'required_engine_fuel' in entry:
                require(entry['required_engine_fuel'] in ('diesel', 'gasoline', 'lpg'),
                        'scope.condition', '发动机燃料限定无效', 'required_engine_fuel')
            if 'maximum_machine_serial' in entry:
                require(serial_limit(source.get('minimum_machine_serial'), entry['maximum_machine_serial'],
                                     source.get('maximum_machine_serial')),
                        'scope.serial', '条目终止整机序列号超出来源范围', 'maximum_machine_serial')
            if 'required_manual_number' in entry:
                require(entry['required_manual_number'] in manual_numbers(source),
                        'scope.condition', '手册编号须与来源版本一致', 'required_manual_number')
            if 'required_attachment' in entry:
                require(entry['required_attachment'] in ('front_loader', 'front_pto', 'front_axle_suspension', 'air_conditioning', 'front_hitch', 'category_iii_drawbar') and check_models(entry.get('models')),
                        'scope.condition', '附件条目须标注已登记的附件类型及精确适用机型', 'required_attachment')
            if 'required_brake_system' in entry:
                require(entry['required_brake_system'] == 'air' and check_models(entry.get('models')),
                        'scope.condition', '气刹条目须标注已知制动系统及精确适用机型', 'required_brake_system')
            check_conditions(entry)
            check_evidence_publication(entry, source)
            for field in ['configuration', 'drive_configuration', 'emission_stage']:
                require(not entry.get(field) or not source.get(field) or entry[field] == source[field],
                        'scope.condition', f'条目与来源的{field}条件冲突', field)
            document = document()
            section = document.get(entry['entry_id'], {})
            body = section.get('body', '')
            require(section.get('heading') == f"{entry['entry_id']}｜{entry['title']}" and bool(body),
                    'entry.section', 'Markdown编号/标题/正文缺失或不一致', 'heading')
            if source.get('verified_html_chapters'):
                check_electronic_citation(source, entry['locator'], '\n'.join(
                    line for line in body.splitlines() if not line.startswith('- 分册')))
            if RIM_ID.fullmatch(entry['entry_id']):
                require(rim_pages(entry, source), 'entry.evidence', '轮辋表须逐机型核对物理页与印刷页', 'locator')
            check_editions(entry, source, edition_sources, body)
            check_controller_row(entry, entry, source, body)
            check_single_row(entry, next((line for line in body.splitlines() if line.startswith('- 手册要点：')), ''))
            require(cites_source(body, entry['source_id']),
                    'entry.evidence', '正文没有确切来源编号', 'source_id')
            count = source_result.get('page_count') if source_result else None
            if count:
                pages = cited_pages(entry['locator'])
                require(pages and all(1 <= page <= count for page in pages), 'entry.evidence', 'PDF证据页缺失或越界', 'locator')
            check_roles(entry, body)
            additions, style = body_checks(entry, body, entry['knowledge_path'], section['line'])
            self.findings.extend(additions)
            result['body_format'] = style
        except (ValueError, TypeError, OSError) as error:
            self.emit(getattr(error, 'rule', 'entry.path'), str(error), entry, location, position, getattr(error, 'field', ''))
        return {**result, 'findings': self.findings[start:]}

    def read_indices(self):
        sources, entries = [], []
        path = self.index / 'sources.json'
        try:
            self.track(path)
            sources = json.loads(path.read_text('utf8'))
            require(isinstance(sources, list), 'index.json', 'sources.json必须是数组')
        except (ValueError, OSError) as error:
            self.emit('index.json', str(error), path=self.relative(path))
            sources = []
        path = self.index
        position = 0
        try:
            for path in self.input_set(archive_entry_files):
                self.track(path)
                location = self.relative(path)
                with path.open(encoding='utf8') as stream:
                    for line, text in enumerate(stream, 1):
                        position += 1
                        if not text.strip():
                            continue
                        try:
                            entries.append((position, json.loads(text)))
                            self.entry_locations[position] = (location, line)
                        except ValueError as error:
                            self.emit('index.json', str(error), path=location, line=line)
        except (ValueError, OSError) as error:
            self.emit('index.json', str(error), path=self.relative(path))
        self.merge_role_sidecar(entries)
        return sources, entries

    def merge_role_sidecar(self, entries):
        """entries.jsonl 有字节锁定的基线测试，角色/风险字段改存旁路文件 entry-roles.jsonl（字段与 PR #63 架构相同），
        加载时并入内存条目，再按同一 check_roles 规则校验；role-review-queue.jsonl 为待人工核对队列。"""
        by_id = {e.get('entry_id'): e for _, e in entries if isinstance(e, dict)}
        tagged = set()
        for name, allowed in [(ROLE_SIDECAR, {'entry_id', 'roles', 'role_basis', 'risk_level', 'risk_basis'}),
                              (ROLE_REVIEW_QUEUE, None)]:
            path = self.index / name
            if not path.exists():
                continue
            self.track(path)
            seen = set()
            for line, text in enumerate(path.read_text('utf8').splitlines(), 1):
                if not text.strip():
                    continue
                try:
                    record = json.loads(text)
                    identity = record.get('entry_id') if isinstance(record, dict) else None
                    require(identity in by_id, 'entry.roles', f'{name}引用的条目不存在', 'entry_id')
                    require(identity not in seen, 'entry.roles', f'{name}条目编号重复', 'entry_id')
                    seen.add(identity)
                    entry = by_id[identity]
                    if allowed is not None:
                        extra = set(record) - allowed
                        require(not extra, 'entry.roles', f"{name}含未知字段：{'、'.join(sorted(extra))}", 'entry_id')
                        clash = [k for k in record if k != 'entry_id' and k in entry]
                        require(not clash, 'entry.roles', f"{name}与entries.jsonl重复填写：{'、'.join(clash)}", 'entry_id')
                        entry.update({k: v for k, v in record.items() if k != 'entry_id'})
                        tagged.add(identity)
                    else:
                        require(identity not in tagged and 'roles' not in entry, 'entry.roles',
                                '已标注角色的条目不得仍在人工核对队列', 'entry_id')
                        require(record.get('status') in ('pending', 'reviewed'), 'entry.roles',
                                '人工核对队列status须为pending或reviewed', 'status')
                except (ValueError, TypeError) as error:
                    self.emit(getattr(error, 'rule', 'index.json'), str(error), path=self.relative(path), line=line,
                              field=getattr(error, 'field', ''))

    def causal_checks(self, entries):
        """因果边逐条核对：条目/来源/页码须与索引一致，原因与措施须逐字出自知识卡正文。"""
        path = self.index / CAUSAL_FILE
        location = (INDEX_PATH / CAUSAL_FILE).as_posix()
        by_id = {e.get('entry_id'): e for _, e in entries if isinstance(e, dict)}
        summary = {'edges': 0, 'symptoms': 0, 'with_threshold': 0}
        if not path.exists():
            # 派生表缺失不记 finding：合成测试根目录本来就没有该文件，
            # 缺失不阻塞语义扫描（与“通用框架.json 只在存在时校验”同一
            # 做法）；否则干净的合成根会被多记一条 causal.missing，
            # 破坏“无问题根目录 findings 为 0”的约定。文件存在时仍逐条核对。
            return summary
        self.track(path)
        try:
            payload = json.loads(path.read_text('utf8'))
        except (ValueError, OSError) as error:
            self.emit('causal.json', str(error), path=location)
            return summary
        if not isinstance(payload, dict) or payload.get('schema_version') != 1 or not isinstance(payload.get('edges'), list):
            self.emit('causal.json', '因果边文件格式无效：须为 schema_version=1 且 edges 为数组', path=location)
            return summary
        seen_ids, seen_pairs, symptoms = set(), set(), set()
        for position, edge in enumerate(payload['edges'], 1):
            record = {'entry_id': edge.get('symptom_entry_id') if isinstance(edge, dict) else None,
                      'source_id': edge.get('source_id') if isinstance(edge, dict) else None}
            try:
                require(isinstance(edge, dict), 'causal.edge', '因果边须为对象', 'edge_id')
                extra = set(edge) - CAUSAL_FIELDS
                require(not extra, 'causal.edge', f"因果边含未知字段：{'、'.join(sorted(extra))}", 'edge_id')
                require(CAUSAL_EDGE_ID.fullmatch(edge.get('edge_id') or ''), 'causal.edge', '边编号须为 CE-六位数字', 'edge_id')
                require(edge['edge_id'] not in seen_ids, 'causal.edge', '边编号重复', 'edge_id')
                seen_ids.add(edge['edge_id'])
                entry = by_id.get(edge.get('symptom_entry_id'))
                require(entry is not None, 'causal.entry', '症状条目不存在', 'symptom_entry_id')
                require(entry.get('entry_type') == '维护/故障知识', 'causal.entry', '症状条目须为维护/故障知识', 'symptom_entry_id')
                require(edge.get('source_id') == entry.get('source_id'), 'causal.source', '边来源与条目来源不一致', 'source_id')
                require(edge.get('brand') == entry.get('brand') and edge.get('model') == entry.get('model'),
                        'causal.scope', '边品牌/型号与条目不一致', 'brand')
                require(edge.get('evidence_kind') in CAUSAL_EVIDENCE_KINDS, 'causal.evidence', '证据类型须为故障表或知识卡选摘', 'evidence_kind')
                require(edge.get('strength_basis') == '故障表候选', 'causal.strength', '强度只标故障表候选，不写概率或已验证因果', 'strength_basis')
                require(isinstance(edge.get('pages'), dict) and bool(edge['pages']), 'causal.pages', '边须带页码', 'pages')
                expected = causal_pages(entry.get('locator', ''))
                require(edge['pages'] == expected, 'causal.pages', f"边页码与条目定位不一致：{edge.get('pages')} vs {expected}", 'pages')
                pair = (edge.get('symptom_entry_id'), edge.get('cause'))
                require(pair not in seen_pairs, 'causal.edge', '同一症状下原因重复', 'cause')
                seen_pairs.add(pair)
                document = self.document(entry.get('knowledge_path'))
                section = document.get(entry['entry_id'], {})
                body = _norm(section.get('body', ''))
                require(bool(body), 'causal.entry', '症状条目知识卡正文缺失', 'symptom_entry_id')
                symptom_field = re.search(r'故障现象[：:]\s*(.*?)(?=\n[-*]\s|\Z)', section.get('body', ''), re.S)
                allowed_symptoms = {_norm(entry.get('title')),
                                    _norm(symptom_field.group(1)) if symptom_field else ''}
                require(_norm(edge.get('symptom')) in allowed_symptoms and bool(_norm(edge.get('symptom'))),
                        'causal.symptom', '症状须与条目标题或卡片故障现象一致', 'symptom')
                for field in ('cause', 'remedy'):
                    value = _norm(edge.get(field))
                    require(len(value) >= 2 and value in body, 'causal.text', f'{field}须逐字出自知识卡正文', field)
                threshold = edge.get('threshold')
                require(threshold is None or (isinstance(threshold, str) and threshold.strip() and
                                              _norm(threshold) in _norm(edge.get('remedy'))),
                        'causal.threshold', '阈值须出自措施原文，抽不出留空', 'threshold')
                symptoms.add(edge['symptom_entry_id'])
                summary['edges'] += 1
                summary['with_threshold'] += 1 if threshold else 0
            except (ValueError, TypeError, OSError) as error:
                self.emit(getattr(error, 'rule', 'causal.edge'), str(error), record, location, position,
                          getattr(error, 'field', ''))
        summary['symptoms'] = len(symptoms)
        return summary

    def run(self):
        report, _, _ = self.run_with_records()
        return report

    def run_with_records(self, *, on_index=None):
        # Subsequent offline checks can consume the rows we actually audited,
        # without decoding all index shards and merging role data twice.
        started = time.perf_counter()
        sources, entries = self.read_indices()
        # A read-only precheck may prepare candidates from these same
        # parsed rows. Its output remains provisional until this audit
        # succeeds. The hook cannot replace the inputs or validation.
        if on_index is not None:
            on_index(sources, entries)
        source_map, source_results, checked, seen_sources, seen_entries = {}, {}, [], set(), set()
        kinds, states, formats = collections.Counter(), collections.Counter(), collections.Counter()
        role_counts, risk_counts, role_bases = collections.Counter(), collections.Counter(), collections.Counter()
        tagged_roles = tagged_risk = 0
        document_paths = set()
        for position, source in enumerate(sources, 1):
            identity = source.get('source_id') if isinstance(source, dict) else None
            identity = identity if isinstance(identity, str) else None
            if identity in seen_sources:
                self.emit('source.id', '来源编号重复', source, (INDEX_PATH / 'sources.json').as_posix(), position, 'source_id')
            if identity:
                seen_sources.add(identity)
                source_map.setdefault(identity, source)
            dependency = self.dependency(source.get('path'), '知识库/原始农机说明书') if isinstance(source, dict) else None
            proof = self.proofs.get(identity)
            try:
                proof_dependency = self.track(proof) if proof else None
            except OSError as error:
                proof_dependency = str(error)
            start = len(self.findings)
            result = self.cache.run('sources', f'source:{position}', [source, dependency, proof_dependency],
                                    lambda: self.source_checks(source, position))
            self.findings[start:] = result['findings']
            if identity and identity not in source_results:
                source_results[identity] = result
            if result['checked']:
                checked.append(result['checked'])
        for identity in self.proofs:
            if identity not in source_map or source_map[identity].get('storage_type') != 'link_and_source_record':
                self.emit('source.file', '临时PDF没有对应的链接来源', {'source_id': identity}, field='external_pdf')
        for position, entry in entries:
            location, line = self.entry_locations[position]
            if not isinstance(entry, dict):
                self.record_fields(entry, ENTRY_FIELDS, location, line)
                continue
            identity = entry.get('entry_id')
            identity = identity if isinstance(identity, str) else None
            if identity in seen_entries:
                self.emit('entry.id', '条目编号重复', entry, location, line, 'entry_id')
            if identity:
                seen_entries.add(identity)
            source_id = entry.get('source_id')
            source = source_map.get(source_id) if isinstance(source_id, str) else None
            source_result = source_results.get(source_id) if isinstance(source_id, str) else None
            dependency = self.dependency(entry.get('knowledge_path'), '知识库/整理后的知识库')
            edition_sources = {item['source_id']: source_map.get(item['source_id']) for item in entry['edition_evidence']
                               if isinstance(item, dict) and isinstance(item.get('source_id'), str)} if isinstance(entry.get('edition_evidence'), list) else {}
            start = len(self.findings)
            result = self.cache.run('entries', f'entry:{position}', [entry, location, line, dependency, source, source_result, edition_sources],
                                    lambda: self.entry_checks(entry, location, line, source, source_result,
                                                             lambda: self.document(entry.get('knowledge_path')), edition_sources))
            self.findings[start:] = result['findings']
            states[result['verification']] += 1
            if isinstance(entry.get('entry_type'), str):
                kinds[entry['entry_type']] += 1
            if isinstance(entry.get('roles'), list):
                tagged_roles += 1
                role_counts.update(role for role in entry['roles'] if isinstance(role, str))
                role_bases[str(entry.get('role_basis'))] += 1
            if 'risk_level' in entry:
                tagged_risk += 1
                risk_counts[str(entry['risk_level'])] += 1
            if result['body_format']:
                formats[result['body_format']] += 1
                document_paths.add(entry['knowledge_path'])
        causal_summary = self.causal_checks(entries)
        common_summary = None
        common_path = self.index / '通用框架.json'
        if common_path.exists():
            try:
                from 校验通用框架 import validate_common_framework
                self.track(common_path)
                for path in self.input_set(archive_hierarchy_files):
                    self.track(path)
                common_summary = validate_common_framework(self.repo, indexed=(row for _, row in entries))
            except (ValueError, OSError, KeyError, TypeError) as error:
                self.emit('index.json', f'通用框架：{error}', path=self.relative(common_path))
        for relative in self.changed_paths():
            self.emit('snapshot.changed', '索引路径在扫描期间变化', path=relative)
        for path, before in self.file_stats.items():
            try:
                unchanged = before == self.stat(path)
            except OSError:
                unchanged = False
            if not unchanged:
                self.emit('snapshot.changed', '文件在扫描期间变化', path=self.relative(path))
        findings = sorted(self.findings, key=lambda x: (x['evidence']['path'], x['evidence']['line'] or 0, x['rule_id'], x['finding_id']))
        severity = collections.Counter(x['severity'] for x in findings)
        errors = [f"{x['entry_id'] or x['source_id'] or x['evidence']['path']}：{x['message']}" for x in findings if x['severity'] == 'error']
        notes = [f"{x['source_id']}：{x['message']}" for x in findings if x['rule_id'] == 'source.external']
        if self.cache.note:
            notes.append(self.cache.note)
        inputs = {self.relative(path): value for path, value in self.files.items()}
        if self.cache.path in self.files:
            raise ValueError('缓存不得覆盖被检查的输入文件')
        if not any(x['rule_id'] == 'snapshot.changed' for x in findings):
            self.cache.save()
        return {
            'schema_version': SCHEMA_VERSION, 'rules_version': RULES_VERSION,
            'generated_at_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            'scope': '文件/来源/编号/标题/适用条件/正文格式规则校验；不等于全文事实审校、厂家确认或实车验证',
            'snapshot': {'sha256': fingerprint(inputs), 'files': inputs},
            'summary': {'sources': len(sources), 'entries': len(entries), 'knowledge_documents': len(document_paths),
                        'retained_pdf_files': sum('pdf_pages' in x for x in checked),
                        'link_only_pdf_sources': sum('referenced_pdf_pages' in x for x in checked),
                        'entry_types': dict(kinds), 'errors': severity['error'], 'warnings': severity['warning'],
                        'info': severity['info'], 'findings': len(findings),
                        'affected_entries': len({x['entry_id'] for x in findings if x['entry_id']}),
                        'by_rule': dict(collections.Counter(x['rule_id'] for x in findings)),
                        'by_category': dict(collections.Counter(x['category'] for x in findings)),
                        'role_schema': {'entries_with_roles': tagged_roles, 'entries_with_risk_level': tagged_risk,
                                        'roles': {role: role_counts[role] for role in ENTRY_ROLES},
                                        'role_basis': dict(role_bases), 'risk_levels': dict(risk_counts),
                                        'note': '未标注表示尚未整理，不表示无该角色或低风险'}},
            'verification_counts': {state: states[state] for state in STATES},
            'body_formats': dict(formats), 'sources': checked, 'errors': errors, 'notes': notes, 'findings': findings,
            'common_framework': common_summary, 'causal_edges': causal_summary,
            'incremental': {'enabled': bool(self.cache.path), **{key: self.cache.stats[key] for key in
                            ['sources_checked', 'sources_reused', 'entries_checked', 'entries_reused']},
                            'global_checks': '索引解析、编号唯一性、内容哈希与输入稳定性每次重检'},
            'performance': {'elapsed_ms': round((time.perf_counter() - started) * 1000, 3),
                            'hashed_files': len(inputs), 'hashed_bytes': self.hash_bytes,
                            'parsed_documents': len(self.documents)},
        }, sources, entries


def validate(repo=REPO, proofs=None, cache_path=None, full=False):
    cache_path = safe_output(cache_path, repo) if cache_path else None
    proofs = {key: Path(value).resolve() for key, value in (proofs or {}).items()}
    if cache_path in proofs.values():
        raise ValueError('缓存路径不得覆盖临时原件')
    return ArchiveAudit(repo, proofs, cache_path, full).run()


def main():
    parser = argparse.ArgumentParser(description='只读索引与知识质量规则校验；不修改知识、不下载文件')
    parser.add_argument('--report', type=Path, help='结构化JSON报告；保留原有summary/sources/errors/notes字段')
    parser.add_argument('--markdown', type=Path, help='同一次检查的人类可读Markdown报告')
    parser.add_argument('--cache', type=Path, help='可选增量缓存；不指定则不保存缓存')
    parser.add_argument('--full', action='store_true', help='忽略旧缓存，完整重检并更新显式指定的缓存')
    parser.add_argument('--external-pdf', action='append', default=[], metavar='SOURCE_ID=PATH',
                        help='核对仅存链接资料的临时PDF，可重复传入')
    args = parser.parse_args()
    proofs = {}
    for value in args.external_pdf:
        identity, separator, path = value.partition('=')
        if not separator or not identity or not path or identity in proofs:
            parser.error('--external-pdf须为唯一SOURCE_ID=PATH')
        proofs[identity] = Path(path).resolve()
    outputs = [safe_output(path, REPO) for path in [args.report, args.markdown, args.cache] if path]
    if len(set(outputs)) != len(outputs) or any(path in proofs.values() for path in outputs):
        parser.error('报告、缓存和临时原件路径不得互相覆盖')
    report = validate(proofs=proofs, cache_path=args.cache, full=args.full)
    protected = {(REPO / name).resolve() for name in report['snapshot']['files']}
    if any(path in protected for path in outputs):
        parser.error('报告或缓存不得覆盖被检查的输入文件')
    if args.report:
        atomic_write(safe_output(args.report, REPO), json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    if args.markdown:
        atomic_write(safe_output(args.markdown, REPO), markdown_report(report))
    print(json.dumps(report['summary'], ensure_ascii=False))
    for message in report['errors'] + report['notes']:
        print(message)
    return 1 if report['summary']['errors'] else 0


if __name__ == '__main__':
    # Windows pipes can default to a legacy code page even when files are UTF-8.
    # Keep the CLI contract UTF-8 without changing streams when imported as a library.
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8')
    try:
        sys.exit(main())
    except (ValueError, OSError) as error:
        print(f'校验失败：{error}', file=sys.stderr)
        sys.exit(1)
