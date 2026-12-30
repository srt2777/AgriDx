import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { Box3, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { partGuide, type Section } from '../shared/section-parts';
import { choices, movingSections, sectionAngles, symptoms, cutawayQuestion } from '../src/features/sections/catalog';
import { findDrawing } from '../src/features/sections/find';
import { sectionForPart, sectionFrom, sectionLink, tractorLink } from '../src/features/sections/route';
import { recipes } from '../src/features/sections/geometry/recipes';
import { assemble } from '../src/features/sections/geometry/solid';
import { frameSection } from '../src/features/sections/frame';
import { sliderCrank, rodLength } from '../src/features/sections/geometry/engine';
import { screwPosition } from '../src/features/sections/geometry/fastener';
import { anatomy, parseIllustration } from '../shared/section-links';
import { parseDiagnosticReply } from '../src/features/chat/session';
import { exhibitInquiry } from '../server/diagnosis/exhibit-inquiry';

const sections = Object.keys(recipes) as Section[];
test('gallery, scene, accessible fallback and agent use the same labels without creating machine facts', () => {
  assert.deepEqual(new Set([...choices['6m'], ...choices.t70]), new Set(sections));
  for (const machine of ['6m', 't70'] as const) {
    for (const symptom of symptoms[machine]) {
      assert.ok(choices[machine].includes(symptom.section));
      assert.ok(Object.hasOwn(partGuide[symptom.section], symptom.piece));
    }
    for (const name of choices[machine]) {
      for (const item of [undefined, ...Object.values(partGuide[name])]) for (const zh of [true, false]) {
        const question = cutawayQuestion(machine, name, zh, item);
        const answer = exhibitInquiry(question);
        assert.equal(answer?.supportLevel, 'none', question);
        assert.equal(answer.suggestions.length, 0);
        assert.deepEqual(answer.illustration, { machine, section: name, ...(item ? { piece: item.id } : {}) });
        assert.deepEqual(parseDiagnosticReply(answer)?.illustration, answer.illustration);
        if (item) assert.ok(answer.understanding.includes(item.note[zh ? 0 : 1]));
        assert.equal(exhibitInquiry(question + ' 有人受伤了'), undefined);
        assert.equal(exhibitInquiry(question + ' with a 2025R instead'), undefined);
      }
    }
  }
});

test('saved replies filter obsolete and cross-machine illustration targets without losing evidence', () => {
  const notice = { understanding: 'Keep clear.', supportLevel: 'none', sourceNote: 'Warning', questions: [], causes: [], suggestions: [] };
  for (const target of Object.values(anatomy)) {
    const restored = parseDiagnosticReply({ ...notice, illustration: { ...target, href: 'external', internalNote: 'extra' } });
    assert.deepEqual(restored?.illustration, target);
    assert.equal(restored?.sourceNote, 'Warning');
  }
  for (const bad of ['external', [], { machine: '6m', section: 'battery' }, { machine: 't70', section: 'engine' },
    { machine: '6m', section: 'engine', piece: '__proto__' }, { machine: '6m', section: '../../' },
    { machine: 't70', section: 'battery', piece: 'k02' }, { machine: 'constructor', section: 'starter' },
    { machine: '6m', section: 'engine', piece: 'pistons&split=1' }]) {
    assert.equal(parseIllustration(bad), undefined);
    assert.deepEqual(parseDiagnosticReply({ ...notice, illustration: bad }), notice);
  }
});

test('machine-qualified routes and return links never transfer diesel assemblies to T70', () => {
  assert.equal(sectionForPart('6m', 'rear'), 'hub');
  assert.equal(sectionForPart('t70', 'wheel_fl'), 'wheel');
  assert.equal(sectionForPart('t70', 'battery_box'), 'battery');
  const params = new URLSearchParams('zone=A&find=6M&user=private&piece=fake');
  const path = sectionLink('6m', 'distribution', { previous: params, part: 'hood', piece: 'k08', split: .48 });
  const linked = new URL(path, 'https://example.org/').searchParams;
  assert.equal(sectionFrom('6m', linked), 'distribution');
  assert.equal(linked.get('piece'), 'k08');
  assert.equal(linked.get('split'), '48');
  assert.equal(tractorLink('6m', linked), '/?equipment=a2&part=hood&zone=A&find=6M');
  assert.equal(sectionFrom('t70', linked), undefined);
  for (const q of ['section=engine', 'machine=diesel&section=engine', 'machine=t70&section=starter',
    'machine=t70&machine=diesel&section=battery', 'machine=t70&section=__proto__', 'machine=t70&section=motor&section=wheel']) {
    assert.equal(sectionFrom('t70', new URLSearchParams(q)), undefined);
  }
});

test('six slider-crank linkages keep pin constraints through a complete cycle', () => {
  const solid = assemble(recipes.engine, true);
  for (let i = 0; i <= 36; i++) {
    const angle = i * Math.PI / 18;
    solid.pose(0, angle);
    const crank = solid.pieces.get('crank')!.node.children[0];
    for (let c = 0; c < 6; c++) {
      const rod = solid.pieces.get('rods')!.node.children[c];
      const piston = solid.pieces.get('pistons')!.node.children[c];
      const origin = sliderCrank(c, 0);
      const journal = crank.localToWorld(new Vector3(origin.x, origin.pinY + 1, origin.pinZ));
      assert.ok(journal.distanceTo(rod.getWorldPosition(new Vector3())) < 1e-6);
      const end = rod.localToWorld(new Vector3(0, rodLength, 0));
      assert.ok(end.distanceTo(piston.getWorldPosition(new Vector3())) < 1e-6);
      assert.ok(Math.abs(end.z) < 1e-6);
    }
  }
});

test('a single-start thread advances one pitch per turn and a cylinder pin moves with the rod', () => {
  const cylinder = assemble(recipes.cylinder, true);
  for (let i = 0; i < 72; i++) {
    const theta = Math.PI * i / 18;
    const { rotation, advance } = screwPosition(theta);
    assert.ok(Math.abs(rotation * .124 / (Math.PI * 2) - advance) < 1e-9);
    cylinder.pose(0, theta);
    const dx = cylinder.pieces.get('piston')!.node.children[0].position.x;
    for (const name of ['rod', 'eye', 'pin']) {
      assert.equal(cylinder.pieces.get(name)!.node.children[0].position.x, dx);
    }
    const left = -1.326 + dx - .226, right = -1.326 + dx + .226;
    assert.ok(left > -2.572 && right < -.054);
  }
});

test('every cutaway, assembled and exploded pose has finite indexed geometry and fits narrow and wide screens', () => {
  const v = new Vector3();
  for (const key of sections) {
    assert.ok(existsSync(new URL('../src/features/sections/stills/' + key + '.webp', import.meta.url)));
    const forward = new Vector3(...(sectionAngles[key] ?? [.55, .39, 1])).normalize();
    for (const cut of [true, false]) {
      const s = assemble(recipes[key], cut);
      assert.equal(s.motion, movingSections.includes(key), key);
      assert.deepEqual([...s.pieces.keys()], Object.keys(partGuide[key]));
      assert.equal(s.pieces.size, s.model.children.length);
      let calls = 0;
      s.model.traverse(node => {
        if (!(node instanceof Mesh)) return;
        calls++;
        const geo = node.geometry;
        const vertices = geo.getAttribute('position');
        assert.ok(vertices.count && geo.index?.count && geo.index.count % 3 === 0, key);
        assert.equal(geo.getAttribute('normal').count, vertices.count);
        for (const ix of geo.index.array) if (ix >= vertices.count) assert.fail(key + ' bad index');
        for (const attr of [vertices, geo.getAttribute('normal')]) {
          for (const n of attr.array) if (!Number.isFinite(n)) assert.fail(key + ' non-finite vertex');
        }
      });
      assert.ok(calls < 150, key);
      for (const [piece, part] of s.pieces) {
        s.pose(.77, .5, piece);
        assert.equal(s.model.children.filter(child => child.visible).length, 1);
        assert.ok(part.node.visible && !new Box3().setFromObject(part.node).isEmpty(), key + '/' + piece);
      }
      for (const fraction of [0, 1]) {
        s.pose(fraction, .43);
        for (const viewport of [{ width: 306, height: 288 }, { width: 980, height: 540 }]) {
          const camera = new PerspectiveCamera(26, viewport.width / viewport.height, .005, 185);
          const frame = frameSection(s, forward, camera, viewport);
          camera.position.setFromSpherical(frame.orbit).add(frame.target);
          camera.lookAt(frame.target);
          camera.updateMatrixWorld();
          s.model.traverseVisible(node => {
            if (!(node instanceof Mesh)) return;
            const positions = node.geometry.getAttribute('position');
            for (let i = 0; i < positions.count; i += 7) {
              v.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld).project(camera);
              if (Math.abs(v.x) > .901 || Math.abs(v.y) > .86 || Math.abs(v.z) > 1) assert.fail(key + ' clips');
            }
          });
        }
      }
    }
  }
});

