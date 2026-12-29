import files from './hall-assets.json';
import { sixM } from './deere-6m-dimensions';

export type DeviceId = keyof typeof files;
export const hallAssets = files;

/** Display names for the catalogue. The model code remains literal for evidence searches. */
export const english: Record<DeviceId, string> = {
  a1: 'YTO LX2204', a2: 'John Deere 6M-2104', a3: 'Lovol P7000',
  b1: 'World 2BF-24', b2: 'Lovol M2004', b3: '24-row vacuum planter',
  c1: 'Kubota PRO688Q', c2: 'John Deere S760', c3: 'Lovol GE80',
  d1: 'T60 spray drone', d2: 'Guidance terminal', d3: 'Field rover',
};
export const chinese: Record<DeviceId, string> = {
  a1: '东方红 LX2204',
  a2: '约翰迪尔 6M-2104',
  a3: '雷沃 P7000',
  b1: '沃得 2BF-24',
  b2: '雷沃 M2004',
  b3: '气吸播种机 24 行',
  c1: '久保田 PRO688Q',
  c2: '约翰迪尔 S760',
  c3: '雷沃谷神 GE80',
  d1: '植保无人机 T60',
  d2: '导航示范终端',
  d3: '田间监测小车',
};

export type CameraView = 'angle' | 'front' | 'side' | 'rear' | 'top';
export type Offset = [number, number, number];
interface Description {
  zh: [string, string];
  en: [string, string];
  offset: Offset;
  view?: CameraView;
}
function part(name: string, label: string, zh: string, en: string, offset: Offset, view?: CameraView): Description {
  return { zh: [name, zh], en: [label, en], offset, view };
}

