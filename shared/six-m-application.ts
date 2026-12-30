/** This wording is used only after an exact edition check. The archive
 * retains the complete original conditions, notes and review trail. */
export function sixMApplication(label: string, august: boolean, english: boolean) {
  return august
    ? english ? 'John Deere (Tianjin), China edition ' + label +
        ', OMAL232272 (03AUG2026). The cover gives no serial range. Verify the PIN, six-cylinder engine, transmission, options and modifications. Selected operator manual pages only. Emissions, cab or ROPS and drive coverage were not fully checked. No manufacturer or field validation.'
      : '适用于约翰迪尔（天津）中国版 ' + label + '，随车手册 OMAL232272（03AUG2026）。封面未给出整机序列号段。请核对 PIN、六缸发动机、变速箱、选装与改装情况。仅核对操作手册选页，未完整核实排放、驾驶室或防翻架及驱动型式，未经厂家或实车验证。'
    : english ? 'Applies to John Deere (Tianjin), China edition ' + label +
        ', tractor serial 100001 onward, operator manual OMAL249104 (15SEP2026). Verify the nameplate, original configuration and software.'
      : '适用于约翰迪尔（天津）中国版 ' + label + '，整机序列号 100001 起，随车手册 OMAL249104（15SEP2026）。核对整机铭牌、原始配装和软件。';
}

export const septemberFilterEnglish = 'Only for the removable bowl in LX696059, LX696051 and LX696052. Fit new O-rings coated in clean oil at both joints. Section 210B pairs transmission and hydraulic filter replacement. These torques do not apply to the transmission filter or a spin-on element.';
