import type { Plugin } from 'vite';
import type { CardDocument } from '../../shared/card-reference';
export const cardDirectory: string;
export const supplementDirectory: string;
export const cardAssetDir: string;
export function buildCardCatalog(root: string): Promise<CardDocument[]>;
export function previewCardAssets(root: string): Plugin;
