import { exhaustColour, mentionsExhaustColour } from './operator-language';
import type { KnowledgeChunk } from './types';

// Vocabulary expands retrieval only. Never use a translation hit to generate
// parameter values, applicability, instructions or a diagnosis.
const concepts: RegExp[] = [
  /指示灯|信号灯|仪表灯|灯泡|灯|\b(?:lights?|lamps?|luces|luz|lampen|lampes?|feux|fari)\b/i,
  /主开关|开关|钥匙|电门|\b(?:switch(?:es)?|key|interruptor|contacteur|schalter|interruttore)\b/i,
  /打开|接通|通电|拧开|\b(?:(?:turn(?:ed)?|switch(?:ed)?)\s+on|encendido|conectado|einschalten)\b/i,
  /末端|末位|最后一档|到底|\bend position\b/i,
  /闪烁|闪灯|闪动|闪几|灯闪|\b(?:flash(?:es|ing)?|blink(?:s|ing)?|clignote|blinken|parpadea)\b/i,
  /常亮|点亮|应亮|要亮|亮起|\b(?:glow|illuminat(?:e|ed)|leuchten|s'allume)\b/i,
  /机油|润滑油|\b(?:engine oil|motoröl|huile moteur|aceite del motor|olio motore)\b/i,
  /冷却液|防冻液|水箱|\b(?:coolant|radiator|kühlmittel|refrigerante|refroidissement)\b/i,
  /转向|方向盘|打方向|\b(?:steering|lenkung|dirección|direction|sterzo)\b/i,
  /液压|油压|\b(?:hydraulic\w*|hydraulik\w*|hidráulic\w*|idraulic\w*)\b/i,
  /悬挂|提升器|三点|\b(?:hitch|linkage|relevage|enganche|sollevatore)\b/i,
  /动力输出|传动轴|后输出|\b(?:pto|power take.off|tdf|zapfwelle|prise de force)\b/i,
  /柴油|燃油|油箱|\b(?:fuel|diesel|kraftstoff|carburant|combustible|carburante)\b/i,
  /电瓶|蓄电池|电池|\b(?:batter(?:y|ies|ie|ien)|batería|batteria)\b/i,
  /滤芯|滤清器|过滤器|\b(?:filters?|filtro|filtre)\b/i,
  /轮胎|胎压|车胎|\b(?:tyres?|tires?|pneus?|reifen|neumáticos?)\b/i,
  /仪表|显示屏|屏幕|显示器|\b(?:display|monitor|dashboard|instrument|pantalla|anzeige)\b/i,
  /离合器|离合|\b(?:clutch|kupplung|embrague|embrayage|frizione)\b/i,
  /制动|刹车|驻车|\b(?:brake|brakes|braking|bremse|freno|frein)\b/i,
  /转速|每分钟几转|\b(?:rpm|rev\/min|drehzahl|régime)\b/i,
  /变速箱|换挡|档位|挡位|\b(?:transmission|gear(?:s|box)?|getriebe|transmisión)\b/i,
  /保养|间隔|多少小时|多长时间|多久|\b(?:service interval|maintenance|intervals?|hours|wartung|entretien|mantenimiento)\b/i,
  /座椅|坐椅|座位|\b(?:seat|sitz|asiento|siège)\b/i,
  /安全带|\b(?:seat belt|sicherheitsgurt|ceinture|cinturón)\b/i,
  /驾驶室|驾驶舱|\b(?:cab|kabine|cabina|cabine)\b/i,
  /压缩空气|压缩气体|\b(?:compressed air|druckluft|aire comprimido|air comprimé)\b/i,
  /制动阀|刹车阀|\b(?:brake valve|bremsventil|válvula de freno|valve de freinage)\b/i,
  /管路|输气管|气管|油管|\b(?:piping|pipes?|hoses?|tuyaux?|tubería)\b/i,
  /储气(?:罐|筒)|贮气(?:筒|罐)|\b(?:air (?:tank|reservoir)|druckluftbehälter)\b/i,
  /蓝烟|冒蓝|蓝色烟|\b(?:blue smoke|blauer rauch|fumée bleue|humo azul)\b/i,
  /黑烟|冒黑|黑色烟|\b(?:black smoke|schwarzer rauch|fumée noire|humo negro)\b/i,
  /白烟|冒白|白色烟|\b(?:white smoke|weißer rauch|fumée blanche|humo blanco)\b/i,
  /发动机|柴油机|\b(?:engine|motor|moteur|motore)\b/i,
  /雨刮|刮水|\b(?:wipers?|scheibenwischer|limpiaparabrisas)\b/i,
];

function terms(input: string): string[] {
  const text = input.normalize('NFKC').toLowerCase();
  const words = text.match(/[a-zÀ-žа-я]{3,}|[\u3400-\u9fff]+/gu) ?? [];
  const tokens = words.flatMap(part => /[\u3400-\u9fff]/.test(part)
    ? Array.from({ length: part.length - 1 }, (_, i) => part.slice(i, i + 2)) : [part]);
  concepts.forEach((pattern, index) => { if (pattern.test(text)) tokens.push('@' + index); });
  return tokens;
}

/** Local, bounded ranking over a *previously verified* set. BM25 favours
 * discriminative terms; RRF combines lexical proximity with concept coverage.
 * No score is a probability and no ranking can expand the requested scope. */
export function rankPassages(query: string, candidates: KnowledgeChunk[]): KnowledgeChunk[] {
  if (!candidates.length || candidates.length > 8000) return [];
  const words = new Set(terms(query.replace(/手册|说明书|原文|查阅|查询|原句|这一页|帮我|里面|一下|什么|哪个|怎么|哪些|多少|是啥/g, ' ')));
  if (!words.size) return [];
  const requested = [...words].filter(t => t.startsWith('@'));
  const numbers = query.match(/(?<![A-Za-z0-9])\d+(?:[.,]\d+)?(?![A-Za-z0-9])/g) ?? [];
  // A diagram number may name a different part in the very same sentence.
  // Keep explicit component + marker pairs together in either language.
  const smoke = exhaustColour(query);
  const valve = /(?:制动阀|刹车阀|brake valve)\s*(?:[(（]\s*)?(\d{1,3})(?!\d)/i.exec(query)?.[1];
  const counts = new Map<string, number>();
  const items = candidates.flatMap(chunk => {
    const fact = /^- 手册要点：(.+)$/m.exec(chunk.text)?.[1] ?? '';
    const helper = /^- 中文辅助：(.+)$/m.exec(chunk.text)?.[1] ?? '';
    const label = /^- 检索主题：(.+)$/m.exec(chunk.text)?.[1] ?? '';
    const original = [fact, helper].join(' ');
    const printed: string[] = original.match(/\d+(?:[.,]\d+)?/g) ?? [];
    if (!fact || numbers.some(n => !printed.includes(n))) return [];
    if (valve && ![...original.matchAll(/(?:制动阀|刹车阀|brake valve)\s*(?:[(（]\s*)?(\d{1,3})(?!\d)/gi)]
      .some(marker => marker[1] === valve)) return [];
    if (smoke && !mentionsExhaustColour(smoke, original)) return [];
    const body = terms(original);
    const found = new Map<string, number>();
    for (const word of body) if (words.has(word)) found.set(word, (found.get(word) ?? 0) + 1);
    const direct = found.size;
    const actions = requested.filter(term => found.has(term)).length;
    if (!direct || (requested.length && !actions)) return [];
    for (const word of terms(label)) if (words.has(word) && !found.has(word)) found.set(word, 0.35);
    // A lone generic term on a large page must not replace the asked subject.
    if (requested.filter(term => found.has(term)).length < Math.min(requested.length, 2)) return [];
    if (!requested.length && direct < Math.min(words.size, 2)) return [];
    for (const word of found.keys()) counts.set(word, (counts.get(word) ?? 0) + 1);
    return [{ chunk, found, length: body.length, coverage: actions * 3 + direct, bm25: 0, fusion: 0 }];
  });
  if (items.length < 2) return items.map(item => item.chunk);
  const avg = items.reduce((n, row) => n + row.length, 0) / items.length;
  const k1 = 1.2, b = 0.75;
  for (const row of items) {
    for (const [term, tf] of row.found) {
      const df = counts.get(term)!;
      const idf = Math.log1p((items.length - df + 0.5) / (df + 0.5));
      row.bm25 += idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * row.length / avg));
    }
  }
  for (const field of ['coverage', 'bm25'] as const) {
    // Equal scores share a rank, independently of file or shard order.
    items.sort((a, b) => b[field] - a[field]);
    let rank = 1;
    items.forEach((row, i) => {
      if (i && row[field] !== items[i - 1][field]) rank = i + 1;
      row.fusion += 1 / (20 + rank);
    });
  }
  items.sort((a, b) => b.fusion - a.fusion || (a.chunk.entryId! < b.chunk.entryId! ? -1 : 1));
  return items.map(item => item.chunk);
}
