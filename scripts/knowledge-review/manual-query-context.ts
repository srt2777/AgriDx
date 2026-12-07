import assert from 'node:assert/strict';
import { faultCodeKey, requestedFaultCodes } from '../../server/knowledge/fault-codes';

// A positive retrieval fixture must supply the market and installed configuration printed in the manual.
export function marketContext(source?: { required_market?: string; required_manual_issue?: string }): string {
  if (!source?.required_market) return '';
  const markets: Record<string, string> = { EU: '欧洲版', JP: '日本版', AU: '澳大利亚版', US: '美国版', NA: '北美版', CN: '中国版' };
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
