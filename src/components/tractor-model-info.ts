// Lightweight metadata: importing a URL or type must not pull in the renderer.
import { publicAsset } from '../lib/public-asset';
import { dieselModelPath, t70ModelPath } from './parts-tractor/parts-catalog';
export const TRACTOR_MODEL_URL = publicAsset(dieselModelPath);
/** The workshop and field share one version of the textured 14-part T70. */
export const HONGHU_T70_PARTS_URL = publicAsset(t70ModelPath);
export type TractorComponent = 'all' | 'body' | 'engine' | 'drivetrain' | 'hydraulics' | 'electrical' | 'wheels' | 'cab';

export interface TractorComponentInfo {
  id: TractorComponent;
  zh: string;
  en: string;
  descriptionZh: string;
  descriptionEn: string;
}

/** Labels describe this original schematic, rather than a specific machine. */
export const TRACTOR_COMPONENTS: readonly TractorComponentInfo[] = [
  { id: 'all', zh: '整机', en: 'Whole tractor', descriptionZh: '查看七组部件的相对位置，展开后可分别观察。', descriptionEn: 'Explore the relative positions of seven component groups; the exploded view separates them for observation.' },
  { id: 'body', zh: '车身', en: 'Body', descriptionZh: '观察机罩、格栅和挡泥板的外形，以及它们和内部部件的位置关系。', descriptionEn: 'Observe the hood, grille and fenders, and their positions relative to the internal components.' },
  { id: 'engine', zh: '发动机', en: 'Engine', descriptionZh: '查看发动机、散热器、油箱和排气管在机罩与底盘之间的位置。', descriptionEn: 'Inspect the engine, radiator, fuel tank and exhaust relative to the hood and chassis.' },
  { id: 'drivetrain', zh: '传动底盘', en: 'Drivetrain', descriptionZh: '观察车架、传动箱及前后轴的示意结构，以及它们在整机下部的分布。', descriptionEn: 'Observe the schematic frame, transmission housing and front and rear axles across the lower part of the model.' },
  { id: 'hydraulics', zh: '液压悬挂', en: 'Hydraulics', descriptionZh: '观察车尾的连杆、连接点与悬挂示意结构，旋转或展开后可查看遮挡部分。', descriptionEn: 'Observe the rear linkage, connection points and schematic hitch; rotate or explode the model to reveal hidden areas.' },
  { id: 'electrical', zh: '电气照明', en: 'Electrical', descriptionZh: '查看机罩两侧的前照灯、驾驶室工作灯和蓄电池。', descriptionEn: 'Locate both headlights, the cab work lights and battery.' },
  { id: 'wheels', zh: '车轮', en: 'Wheels', descriptionZh: '比较前后轮的示意尺寸，查看胎面、轮毂与车轴之间的空间关系。', descriptionEn: 'Compare the schematic front and rear wheel sizes and inspect the positions of the treads, hubs and axles.' },
  { id: 'cab', zh: '驾驶室', en: 'Cab', descriptionZh: '观察驾驶室框架、玻璃、座椅与方向盘的示意布局，展开后可查看与车身的相对位置。', descriptionEn: 'Observe the schematic cab frame, glazing, seat and steering wheel; use the exploded view to compare the cab with the body.' },
];
