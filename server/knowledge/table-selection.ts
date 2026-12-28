import { isWheelTable, wheelCell, wheelReading, wheelRequest } from './electronic-width';
import type { KnowledgeChunk } from './types';
import { domesticBand, domesticCell, domesticReading, domesticRequest, isDomesticEntry } from './domestic-table';
import { isWebAxle, webAxleCell, webAxleReading, webAxleRequest } from './electronic-axle';
import { isTravelCell, travelCell, travelReading, travelRequest } from './electronic-speed';
import { isDirectionCell, directionCell, directionReading, directionRequest } from './electronic-direction';

// Both transports use the same closed set of selectors. A band is only a
// download hint. The full key and the original scope are checked again.
export function isIndexedCell(row: KnowledgeChunk) {
  return isDomesticEntry(row) || isWebAxle(row) || isTravelCell(row) || isDirectionCell(row) || isWheelTable(row);
}

export function indexedCell(row: KnowledgeChunk) {
  return domesticCell(row) ?? webAxleCell(row) ?? travelCell(row) ?? directionCell(row) ?? wheelCell(row);
}

export function cellRequest(query: string) {
  return domesticRequest(query) ?? webAxleRequest(query) ?? travelRequest(query) ?? directionRequest(query) ?? wheelRequest(query);
}

export function cellReading(query: string, row: KnowledgeChunk) {
  if (isWheelTable(row)) return wheelReading(query, row);
  if (isDirectionCell(row)) return directionReading(query, row);
  if (isTravelCell(row)) return travelReading(query, row);
  return isWebAxle(row) ? webAxleReading(query, row) : domesticReading(query, row);
}

export function selectionBand(key: string) {
  if (key.startsWith('电子轴压')) return key.replace(/荷\d+$/, '');
  if (key.startsWith('电子车速')) return key.replace(/挡.+$/, '');
  if (key.startsWith('电子行速')) return key.replace(/位.+$/, '');
  if (key.startsWith('电子轮距')) return key.split('档', 1)[0];
  if (key.startsWith('电子胎组')) return key.split('前胎', 1)[0];
  if (key.startsWith('电子前挡')) return key.split('距', 1)[0];
  return domesticBand(key);
}
