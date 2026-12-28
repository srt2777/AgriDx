export const manualRevisionToken = '(?:[A-Z]\\d{1,2}|(?:0?[1-9]|[12][0-9]|3[01])(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(?:19|20)\\d{2})';

const issueMonths = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** Keep 20th- and 21st-century cover dates intact. Never infer an issue from the download date. */
export function validManualIssue(issue: string): boolean {
  if (typeof issue !== 'string') return false;
  if (/^[A-Z][0-9]{1,2}$/.test(issue)) return true;
  const hit = /^([0-9]{2})([A-Z]{3})((?:19|20)[0-9]{2})$/.exec(issue);
  if (!hit) return false;
  const month = issueMonths.indexOf(hit[2]);
  return month >= 0 && +hit[1] > 0 && +hit[1] <= new Date(Date.UTC(+hit[3], month + 1, 0)).getUTCDate();
}
