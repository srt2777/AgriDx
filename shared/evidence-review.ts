// Use the same exclusion rule for retrieval and archival views.
// Historical notes can retain an earlier positive review in the body.
export function hasFailedVerification(status?: string) {
  return !!status && /核验失败|核对失败|验证失败|证据不符|与原文不符|来源错误|资料不实|资料伪造|(?:^|[；;。])\s*(?:failed|(?:verification|review)[ _-]+failed|invalid source|rejected)\b/i.test(status);
}
