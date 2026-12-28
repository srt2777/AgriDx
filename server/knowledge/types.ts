import type { RetrievalBasis } from '../../shared/diagnosis';

export const SERVICE_OPTIONS = ['direct_drive', 'autoquad_plus', 'powrquad_plus', 'rated_50_kmh', 'rear_hitch', 'premium_front_hitch', 'e19_powershift', 'deere_ivt', 'deere_ptq', 'deere_omv_powrquad', 'deere_omv_climatrak', 'deere_omv_eicv', 'deere_omv_escv', 'deere_omv_e23', 'deere_omv_commandquad', 'deere_f5_powrquad', 'deere_f5_climatrak', 'deere_f5_tls', 'deere_f5_front_brakes', 'deere_f5_optional_scv',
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
  'deere_1_family_beacon', 'deere_1_family_cruise', 'mf300_heated_cab',
  'mf300_dry_air_filter', 'mf300_oil_bath_air_filter',
  'mf300_single_clutch', 'mf300_dual_clutch', 'mf300_clutch_305', 'mf300_clutch_330', 'mf300_12_speed',
  'mf300_single_clutch_305', 'mf300_mki_8_speed', 'mf300_mki_8_speed_dual_clutch',
  'mf300_zf_mki_8_speed', 'mf300_mki_8_speed_either', 'mf300_6_speed_mechanical_shuttle', 'mf300_mkii_12_speed',
  'mf300_mkii_12_multi_power', 'mf300_rear_axle_standard', 'mf300_rear_axle_heavy', 'mf300_pavt_rear_wheels', 'mf300_hydraulic_trailer_brake',
  'mf300_concentric_brakes', 'mf300_tangential_brakes',
  'mf300_single_speed_pto', 'mf300_ground_speed_540_pto', 'mf300_two_speed_pto', 'mf300_either_speed_pto',
  'mf300_two_speed_mechanical_pto', 'mf300_two_speed_independent_pto',
  'mf300_independent_pto', 'mf300_single_speed_independent_pto', 'mf300_mechanical_pto_cover',
  'mf300_front_wheel_2wd', 'mf300_front_wheel_4wd', 'mf300_pressed_front_wheel_disc',
  'mf300_front_autolock', 'mf300_front_hydralock',
  'mf300_flat_front_wheel_disc', 'mf300_standard_rear_wheels', 'mf300_lift_assist_cylinder',
  'mf300_steering_without_auxiliary_hydraulics', 'mf300_steering_with_auxiliary_hydraulics',
  'mf300_steering_combined_pump_reservoir', 'mf300_steering_sundstrand', 'mf300_steering_bendix',
  'mf300_auxiliary_standard_pump_combined_flow', 'mf300_auxiliary_high_pump_combined_flow',
  'mf300_multi_power_solenoid', 'mf300_auxiliary_distributor_detent', 'mf300_auxiliary_cold_start_valve',
  'mf300_auxiliary_cessna_pump', 'mf300_auxiliary_bosch_pump', 'mf300_auxiliary_sundstrand_pump',
  'mf300_auxiliary_combined_flow',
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
] as const;
export type ServiceOption = typeof SERVICE_OPTIONS[number];

export type EngineSerialRange = Readonly<{ first?: string; last?: string }>;

