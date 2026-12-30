export type TractorView = 'isometric' | 'front' | 'side' | 'top';
export const TRACTOR_VIEWS: { id: TractorView; zh: string; en: string; direction: [number, number, number] }[] = [
  { id: 'isometric', zh: '总览', en: 'Overview', direction: [1, .38, 1.28] },
  { id: 'front', zh: '正面', en: 'Front', direction: [1, .065, 0] },
  { id: 'side', zh: '侧面', en: 'Side', direction: [0, .065, 1] },
  { id: 'top', zh: '俯视', en: 'Top', direction: [0, 1, .02] },
];
