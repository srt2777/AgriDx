import type { KnowledgeChunk } from './types';
import { domesticBand, domesticCell, domesticReading, domesticRequest, isDomesticEntry } from './domestic-table';
import { isWebAxle, webAxleCell, webAxleReading, webAxleRequest } from './electronic-axle';
import { isTravelCell, travelCell, travelReading, travelRequest } from './electronic-speed';

// Both transports use the same closed set of selectors. A band is only a
// download hint. The full key and the original scope are checked again.
export function isIndexedCell(row: KnowledgeChunk) {
  return isDomesticEntry(row) || isWebAxle(row) || isTravelCell(row);
}

export function indexedCell(row: KnowledgeChunk) {
  return domesticCell(row) ?? webAxleCell(row) ?? travelCell(row);
}

export function cellRequest(query: string) {
  return domesticRequest(query) ?? webAxleRequest(query) ?? travelRequest(query);
}

export function cellReading(query: string, row: KnowledgeChunk) {
  if (isTravelCell(row)) return travelReading(query, row);
  return isWebAxle(row) ? webAxleReading(query, row) : domesticReading(query, row);
}

export function selectionBand(key: string) {
  if (key.startsWith('电子轴压')) return key.replace(/荷\d+$/, '');
  if (key.startsWith('电子车速')) return key.replace(/挡.+$/, '');
  return domesticBand(key);
}
