/** Page numbers exactly as written in the locator; absent when the locator gives none. */
export function parsePages(locator: string): { pdf?: string; printed?: string } | undefined {
  const pdf = locator.match(/PDF\s*(?:物理)?\s*第?\s*(\d[\d、，,～~\-–—\s]*?)\s*页/)?.[1]?.trim();
  // Some printed folios contain spaces ("3 - 23", "C 13") or are
  // followed by a section name in parentheses. Preserve the folio as
  // printed. Existing ranges and lists keep the original parser.
  const printed = locator.match(/印刷(?:页码|页脚)?\s*第?\s*([A-Z]{1,4}\s+\d+|\d+[A-Z]?(?:\s*-\s*\d+){1,2})(?=\s*(?:页|（))/i)?.[1] ??
    locator.match(/印刷(?:页码|页脚)?\s*第?\s*((?:(?:\d+[A-Z]+|[A-Z]+)-\d+(?:[、，,～~–—-](?:\d+[A-Z]*|[A-Z]+)-\d+)*|\d[\d、，,～~\-–—]*(?:[A-Z]+-\d+)?))/i)?.[1]?.trim();
  return pdf || printed ? { ...(pdf ? { pdf } : {}), ...(printed ? { printed } : {}) } : undefined;
}
