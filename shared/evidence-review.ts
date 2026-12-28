// Use the same exclusion rule for retrieval and archival views.
// Historical notes can retain an earlier positive review in the body.
export function hasFailedVerification(status?: string) {
  return !!status && /核验失败|核对失败|验证失败|证据不符|与原文不符|来源错误|资料不实|资料伪造|(?:^|[；;。])\s*(?:failed|(?:verification|review)[ _-]+failed|invalid source|rejected)\b/i.test(status);
}

/** A signed-off source can still contain incompatible units in a
 * transcription. Hold that paragraph for review, never choose a side.
 * Limit this check to adjacent scalar torque readings, not intervals. */
export function inconsistentManualTorque(text: string) {
  if (!/牛(?:顿)?[·•\s-]*米|N[·•\s-]*m/i.test(text)) return false;
  const pair = /(?<![\d./,–~+-])(\d+(?:\.\d+)?)\s*(?:牛(?:顿)?[·•\s-]*米|N[·•\s-]*m)\s*[（(]\s*(\d+(?:\.\d+)?)\s*(英尺[·•\s-]*磅|lb[·•\s-]?ft|ft[·•\s-]?lb|磅[·•\s-]*英尺|英寸[·•\s-]*磅|磅[·•\s-]*英寸|lb[·•\s-]?in|in[·•\s-]?lb)\s*[）)]/gi;
  for (const m of text.matchAll(pair)) {
    const metric = Number(m[1]);
    const other = Number(m[2]) * (/英寸|in/i.test(m[3]) ? 0.112984829 : 1.355817948);
    const difference = Math.abs(metric - other);
    // Leave room for rounded imperial columns and small fasteners.
    if (difference > 3 && difference > Math.max(metric, other) * 0.12) return true;
  }
  return false;
}

/** Compare adjacent, explicit physical units only. A dashboard can have
 * different display ceilings in metres and feet, so leave those alone. */
export function inconsistentManualQuantity(text: string) {
  if (!/(?:kg|公斤|千克|毫米|mm|升)\s*[（()）]/i.test(text)) return false;
  const pair = /(?<![\d./,–~+±-])(\d+(?:,\d{3})*(?:\.\d+)?)\s*(kg|公斤|千克|lbs?|磅|mm|毫米|in\.?|英寸|升|美制加仑|美加仑)\s*[（(]\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(kg|公斤|千克|lbs?|磅|mm|毫米|in\.?|英寸|升|美制加仑|美加仑)\s*[）)]/gi;
  for (const m of text.matchAll(pair)) {
    const reverse = /^(?:lbs?|磅|in\.?|英寸|美制?加仑)$/i.test(m[2]);
    const units = reverse ? m[4] + '/' + m[2] : m[2] + '/' + m[4];
    const ratio = /^(?:kg|公斤|千克)\/(?:lbs?|磅)$/i.test(units) ? 0.45359237 :
      /^(?:mm|毫米)\/(?:in\.?|英寸)$/i.test(units) ? 25.4 :
      /^升\/美制?加仑$/.test(units) ? 3.785411784 : 0;
    if (!ratio) continue;
    const metric = Number(m[reverse ? 3 : 1].replaceAll(',', ''));
    const converted = Number(m[reverse ? 1 : 3].replaceAll(',', '')) * ratio;
    const delta = Math.abs(metric - converted);
    if (delta > (ratio === 25.4 ? 3 : 1) && delta > Math.max(metric, converted) * 0.18) return true;
  }
  return false;
}
