import { partGuide, type PartGuide, type Section } from '../../../shared/section-parts';
import { aliases } from '../../../shared/illustration-names';
import { anatomy } from '../../../shared/section-links';
import { choices, symptoms, titles, type SectionMachine } from './catalog';

/** The finder locates drawings only. An alias does not change the machine,
 * infer a cause or add a repair statement to a chat. */
const phrases = {
  crank: /打不着|打不响|不着车|起不来火|不着火|启动困难|转得挺快.*不着|wontstart|nostart/,
  stopped: /(?:启动机|起动机|马达|钥匙).*(?:没动静|没反应|不转|不动|没声)|不带转|只响一下|nocrank/,
  slow: /(?:启动机|起动机|马达|盘车|带动).*(?:慢|没劲|无力|费劲)|有气无力|slowcrank/,
  distribution: /保险丝|保险片|保险盒|熔丝|起动保险|启动保险|配电盒|starterfuse/,
  hot: /开锅|水温.{0,6}(?:高|红|烫)|高温|过热|冒蒸汽|overheat/,
  filter: /液压.{0,2}(?:油滤|滤芯|滤清器)|排放塞|放油塞|滤.{0,5}(?:拧|扭矩|力矩)|filtertorque/,
  lift: /(?:抬|提|升|举|顶)(?:不上|不起来|不动|不了)|带不动农具|不提升|wontlift/,
  speed: /(?:缸|抬|升|降|落|伸|缩).*(?:慢|太快|忽快忽慢)|慢吞吞|slowcylinder/,
  direction: /反了|相反|往上.*往下|方向不对|reversed/,
  power: /点不亮|(?:屏|仪表|显示).*(?:黑|不亮|没反应)|黑屏|上不[了来]电|没法上电|不通电|nopower/,
  charge: /(?:充|冲)不进|充不上|充电(?:异常|失败|没反应)|notcharg|wontcharg/,
  drive: /(?:显示|屏|亮|车|轮子).*(?:不动|不走)|走不了|无法行驶|不行走|wontmove/,
  position: /北斗|定位|信号漂|跑偏|偏航|走歪|导航|走不直|gps|gnss|drift/,
  obstacle: /避障|躲不开|不躲|障碍物|误报障碍|雷达|obstacle/,
} satisfies Record<keyof typeof anatomy, RegExp>;

const fold = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const codes = { f18: 'starterFuse', f19: 'ecuFuse', f22: 'main', f23: 'main', k02: 'k02', k08: 'k08' } as const satisfies Record<string, keyof typeof partGuide.distribution>;

export function findDrawing(machine: SectionMachine, input: string) {
  const text = input.normalize('NFKC').toLowerCase();
  const query = fold(text);
  const lookupParts: { name: Section; p: PartGuide }[] = [];
  if (!query) return { matches: symptoms[machine], lookupParts };
  const circuit = text.match(/(?:^|[^a-z0-9])([fk])[\s-]*(\d+)(?![a-z0-9])/i);
  if (circuit) {
    const code = circuit[1] + circuit[2];
    if (machine === '6m' && Object.hasOwn(codes, code)) {
      const id = codes[code as keyof typeof codes];
      lookupParts.push({ name: 'distribution', p: partGuide.distribution[id] });
    }
    return { matches: [], lookupParts };
  }
  const matches = symptoms[machine].filter(s => {
    if ([...s.label, ...s.question, ...titles[s.section]].some(v => fold(v).includes(query))) return true;
    return (Object.keys(anatomy) as (keyof typeof anatomy)[]).some(key =>
      anatomy[key].machine === machine && anatomy[key].section === s.section && anatomy[key].piece === s.piece &&
      phrases[key].test(query));
  });
  for (const name of choices[machine]) {
    const inTitle = [...titles[name], ...aliases(name)].some(v => fold(v) === query);
    for (const p of Object.values(partGuide[name]) as PartGuide[]) {
      if (matches.some(m => m.section === name && m.piece === p.id)) continue;
      const labels = [...p.label, ...aliases(name, p.id)].map(fold);
      if (inTitle || labels.some(v => v.includes(query) || (v.length >= 2 && query.includes(v)))) {
        lookupParts.push({ name, p });
      }
    }
  }
  return { matches, lookupParts };
}
