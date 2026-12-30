import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

// Restore the original colour, normal and roughness maps to the six
// UV-mapped pieces only. Optical inserts and running gear are real geometry.
export async function t70Atlas(portable = false) {
  const src = await readFile(new URL('../model-sources/t70_parts.glb', import.meta.url));
  assert.equal(createHash('sha256').update(src).digest('hex'),
    'c302a57addf389b9980871d4b4233816ba7b83a4de7b4029d9fb2ecc488d610d');
  const end = 20 + src.readUInt32LE(12);
  const doc = JSON.parse(src.subarray(20, end));
  const maps = [];
  sharp.concurrency(2);
  for (const { bufferView } of doc.images) {
    const { byteOffset = 0, byteLength } = doc.bufferViews[bufferView];
    const start = end + 8 + byteOffset;
    const bytes = src.subarray(start, start + byteLength);
    const map = sharp(bytes);
    const { width, height } = await map.metadata();
    assert.ok(width === 2048 && height === 2048);
    maps.push(portable ? bytes : await map.webp({ quality: 95, effort: 5, smartSubsample: true }).toBuffer());
  }
  return model => {
    if (!portable) for (const ext of ['extensionsUsed', 'extensionsRequired']) {
      model[ext] = [...(model[ext] ?? []), 'EXT_texture_webp'];
    }
    model.extensionsUsed.push('KHR_materials_specular');
    model.images = doc.images.map(({ name, mimeType }) => ({ name, mimeType: portable ? mimeType : 'image/webp' }));
    model.samplers = doc.samplers;
    model.textures = portable ? doc.textures : doc.textures.map(({ source, sampler }) =>
      ({ sampler, extensions: { EXT_texture_webp: { source } } }));
    const mapped = model.materials.filter(m => m.name.startsWith('scan_'));
    assert.equal(mapped.length, 6);
    for (const material of mapped) {
      const name = material.name;
      const top = name === 'scan_roof_cap', body = top || name === 'scan_body_shell';
      const tint = top ? [.49, .535, .58, 1] : body ? [.67, .691, .72, 1] : [.89, .92, .94, 1];
      Object.assign(material, structuredClone(doc.materials[0]), { name });
      Object.assign(material.pbrMetallicRoughness, {
        baseColorFactor: tint, metallicFactor: body ? .57 : .71,
        roughnessFactor: body ? .49 : .79,
      });
      material.normalTexture.scale = body ? .42 : .72;
      if (body) material.extensions.KHR_materials_clearcoat = { clearcoatFactor: .52, clearcoatRoughnessFactor: .176 };
    }
    // Keep the scan's catalogue vectors. The machined rims need a
    // straight withdrawal along the bore before the parts are clear.
    for (const node of model.nodes.filter(n => /^hub_[fr][lr]$/.test(n.name))) {
      const tyre = model.nodes.find(n => n.name === node.name.replace('hub_', 'wheel_'));
      const [x, y, z] = tyre.extras.explode_dir;
      node.extras.inspection_offset = [x, y, z + Math.sign(z) * .267];
    }
    return maps;
  };
}
