import { Group, Mesh, MeshStandardMaterial } from 'three';
import type { Assembly, Piece } from './parts';
import { Tools } from './tools';

// One mesh per finish on each moving link. A whole row of LEDs or a run of
// thread does not consume a draw call per detail.
export function assemble(recipe: Assembly, cut: boolean) {
  const model = new Group();
  const pieces = new Map<string, ReturnType<typeof makePart>>();
  recipe(spec => {
    const part = makePart(spec, cut);
    pieces.set(spec.id, part);
    model.add(part.node);
  });

  function pose(amount: number, angle: number, isolated: string | null = null) {
    for (const { spec, node } of pieces.values()) {
      const delay = spec.delay ?? .15;
      const t = Math.max(0, Math.min(1, (amount - delay) / (1 - delay)));
      node.visible = !isolated || spec.id === isolated;
      const mix = t * t * (3 - 2 * t);
      node.position.set(...spec.shift).multiplyScalar(mix);
      const move = spec.move;
      if (move) node.children.forEach((unit, i) => move(unit as Group, angle, i));
      spec.offsets?.forEach((offset, i) => node.children[i].position.set(...offset).multiplyScalar(mix));
    }
    model.updateMatrixWorld(true);
  }

  pose(0, 0);
  const motion = [...pieces.values()].some(piece => piece.spec.move);
  return { model, pieces, pose, motion };
}

function makePart(spec: Piece, cut: boolean) {
  const node = new Group();
  node.name = spec.id;
  node.userData = { role: spec.id, label: spec.label[0], description: spec.note[0], offset: spec.shift };
  const materials = new Set<MeshStandardMaterial>();
  const count = spec.offsets?.length ?? spec.units ?? 1;
  for (let i = 0; i < count; i++) {
    const tools = new Tools(cut);
    spec.draw(tools, i);
    const unit = tools.finish();
    unit.name = spec.id + '-' + (i + 1);
    unit.traverse(child => {
      if (!(child instanceof Mesh)) return;
      child.userData.piece = spec.id;
      materials.add(child.material);
    });
    node.add(unit);
  }
  return { spec, node, materials };
}

export type Solid = ReturnType<typeof assemble>;
