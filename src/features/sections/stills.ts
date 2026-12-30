import type { Section } from '../../../shared/section-parts';

// URL map only. The browser fetches the visible image on demand, never
// the 3D runtime or every model during chat initialization.
const photos = import.meta.glob<string>('./stills/*.webp', { eager: true, query: '?url', import: 'default' });
export const still = (name: Section) => photos['./stills/' + name + '.webp'];
