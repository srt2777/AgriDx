import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { buildCardCatalog, cardDirectory } from '../../scripts/lib/card-archive.mjs';
import { createCardArchive } from '../../shared/card-reference';

// Filenames come exclusively from the host catalog. User/tool input is never a path.
export const tractorCards = createCardArchive(() => buildCardCatalog(process.cwd()), (filename, signal) =>
  readFile(path.join(process.cwd(), cardDirectory, filename), {encoding:'utf8', signal}));
