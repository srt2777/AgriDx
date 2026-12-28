/**
 * Local reranker. These are fixed one-dimensional filters over occurrences
 * of the driver's confirmed observations, not trained parameters or a
 * diagnosis. They never supply a new candidate or a source for an answer.
 */
export type ObservationKey = keyof typeof signals;
const signals = {
  lift: /悬挂|农具|提升(?:器|臂)?|机具|抬升/g,
  lightOK: /(?:空载|轻载|空车|不挂农具).{0,3}(?:正常|能升|能提升|可提升)/g,
  loadedWeak: /(?:负荷|重载|带载|负载|挂上农具).{0,3}(?:无力|不能提升|升不起|提不起|提升无力)/g,
  noLift: /不能提升|提升不了|无法提升|升不起来|不提升/g,
  risesSlowly: /提升(?:的)?(?:速度)?(?:过|太|很)?(?:缓慢|慢)|上升缓慢/g,
  drop: /下沉|沉降|自行下降|自己降落/g,
  shake: /发抖|振动|抖动|颤抖|颤动|震动/g,
  starter: /起动机|启动机|马达/g,
  noCrank: /不转(?:动)?|不运转|不能?工作|无反应/g,
  freeSpin: /空转|带不动发动机|没有被带动/g,
  slowCrank: /(?:转速|运转|转动|起动)(?:过|太|很|缓)?(?:慢|低|不足)|转动无力/g,
  cranking: /(?<!不)转动但发动机|(?:能|正常|正在|可以)(?:转动|旋转|运转|带动)|(?:旋转|运转|转动)正常/g,
  noStart: /不着火|(?:不能|无法|难以)(?:起动|启动|着火)|(?:起动|启动)困难|打不着/g,
  engine: /发动机|柴油机/g,
  load: /作业时|工作时|重载|负荷|带载|负载/g,
  powerLoss: /功率不足|动力不足|功率下降|无力|没劲|动力下降|出力不足/g,
  rpmDrop: /转速下降|掉转速|转速降低|转速下滑/g,
  black: /黑烟/g,
  blue: /蓝烟/g,
  white: /白烟/g,
} as const;

type Fact = { family: string; observed: Partial<Record<'load'|'motion'|'crank'|'when'|'symptom'|'exhaust'|'speed', string>> };

/** Unknown, suspected or explicitly absent observations contribute no feature. */
export function observationKeys({ family, observed: o }: Fact): ObservationKey[] {
  if (family === 'lift') {
    if (o.load === '空载能提升，挂上农具后提升异常') return ['lift', 'lightOK', 'loadedWeak'];
    if (o.motion === '提升过程中抖动') return ['lift', 'shake'];
    if (o.motion === '提升缓慢') return ['lift', 'risesSlowly'];
    if (o.motion === '升起后自行下沉') return ['lift', 'drop'];
    if (o.motion === '无法提升' || o.motion === '完全不动') return ['lift', 'noLift'];
  }
  if (family === 'start') {
    if (o.crank === '起动机转得慢') return ['starter', 'slowCrank'];
    if (o.crank === '起动机空转，未带动发动机') return ['starter', 'freeSpin'];
    if (o.crank === '起动机未转' || o.crank === '起动机没有转动迹象') return ['starter', 'noCrank'];
    if (o.crank === '起动机能转，发动机没着' || o.crank === '马达能转但未着火') return ['cranking', 'noStart'];
  }
  if (family === 'power' || family === 'smoke') {
    const keys: ObservationKey[] = [];
    if (o.exhaust === '冒黑烟' || o.exhaust === '烟色发黑') keys.push('black');
    if (o.exhaust === '冒白烟') keys.push('white');
    if (o.exhaust === '冒蓝烟') keys.push('blue');
    if (o.speed === '转速下降') keys.push('rpmDrop');
    if (o.when === '作业时没劲' || o.when === '空车正常，作业时没劲' ||
        o.when === '带负荷时没劲' || o.when === '带农具时没劲，卸下后能走') {
      keys.push('powerLoss', 'load', 'engine');
    }
    if (keys.length === 1 && o.exhaust?.startsWith('冒')) keys.push('engine');
    return keys;
  }
  return [];
}

