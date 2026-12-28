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
