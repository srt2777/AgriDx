import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { catalogJsonParts } from '../../shared/catalog-json';
import { relationJsonChunks } from '../../shared/relation-json';
import { getLiterature } from '../knowledge/literature';
import express, { Router } from 'express';
import { createHash, type Hash } from 'node:crypto';
import { canonicalCatalogBrand, readCatalogFilters, type CatalogFilters, type KnowledgeCatalog } from '../../shared/knowledge-catalog';
import type { ServerRuntime } from '../runtime';
import { getKnowledgeCatalog } from '../knowledge/catalog';
import { peekKnowledgeSnapshot } from '../knowledge/snapshot';
import { getCausalEdges } from '../knowledge/causal';
import { readCatalogRelations } from '../knowledge/relations';
import { knowledgePointsJson } from '../knowledge/points';
import { communityReportJsonChunks, getCommunityReports, pageCommunityReports } from '../knowledge/community-reports';

// Reuse the built-in generators by identity. Applications with their own
// ETag policy continue to receive the complete entity through res.send().
const weak = express().set('etag', 'weak').get('etag fn');
const strong = express().set('etag', 'strong').get('etag fn');
type Tree = { bytes: Buffer; head?: { prefix: string; hash: Hash; size: number } };

/** Express represents a HEAD as the size and validator for exactly the GET
 * bytes. Keep one SHA-1 prefix state per immutable brand tree. Selections and
 * even changes to fields before the tree must still affect the result. */
function representation(tree: Tree, prefix: string, tail: Iterable<string | Buffer>, isWeak: boolean) {
  if (tree.head?.prefix !== prefix) {
    tree.head = { prefix, hash: createHash('sha1').update(prefix).update(tree.bytes),
      size: Buffer.byteLength(prefix) + tree.bytes.length };
  }
  let size = tree.head.size;
  const state = tree.head.hash.copy();
  let scratch: Buffer | undefined;
  for (const chunk of tail) {
    if (typeof chunk !== 'string') {
      size += chunk.byteLength;
      state.update(chunk);
    } else if (chunk.length >= 16384 && chunk.length <= 512 * 1024) {
      // One UTF-16 code unit emits at most three UTF-8 bytes (a pair
      // emits four). Hash.update consumes the bytes synchronously. A
      // large model can reuse this bounded scratch space across hundreds
      // of blocks without another size pass or retaining the GET body.
      if (!scratch || scratch.length < chunk.length * 3) {
        scratch = Buffer.allocUnsafe(chunk.length <= 128 * 1024 ? 384 * 1024 : 1536 * 1024);
      }
      const written = scratch.write(chunk);
      size += written;
      state.update(scratch.subarray(0, written));
    } else {
      size += Buffer.byteLength(chunk);
      state.update(chunk);
    }
  }
  const digest = state.digest('base64').slice(0, 27);
  return { size, tag: (isWeak ? 'W/' : '') + '"' + size.toString(16) + '-' + digest + '"' };
}

// A single selection can exceed 200 MiB. Own only the current chunk
// while the socket applies backpressure. The repeated brand tree is
// immutable and owned by this route, never by the writable stream.
function* responseBytes(catalog: KnowledgeCatalog, tree: Tree) {
  for (const part of catalogJsonParts(catalog, tree.bytes)) {
    yield typeof part === 'string' ? Buffer.from(part) : part;
  }
}

