// 首页静态文案（中英双语）
// 原则：只宣传真实已实现的能力；规划中的能力必须明确标注"规划中 / Planned"。

export type Lang = 'zh' | 'en';

const content = {
  HERO: {
    eyebrow: {
      zh: '司稼 · 农机知识与诊断',
      en: 'Know the machine. Ground the diagnosis.',
    },
    title1: { zh: '读懂农机故障，', en: 'Understand the fault.' },
    titleHighlight: { zh: '让每一步都有据。', en: 'Ground every step.' },
    title2: { zh: '农机知识与故障诊断平台', en: 'Agricultural knowledge & diagnosis' },
    desc: {
      zh: '农忙时的一次熄火、一声异响，都需要清楚的下一步。司稼从品牌与机型出发，把分散的农机资料连成可追溯的排查路径，帮助你理解故障、核对依据、制定处置方案。',
      en: 'A stalled engine or an unusual sound needs a clear next step. Sijia connects machine-specific documents to traceable troubleshooting, helping you understand symptoms, check evidence and plan action.',
    },
    ctaPrimary: { zh: '开始诊断', en: 'Start Diagnosis' },
    ctaSecondary: { zh: '浏览知识库', en: 'Explore the knowledge base' },
  },
  PAIN_POINTS: [
    {
      icon: 'AlertTriangle',
      title: { zh: '农忙窗口短，排查要有顺序', en: 'A short work window needs a clear sequence' },
      desc: {
        zh: '启动困难、动力下降、提升无力，先看什么、何时停机？按现象与适用资料组织排查建议，让现场判断有清楚的起点。',
        en: 'Hard starts, low power or weak lift: what comes first, and when should work stop? Symptoms and applicable evidence give troubleshooting a clear starting point.',
      },
    },
    {
      icon: 'Brain',
      title: { zh: '故障不是标签，要看影响链', en: 'Follow the effect, beyond a fault label' },
      desc: {
        zh: '沿“零部件 → 组件 → 整机表现”整理故障原因与处置策略，逐步建立影响关系。资料没有说明的关联，清楚标记待核实。',
        en: 'Organize symptoms and strategies along parts, components and whole-machine behavior. Relationships not supported by sources stay marked for verification.',
      },
    },
    {
      icon: 'ScanLine',
      title: { zh: '资料很多，关键是适不适用', en: 'The right document for the right machine' },
      desc: {
        zh: '按品牌、型号、组件与零部件浏览资料，保留出处、定位与适用范围。系列资料和未确认机型分别提示，避免把相似机型当作同一机型。',
        en: 'Browse by brand, model, component and part with sources and applicability. Series-wide and unconfirmed models remain visibly distinct.',
      },
    },
  ],
  CAPABILITY_STATS: [
    { label: { zh: '知识组织', en: 'Knowledge structure' }, value: { zh: '品牌 → 型号 → 部件', en: 'Brand → model → part' } },
    { label: { zh: '证据约束', en: 'Evidence boundary' }, value: { zh: '来源 · 定位 · 适用范围', en: 'Source · locator · scope' } },
    { label: { zh: '诊断输出', en: 'Diagnostic guidance' }, value: { zh: '表现 · 排查 · 策略', en: 'Symptoms · checks · action' } },
    { label: { zh: '推进目标', en: 'Next horizon' }, value: { zh: '从零部件到整机', en: 'Parts to whole machines' } },
  ],
  MULTIMODAL_SIGNALS: [
    {
      icon: 'Activity',
      name: { zh: '振动信号（规划中）', en: 'Vibration (Planned)' },
      desc: {
        zh: '采集轴承、齿轮、发动机振动频谱，识别冲击与磨损。当前版本未接入传感器。',
        en: 'Vibration spectra from bearings and gears. Not wired to sensors in this version.',
      },
      value: { zh: '规划方向', en: 'Research direction' },
    },
    {
      icon: 'Volume2',
      name: { zh: '声音信号（规划中）', en: 'Acoustic (Planned)' },
      desc: {
        zh: '非接触式声学采集识别异响。当前版本未接入麦克风阵列。',
        en: 'Contactless acoustic capture. Mic array not integrated in this version.',
      },
      value: { zh: '规划方向', en: 'Research direction' },
    },
    {
      icon: 'Camera',
      name: { zh: '视觉信号（规划中）', en: 'Vision (Planned)' },
      desc: {
        zh: '工业相机捕捉外观损伤与渗漏。当前版本未接入视觉模块。',
        en: 'Industrial camera defect detection. Vision module not integrated in this version.',
      },
      value: { zh: '规划方向', en: 'Research direction' },
    },
    {
      icon: 'Gauge',
      name: { zh: '运行参数（规划中）', en: 'Telemetry (Planned)' },
      desc: {
        zh: 'CAN 总线转速/油压/温度。当前版本未接入车端总线。',
        en: 'CAN-bus telemetry. Vehicle bus not connected in this version.',
      },
      value: { zh: '规划方向', en: 'Research direction' },
    },
  ],
  ARCHITECTURE_LAYERS: [
    {
      index: '01',
      name: { zh: '接入层', en: 'Input' },
      icon: 'Layers',
      desc: { zh: '对话与农机信息输入', en: 'Chat & machine info' },
      points: [
        { zh: '自然语言对话', en: 'Natural-language chat' },
        { zh: '农机类型/品牌/型号（可选）', en: 'Type/brand/model (optional)' },
        { zh: '故障描述与现象', en: 'Symptom description' },
        { zh: '历史上下文', en: 'Conversation history' },
      ],
    },
    {
      index: '02',
      name: { zh: '知识检索', en: 'Retrieval' },
      icon: 'Network',
      desc: { zh: '本地 Markdown 知识库切块检索', en: 'Local KB chunk retrieval' },
      points: [
        { zh: '按 ## 标题切块', en: 'Split by ## headings' },
        { zh: '关键词重叠打分', en: 'Keyword-overlap scoring' },
        { zh: 'Top-K 片段注入 prompt', en: 'Top-K chunks into prompt' },
        { zh: '无向量库、零外部依赖', en: 'No vector DB, zero deps' },
      ],
    },
    {
      index: '03',
      name: { zh: '推理层', en: 'Reasoning' },
      icon: 'Cpu',
      desc: { zh: '依据已配置模型与资料组织建议', en: 'Configured models & evidence' },
      points: [
        { zh: '优先使用适用知识片段', en: 'Applicable knowledge first' },
        { zh: '模型服务按配置选择', en: 'Provider selected by configuration' },
        { zh: '服务不可用时返回本地资料', en: 'Local evidence if service unavailable' },
        { zh: '资料不足与待核实项明示', en: 'Show gaps and uncertainty' },
      ],
    },
    {
      index: '04',
      name: { zh: '输出层', en: 'Output' },
      icon: 'ShieldCheck',
      desc: { zh: '区分证据、建议与待核实项', en: 'Evidence, guidance & uncertainty' },
      points: [
        { zh: '现象/原因/排查/依据', en: 'Symptom/causes/steps/evidence' },
        { zh: '安全提醒', en: 'Safety warnings' },
        { zh: '资料不足时主动追问', en: 'Asks when knowledge missing' },
        { zh: 'Markdown 渲染', en: 'Markdown rendering' },
      ],
    },
  ],
  SIMULATION_ITEMS: [
    {
      icon: 'Boxes',
      title: { zh: '3D 模型可视化（已实现）', en: '3D Visualization (Implemented)' },
      desc: {
        zh: '可交互的拖拉机 GLB 模型，支持拖拽旋转、滚轮缩放、自动自转。',
        en: 'Interactive tractor GLB with drag-to-rotate, zoom and auto-rotate.',
      },
    },
    {
      icon: 'BarChart3',
      title: { zh: '结构仿真验证（规划中）', en: 'FEA Verification (Planned)' },
      desc: {
        zh: '未来将接入有限元模态与应力分析，对诊断结论做物理反向验证。',
        en: 'Future: FEA modal and stress analysis to physically verify conclusions.',
      },
    },
    {
      icon: 'RefreshCcw',
      title: { zh: '数字孪生闭环（规划中）', en: 'Digital Twin Loop (Planned)' },
      desc: {
        zh: '研究方向：建立关键部件数字孪生，探索运行数据与诊断结论的校验。当前没有实时数字孪生。',
        en: 'Research direction: use key-component twins to compare operating data with diagnosis. No real-time digital twin is implemented.',
      },
    },
  ],
  TECH_ROUTE_STEPS: [
    { icon: 'Database', title: { zh: '描述机况', en: 'Describe the machine' }, desc: { zh: '机型、表现与发生工况', en: 'Model, symptoms & conditions' } },
    { icon: 'Waves', title: { zh: '核对资料', en: 'Check applicable evidence' }, desc: { zh: '适用范围与原始依据', en: 'Scope & source documents' } },
    { icon: 'Bot', title: { zh: '分步排查', en: 'Troubleshoot step by step' }, desc: { zh: '原因线索与安全处置', en: 'Causes & safe action' } },
    { icon: 'FileText', title: { zh: '复核效果', en: 'Review the outcome' }, desc: { zh: '现场验证与人工判断', en: 'On-site checks & judgment' } },
  ],
  SCENARIOS: [
    {
      icon: 'Tractor',
      name: { zh: '拖拉机', en: 'Tractors' },
      parts: [
        { zh: '发动机系统', en: 'Engine' },
        { zh: '传动系统', en: 'Drivetrain' },
        { zh: '液压系统', en: 'Hydraulics' },
        { zh: '行走系统', en: 'Chassis' },
      ],
      faults: [
        { zh: '水温过高', en: 'Overheating' },
        { zh: '启动困难', en: 'Hard start' },
        { zh: '冒黑烟动力不足', en: 'Black smoke / low power' },
        { zh: '液压提升无力', en: 'Weak hydraulics' },
      ],
    },
    {
      icon: 'Wheat',
      name: { zh: '联合收割机', en: 'Combine Harvesters' },
      parts: [
        { zh: '脱粒滚筒', en: 'Threshing drum' },
        { zh: '割台系统', en: 'Header' },
        { zh: '输送槽', en: 'Conveyor' },
        { zh: '行走底盘', en: 'Chassis' },
      ],
      faults: [
        { zh: '脱粒滚筒堵塞', en: 'Drum blockage' },
        { zh: '割台振动异响', en: 'Header vibration' },
        { zh: '滚筒轴承损坏', en: 'Drum bearing failure' },
        { zh: '输送链跑偏', en: 'Chain misalignment' },
      ],
    },
    {
      icon: 'Factory',
      name: { zh: '更广农机生态', en: 'Broader Ecosystem' },
      parts: [
        { zh: '插秧机', en: 'Rice transplanter' },
        { zh: '旋耕机', en: 'Rotavator' },
        { zh: '植保无人机', en: 'Spray drone' },
        { zh: '烘干设备', en: 'Drying unit' },
      ],
      faults: [
        { zh: '按类型逐步扩充', en: 'Expanding by type' },
        { zh: '统一诊断框架', en: 'Unified framework' },
        { zh: '品牌资料分目录管理', en: 'Per-brand KB' },
        { zh: '型号资料分目录管理', en: 'Per-model KB' },
      ],
    },
  ],
  CLOSING_CTA: {
    title: { zh: '现在就体验智能故障诊断', en: 'Try Intelligent Fault Diagnosis Now' },
    desc: {
      zh: '先告诉我们品牌、机型和发生工况。把故障现象与资料依据连起来，从清楚的排查起点开始。',
      en: 'Start with your brand, model and operating conditions. Connect symptoms to applicable evidence and take a clear first step.',
    },
    buttonText: { zh: '开始诊断', en: 'Start Diagnosis' },
  },
  FOOTER_REFERENCES: [
    { name: { zh: '南京农业大学农机智能诊断团队', en: 'NAU Agricultural Machinery Diagnosis Team' }, href: '#' },
    { name: { zh: '农机资料与适用范围', en: 'Machine documents & applicability' }, href: '/#/knowledge' },
    { name: { zh: '项目迭代与验证记录', en: 'Project changes & validation' }, href: 'https://github.com/Changjie29/AgriDx-v3/blob/main/CHANGELOG.md' },
  ],
  CHAT_QUICK_QUESTIONS: [
    { label: { zh: '水温过高', en: 'Overheating' }, zh: '拖拉机发动机水温过高怎么办？', en: 'Tractor engine overheating, what to do?' },
    { label: { zh: '启动冒白烟', en: 'White smoke' }, zh: '拖拉机启动困难、排白烟，可能原因？', en: 'Hard start with white smoke, possible causes?' },
    { label: { zh: '提升无力', en: 'Weak lift' }, zh: '液压提升无力、油温偏高，怎么排查？', en: 'Weak hydraulics with high oil temperature?' },
    { label: { zh: '滚筒堵塞', en: 'Blocked drum' }, zh: '联合收割机脱粒滚筒堵塞如何处理？', en: 'How to clear a combine drum blockage?' },
  ],
  CHAT_WELCOME: {
    title: { zh: '司稼 · 拖拉机智能运维智能体', en: 'Sijia · Tractor Intelligent O&M Agent' },
    desc: {
      zh: '您好！我是司稼，拖拉机智能运维智能体。请描述故障现象（可附农机类型/品牌/型号），我会基于本地知识库给出结构化诊断与维修建议。',
      en: 'Hello! I am Sijia, the tractor intelligent operations & maintenance agent. Describe the symptom (optionally with type/brand/model); I will use the local knowledge base to give structured diagnosis and repair advice.',
    },
  },
};

// 取双语字段的当前语言值
type B = { zh: string; en: string };
export const pick = (b: B, lang: Lang): string => b[lang];

export default content;