export interface KnowledgeChunk {
  /** 通用文档相对 server/knowledge；归档文档相对仓库根目录 */
  source: string;
  /** 该块所属章节标题（## 级） */
  heading: string;
  /** 块正文 */
  text: string;
  entryId?: string;
  sourceId?: string;
  /** The published sample number and whole-machine serial of a specific trial event. */
  trialSample?: Readonly<{ number: number; serial: string; event?: Readonly<{ hours: number; fault: string }> }>;
  /** Independently reviewed editions of this fact. Only the chosen view reaches an answer. */
  editionEvidence?: KnowledgeChunk[];
  /** A verified paper manual supplements an existing manufacturer web article for exactly the same machines. */
  corroboratesWebSource?: true;
  /** Bound by the archive loader after checking the entry, source and section. */
  indexedReference?: Readonly<{ entryId: string; sourceId: string }>;
  brand?: string;
  model?: string;
  /** Only populated when declared by the source; never inferred from the model name. */
  engineModel?: string;
  requiredEngineSerialRange?: EngineSerialRange;
  requiredEngineBrand?: '上柴' | '东方红';
  requiredEngineFuel?: 'diesel' | 'gasoline' | 'lpg';
  faultCodes?: string[];
  /** One reviewed table row. Its display variants describe a single condition and action. */
  singleFaultRow?: true;
  /** All codes appear in one cell of a verified controller table. */
  controllerRow?: true;
  /** Each printed SPN/FMI pair selects a separate row on this cited page. No controller is documented. */
  spnFmiTable?: true;
  /** A qualified code selects an independently reviewed row within this table. */
  controllerCodeTable?: true;
  models?: string[];
  /** Entry-specific subsets require an exact identity rather than a brand-only match. */
  requiresExactModel?: boolean;
  /** Some manuals use numeric names shared by unrelated manufacturers. */
  requiresBrand?: boolean;
  configuration?: 'CAB' | 'ROPS';
  driveConfiguration?: '2WD' | '4WD';
  requiresExplicitDrive?: boolean;
  powershiftEdition?: 'full' | 'partial';
  requiredServiceOption?: ServiceOption;
  requiredAttachment?: 'front_loader' | 'front_pto' | 'front_axle_suspension' | 'air_conditioning' | 'front_hitch' | 'category_iii_drawbar';
  requiredManualNumber?: string;
  requiredMarket?: 'EU' | 'JP' | 'AU' | 'US' | 'NA' | 'AR' | 'MX' | 'SA' | 'EXPORT' | 'CN';
  requiredManualIssue?: string;
  requiredBrakeSystem?: 'air';
  minimumMachineSerial?: string;
  maximumMachineSerial?: string;
  allowReferenceWithoutMachineSerial?: boolean;
  emissionStage?: '国三' | '国四';
  /** Unresolved source evidence forbids inferring emissions from a model suffix. */
  emissionStageUnknown?: boolean;
  sourceUrl?: string;
  originalPath?: string;
  locator?: string;
  version?: string;
  scopeBoundary?: string;
  status?: string;
  entryType?: string;
  /** Book/web title from sources.json; recorded as on the cover, never translated. */
  sourceTitle?: string;
  sourceDocumentType?: string;
  /** Page numbers parsed verbatim from the locator. */
  pages?: { pdf?: string; printed?: string };
  /** Reviewed roles from entry-roles.jsonl; absent = not yet tagged (never "none"). */
  roles?: ('symptom' | 'cause' | 'check' | 'action' | 'retest')[];
  roleBasis?: '原文标记' | '人工核对';
  riskLevel?: 'high' | 'medium' | 'low';
  riskBasis?: string;
  /** General principles may inform analysis, but never prove model-specific repairs. */
  diagnosticEvidence?: false;
  /** Controlled-vocabulary labels/edges are references, never diagnostic evidence. */
  learningKind?: 'terminology';
  guidance?: import('../../shared/guidance').GuidanceCitation;
  /**
   * Set at retrieval time only (never in entry files): when the question names no brand or
   * model, 通识 (TK) entries count as general-knowledge evidence (user decision 2026-10-22).
   * Such evidence has no manual page and must be labelled 通识, never as a manual statement.
   */
  generalEvidence?: true;
  applicability?: 'matched' | 'pending';
  diagnosticMetadata?: DiagnosticMetadata;
  /** This is a raw lexical match score, not a percentage or diagnostic probability. */
  relevance?: { score: number; method: 'keyword-weighted-overlap'; calibrated: false };
  /** Runtime retrieval provenance; never changes the archived scope or review status. */
  retrieval?: RetrievalBasis;
}

export interface DiagnosticMetadata {
  coverage: { symptom: boolean; causes: boolean; checks: boolean; repair: boolean };
  riskLevel: 'low' | 'high' | 'unknown';
}


/** One archive row per fact. Each answerable view has exactly one source and its own body. */
export function evidenceEditions(chunk: KnowledgeChunk): KnowledgeChunk[] {
  if (!chunk.editionEvidence) return [chunk];
  const { editionEvidence, ...primary } = chunk;
  return [primary, ...editionEvidence];
}

/** Internal indexes only. The original record retains its sibling list.
 * Never return this projection as evidence or attach it to an answer.
 * Order is the validated fact, then all its editions in printed order. */
export function archiveRecords(chunks: readonly KnowledgeChunk[]): KnowledgeChunk[] {
  const rows: KnowledgeChunk[] = [];
  for (const chunk of chunks) {
    rows.push(chunk);
    if (chunk.editionEvidence) for (const edition of chunk.editionEvidence) rows.push(edition);
  }
  return rows;
}
