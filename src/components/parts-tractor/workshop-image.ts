import diesel from './diesel-preview.webp';
import split from './diesel-expanded.webp';
import t70 from './t70.webp';
import t70Split from './t70-expanded.webp';
import dieselFull from './diesel-studio.webp';
import splitFull from './diesel-expanded-studio.webp';
import t70Full from './t70-studio.webp';
import t70SplitFull from './t70-expanded-studio.webp';
import type { PartsModelId } from './parts-catalog';

// These imports are URLs. Only the active size and pose are requested.
const photos = {
  diesel: { closed: { poster: diesel, studio: dieselFull }, open: { poster: split, studio: splitFull } },
  t70: { closed: { poster: t70, studio: t70Full }, open: { poster: t70Split, studio: t70SplitFull } },
};
export function workshopImage(modelId: PartsModelId, exploded: boolean, size: 'poster' | 'studio' = 'poster') {
  return photos[modelId][exploded ? 'open' : 'closed'][size];
}
