from __future__ import annotations

import hashlib
import json
import re
import subprocess
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent
WORK = HERE.parent
REPO = WORK / "development-knowledge-wave8-main-20261129"
INDEX = REPO / "知识库/整理后的知识库/农用拖拉机知识库"
SOURCE_ID = "SRC-DONGFENG-DF804-DF904-RU-AVSPEC"
PDF_PATH = WORK / "domestic-priority/manual-batch-audit/bulk-sources/df804-df904-avspec/DF804-DF904-RU.pdf"
SOURCE = next(row for row in json.loads((INDEX / "sources.json").read_text()) if row["source_id"] == SOURCE_ID)
MANUAL_SHA256 = hashlib.sha256(PDF_PATH.read_bytes()).hexdigest()
assert MANUAL_SHA256 == SOURCE["manual_sha256"]
PDF = pymupdf.open(PDF_PATH)
assert PDF.page_count == 97
assert re.search(r"DF804\s+DF904", PDF[0].get_text())
ENTRIES = [json.loads(line) for line in (INDEX / "entries.jsonl").read_text().splitlines() if line.strip()]
FAMILY = [
    row for row in ENTRIES
    if "东风" == row.get("brand") and (
        row["source_id"] == SOURCE_ID
        or any("DF804" in str(x) or "DF904" in str(x) for x in row.get("models", []))
        or any(view["source_id"] == SOURCE_ID for view in row.get("edition_evidence", []))
    )
]
CARD = Path(SOURCE["knowledge_path"])
SCOPE = SOURCE["scope_boundary"]
SOURCE_URL = SOURCE["url"]
CATALOG = {
    group["id"]: {part["id"] for part in group["parts"]}
    for group in json.loads((INDEX / "hierarchy.json").read_text())["components"]
}

