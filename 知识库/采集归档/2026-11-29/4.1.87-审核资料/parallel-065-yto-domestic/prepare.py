from pathlib import Path
import hashlib
import json
import re
import subprocess
import pymupdf

root = Path(__file__).resolve().parents[1]
repo = root / "development-knowledge-wave8-main-20261129"
registry = repo / "知识库/整理后的知识库/农用拖拉机知识库"
base = subprocess.check_output(["git", "-C", str(repo), "rev-parse", "HEAD"], text=True).strip()
book = next(x for x in json.loads((root/"review-run-20261122/domestic-manual-review-queue.json").read_text())["books"] if x["source_id"] == "SRC-YTO-LN2104-OM2018")
manual = Path(book["manual_path"])
pdf = pymupdf.open(manual)
assert hashlib.sha256(manual.read_bytes()).hexdigest() == book["manual_sha256"]
all_rows = [json.loads(l) for l in (registry/"entries.jsonl").read_text().splitlines()]
matching = [r for r in all_rows if r["source_id"] == book["source_id"] or "LN2104" in r.get("models", []) or any(v["source_id"] == book["source_id"] or "LN2104" in v.get("models", []) for v in r.get("edition_evidence", []))]
paths = sorted({r["knowledge_path"] for r in matching})
cards = "\n".join((repo / p).read_text() for p in paths)
parts = {g["id"]: {p["id"] for p in g["parts"]} for g in json.loads((registry/"hierarchy.json").read_text())["components"]}

def unite(text):
    return re.sub(r"\s+", "", text)

def row(key, title, pages, locator, summary, scope, hierarchy, cues, duplicate_pattern, question, must, adjacent, note=None):
    for p, exacts in zip(pages,cues,strict=True):
        original = unite(pdf[p-1].get_text())
        assert all(unite(e) in original for e in exacts), (p, exacts)
    definitions = json.loads((registry/"hierarchy.json").read_text())["components"]
    for component, linked in hierarchy.items():
        by_id = {p["id"]: p for g in definitions if g["id"] == component for p in g["parts"]}
        assert set(linked) <= parts[component], (component,linked)
        assert all(any(term in summary for term in by_id[part]["evidence_terms"]) for part in linked), hierarchy
    for known_id in adjacent:
        assert any(x["entry_id"] == known_id for x in matching), known_id
    assert not re.search(duplicate_pattern, cards), duplicate_pattern
    return {
        "candidate_id": f"KB-YTO-LN2104-OM2018-D065-{key}", "entry_type": "操作/维护知识" if key in {"01", "02", "09"} else "维护/故障知识",
        "title": title, "source_id": book["source_id"], "brand": "东方红", "models": book["models"],
        "locator": locator, "proof": {
            "pages": pages, "url": [book["url"] + f"#page={p}" for p in pages],
            "text_sha256": [hashlib.sha256(pdf[p-1].get_text().encode()).hexdigest() for p in pages],
        },
        "summary": summary, "scope_boundary": scope,
        "hierarchy": [{"component_id": c, "part_ids": ps} for c, ps in hierarchy.items()],
        "adjacent_existing_ids": adjacent, "question": question, "expected_terms": must, 
        "wrong_model_example": "LF1504", "note": note,
    }

