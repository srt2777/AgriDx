import { HONGHU_T70_PARTS_URL } from '@/components/tractor-model-info';
import { exhibitPath } from '@/features/campus-equipment/inspection';
import { motionDetail } from '@/features/campus-equipment/motion-detail';
import { useStudioModel } from '@/hooks/useStudioModel';
import { publicAsset } from '@/lib/public-asset';
import type { FieldTractor } from './field-fleet';

export function useFieldModel(id: FieldTractor) {
  const url = id === 't70' ? HONGHU_T70_PARTS_URL : publicAsset(exhibitPath(id, 'glb'));
  return useStudioModel(url, motionDetail);
}

export type FieldModel = NonNullable<ReturnType<typeof useFieldModel>>;