// Offsets are display vectors relative to the longest side, never disassembly instructions.
// Axes after the Blender glTF export: X right, Y up, Z towards the front.
export const assemblies: Record<string, Description> = {
  frame: part('机架', 'Frame', '承托主要总成。沿纵向观察各部件的安装位置。', 'Supports the main assemblies. Follow their mounting positions along the chassis.', [0, -.18, 0], 'side'),
  frontHitch: part('前悬挂', 'Front linkage', '这台展机选装前悬挂。可对照两侧下拉杆和收起的上拉杆。', 'This example shows the optional front hitch with lower links and a stowed top link.', [.02, .03, .49], 'front'),
  front: part('前轮组', 'Front wheels', '从侧面比较前后轮的位置、直径和轮胎花纹。', 'Compare front and rear tire positions, diameters and treads from the side.', [.05, 0, .23], 'side'),
  rear: part('后轮组', 'Rear wheels', '查看后轮轮辋、轮毂与车身的相对位置。', 'Inspect the rear rims and hubs in relation to the chassis.', [-.05, 0, -.22], 'side'),
  hood: part('发动机罩', 'Hood', '前部格栅和侧面开口构成机罩的通风区域。', 'Look for the grille and side openings on the engine cover.', [0, .2, .24]),
  exhaust: part('排气管', 'Exhaust', '立管沿驾驶室前侧布置，可从上方看清出口朝向。', 'Follow the upright pipe by the cab to its outlet.', [.25, .23, 0]),
  cab: part('驾驶室', 'Cab', '观察立柱、顶棚、玻璃与整机视野的关系。', 'Trace the pillars, roof and glazing around the operator’s field of view.', [0, .36, -.08]),
  interior: part('驾驶操纵区', 'Operator station', '在单独查看中辨认座椅、方向盘与操纵台。', 'Isolate this group to see the seat, steering wheel and console.', [-.29, .13, 0]),
  hitch: part('后三点悬挂', 'Rear linkage', '上拉杆和两根下拉杆构成连接机具的三个挂接点。', 'An upper link and two lower links form three implement mounting points.', [0, .05, -.43], 'rear'),
  wheel: part('支撑轮', 'Support wheels', '从侧面观察轮组如何支承横向机架。', 'See how the wheels support the transverse frame.', [.1, -.075, -.18], 'side'),
  hopper: part('种箱', 'Seed hopper', '种箱位于排种单元上方，沿机架横向分布。', 'The seed supply sits above the metering units across the frame.', [0, .22, 0]),
  meter: part('排种单元', 'Metering units', '排种单元把种子从种箱送往各行的开沟位置。', 'The meters feed seed from the hoppers to each planting row.', [0, .055, .13]),
  opener: part('开沟器', 'Openers', '从机具前方查看各行开沟器的间隔和排列。', 'Look across the row of openers from the front.', [0, -.11, .2], 'front'),
  press: part('镇压轮', 'Press wheels', '位于开沟器后方，播种后压实种沟附近的土壤。', 'Located behind the openers, these wheels firm the soil along the seed furrow.', [0, -.1, -.27], 'rear'),
  tracks: part('履带行走装置', 'Running gear', '观察履带沿驱动轮、支重轮和导向轮的绕行路径。', 'Trace the track around its sprocket, rollers and idler.', [.2, -.12, 0], 'side'),
  body: part('收获机机体', 'Combine body', '外罩以内是作物流经的处理区域，内部机构未建模。', 'The covers enclose the crop-processing area. Internal mechanisms are omitted.', [-.28, .095, -.15]),
  bin: part('粮箱', 'Grain tank', '在机体上部暂存清选后的谷物，观察它与卸粮筒的位置。', 'Clean grain collects here. Check its position relative to the unloading tube.', [0, .32, -.16]),
  auger: part('卸粮筒', 'Unloading tube', '沿粮箱侧面找到筒体，观察末端卸粮口的位置。', 'Follow the tube alongside the grain tank to its discharge end.', [.31, .18, -.13], 'rear'),
  header: part('割台', 'Header', '分禾器、切割区域和输送通道沿作物流向排列。', 'Follow the dividers, cutting zone and feeder in the direction of crop flow.', [0, -.04, .26]),
  reel: part('拨禾轮', 'Reel', '横杆和拨齿把作物导向割台的切割区域。', 'The bars and tines guide the crop towards the cutting area.', [0, .24, .34]),
  tank: part('药液箱', 'Liquid tank', '观察箱体与中央机架、起落架之间的位置关系。', 'See how the tank sits between the central frame and the landing skids.', [0, -.055, .29]),
  sensor: part('感知组件', 'Sensor group', '从正面查看感知组件的安装朝向。', 'View the orientation of the sensor group from the front.', [0, .12, .27], 'front'),
  mast: part('传感器支杆', 'Sensor mast', '竖直支杆把上方的监测设备抬高，便于观察周边环境。', 'The vertical support raises the monitoring head for a clearer field of view.', [0, .27, -.12]),
  skids: part('起落架', 'Landing skids', '支撑机身，使机腹设备与地面留有间隙。', 'Support the aircraft and provide clearance below the fuselage.', [0, -.3, 0]),
  arms: part('机臂', 'Booms', '机臂从中央机架延伸到四个动力安装位置。', 'Four booms extend from the central frame towards the propulsion units.', [0, .12, -.17], 'top'),
  rotor: part('旋翼组件', 'Rotors', '俯视可见四个轴位，侧视可比较上下两层桨叶。', 'View the four axes from above and the paired blades from the side.', [0, .34, 0], 'top'),
  spray: part('喷洒组件', 'Spray hardware', '查看喷洒组件相对机臂与旋翼的位置。', 'Inspect the spray hardware in relation to the booms and rotors.', [0, -.13, -.2]),
  mount: part('固定支架', 'Mount', '从侧面观察终端与底座的连接位置。', 'Look at the joint between the terminal and the base.', [-.2, -.2, -.21], 'side'),
  display: part('显示终端', 'Display', '查看外壳、屏幕边框与操作区域。', 'Inspect the housing, bezel and operator controls.', [0, .05, -.06], 'front'),
  guidance: part('导航界面', 'Guidance view', '屏幕示意作业行和导向线，不显示实时定位数据。', 'A schematic of field rows and guidance lines. No live position data.', [0, .06, .22], 'front'),
  receiver: part('接收单元', 'Receiver', '比较接收单元与显示终端的分置布局。', 'Compare the separate positions of the receiver and display.', [.18, .23, 0]),
  cable: part('线束', 'Harness', '观察连接走向。插头和接线定义请查对应手册。', 'Trace the routing. Consult the correct manual for connector pinouts.', [.19, -.2, 0], 'rear'),
};

export function assemblyLabel(key: string, zh: boolean, device?: DeviceId) {
  if (key === 'cab' && device === 'c1') return zh
    ? ['驾驶台', '这台履带机展示带顶棚的开放驾驶台，可见座椅和操纵手柄。']
    : ['Operator platform', 'A canopy covers this open platform. Look for its seat and control levers.'];
  return assemblies[key][zh ? 'zh' : 'en'];
}

export interface Dimension {
  key: 'length' | 'width' | 'height' | 'wheelbase' | 'diagonal';
  mm: number;
  zh: string;
  en: string;
  view: CameraView;
  from: Offset;
  to: Offset;
}