test('drawing search recognises field phrases while keeping circuit marks and machines distinct', () => {
  for (const [term, target] of [
    ['钥匙拧了，马达一点动静都没有，不转', 'stopped'],
    ['这马达转起来没劲', 'slow'], ['车干活就开锅', 'hot'], ['油缸抬不起来', 'lift'],
    ['我充不上了', 'charge'], ['屏幕亮着不走', 'drive'], ['GPS 跑偏', 'position'], ['不躲障碍物', 'obstacle'],
  ] as const) {
    const point = anatomy[target];
    assert.ok(findDrawing(point.machine, term).matches.some(s => s.section === point.section && s.piece === point.piece), term);
  }
  for (const [term, id] of [['看下 Ｆ１８ 保险丝', 'starterFuse'], ['F19_PLBU', 'ecuFuse'], ['k-02', 'k02'],
    ['k 08', 'k08'], ['f22', 'main'], ['F23', 'main']]) {
    assert.deepEqual(findDrawing('6m', term).lookupParts.map(v => v.p.id), [id]);
    assert.deepEqual(findDrawing('t70', term), { matches: [], lookupParts: [] });
  }
  assert.deepEqual(findDrawing('6m', 'F180'), { matches: [], lookupParts: [] });
  assert.equal(findDrawing('6m', '玻璃').lookupParts[0].p.id, 'glass');
  assert.equal(findDrawing('6m', '操控杆在哪儿').lookupParts[0].p.id, 'lever');
  assert.equal(findDrawing('t70', '电池管理').lookupParts[0].p.id, 'monitor');
  assert.equal(findDrawing('t70', 'bms').lookupParts[0].p.id, 'monitor');
  assert.deepEqual(findDrawing('6m', 'bms'), { matches: [], lookupParts: [] });
  assert.equal(findDrawing('6m', '').matches.length, symptoms['6m'].length);
});
