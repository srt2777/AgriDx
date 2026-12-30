import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Box3, RepeatWrapping, Vector3 } from 'three';
import { windbreak, ridges } from '../src/pages/ShowroomPage/field-vegetation';
import { soilRelief } from '../src/pages/ShowroomPage/field-soil';
import { cropGeometry } from '../src/pages/ShowroomPage/showroom-farm-meshes';
import { CROP_PLOTS, FIELD, terrainHeight } from '../src/pages/ShowroomPage/showroom-data';
import { partLabels } from '../src/lib/part-labels';

test('田间纹理重现相同，远近缩放使用连续的层级过滤', () => {
  const one = soilRelief(), two = soilRelief();
  assert.deepEqual(one.image.data, two.image.data);
  assert.equal(one.generateMipmaps, true);
  assert.equal(one.wrapT, RepeatWrapping);
  assert.equal(one.wrapS, RepeatWrapping);
  assert.deepEqual(one.repeat.toArray(), [28, 20]);
  const values = new Set(one.image.data);
  assert.ok(values.size > 200);
  one.dispose();
  two.dispose();
});

test('防护林沿地形分布在驾驶边界外，山脊接缝对齐，简化作物仍有茎、叶、穗', () => {
  const { bark, leaves, trees } = windbreak();
  assert.ok(trees.length >= 50);
  for (const { matrix } of trees) {
    const { x, y, z } = new Vector3().setFromMatrixPosition(matrix);
    assert.ok(Math.abs(x) > FIELD.halfX || Math.abs(z) > FIELD.halfZ);
    assert.equal(terrainHeight(x, z), y);
  }
  const ridge = ridges(), pos = ridge.attributes.position;
  for (let i = 0; i < pos.count; i += 257) {
    const a = new Vector3().fromBufferAttribute(pos, i);
    const b = new Vector3().fromBufferAttribute(pos, i + 256);
    assert.ok(a.distanceTo(b) < .0001);
  }
  for (const g of [bark, leaves, ridge]) {
    assert.ok(!new Box3().setFromBufferAttribute(g.attributes.position).isEmpty());
    g.dispose();
  }
  for (const plot of CROP_PLOTS) {
    const fine = cropGeometry(plot), basic = cropGeometry(plot, false);
    fine.computeBoundingBox(); basic.computeBoundingBox();
    assert.ok(basic.attributes.position.count < .75 * fine.attributes.position.count);
    assert.ok(fine.boundingBox!.max.distanceTo(basic.boundingBox!.max) < .08);
    assert.ok(fine.boundingBox!.min.distanceTo(basic.boundingBox!.min) < .08);
    fine.dispose();
    basic.dispose();
  }
});

test('四个传感器重合或贴边时，中英文标注都留在屏幕内且互不覆盖', () => {
  for (const [w, h] of [[320, 644], [390, 784], [720, 332], [960, 624], [1440, 792]]) {
    for (const x of [1, w / 2, w - 1]) for (const y of [1, h / 2, h - 1]) {
      const points = Array.from({ length: 4 }, (_, i) => ({
        id: String(i), x, y, width: Math.min(w * .34, i % 2 ? 128 : 83), height: i === 1 ? 49 : 32,
      }));
      const labels = partLabels(points, w, h);
      assert.equal(labels.length, points.length);
      for (const a of labels) {
        assert.ok(a.center > a.width / 2 && a.center + a.width / 2 < w);
        assert.ok(a.row > a.height / 2 && a.row + a.height / 2 < h);
        for (const b of labels) if (a !== b) {
          assert.ok(Math.abs(a.center - b.center) * 2 > a.width + b.width ||
            Math.abs(a.row - b.row) * 2 > a.height + b.height);
        }
      }
    }
  }
});

test('竖屏的轮组标线向下引出，不穿过驾驶室或机罩', () => {
  for (const [w, h] of [[320, 568], [375, 720], [390, 844], [540, 970]]) {
    for (const reversed of [false, true]) {
      const points = ['front', 'rear', 'cab', 'hood'].map((id, index) => ({
        id, width: Math.min(.34 * w, 123), height: index % 2 ? 32 : 48,
        x: ([0, 3].includes(index) === reversed ? .31 : .68) * w,
        y: (index < 2 ? .56 : .44) * h,
      }));
      for (const active of [points, points.slice(1), points.filter(p => p.id !== 'rear')]) {
        const boxes = partLabels(active, w, h);
        assert.equal(boxes.length, active.length);
        for (const item of boxes) {
          const wheel = ['front', 'rear'].includes(item.id);
          assert.ok(wheel ? item.row > item.y : item.row < item.y);
          assert.equal(item.x < w / 2, item.end < w / 2);
          assert.ok(item.row - item.height / 2 >= 120 && item.row + item.height / 2 < h - 120);
          assert.ok(item.center - item.width / 2 > 0 && item.center + item.width / 2 < w);
          for (const other of boxes) if (item !== other) {
            assert.ok(Math.abs(item.row - other.row) >= (item.height + other.height) / 2 ||
              Math.abs(item.center - other.center) >= (item.width + other.width) / 2);
          }
        }
      }
    }
  }
});