# One row per useful lookup or repair decision. Separate assemblies may have
# different dimensions even where the procedures in the two sections resemble each other.
samples = [
    {
        "slug": "REAR-PRELOAD", "title": "核对后桥中央锥齿轮轴和差速器轴承的预紧",
        "pages": {69: "5.3.3.1、图5-3", 70: "5.3.3.2、图5-4"},
        "markers": {69: ["0.4-0.8", "Рис. 5-3"], 70: ["0.4-0.8", "при вращении", "Рис. 5-4"]},
        "scope": "限图5-3和图5-4所示后桥结构。拆修后复核须由具备相应工装的维修人员进行。",
        "body": "后桥中央主动锥齿轮轴的两只轴承为图5-3件3、5，原册列预紧0.4～0.8 N·m，关联调整件为锁止垫片2与锁紧螺母1。后桥差速器的两只轴承为图5-4件4、6，差速器转动时的预紧量同为0.4～0.8 N·m，图示锁片为2、9、调节螺母为3、7。两处数值相同但测量对象不同；预紧值不能用作调整螺母的紧固扭矩。",
        "lookup": "后桥＋差速器、主动锥齿轮、中央锥齿轮＋预紧、预载、多少、轴承",
        "parts": {"transmission": ["rear-bevel-drive", "differential-bearing"]},
        "question": "后桥主动锥齿轮轴和差速器轴承的预紧各是多少？能当锁紧螺母的扭矩吗？",
        "must": ["0.4～0.8", "测量对象不同"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-011"],
    },
    {
        "slug": "FRONT-PRELOAD", "title": "核对前驱桥主动锥齿轮轴和差速器轴承的预紧",
        "pages": {73: "图5-7差速器轴承7、12及5.3.5.2标题", 74: "5.3.5.2、图5-9及5.3.5.3"},
        "markers": {73: ["Рис. 5-7", "5.3.5.2"], 74: ["1.18-1.76", "1.2-1.8", "при вращении", "Рис. 5-9"]},
        "scope": "限四轮驱动实车且前驱桥与图5-7、图5-9相符。不可套用后桥参数。",
        "body": "原册分别列前驱桥中央主动锥齿轮轴轴承2、3的预紧1.18～1.76 N·m（图5-9），以及前桥差速器轴承7、12在差速器转动时的预紧1.2～1.8 N·m（图5-7）。前者关联图5-9锁止垫片4和锁紧螺母5。两项是不同测量对象的预紧量，不是螺母安装扭矩。",
        "lookup": "前桥、前驱桥＋差速器、主动锥齿轮、中央锥齿轮＋预紧、预载、多少、轴承",
        "parts": {"chassis": ["front-axle"], "transmission": ["differential-bearing"]},
        "question": "四驱前桥主动锥齿轮轴和差速器轴承的预紧分别多少？",
        "must": ["1.18～1.76", "1.2～1.8"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-018", "KB-DF-G2-DEVONN-SVC-002"],
    },
    {
        "slug": "REAR-MESH", "title": "后桥中央锥齿轮副大修后的齿侧间隙和接触印痕",
        "pages": {70: "5.3.3.3标题", 71: "5.3.3.3两项检查、图5-5", 72: "5.3.3.3续页；保持预紧的调节要求"},
        "markers": {70: ["5.3.3.3"], 71: ["0.16-0.32", "0.1", "55%", "Рис. 5-5"], 72: ["должен быть ноль", "предворительную"]},
        "scope": "限后桥中央锥齿轮副、图5-5所示结构；轴承先完成预紧检查，再验收啮合。",
        "body": "原册要求大修、换相关轴承或主动锥齿轮轴、或齿轮工作异常后复核啮合。后桥中央锥齿轮副齿侧间隙为0.16～0.32 mm，沿周向均布三处复测，最大与最小差不超过0.10 mm。接触印痕在齿高中部略偏小端，长度至少为齿宽55%，高度至少为齿高55%。左右调整螺母的调节量代数和为零，以保留差速器轴承预紧。",
        "lookup": "后桥＋锥齿轮、主传动、中央传动＋齿隙、侧隙、印痕、啮合、多少",
        "parts": {"transmission": ["rear-bevel-drive"]},
        "question": "后桥中央锥齿轮大修后侧隙和印痕怎样验收？",
        "must": ["0.16～0.32", "55%", "0.10"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-010"],
    },
    {
        "slug": "FRONT-MESH", "title": "四驱前桥中央锥齿轮副大修后的齿侧间隙和接触印痕",
        "pages": {74: "5.3.5.4标题与调整条件", 75: "5.3.5.4侧隙和印痕检查"},
        "markers": {74: ["5.3.5.4"], 75: ["0.20-0.36", "0.1", "55%", "50%"]},
        "scope": "限图5-7四驱前桥中央主传动结构，不用于轮边末级，也不套用后桥侧隙。",
        "body": "原册在四驱前桥中央锥齿轮副章节列齿侧间隙0.20～0.36 mm，沿周向均布三处复测，极差不超过0.10 mm。接触印痕位于齿高中部并略偏小端，长度不小于齿宽55%，高度不小于齿高50%。大修或换相关轴承、主动锥齿轮轴后，先核对轴承预紧，再检查齿轮啮合。",
        "lookup": "四驱前桥、前桥、前驱桥＋锥齿轮、主传动、中央传动＋齿隙、侧隙、印痕、啮合、多少",
        "parts": {"chassis": ["front-axle"]},
        "question": "四驱前桥中央锥齿轮的侧隙是多少？印痕高度至少要多少？",
        "must": ["0.20～0.36", "50%", "0.10"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-018"],
    },
    {
        "slug": "WHEEL-ENDPLAY", "title": "图5-6前轮轮系轴承轴向间隙和复核周期",
        "pages": {72: "5.3.4.1、图5-6"},
        "markers": {72: ["0.05-0.15", "250", "1/30-1/10", "Рис. 5-6"]},
        "scope": "仅限原册图5-6所示双圆锥轴承、槽形螺母和开口销的前轮轮端，四驱桥若结构不同不套用。",
        "body": "原册列前轮轮系轴承轴向间隙0.05～0.15 mm，并要求每250工作小时复核调整。图5-6的前轮轮毂内识别大、小圆锥轴承1、2、轴承盖3、槽形螺母4、开口销5。原册在间隙消除后回退螺母1/30～1/10圈并复位开口销；维修时须先用可靠支撑卸开轮系载荷，调整后按该范围复测轴向间隙。",
        "lookup": "前轮、轮毂、轮系轴承＋轴向间隙、游隙、槽形螺母＋多少、周期、多久、回退、复核",
        "parts": {"chassis": ["wheel-bearing", "front-wheel-hub"]},
        "question": "图5-6的前轮轮系轴承轴向间隙和复核周期是多少？",
        "must": ["0.05～0.15", "250"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-016", "KB-DONGFENG-DF804-DF904-RU-032"],
    },
    {
        "slug": "FRONT-SHIMS", "title": "四驱前桥第一和第二从动齿轮各用哪一片垫片校核",
        "pages": {73: "5.3.5.1、图5-7和图5-8"},
        "markers": {73: ["Рис. 5-7", "регулировочной шайбы 5", "регулировочной шайбы 1", "Рис. 5-8"]},
        "scope": "限图5-7的四驱前桥两级从动齿轮结构，图号不用于其他图的中央锥齿轮调整。",
        "body": "图5-7将第一从动齿轮标为件4，验收间隙时对应调整垫片5；第二从动齿轮为件2，对应垫片1。图5-8中理想印痕在齿高中部略偏小端。该节未列这两处独立的数字侧隙，不能把5.3.5.4的前桥中央锥齿轮数值当成本节两级齿轮的通用数值。",
        "lookup": "前桥、前驱桥、图5-7＋第一、第二、两级、从动齿轮＋垫片、印痕、侧隙、哪个",
        "parts": {"chassis": ["front-axle"]},
        "question": "前驱桥图5-7第一和第二从动齿轮对应几号调整垫片？",
        "must": ["垫片5", "垫片1"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-018", "KB-DF-G2-DEVONN-SVC-003"],
    },
    {
        "slug": "HITCH-UPPER-STOP", "title": "图5-10悬挂提升高度由哪一个限位件控制",
        "pages": {75: "5.4.1标题", 76: "5.4.1正文、图5-10"},
        "markers": {75: ["5.4.1"], 76: ["Рис. 5-10", "150-250", "более 250", "обратном направлении"]},
        "scope": "仅限图5-10机械限位式液压提升控制所配悬挂机具。纸册离地高度是图示工况参考，不构成对任何道路的通行许可。",
        "body": "图5-10通过推杆限位件5控制悬挂提升高度，固定件为螺栓6。原册描述限位板逆时针改变会增大提升高度，顺时针则减小。原册所举机具离地高度为田间地头转弯150～250 mm、道路转运大于250 mm，须核对机具匹配和实车限制并由合格人员按规程验收；这不是下降速度阀的调整。",
        "lookup": "悬挂、提升、图5-10＋限位、螺栓、离地高度、转运＋多少、哪个、方向、调整",
        "parts": {"hydraulics": ["hitch-control"]},
        "question": "图5-10悬挂提升高度由哪个限位件控制？田间转弯离地高度写多少？",
        "must": ["限位件5", "150～250"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-023", "KB-DONGFENG-DF804-DF904-RU-024"],
    },
    {
        "slug": "DUAL-CYL-STOP", "title": "图5-11双油缸下降行程两侧限位的同步要求",
        "pages": {76: "5.4.2、图5-11"},
        "markers": {76: ["5.4.2", "Рис. 5-11", "не более", "0.5 мм"]},
        "scope": "只有两只油缸均为图5-11的定位抱箍和定位阀机构时才使用，不外推为单缸或电控限位标定。",
        "body": "图5-11中件1是活塞杆上定位抱箍的止挡，件2是定位阀。原册说明止挡下移时下降行程减小，上移时增大；两只油缸的止挡与定位阀应保持一致，允许差不大于0.5 mm。调整前须按安全规程支撑机具并卸压，不在悬空机具下检查。",
        "lookup": "双缸、双油缸、两根油缸、两只油缸、图5-11＋下降、限位、同步＋差、多少、抱箍、方向",
        "parts": {"hydraulics": ["hydraulic-cylinder"]},
        "question": "图5-11双油缸的下降限位，两侧允许差多少？",
        "must": ["0.5 mm", "定位阀"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-024", "KB-DONGFENG-DF804-DF904-RU-025"],
    },
    {
        "slug": "FRONT-TOE-IN", "title": "图3-5前轮前束以轮心同高前后测距之差验收",
        "pages": {40: "3.11.3、图3-5"},
        "markers": {40: ["3.11.3", "4-12 мм", "Рис. 3-5"]},
        "scope": "仅限图3-5所示可调横拉杆原装前桥。不得混用其他东风型号前束数据。",
        "body": "前桥前束偏差会加快轮胎磨损。把车辆置于平坦场地并使前轮直行，按图3-5在轮心等高处分别量两轮前侧间距和后侧间距。合格时前侧间距较后侧小4～12 mm；图中件2为转向横拉杆，其两端分别为左右旋锁紧螺母。按实车规程调整横拉杆后锁紧两端并复测。",
        "lookup": "前轮、前桥、图3-5＋前束、横拉杆＋多少、前后、怎么量、测量",
        "parts": {"chassis": ["front-axle", "tyre"]},
        "question": "前轮前束是前边小还是后边小？要差多少毫米？",
        "must": ["前侧间距较后侧小4～12 mm", "轮心等高"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-015", "KB-DONGFENG-DF804-DF904-RU-016"],
    },
    {
        "slug": "SPLIT-LIFT-POSITIONS", "title": "图3-9分体式提升器操纵杆位置0至3的含义",
        "pages": {44: "3.14.1分体式提升器、图3-9"},
        "markers": {44: ["Рис. 3-9", "Подъем", "Понижение", "Колебание"]},
        "scope": "仅限图3-9分体式提升器四位杆使用原图刻度的配置，不套用一体式或外部多路阀。",
        "body": "图3-9显示分体式提升器从0位切换到1位为举升，从0位切换到2位为下降，从0位切换到3位为浮动。该编号针对分体式提升器而非选装液压输出手柄C、D；先确认实车配置和操纵标牌。",
        "lookup": "分体式、图3-9＋提升器、液压提升、操纵杆＋几号、哪一位、浮动、举升、下降",
        "parts": {"hydraulics": ["hitch-control"]},
        "question": "分体式提升器操纵杆取1位、2位、3位分别是什么？",
        "must": ["1位为举升", "3位为浮动"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-023", "KB-DONGFENG-DF804-DF904-RU-024"],
    },
    {
        "slug": "REMOTE-PORT-GROUPS", "title": "原册选装外接液压快换口两组标号和空置保养",
        "pages": {44: "3.14.2阀组示意、快换口标签", 45: "3.14.2续页、安全条件及空置防护"},
        "markers": {44: ["3.14.2", "A1, B1 и A2, B2"], 45: ["пылезащитной крышки", "перегреву", "одновременно"]},
        "scope": "限与3.14.2图一致的选装双组多路阀。俄文续页把两组都称为第一组，本文仅保留可独立确认的口对和保养条件。",
        "body": "原册选装多路阀的两组快换接头分别标A1/B1和A2/B2，不把两组混接。快换口空置时应有防尘盖；连接机具前按原册核对停机、落下机具和解除油路残压。原册还要求外接液压输出和提升器分开作业，输出结束将操纵杆复到中立位置，以防回路持续工作过热。俄文两组序号重复，C、D对应关系须凭实车标识和正确版的图核定。",
        "lookup": "快换口、快换接头、液压输出＋两组、防尘盖、A1、B1、A2、B2、中立＋怎么查、哪些、怎样、如何、同时",
        "parts": {"hydraulics": ["hydraulic-hose"]},
        "question": "选装液压快换口两组是什么标号？闲置时怎样防护，能和提升器同时用吗？",
        "must": ["A1/B1", "A2/B2", "防尘盖"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-026"],
    },
    {
        "slug": "AIR-BRAKE-CHECK", "title": "选装挂车气制动储气压力的三种读数和排水周期",
        "pages": {48: "3.14.6第1至6项、图3-10", 49: "3.14.6注意第3项"},
        "markers": {48: ["0.4 мПа", "0.70 мПа", "0.75-0.8 мПа", "Рис. 3-10"], 49: ["дренажный клапан", "50 часов"]},
        "scope": "仅限图3-10所示原配或匹配的挂车气制动装置。表列读数用于核对资料和停机判定，不能当作驾驶许可或自行调阀步骤。",
        "body": "原册分别给出挂车运输前储气罐不少于0.40 MPa、通常平衡气压不少于0.70 MPa、安全阀开始开启0.75～0.80 MPa，三个值用途不同。发动机停转后储气罐压力快速下降提示漏气，挂车制动明显迟于主机也需停用检修。原册另列每工作50小时排放储气罐积水，保留挂车气制动阀拉杆上两处原厂红色标记的调整件，交由有相应资质的维修人员检测。",
        "lookup": "挂车气制动、气制动、储气罐＋压力、气压、排水、积水＋多少、多久、周期、区分",
        "parts": {"brakes": ["trailer-air-brake-valve-linkage"]},
        "question": "挂车气制动的起步储气、平衡气压、安全阀开启是同一个压力吗？储气罐多久排水？",
        "must": ["0.40 MPa", "0.70 MPa", "0.75～0.80 MPa", "50"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-012", "KB-DF-G2-DEVONN-SVC-018"],
    },
    {
        "slug": "PINION-SEAL", "title": "表11-3主动锥齿轮位置单列油封的标记和数量",
        "pages": {90: "表11-3主动锥齿轮单独行"},
        "markers": {90: ["Коническая шестерня ведущая", "SD35×56×12", "HG4-692-67"]},
        "scope": "只按表11-3主动锥齿轮独立行识别，原表未把此行进一步细刻成前桥和后桥，必须以拆下件或零件图复核安装部位。",
        "body": "表11-3将主动锥齿轮位置单列为油封SD35×56×12、1件，标准栏HG4-692-67。与相邻前桥SD65×90×12（2件）的行不同，不能将两个相似标记互换。",
        "lookup": "主动锥齿轮、表11-3＋油封、密封圈＋规格、标记、数量、多少",
        "parts": {"transmission": []},
        "question": "表11-3主动锥齿轮位置单列的油封什么型号、几件？",
        "must": ["SD35×56×12", "1件"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-055", "KB-DONGFENG-DF804-DF904-RU-057"],
    },
    {
        "slug": "FRONT-BEARING-PARTS", "title": "前轴与四驱前驱桥轴承表如何按总成核对",
        "pages": {91: "表11-4前轴3行与前驱桥8行"},
        "markers": {91: ["8109", "32207", "32209", "32009", "32006", "31306", "6208", "6209", "6310", "30208", "30210"]},
        "scope": "只用于表11-4两组安装总成；该表不提供每个型号的具体轴端或左右数量分配。",
        "body": "表11-4的前轴行列8109、32207、32209，各2件。四驱前驱桥行列32006、31306各1件；32009、6208、6209、6310、30208、30210各2件。订件时先辨别是前轴还是前驱桥一组，再用拆下件和结构图核对。",
        "lookup": "前轴、前桥、前驱桥＋轴承、表11-4＋型号、编号、数量、几件、哪些、分别",
        "parts": {"chassis": ["front-axle", "wheel-bearing"]},
        "question": "表11-4的8109、32207、32209是哪组？前驱桥32006和30210的数量分别多少？",
        "must": ["8109", "32006", "30210"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-058", "KB-DONGFENG-DF804-DF904-RU-059"],
    },
    {
        "slug": "REAR-BEARING-PARTS", "title": "后桥轴承号与变速箱后桥共列6308的数量边界",
        "pages": {91: "表11-4变速箱后桥共列行和后桥七行"},
        "markers": {91: ["6308", "6405", "6406N", "30308", "32309", "32210", "32011"]},
        "scope": "只用于俄文版表11-4的后桥配件识别，合列总数不代表分总成各自数量。",
        "body": "表11-4在后桥单列6405、6406、6406N、30308、32309、32210、32011，各1件。变速箱轴承6308另写变速箱和后桥合计3件，不应理解为两处各3件。6406与6406N是原表两行，须保留N并核对实际安装位置。",
        "lookup": "后桥、变速箱＋轴承、6308、6406、表11-4＋多少、合计、型号、数量、后缀",
        "parts": {"transmission": ["rear-axle-bearing", "gearbox-bearing"]},
        "question": "后桥轴承6406和6406N是否都要核对？6308的三件数指两处各三件吗？",
        "must": ["6406N", "合计3件"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-060", "KB-DONGFENG-DF804-DF904-RU-061"],
    },
    {
        "slug": "FRONT-ORING-PARTS", "title": "前轴、前驱桥和传动轴共列O形圈的识别",
        "pages": {92: "表11-5前轴、前驱桥及传动轴合列行"},
        "markers": {92: ["45×2.65", "65×2.65", "65×3.55", "48.7×3.55", "160×3.55", "258×7.0"]},
        "scope": "限表11-5的部件分组。表内合列数不是各总成各用件数，拆检应核测密封槽及旧件。",
        "body": "前轴单列45×2.65、4件。前驱桥密封环单列23.6×2.65、80×2.65、85×2.65、65×2.65、65×3.55、69×2.65各1件，160×3.55、92.5×2.65、63×5.3、85×5.3、258×7.0各2件。48.7×3.55写前驱桥和传动轴合计2件。外观相似的65×2.65和65×3.55需按截面区分。",
        "lookup": "前轴、前驱桥、传动轴、前桥＋O形圈、O型圈、密封圈＋规格、多少、数量、截面、哪组、合计",
        "parts": {"chassis": ["front-axle-seal"]},
        "question": "前轴O形圈和前驱桥65毫米两种截面怎么分？传动轴48.7×3.55两件怎么分配？",
        "must": ["45×2.65", "65×2.65", "65×3.55", "合计2件"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-055", "KB-DONGFENG-DF804-DF904-RU-063"],
    },
    {
        "slug": "LIFT-ORING-PARTS", "title": "提升器本体O形圈与分配器共列密封的规格分组",
        "pages": {92: "表11-5提升器单独行及提升器与分配器共列行"},
        "markers": {92: ["11.8×2.65", "12.5×2.65", "16×2.65", "19×2.65", "23.6×2.65", "60×5.7", "90×5.3", "92.5×3.55", "109×3.55"]},
        "scope": "只用于表11-5提升器本体和与分配器合列的位置；与提升油管独立用圈分开。",
        "body": "表11-5提升器单独行列11.8×2.65、12.5×2.65、16×2.65、60×5.7各2件，23.6×2.65、90×5.3、92.5×3.55、109×3.55各1件。19×2.65另列提升器与分配器合计6件。60×5.7对应GB/T1235-76，其余按各原表标准栏定位，不能用油管用圈代替。",
        "lookup": "提升器、分配器＋O形圈、O型圈、密封圈＋本体、共列、规格、多少、数量、哪些、合计",
        "parts": {"hydraulics": ["hydraulic-seal"]},
        "question": "分配器和提升器合列的19×2.65是各6件还是共6件？提升器本体的60×5.7用几件？",
        "must": ["合计6件", "60×5.7", "2件"],
        "dedup": ["KB-DONGFENG-DF804-DF904-RU-062", "KB-DONGFENG-DF804-DF904-RU-063"],
    },
    {
        "slug": "WIRING-LEGEND", "title": "表11-7电路图图号分辨线束、传感器与起动充电部件",
        "pages": {94: "图表11-7图例第3、5至21项"},
        "markers": {94: ["11-7", "7.Стартер", "8.Генератор", "17.Главная проводка", "20.Ящик"]},
        "scope": "只读原册表11-7图例，不给出保险丝电流、线色、连接器针序或跨接步骤。须核对实车是否同一电器配置。",
        "body": "表11-7用3指蓄电池、5蓄电池线束、6前线束、7起动机、8发电机、9电预热插头、10机油压力传感器、11水温传感器、12燃油量传感器、17主线束、18右翼子板线束、19钥匙开关、20保险丝盒、21左翼子板线束。图号只标明部件，不提供标准针序或保险丝额定值。",
        "lookup": "电路图、图11-7、表11-7、图例＋线束、传感器、起动机、发电机、保险丝盒＋图号、编号、几号、是什么、分别",
        "parts": {"electrical": ["starter", "wiring", "fuse", "fuel-sensor"]},
        "question": "电路图11-7里7、8、17、20是什么？",
        "must": ["7起动机", "8发电机", "17主线束", "20保险丝盒"],
        "dedup": [],
    },
]

entry_ids = {row["entry_id"] for row in ENTRIES}
family_titles = {row["title"] for row in FAMILY}
new_records = []
for s in samples:
    source_pages = []
    for pg, loc in s["pages"].items():
        text = " ".join(PDF[pg - 1].get_text().split())
        assert text.split()[0] == str(pg - 9), (pg, text[:60])
        assert all(needle in text for needle in s["markers"][pg]), (s["slug"], pg, s["markers"][pg], text)
        source_pages.append({
            "physical_page": pg,
            "printed_page": pg - 9,
            "locator": loc,
            "href": SOURCE_URL + f"#page={pg}",
            "sha256_text": hashlib.sha256(text.encode()).hexdigest(),
        })
    assert not (s["title"] in family_titles)
    assert all(key in entry_ids for key in s["dedup"]), s["dedup"]
    for c, labels in s["parts"].items():
        assert set(labels) <= CATALOG[c], s["slug"]
    cards = {
        (REPO / row["knowledge_path"]).read_text()
        for row in FAMILY
        if row.get("knowledge_path")
    }
    assert not any(s["body"] in card for card in cards)
    new_id = "KB-DF-DF804-DF904-RU-SVC-" + s["slug"]
    assert new_id not in entry_ids
    assert all(t in s["body"] for t in s["must"]), (new_id, s["must"])
    record = dict(
        entry_id=new_id, brand="东风", model="DF804 / DF904", models=["DF804", "DF904"],
        title=s["title"], entry_type="操作/维护知识", source_id=SOURCE_ID,
        knowledge_path=str(CARD), scope_boundary=SCOPE + " " + s["scope"],
        status="引用选页已核对。已对照原厂手册正文、图表及印刷页。",
        locator="；".join(f'PDF物理第{x["physical_page"]}页，印刷第{x["printed_page"]}页，{x["locator"]}' for x in source_pages),
        source_pages=source_pages, original_pdf_sha256=MANUAL_SHA256, body=s["body"], lookup=s["lookup"],
        components=[{"component_id": c, "part_ids": labels} for c, labels in s["parts"].items()],
        positive=[{"model": m, "question": s["question"], "must": s["must"]} for m in ["DF804", "DF904"]],
        negative=[{"model": m, "question": s["question"], "exclude_entry_id": new_id} for m in ["DF504", "DF404G2"]],
        dedup_review_related=s["dedup"],
        lifecycle="审核候选，未在产品索引中，待检索集成和验收",
    )
    new_records.append(record)

corrections = []
page_90 = " ".join(PDF[89].get_text().split())
old_actual = [("051", "第1、2、10项", "第1、2、9项", ["9 Болт, соединяющий двигатель с рамой трактора"]),
              ("052", "第3至5、11项", "第3至5、10项", ["10 Болт, соединяющий задний мост с подъемником"]),
              ("053", "第12、13项", "第11、12项", ["11 Гайки цилиндра рулевого управления", "12 Болт, соединяющее рулевое колесо с рулевым валом"]),
              ("054", "第14项", "第13项", ["13 Болт, соединяющая передняя и задняя маятниковая опора"])]
for suffix, older, current, evidence in old_actual:
    item = next(row for row in ENTRIES if row["entry_id"] == "KB-DONGFENG-DF804-DF904-RU-" + suffix)
    assert older in item["locator"] and all(t in page_90 for t in evidence)
    corrections.append(dict(entry_id=item["entry_id"], old_locator=item["locator"],
                            new_locator=item["locator"].replace(older, current), body_change=False,
                            source_page=90, printed_page=81, verified_location=SOURCE_URL + "#page=90"))
assert len(new_records) == len({row["entry_id"] for row in new_records})
(HERE / "candidates.jsonl").write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in new_records))
(HERE / "existing-locator-corrections.json").write_text(json.dumps(corrections, ensure_ascii=False, indent=2) + "\n")
direction = {correct["old_locator"].split("表11-2")[1]: correct["new_locator"].split("表11-2")[1] for correct in corrections}
old_register = SOURCE["verified_pdf_pages"]["90"]
new_register = re.sub(r"表11-2([^；]+)", lambda match: "表11-2" + direction.get(match[1], match[1]), old_register)
assert old_register != new_register and all("表11-2" + value in new_register for value in direction.values())
(HERE / "source-register-locator-correction.json").write_text(
    json.dumps(dict(source_id=SOURCE_ID, physical_page=90, old_verified_text=old_register, verified_text=new_register,
                    source_record_path=SOURCE["path"], update_note="同步更正来源记录中第90页行，并重算其sha256与bytes。"),
               ensure_ascii=False, indent=2) + "\n")

card_sections = []
for row in new_records:
    loc = row["locator"]
    hrefs = " ".join(f'[物理第{x["physical_page"]}页]({x["href"]})' for x in row["source_pages"])
    card_sections.append(
        f'## {row["entry_id"]}｜{row["title"]}\n\n'
        f'- 手册要点：{row["body"]}\n'
        f'- 图表查值：{row["lookup"]}｜{row["body"]}\n'
        f'- 适用范围：{row["scope_boundary"]}\n'
        f'- 依据 {SOURCE_ID}，{loc}。{hrefs}\n'
    )
(HERE / "candidate-cards.md").write_text("# 东风 DF804 与 DF904 原厂手册待验收知识卡\n\n" + "\n".join(card_sections))
mapped = {x["source_id"] for x in FAMILY}
receipt = {
    "source_id": SOURCE_ID, "source_url": SOURCE_URL, "manual_sha256": MANUAL_SHA256,
    "models": ["DF804", "DF904"], "manual_pages": PDF.page_count, "same_family_rows_compared": len(FAMILY),
    "same_family_source_ids": sorted(mapped),
    "rows": len(new_records), "locator_corrections": len(corrections),
    "unique_source_pages": sorted({x["physical_page"] for r in new_records for x in r["source_pages"]}),
    "positive_fixtures": sum(len(r["positive"]) for r in new_records),
    "negative_fixtures": sum(len(r["negative"]) for r in new_records),
    "count_as_ingested": 0,
    "repo_head": subprocess.check_output(["git", "-C", str(REPO), "rev-parse", "HEAD"], text=True).strip(),
    "dedup": "按同型号跨分册核对现有条目、表格、部位、数值和控制条件。压缩同一选件表同一总成的型号/数量，不逐行凑数。DF504/DF554 俄文版章节存在相近文字，前后桥数值和图号不保证同一版，多机型独立证据须另立分册。",
}
(HERE / "receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
print(json.dumps(receipt, ensure_ascii=False, indent=2))