P = "KB-YTO-LN2104-OM2018-"
rows = [
    row("01","前驱动桥主销油杯和前桥十字轴的加脂周期",[59],
        "PDF物理第59页，印刷第53页，第五章第21项、图5-23",
        "原册规定，前驱动桥主销的润滑油杯每侧两只，每年至少加注两次润滑脂；前桥十字轴（前桥万向节）也每年至少加注两次。十字轴位置按图5-23和实车确认。两项均与中央摆销的60小时保养分开。",
        "仅限本册东方红LN2104及与原图匹配的前驱动桥。原文的主销油杯图号指向不一致，按本册第21项确认数量并通过实车辨识油杯。",
        {"steering":["steering-pins"],"chassis":["front-axle-u-joint"]},
        [["前驱动桥每侧有两个油杯","十字轴处每年应至少加注两次"]],r"十字轴.{0,25}每年|主销油杯.{0,25}至少",
        "LN2104前桥主销油杯和十字轴每年分别至少打几次润滑脂？",["每侧两只","每年至少","十字轴"],[P+"MT-015", P+"MT-017"],
        "原册段落引用图5-28，但该图实际为物理第61页燃油滤清器，未据此定位主销油杯。"),
    row("02","节温器开启与水箱冷却液循环及失灵复核",[61],
        "PDF物理第61页，印刷第55页，第五章第29项冷却系统保养",
        "原册将达到75℃以上作为节温器允许冷却液流经水箱（散热器）的温度条件。怀疑节温器失灵时，由有经验人员按冷却系统规程进一步检查；单次水温或水箱进水状态不能直接确定失灵。",
        "仅限本册说明的LN2104冷却系统。75℃是手册关于水箱循环的条件，不能当作水温报警阈值，也不能用来判断其他发动机节温器。",
        {"cooling":["thermostat","radiator"]},[["只有温度达到75°C以上","冷却系统流经水箱","若怀疑节温器失灵"]],
        r"节温器.{0,50}75|75.{0,30}节温器","LN2104节温器在多少度以上才让冷却液流经水箱？",["75","节温器","水箱"],[P+"046",P+"MT-008"]),
    row("03","只缺前进或倒退一个方向与两个方向全失的排查区别",[65,66],
        "PDF物理第65、66页，印刷第59、60页，表6-2第1项和跨页第2项",
        "仅一个方向无挡，原表列该方向电磁阀故障及相应F挡或R挡变速箱离合器打滑；后者先核对低压润滑系统压力，再确认摩擦片状态。前进倒退同时无挡，应查供两向离合器的低压齿轮泵、换向开关和线路，并排查低压润滑管路故障。",
        "仅限本册LN2104装用表6-2所述前进／倒退电磁阀与离合器的配置。按手册核实实际换向结构，未确认故障前不得凭单一症状直接换件。",
        {"transmission":["transmission-clutch"],"electrical":["wiring"]},
        [["前进挡或倒退挡电磁阀损坏","同时无前进挡和倒退挡","尤其是换向开关"],["低压润滑系统管路故障"]],
        r"同时无前进|前进倒退同时无挡|两向离合器的低压齿轮泵",
        "东方红LN2104只有倒挡没有前进挡，跟前进和倒退都没有的检查方向有什么不同？",["电磁阀","离合器","齿轮泵","换向开关","管路"],[P+"016",P+"018",P+"038"]),
    row("04","前驱动桥噪声大时按中央传动、差速器和最终传动分查",[67],
        "PDF物理第67页，印刷第61页，表6-4第3项",
        "前部行走系噪声大时，原表列出前中央传动齿轮接触印痕不良与轴承间隙过大或损坏、差速器轴磨损或咬死、行星齿轮或垫片磨损，以及前桥最终传动齿轮副啮合不良。先定位响声来源；由检修人员复测印痕、间隙和损伤，再决定调整或更换。",
        "仅限本册LN2104匹配的前驱动桥及表6-4工况。表6-3的后桥中央传动与前桥故障不得混用。",
        {"chassis":["front-axle"],"transmission":["axle-final-drive"]},
        [["前中央传动齿轮啮合印痕不好","中央传动轴承间隙过大或损坏","最终传动齿轮副啮合不好"]],
        r"前中央传动齿轮.{0,20}印痕|前部行走系噪声","LN2104确认是前桥异响，差速器以外还查哪些零件？",["印痕","轴承","最终传动"],[P+"022",P+"024",P+"028"]),
    row("05","失去液压辅助后也无法人力转向时如何分查油路与内部阀件",[68],
        "PDF物理第68页，印刷第62页，表6-5第5项",
        "原表将液压转向器的转子与定子间隙过大、转向油缸活塞密封差、油面不足与管路进气、单向阀损坏及油缸安全阀损坏或卡滞列为候选。先停止作业并排查供油、进气；确认故障后再由检修人员处理转向器与油缸部件。",
        "仅限本册LN2104的全液压转向配置及无人力转向症状。禁止带故障行驶，不依据原表尝试调压。",
        {"steering":["steering-gear","steering-cylinder","steering-valve"]},
        [["无人力转向","转子与定子间隙过大","油缸活塞密封性太差","油缸安全阀损坏或卡滞"]],
        r"无人力转向|失去人力转向|转子与定子间隙过大",
        "LN2104失去动力后，方向盘也完全不能人力转向，手册列了哪些可能原因？",["转子","油缸","单向阀","进气"],[P+"029",P+"031",P+"062"]),
    row("06","蓄电池容量不足伴充电液发褐时，核对过充、长时间起动和固定状态",[70],
        "PDF物理第70页，印刷第62页，表6-10第2项",
        "原表列出起动机接通时间过长、补充充电电流太大或时间过长、蓄电池固定不牢而受振三个分支。应核对起动及充电记录是否符合配套蓄电池规定，检查蓄电池托架与固定。过充可能使极板翘曲或活性物质脱落。",
        "原表适用于能按厂家规定观察电解液的构造。本册另称实装蓄电池为免维护型，密封或免维护电池不可开盖核实电解液颜色；以匹配的蓄电池说明为准。",
        {"electrical":["battery","starter"]},
        [["电解液中有褐色物质","起动机长时间接通","活性物质脱落","极板受到剧烈振动"]],
        r"褐色物质|充电液发褐|电解液.{0,12}发褐","LN2104蓄电池充不满，原厂手册说如果充电液发褐，可能跟哪些因素有关？",["充电","固定","起动"],[P+"040",P+"MT-022"],
        "物理第68、70页均印62，引用必须同时写物理页和表号。"),
    row("07","蓄电池外壳破裂时区分通气堵塞、电路急剧放电与固定失效",[70],
        "PDF物理第70页，印刷第62页，表6-10第3项",
        "原表将电池通气孔堵塞导致压力升高、急剧放电造成电解液温度与气体快速膨胀、固定不牢引起振动列为候选。发现外壳破裂须停止继续充放电，交检修人员核对线路短路、通气结构及托架与减振垫。",
        "仅作原册故障表线索；不打开、修补或继续使用破损电池，密封电池的通气结构按配套电池规定核查。",
        {"electrical":["battery","wiring"]},
        [["蓄电池外壳破裂","通气孔堵塞","电解液温度急骤升高","蓄电池底部垫上减振垫"]],
        r"蓄电池外壳破裂|电瓶外壳破裂|蓄电池底部.{0,12}减振垫","LN2104电瓶外壳裂了，手册有哪些原因，跟托架松动有关系吗？",["通气孔","急剧放电","减振垫"],[P+"040",P+"MT-022"]),
    row("08","行驶制动储液罐低液位红灯点亮后的排查与复核",[55],
        "PDF物理第55页，印刷第49页，第五章第2项、图5-3",
        "本册把该回路红色报警灯点亮与行驶制动储液罐液面低于下限对应。安全停机后应查明并处理漏点，确认油品规格，补液后核对油面应达到罐体的最高标记线。若制动表现异常，须完成专业检修和复核后再使用。",
        "只用于已通过仪表图和回路确认的行驶制动液位红灯。不能以此解释其他红色警告灯，也不能用补液代替排漏。",
        {"brakes":["brake-reservoir"]},
        [["红色报警灯亮","行驶制动器油箱油面低于下限","油箱油面应达到最高标记线"]],
        r"制动.{0,18}液位.{0,8}红灯|红色报警灯亮.{0,25}制动",
        "东方红LN2104确认是行驶制动储液罐低液位红灯亮，补完应看哪条刻线，还要检查什么？",["漏","最高标记线","低于下限"],[P+"MT-023",P+"MT-024",P+"025",P+"015"]),
    row("09","动力输出轴壳体螺栓的拧紧力矩",[73],
        "PDF物理第73页，印刷第65页，附录二表7-2 动力输出轴壳体螺栓行",
        "表7-2列动力输出轴壳体螺栓为M14×1.5，拧紧力矩220 N·m。按动力输出轴壳体安装部位及螺纹实测核对后使用。相邻最终传动壳体连接螺母规格和力矩不同，不能套用。",
        "仅限本册附录所列LN2104的原装动力输出轴壳体与相同规格螺栓。动力输出系统必须停机隔离后由合格人员检修。",
        {"pto":["pto-shaft"]},[["动力输出轴壳体螺栓","M14×1.5","220"]],
        r"动力输出轴壳体螺栓.{0,28}220|220.{0,16}动力输出轴壳体",
        "LN2104动力输出轴壳体上的M14×1.5螺栓手册要用多少牛米？",["M14×1.5","220","动力输出轴壳体"],[P+"MT-025",P+"MT-027"]),
]
packet = {"base_commit":base,"manual":{"source_id":book["source_id"],"title":"东方红-LN2104拖拉机使用保养说明书","sha256":book["manual_sha256"],"url":book["url"],"pages":len(pdf),"local_path":str(manual.relative_to(root)),"identity":"前言落款2018年2月；原件未见独立版次编号。以封面及当前来源登记为准。"},
"deduplication": {"matching_rows":len(matching),"edition_views_matching":sum(1 for r in matching for v in r.get("edition_evidence",[]) if v["source_id"]==book["source_id"] or "LN2104" in v.get("models",[])),"examined_cards":paths,"method":"按来源及适用型号收集当前主条目与分册视图。核对正文关键词及相邻已收录手册知识，保持原有编号。"}, "entries":rows}
Path(__file__).with_name("ln2104-candidates.json").write_text(json.dumps(packet,ensure_ascii=False,indent=2)+"\n")
print(base, len(matching), len(paths),len(rows))
