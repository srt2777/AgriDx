import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildCardCatalog } from '../../scripts/lib/card-archive.mjs';
import { cardDirectoryFor, createCardArchive } from '../../shared/card-reference';

// The host validates names and selects the fixed directory of the pinned release. No path comes from a tool or chat.
export const tractorCards = createCardArchive(() => buildCardCatalog(process.cwd()), (filename, signal, doc) =>
  readFile(path.join(process.cwd(), cardDirectoryFor(doc), filename), {encoding:'utf8', signal}));
