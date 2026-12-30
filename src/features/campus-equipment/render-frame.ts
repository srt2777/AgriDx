import type { DeviceId } from './inspection';
import type { PartsModelId } from '../../components/parts-tractor/parts-catalog';

// Maximum image width as a percentage of the frame. In portrait, reclaim
// unused studio backdrop around narrow machines. Height still limits the
// scale in landscape. Smoke tests check the silhouettes against both edges.
const fit: Record<DeviceId | PartsModelId, number> = {
  a1: 113, a2: 108, a3: 110,
  b1: 103, b2: 117, b3: 103,
  c1: 105, c2: 103, c3: 96,
  d1: 103, d2: 129, d3: 161,
  diesel: 113, t70: 105,
};

export function productFit(machine: DeviceId | PartsModelId, exploded = false) {
  if (exploded && machine === 'diesel') return 146;
  if (exploded && machine === 't70') return 108;
  return fit[machine];
}

/** Scroll coordinates are relative to the top left of the enlarged picture.
 * On rotation, keep the same point of the machine under the new centre.
 * A resize may also dispatch a clamped scroll before the observer runs. */
export function followRenderCentre(
  area: Pick<HTMLElement, 'clientWidth' | 'clientHeight' | 'scrollLeft' | 'scrollTop' | 'scrollTo'>,
  image: Pick<HTMLElement, 'offsetWidth' | 'offsetHeight'>,
) {
  let w = area.clientWidth, h = area.clientHeight;
  let x = .5, y = .5;
  function sync() {
    const width = area.clientWidth, height = area.clientHeight;
    if (!width || !height || !image.offsetWidth || !image.offsetHeight) return;
    if (w !== width || h !== height) {
      w = width;
      h = height;
      area.scrollTo({
        left: image.offsetWidth * x - w / 2,
        top: image.offsetHeight * y - h / 2,
        behavior: 'instant',
      });
      return;
    }
    x = image.offsetWidth > w ? (area.scrollLeft + w / 2) / image.offsetWidth : .5;
    y = image.offsetHeight > h ? (area.scrollTop + h / 2) / image.offsetHeight : .5;
  }
  sync();
  return sync;
}
