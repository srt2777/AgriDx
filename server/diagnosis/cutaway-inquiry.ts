import type { DiagnosticReply } from '../../shared/diagnosis';
import { choices, cutawayQuestion, machineNames, scopeNote, titles, type SectionMachine } from '../../shared/cutaway-guide';
import { partGuide, type PartGuide, type Section } from '../../shared/section-parts';

interface Diagram {
  machine: SectionMachine;
  section: Section;
  zh: boolean;
  piece?: PartGuide;
}

function normal(text: string) {
  return text.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

let examples: Map<string, Diagram> | undefined;
function catalog() {
  const index = new Map<string, Diagram>();
  for (const machine of Object.keys(choices) as SectionMachine[]) {
    for (const section of choices[machine]) {
      for (const zh of [true, false]) {
        for (const piece of [undefined, ...Object.values(partGuide[section])]) {
          index.set(normal(cutawayQuestion(machine, section, zh, piece)), { machine, section, zh, piece });
        }
      }
    }
  }
  return index;
}

/** Only an unedited, bounded illustration question. An appended real-world
 * problem must continue through normal retrieval and safety handling. */
export function cutawayInquiry(input: string): DiagnosticReply | undefined {
  if (input.length > 180 || !/剖面|cutaway/i.test(input)) return;
  const example = (examples ??= catalog()).get(normal(input));
  if (!example) return;
  const { machine, section, zh, piece } = example;
  const ix = zh ? 0 : 1;
  const note = piece ? piece.note[ix] + '\n' : '';
  const detail = scopeNote(section)[ix];
  const caution = zh
    ? '分解图只展示相对位置，不能用来确定拆装顺序或维修参数。'
    : 'The exploded view identifies positions only, without a disassembly sequence or service values.';
  const guide = zh ? '点选部件后用“单独查看”，再切换剖面和外观，能看清结合位置。'
    : 'Select a part, choose Isolate, then switch between Cutaway and Exterior to see its interfaces.';
  return {
    illustration: { machine, section, ...(piece ? { piece: piece.id } : {}) },
    topic: [machineNames[machine][ix], titles[section][ix], piece?.label[ix]].filter(Boolean).join(' · '),
    understanding: note + (piece ? detail : detail + '\n' + guide) + (zh ? '' : ' ') + caution,
    supportLevel: 'none', causes: [], questions: [], suggestions: [],
    sourceNote: zh ? '农机大厅 · 原理示意，未作为实车检修依据。' : 'Equipment gallery · illustrative model only.',
  };
}
