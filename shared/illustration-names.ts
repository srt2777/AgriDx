import type { Section } from './section-parts';
import type { partGuide } from './section-parts';

// A shared vocabulary for the visual finder and the narrower chat command.
// Aliases locate a model element only. They are not equipment specifications.
// English aliases here are compared after removing spaces.
export const assemblyNames = {
  engine: '柴油机 engineblock',
  starter: '启动机 启动马达 起动马达 马达 startermotor starter',
  distribution: '配电箱 保险盒 保险丝盒 电源连接盒 plb-u fusebox',
  cooling: '散热系统 coolingsystem',
  filter: '滤清器 液压油滤清器 液压油滤 液压滤 hydraulicfilter',
  valve: '选择控制阀 液压控制阀 多路阀 分配阀 scv',
  cylinder: '油缸 液压缸 外置油缸 液压油缸 externalcylinder cylinder',
  hub: '轮毂 后轮毂 wheelhub hub',
  console: '驾驶舱 cab',
  harness: '线束 线束接头 电线插头 接线插头 wiringharness connector',
  board: '电控板 控制板 电脑板 控制器板 控制器电路板 circuitboard',
  fastener: '螺栓连接 螺孔和螺纹 螺栓和螺纹 螺纹与螺孔 螺纹 fastener',
  motor: '电机 电动机 驱动马达 motor electricmotor',
  battery: '电池 电池仓 电池舱 动力电池组 battery batterymodule',
  wheel: '轮毂 轮端 wheelhub hub',
  navigation: '天线 北斗 北斗天线 北斗定位天线 gps天线 gnss天线 antenna',
  radar: '毫米波雷达 避障雷达 前置雷达 雷达 radar',
} satisfies Record<Section, string>;

export const componentNames = {
  starter: { brushes: '碳刷 电刷', switch: '吸力包 电磁包 电磁开关 电磁铁', pinion: '单向器 小齿轮', armature: '电枢 换向器 armature' },
  board: { substrate: '电路板 板子 线路板 pcb 印刷电路板 过孔', logic: '芯片 单片机 处理器', socket: '板端接口 板端插座' },
  harness: { cores: '电线 走线 导线 铜芯', barrel: '接插件 插接头 插头', terminals: '针脚 插脚 端子 插针' },
  cooling: { radiator: '水箱 水箱散热片 散热器 radiator', pipes: '水管', fan: '风扇叶 风扇' },
  console: { lever: '操控杆 操作杆 操纵杆 手柄 joystick', glass: '玻璃 窗户 挡风玻璃 风挡 车窗', screen: '仪表盘 显示屏',
    steering: '方向盘 转向柱', pedals: '踏板' },
  filter: { drain: '放油塞 排放塞', cup: '滤杯 滤筒 外壳', core: '滤芯 液压滤芯 液压油滤芯' },
  valve: { spool: '阀芯 滑阀 spool', spring: '复位弹簧', body: '阀体 油道' },
  cylinder: { rod: '活塞杆', piston: '活塞 导向环', barrel: '缸筒', ports: '油口' },
  engine: { head: '汽缸盖 缸盖 气门', rail: '高压油管 共轨', pistons: '活塞 活塞环', crank: '曲轴 飞轮', rods: '连杆 轴瓦' },
  fastener: { bolt: '螺丝 螺丝头 螺栓 螺栓头 bolt', tap: '螺丝孔 丝扣 内螺纹', boss: '螺孔 螺栓孔',
    thread: '螺距 螺牙 外螺纹', washer: '垫圈 垫片' },
  motor: { windings: '线圈 铜线 绕组', rotor: '电机轴 转子 rotor', stator: '定子 stator', bearings: '电机轴承' },
  battery: { monitor: '电池管理 监测板 采样线 bms', cells: '电池包 电池组 电芯 cells batterypack',
    leads: '电缆 电池电缆 电池的线 电池线 动力电缆 护套' },
  navigation: { patch: '陶瓷贴片', radome: '天线罩', receiver: '接收板', feed: '馈线' },
  radar: { face: '雷达罩', patches: '雷达天线', carrier: '雷达支架' },
  distribution: { starterFuse: '起动机保险丝 起动马达保险丝 启动机保险丝 启动保险丝 起动保险丝 starterfuse',
    main: '大保险丝', ecuFuse: '控制器保险丝' },
} satisfies { [K in Section]?: Partial<Record<keyof typeof partGuide[K], string>> };

export function aliases(section: Section, id?: string) {
  if (!id) return assemblyNames[section].split(' ');
  const terms: Record<string, string> | undefined = componentNames[section as keyof typeof componentNames];
  return terms?.[id]?.split(' ') ?? [];
}