interface Layout {
  measurements: Dimension[];
  referenceModel?: string;
  variant: [string, string];
  scope: [string, string];
  source: [string, string];
  links: { title: string; href: string }[];
}

// Coordinates use the unscaled glTF frame (metres). These are projections
// of the reference dimensions, not live measurements or service tolerances.
function envelope(length: number, width: number, height: number): Dimension[] {
  const z = length / 2000, x = width / 2000, h = height / 1000;
  return [
    { key: 'length', zh: '全长', en: 'Length', mm: length, view: 'side',
      from: [x, .07 * h, -z], to: [x, .07 * h, z] },
    { key: 'width', zh: '全宽', en: 'Width', mm: width, view: 'front',
      from: [-x, .09 * h, z], to: [x, .09 * h, z] },
    { key: 'height', zh: '高度', en: 'Height', mm: height, view: 'side',
      from: [x, 0, -z * .92], to: [x, h, -z * .92] },
  ];
}

// Wheel centres can be offset relative to the midpoint of the body.
// Rear Z is measured on the unscaled mesh. Millimetres elsewhere.
function axles(mm: number, width: number, rearZ: number): Dimension {
  return { key: 'wheelbase', zh: '轴距', en: 'Wheelbase', mm, view: 'side',
    from: [width / 2000, .21, rearZ], to: [width / 2000, .21, rearZ + mm / 1000] };
}

// The cap centres share a plan view projection. Do not connect blade tips.
const difference = (3.295 - 2.870) / 2;
const rotorX = (Math.sqrt(2 * 1.135 ** 2 - difference ** 2) + difference) / 2;
const rotorZ = rotorX - difference;
const g4 = sixM.g4;

