import test from 'node:test';
import { strict as assert } from 'node:assert';
import { archiveLink, libraryCitation } from '../shared/library-citation';
import { directCitation, libraryTerms } from '../shared/catalog-selection';
import { readCatalogFilters } from '../shared/knowledge-catalog';
import { augustSource, sixMTopics } from '../shared/service-topics';
import { choices, jdSource, manualTopics } from '../src/features/sections/catalog';

test('a cutaway always opens the intended edition when a knowledge ID is reused', () => {
  for (const source of [augustSource, jdSource]) {
    for (const section of choices['6m']) {
      for (const row of manualTopics(section, source)) {
        const url = new URL(archiveLink(row.id, source)!, 'https://example.test');
        const { entry, q, collection } = readCatalogFilters(url.searchParams);
        assert.equal(collection, 'archive');
        assert.equal(entry, row.id);
        assert.deepEqual(libraryCitation(libraryTerms(q!)), { entry, source });
        assert.deepEqual(directCitation({ entry, q, collection }), { entry, source });
        assert.equal(directCitation({ entry, q, collection, role: 'check' }), undefined);
        assert.equal(directCitation({ entry: entry + '0', q, collection }), undefined);
        assert.equal(directCitation({ entry, q, collection: 'learning' }), undefined);
      }
    }
  }
  const august = manualTopics('valve', augustSource);
  const september = manualTopics('valve', jdSource);
  assert.deepEqual(august.map(item => [item.id, item.pages]), [[sixMTopics.speed.id, '253']]);
  assert.equal(september[0].id, august[0].id);
  assert.equal(september[0].pages, '300');
  assert.equal(manualTopics('engine', augustSource)[0].pages, '253–254');
  assert.equal(manualTopics('starter', augustSource)[0].pages, '255');
  assert.deepEqual(manualTopics('filter', augustSource), []);
  assert.deepEqual(manualTopics('distribution', augustSource), []);
  assert.deepEqual(manualTopics('valve', 'unknown'), []);
});

test('invalid or overlong citations never fall back to an unqualified knowledge ID', () => {
  for (const [entry, source] of [['KB-JD-123', ''], ['KB-A234', 'SRC-A1 test'], ['KB-Abcd', jdSource],
    ['bad', 'SRC-01'], ['KB-TEST', 'SRC-' + 'X'.repeat(90)], ['KB-1234', 'SRC-012&x=1']]) {
    assert.equal(archiveLink(entry, source), undefined);
  }
});
