import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildCardCatalog, cardDirectory, supplementDirectory } from '../../scripts/lib/card-archive.mjs';
import { createCardArchive } from '../../shared/card-reference';

// The host validates names and selects one of two fixed directories. No path comes from a tool or chat.
export const tractorCards = createCardArchive(() => buildCardCatalog(process.cwd()), (filename, signal, doc) =>
  readFile(path.join(process.cwd(), doc.supplement ? supplementDirectory : cardDirectory, filename), {encoding:'utf8', signal}));