export const exhibitDimensions: Partial<Record<DeviceId, Layout>> = {
  a1: {
    variant: ['LX2204 · 单轮', 'LX2204 · Singles'],
    measurements: [axles(2928, 2750, -1.428), ...envelope(5430, 2750, 3130)],
    scope: ['取 LX2204 栏，轮距可调。外廓只对应图示单轮配置，不适用于选装双轮。',
      'LX2204 column. Wheel tracks are adjustable. The illustrated envelope excludes optional duals.'],
    source: ['一拖产品规格与农机购参数表', 'YTO specifications and product directory'],
    links: [{ title: 'YTO · LX2204 / ELX2404', href: 'https://ytocorp.com/5-1-220-240hp-tractor-elx-series.html' },
      { title: 'LX2004 / LX2204', href: 'http://product.nongjigou.cn/lunshituolaji/yituodongfanghong/ssw.html' }],
  },
  a2: {
    variant: ['G4 · MR47 · 单轮', 'G4 · MR47 · Singles'],
    measurements: [
      // The midpoint of the axles is 0.103 m behind the envelope centre.
      axles(g4.wheelbase, g4.singleWidth[0], -1.503),
      ...envelope(g4.length, g4.singleWidth[0], g4.roof),
    ],
    scope: ['序列号 100001 起。前轮 540/65R30、后轮 650/65R42。高度量至驾驶室顶板，宽度取可调范围下限。H1 版另列轴距 2,685 毫米、全长 5,450 毫米。',
      'From serial 100001. Front 540/65R30, rear 650/65R42. Height is to the cab roof. Width uses the lower end of the range. The H1 edition lists a 2,685 mm wheelbase and 5,450 mm length.'],
    source: ['原厂操作手册 · 识别、轮胎组合与尺寸', 'Operator manuals · Identification, tires and dimensions'],
    links: [
      { title: 'OMAL249104 · 15SEP2026 · 10-1 / 80-10 / 500A-1 · PDF 35, 155, 310', href: g4.href },
      { title: 'OMAL235255 · H1 · 145-1 · PDF 123', href: sixM.h1.href },
    ],
  },
  a3: {
    referenceModel: 'P2404-7V',
    variant: ['P2404-7V · 尺寸对照', 'P2404-7V · Comparison'],
    measurements: [axles(2975, 2730, -1.568), ...envelope(5710, 2730, 3200)],
    scope: ['仅用 P2404-7V 作无级变速展机的尺寸对照，不能外推到 P7000 全系列。雷沃表列全长 5,710 毫米，潍柴表列 5,620 毫米，两表轴距相同。',
      'P2404-7V is a CVT size reference only. Do not apply it to the P7000 series as a whole. Lovol lists 5,710 mm length and Weichai 5,620 mm, with the same wheelbase.'],
    source: ['雷沃与潍柴动力产品规格', 'Lovol and Weichai Power specifications'],
    links: [{ title: 'Lovol · P2404-7V', href: 'https://www.lovol.com/m_agricultural/m_pro-detail-848.htm' },
      { title: 'Weichai Power · P2404-7V', href: 'https://www.weichaipower.com/eportal/ui?pageId=829777433d50486ea5c023c4fa1af631&articleKey=54fa814e8e7647fabf57ed1111df23ea&columnId=f2e59eb1bc804df09b36526256211092' }],
  },
  b2: {
    referenceModel: 'M2004-5RP',
    variant: ['M2004-5RP · 动力换向', 'M2004-5RP · Power shuttle'],
    measurements: [axles(2740, 2300, -1.413), ...envelope(5400, 2300, 3200)],
    scope: ['仅限 M2004-5RP。采用潍柴动力同表的外廓与轴距，潍柴产品站另列轴距 2,730 毫米。请核对实车版本，勿套用到 M2004-6W。',
      'M2004-5RP only. Envelope and wheelbase follow the same Weichai Power table. The group catalogue lists a 2,730 mm wheelbase. Check the edition. These figures do not cover M2004-6W.'],
    source: ['潍柴动力与潍柴产品站规格', 'Weichai Power and group specifications'],
    links: [{ title: 'Weichai Power · M2004-5RP', href: 'https://www.weichaipower.com/subsidiary/weichaipower/cn/products/agricultural-equipment/tractor/dry-field/2026082922322281054/index.html' },
      { title: 'Weichai · M2004-5RP', href: 'https://product.weichai.com/group/product/cn/products/agricultural-equipment/tractor/dry-field/2026051208544727033' }],
  },
  c1: {
    variant: ['PRO688Q · 履带式', 'PRO688Q · Tracked'],
    measurements: envelope(5190, 2420, 2800),
    scope: ['开放式驾驶台，含顶棚和割台的外廓示意。', 'Illustration with an open operator platform, canopy and header.'],
    source: ['农机通机型与经销商参数', 'Model and dealer specifications'],
    links: [{ title: 'PRO688Q', href: 'https://a.nongjitong.com/product/38774.html' },
      { title: 'PRO688Q · 378489', href: 'https://a.nongjitong.com/dealer/jitejx/378489.html' }],
  },
  c3: {
    variant: ['GE80-H · 2.75 m 割台', 'GE80-H · 2.75 m header'],
    measurements: envelope(6800, 3080, 3440),
    scope: ['只对应割幅 2.75 米的外廓示例，割幅与整机宽度不同。', 'For the 2.75 m cutting configuration. Cutting width differs from overall width.'],
    source: ['农机360产品配置表', 'Product directory configuration'],
    links: [{ title: 'GE80-H', href: 'https://wd.nongji360.com/product/view?id=65468&dmname=shop33531198' }],
  },
  d1: {
    variant: ['T60 · 展开喷洒', 'T60 · Spraying configuration'],
    measurements: [
      { key: 'diagonal', zh: '对角轴距', en: 'Diagonal', mm: 2270, view: 'top',
        from: [-rotorX, .8, -rotorZ], to: [rotorX, .8, rotorZ] },
      ...envelope(2870, 3295, 900),
    ],
    scope: ['展开喷洒姿态，轴距为对角电机中心在水平面的间距。切勿据此确定飞行净空。', 'Unfolded for spraying. The diagonal spans opposite motor centres in plan view. Do not use for flight clearance.'],
    source: ['大疆农业规格表', 'DJI Agriculture specifications'],
    links: [{ title: 'T60', href: 'https://ag.dji.com/cn/mobile/t60/specs' }],
  },
};

/** The draft is editable. A different question must go through the normal
 * diagnosis and safety path, even if it still mentions the gallery. */
export function exhibitQuestion(id: DeviceId, zh: boolean, part?: string | null, measurement?: Dimension) {
  const name = (zh ? chinese : english)[id];
  if (measurement) {
    return zh ? '农机大厅的' + name + '，' + measurement.zh + '按什么配置标注？' :
      'Which configuration is the gallery ' + name + ' ' + measurement.en.toLowerCase() + ' based on?';
  }
  if (part) {
    const label = assemblyLabel(part, zh, id)[0];
    return zh ? '农机大厅里' + name + '的' + label + '怎么看？查手册前要核对什么？' :
      'What should I look for on the gallery ' + name + ' (' + label + ') before checking the manual?';
  }
  return zh ? '农机大厅里的' + name + '，怎么看这台展机？' : 'What can I inspect on the gallery ' + name + '?';
}