/** For an explicitly bounded operator observation, require the entire
 * movement in a single printed symptom field. A cause is not a symptom. */
export function hasObservation(terms: readonly ObservationKey[], text: string): boolean {
  return terms.length > 1 && read(terms, text)?.keys.length === terms.length;
}

type Sample = { keys: ObservationKey[]; rows: Map<ObservationKey, number[]>; length: number };

/** Raw search terms, title boilerplate and cause/repair lines cannot confirm
 * a symptom. Keep each printed symptom clause separate and bounded. */
function read(terms: readonly ObservationKey[], text: string): Sample | undefined {
  const raw = /^[-*]\s*故障现象[：:][ \t]*([^\r\n]+)/m.exec(text)?.[1]?.slice(0, 180);
  if (!raw || /^(?:维护|保养|操作|资料|检索)(?:[／/].*)?主题/.test(raw)) return;
  const field = raw.split(/[。；;]|需与|区别于|不要与|但不是/)[0];
  const rows = new Map<ObservationKey, number[]>();
  for (const key of terms) {
    const positions: number[] = [];
    for (const m of field.matchAll(signals[key])) {
      if (!/(?:并非|不是|未发现|未见|没有|不冒|不伴有|并不|无明显|排除|未出现|并未出现|没出现|未发生|没发生|不再)$/.test(field.slice(0, m.index))) positions.push(m.index);
    }
    if (positions.length) rows.set(key, positions);
  }
  if (rows.size < 2) return;
  return { keys: [...rows.keys()], rows, length: field.length };
}

/** Convolve each binary feature with a box filter at three scales. A hit
 * contributes at most once per channel and window. Max pooling rewards
 * terms printed near each other, never repetition or a longer paragraph. */
function alignment(sample: Sample, weights: Map<ObservationKey, number>) {
  let sum = 0;
  for (const width of [5, 12, 28]) {
    const values = new Float64Array(sample.length);
    const channels = new Uint8Array(sample.length);
    for (const [key, positions] of sample.rows) {
      let end = 0;
      for (const at of positions) {
        for (let i = Math.max(end, at - width + 1); i <= at; i++) {
          values[i] += weights.get(key)!;
          channels[i]++;
        }
        end = at + 1;
      }
    }
    let peak = 0;
    for (let i = 0; i < values.length; i++) if (channels[i] >= 2) peak = Math.max(peak, values[i]);
    sum += peak;
  }
  return sum;
}

/** Reorder only eligible neighbours. Input is already sorted by keyword
 * score. Keep other positions, ties, row identities and raw scores intact.
 * Each risk, publication and applicability group has its own comparison. */
export function prioritizeObservations<T extends { text: string }>(
  rows: T[], terms: readonly ObservationKey[], bucket: (row: T) => string | undefined, score: (row: T) => number,
) {
  if (terms.length < 2 || rows.length < 2) return;
  const groups = new Map<string, number[]>();
  const end = Math.min(rows.length, 48);
  for (let i = 0; i < end; i++) {
    const key = bucket(rows[i]);
    if (!key) continue;
    const indices = groups.get(key) ?? [];
    indices.push(i);
    groups.set(key, indices);
  }
  for (const indices of groups.values()) {
    if (indices.length < 2) continue;
    const weights = new Map<ObservationKey, number>();
    const samples = indices.map(i => read(terms, rows[i].text));
    for (const term of terms) {
      const count = samples.filter(sample => sample?.keys.includes(term)).length;
      weights.set(term, 1 + Math.log((indices.length + 1) / (count + 1)));
    }
    // Anchor the whole band to its first score so repeated passes cannot
    // cascade a weak match above a specific reference.
    for (let a = 0; a < indices.length;) {
      let b = a + 1;
      while (b < indices.length && score(rows[indices[b]]) >= 0.85 * score(rows[indices[a]])) b++;
      if (b > a) {
        const choices = indices.slice(a, b).map((i, j) => {
          const sample = samples[a + j];
          return { row: rows[i], proximity: sample ? alignment(sample, weights) : 0 };
        });
        choices.sort((x, y) => y.proximity - x.proximity);
        choices.forEach(({ row }, j) => { rows[indices[a + j]] = row; });
      }
      a = b;
    }
  }
}