export function createCatalogRoutes(getCatalog: ServerRuntime['getCatalog'], getGraphVersion?: ServerRuntime['getGraphVersion']): Router {
  const router = Router();
  const encodedBrandTrees = new WeakMap<KnowledgeCatalog['brands'], Tree>();
  // A HEAD immediately followed by GET, a conditional request, or a retry
  // can reuse the exact size and validator. Never store encoded selections.
  const headers = new WeakMap<KnowledgeCatalog, { weak: boolean; size: number; tag: string }>();
  // Check the generation before transferring a potentially multi-megabyte point set.
  router.get('/knowledge/graph-version', (_req, res) => {
    try {
      if (getGraphVersion) {
        res.set('Cache-Control', 'no-store').json(getGraphVersion());
        return;
      }
      const { kbVersion, snapshotSha256, totals } = getCatalog();
      res.set('Cache-Control', 'no-store').json({ kbVersion: kbVersion ?? null, snapshotSha256: snapshotSha256 ?? null,
        archivedEntries: totals.archivedEntries, learningEntries: totals.learningEntries });
    } catch {
      res.status(503).json({ error: '知识版本暂时无法读取。', code: 'graph_version_unavailable' });
    }
  });
  router.get('/knowledge/graph-points', (_req, res) => {
    try {
      res.set('Cache-Control', 'no-cache').type('application/json').send(knowledgePointsJson());
    } catch (error) {
      console.error('[graph-points]', error);
      res.status(503).json({ error: '知识点云暂时无法读取。', code: 'graph_points_unavailable' });
    }
  });
  router.get('/knowledge/literature', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json(await getLiterature(new URL(req.originalUrl, 'http://localhost').searchParams)); }
    catch (error) {
      if (error instanceof RangeError) { res.status(400).json({error: error.message}); return; }
      console.error('[literature]', error); res.status(503).json({error: '文献目录暂时不可用，请稍后重试。'});
    }
  });
  router.get('/knowledge/causal-edges', (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json(getCausalEdges()); }
    catch (error) { console.error('[causal-edges] unexpected error:', error); res.status(500).json({ error: '因果边暂时无法读取。', code: 'causal_edges_unavailable' }); }
  });
  router.get('/knowledge/relations', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    let relations;
    try {
      relations = readCatalogRelations(getCatalog(), new URL(req.originalUrl, 'http://localhost').searchParams);
    } catch (error) {
      if (error instanceof RangeError) { res.status(400).json({ error: error.message, code: 'bad_request' }); return; }
      console.error('[relations] unexpected error:', error);
      res.status(500).json({ error: '知识关系暂时无法读取。', code: 'relations_unavailable' });
      return;
    }
    res.type('application/json');
    try {
      await pipeline(Readable.from(relationJsonChunks(relations), { objectMode: false }), res);
    } catch (error) {
      if (!req.aborted && !res.destroyed) throw error;
    }
  });
  router.get('/knowledge/community-reports', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    let page;
    try {
      const params = new URL(req.originalUrl, 'http://localhost').searchParams;
      const readFilter = (field: string): string | undefined => {
        const value = params.get(field);
        if (value === null) return undefined;
        if (!value.trim() || value.length > 100) {
          throw new RangeError('社区报告筛选须为非空文本（各上限100字符）');
        }
        return value.trim();
      };
      const brand = canonicalCatalogBrand(readFilter('brand'));
      const model = readFilter('model');
      const component = readFilter('component');
      if ((model && !brand) || (component && !model)) {
        res.status(400).json({ error: '请依次选择品牌、完整型号、组件', code: 'bad_request' });
        return;
      }
      const set = getCommunityReports();
      const reports = (brand || model || component)
        ? set.reports.filter((report) =>
          (!brand || report.brand === brand) && (!model || report.model === model) && (!component || report.componentId === component))
        : set.reports;
      if (reports.length === 0) {
        res.status(404).json({ error: '未找到对应的社区报告', code: 'community_report_not_found' });
        return;
      }
      const selected = reports === set.reports ? set : { ...set, reports, totalReports: reports.length };
      page = pageCommunityReports(selected, params);
    } catch (error) {
      if (error instanceof RangeError) { res.status(400).json({ error: error.message, code: 'bad_request' }); return; }
      console.error('[community-reports] unexpected error:', error);
      res.status(500).json({ error: '社区报告暂时无法读取。', code: 'community_reports_unavailable' });
      return;
    }
    res.type('application/json');
    if (req.method === 'HEAD') { res.end(); return; }
    try {
      await pipeline(Readable.from(communityReportJsonChunks(page), { objectMode: false }), res);
    } catch (error) {
      if (!req.aborted && !res.destroyed) throw error;
    }
  });
  router.get('/knowledge/catalog', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    let filters: CatalogFilters;
    try { filters = readCatalogFilters(new URL(req.originalUrl, 'http://localhost').searchParams); }
    catch (error) {
      if (!(error instanceof RangeError)) throw error;
      res.status(400).json({ error: error.message, code: 'bad_request' });
      return;
    }
    try {
      const catalog = getCatalog(filters);
      // Only canonical snapshots own a deeply immutable brand tree. Keep Express's
      // JSON settings for alternate runtimes and its normal send/ETag/HEAD handling.
      if (catalog.brands !== peekKnowledgeSnapshot()?.getCatalog().brands || res.get('Content-Type') ||
          req.app.get('json replacer') || req.app.get('json spaces') || req.app.get('json escape')) {
        res.json(catalog);
        return;
      }
      let tree = encodedBrandTrees.get(catalog.brands);
      if (!tree) {
        tree = { bytes: Buffer.from(JSON.stringify(catalog.brands)) };
        encodedBrandTrees.set(catalog.brands, tree);
      }
      const parts = catalogJsonParts(catalog, tree.bytes);
      const generator = req.app.get('etag fn');
      res.type('application/json; charset=utf-8');
      // Only the canonical reader guarantees a deeply frozen selection
      // across both passes. Respect custom encoders and ETag policies.
      const stream = req.method === 'GET' && getCatalog === getKnowledgeCatalog &&
        (catalog.selected?.entries.length ?? 0) > 128;
      if ((req.method === 'HEAD' || stream) && res.statusCode === 200 && !res.get('ETag') &&
          (generator === strong || generator === weak)) {
        const prefix = parts.next().value;
        if (typeof prefix !== 'string' || parts.next().value !== tree.bytes) {
          res.json(catalog);
          return;
        }
        const isWeak = generator === weak;
        let info = getCatalog === getKnowledgeCatalog ? headers.get(catalog) : undefined;
        if (!info || info.weak !== isWeak) {
          info = { weak: isWeak, ...representation(tree, prefix, parts, isWeak) };
          if (getCatalog === getKnowledgeCatalog) headers.set(catalog, info);
        }
        const { size, tag } = info;
        res.set('ETag', tag);
        if (req.fresh) {
          res.status(304).removeHeader('Content-Type');
          res.removeHeader('Content-Length');
          res.removeHeader('Transfer-Encoding');
          res.end();
          return;
        }
        res.set('Content-Length', String(size));
        if (!stream) { res.end(); return; }
        await pipeline(Readable.from(responseBytes(catalog, tree), { objectMode: false }), res);
        return;
      }
      res.send(Buffer.concat(Array.from(parts, part => typeof part === 'string' ? Buffer.from(part) : part)));
    } catch (error) {
      if (req.aborted || res.destroyed) return;
      if (res.headersSent) { res.destroy(); return; }
      if (error instanceof RangeError) {
        res.status(404).json({ error: error.message, code: 'knowledge_not_found' });
        return;
      }
      console.error('[catalog] unexpected error:', error);
      res.status(500).json({ error: '知识目录暂时无法读取，请稍后重试', code: 'catalog_unavailable' });
    }
  });
  return router;
}
