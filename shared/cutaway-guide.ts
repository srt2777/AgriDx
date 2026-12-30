import type { PartGuide, Section, TextPair } from './section-parts';

export type SectionMachine = '6m' | 't70';
export const machineNames: Record<SectionMachine, TextPair> = {
  '6m': ['约翰迪尔 6M-2104', 'John Deere 6M-2104'],
  t70: ['鸿鹄 T70', 'Honghu T70'],
};

// The two machines intentionally have different choices. In particular a
// T70 wheel, motor or battery is never inferred from the diesel drawings.
export const choices: Record<SectionMachine, readonly Section[]> = {
  '6m': ['engine', 'starter', 'distribution', 'cooling', 'filter', 'valve', 'cylinder', 'hub', 'console', 'harness', 'board', 'fastener'],
  t70: ['battery', 'motor', 'navigation', 'radar', 'wheel', 'board', 'harness', 'fastener'],
};
export const titles: Record<Section, TextPair> = {
  engine: ['发动机', 'Engine'], starter: ['起动机', 'Starter'],
  cooling: ['冷却系统', 'Cooling'], distribution: ['配电盒', 'Power distribution'],
  filter: ['液压滤清器', 'Hydraulic filter'], valve: ['液压阀', 'Hydraulic valve'],
  cylinder: ['外接油缸', 'Hydraulic cylinder'], hub: ['后轮轮毂', 'Rear hub'],
  console: ['驾驶室', 'Cab controls'], harness: ['线束插接件', 'Harness connector'],
  board: ['控制电路板', 'Control board'], fastener: ['螺纹连接', 'Threaded joint'],
  motor: ['驱动电机', 'Drive motor'], battery: ['动力电池', 'Traction battery'],
  wheel: ['轮端支承', 'Wheel end'], navigation: ['定位天线', 'Positioning antenna'],
  radar: ['前向雷达', 'Front radar'],
};

const common: Partial<Record<Section, TextPair>> = {
  harness: ['绝缘层、端子和锁扣的关系。线色和孔位不能用来接线。',
    'Insulation, terminals and latch. Colours and cavities do not specify wiring.'],
  board: ['示意电源、控制芯片和插座的关系。没有实车板图或针脚定义。',
    'An example of a power stage, controller and socket. No vehicle PCB layout or pinout.'],
  fastener: ['单独观察内外螺纹、螺孔和垫圈。牙距、旋向与材质均为示意。',
    'Inspect the two threads, bore and washer. Pitch, handedness and materials are illustrative.'],
};
const specific: Partial<Record<Section, TextPair>> = {
  distribution: ['正视位置参照图 LX550957。内部原理、颜色和高度为示意，不能据图接线。',
    'Face layout follows LX550957. Relay internals, colours and height are illustrative. No wiring information.'],
  hub: ['仅对照 92 或 100 mm 齿条和小齿轮后桥、单锥形衬套、钢制轮盘与铸件轮毂。合拢查看外圈十个螺栓。',
    'For the 92 or 100 mm rack-and-pinion rear axle with single taper, steel disc and cast hub. Use the whole view for all ten disc bolts.'],
  filter: ['滤座、可拆壳体和排放塞参考图 LX696059、LX696051、LX696052。内腔为示意。勿与整体旋装滤芯混用。',
    'Head, bowl and plug reference LX696059, LX696051 and LX696052. Internal details are illustrative. Excludes spin-on filters.'],
  engine: ['剖开缸体看活塞、连杆与曲轴的联动。演示中的缸数和相位不能用于判断实机配置。',
    'The cut shows crank, rods and pistons. It does not establish actual cylinder count or timing.'],
  console: ['玻璃、方向盘和操纵杆用于识别结构关系，按钮功能和实机位置需另核。',
    'Glass, steering wheel and levers show relative positions. Check actual controls on the machine.'],
  navigation: ['公开报道提到北斗终端与车顶天线。天线内部结构和实际安装位置未经厂家确认。',
    'The report mentions BeiDou and roof antennas. Internal design and precise placement are illustrative.'],
  radar: ['公开报道提到前置毫米波雷达。内部器件和朝向为示意，不能用于校准或判断盲区。',
    'The report mentions a front millimetre-wave radar. The model cannot establish calibration or blind spots.'],
  battery: ['通用电池模组示意。电芯数量、连接拓扑和防护结构未经实车核验。切勿据图拆接。',
    'Generic battery module. Cell count, connections and protection are unverified. Do not open or disconnect a pack.'],
  motor: ['演示定子、绕组与转子的相对运动。T70 的电机类型、极数与接线待核。',
    'Relative movement of a rotor within a stator and windings. T70 motor type, pole count and connections are unverified.'],
  wheel: ['示意轮毂支承和紧固方式。孔数与螺栓规格待核，不能据图选件。',
    'Illustrative wheel support. Hole count and bolt sizes are unverified. Do not order parts from this view.'],
};

export function scopeNote(section: Section): TextPair {
  return specific[section] ?? common[section] ?? ['用于辨认部件和工作原理。内部结构、尺寸和位置需按实车核对。',
    'Identify components and their function. Verify internals, dimensions and locations on the actual machine.'];
}

export function cutawayQuestion(machine: SectionMachine, section: Section, zh: boolean, piece?: PartGuide | null) {
  const ix = zh ? 0 : 1;
  const name = machineNames[machine][ix];
  const part = titles[section][ix];
  if (zh) return '农机大厅里' + name + '的' + part + '剖面，' + (piece ? '“' + piece.label[ix] + '”' : '') + '怎么看？';
  return 'What does the ' + name + ' gallery cutaway show about ' + (piece ? piece.label[ix] + ' (' + part + ')' : part) + '?';
}
