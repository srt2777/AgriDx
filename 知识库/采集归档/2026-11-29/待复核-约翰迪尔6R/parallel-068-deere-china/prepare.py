import hashlib
import json
import re
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
BASE = ROOT / 'development-knowledge-wave9-20261129'
INDEX = BASE / '知识库/整理后的知识库/农用拖拉机知识库'
MANUAL = ROOT / 'deere-expansion/china-working/OML227172.pdf'
TOC = MANUAL.parent / 'corpus/oml227172.json'
SOURCE_ID = 'SRC-JD-6R2304-OML227172-E6-CN'
VIEWER = 'https://techinfo-omview.apps-prod-vpn.us.e06.c01.johndeerecloud.com/omview/oml227172'
MODEL = '6R-2304'
PREFIX = 'KB-JD-6R2304-E6-R068-'
SCOPE = '仅适用约翰迪尔（天津）6R-2304 中国版 OML227172 E6，厂家目录的起始序列号为000001，按整机铭牌、随机手册及实际配置核对。'
source = next(s for s in json.loads((INDEX / 'sources.json').read_text()) if s['source_id'] == SOURCE_ID)
pdf_hash = hashlib.sha256(MANUAL.read_bytes()).hexdigest()
assert pdf_hash == source['manual_sha256']
pdf = pymupdf.open(MANUAL)
assert len(pdf) == source['manual_pdf_pages']
baseline = {row['entry_id']: row for row in map(json.loads, (INDEX / 'entries.jsonl').read_text().splitlines())}
covered = {
    eid: row['title'] for eid, row in baseline.items()
    if row.get('source_id') == SOURCE_ID
    or MODEL in row.get('models', [])
    or row.get('model') == MODEL
    or any(e.get('source_id') == SOURCE_ID or MODEL in e.get('models', []) for e in row.get('edition_evidence', []))
}
catalog = json.loads(TOC.read_text())['publication']
chapters = {b['id']: (s['label'], b) for s in catalog['sections'] for b in s['blocks']}
hierarchy = {c['id']: {p['id'] for p in c['parts']} for c in json.loads((INDEX / 'hierarchy.json').read_text())['components']}
rows = []
patches = []
provenance = {}

def source_page(number, chapter, anchors):
    section, block = chapters[chapter]
    raw = pdf[number - 1].get_text()
    normalized = ' '.join(raw.split())
    printed = re.findall(r'\b' + re.escape(section) + r'-\d+\b', raw)[-1]
    for anchor in anchors:
        assert re.sub(r'\s+', '', anchor) in re.sub(r'\s+', '', normalized), (number, anchor)
    p = {
        'physical_page': number, 'printed_page': printed, 'locator': block['head'].strip(),
        'chapter_id': chapter, 'href': f'{VIEWER}/{chapter}',
        'official_html': f"{catalog['baseref']}{block['ref']}",
        'sha256_text': hashlib.sha256(normalized.encode('utf-8')).hexdigest(),
        'verification_anchors': anchors,
    }
    provenance[chapter] = p['official_html']
    return p

def add(suffix, title, scope, body, question, must, component, part_ids, pages, related=(), wrong='7M-2304',
        entry_type='操作/维护知识'):
    eid = PREFIX + suffix
    assert eid not in baseline
    assert set(part_ids) <= hierarchy[component]
    assert all(r in baseline for r in related)
    assert all(term in body for term in must), (eid, must)
    evidence = [source_page(*page) for page in pages]
    rows.append({
        'entry_id': eid, 'brand': '约翰迪尔', 'model': MODEL, 'models': [MODEL], 'title': title,
        'entry_type': entry_type, 'source_id': SOURCE_ID, 'knowledge_path': source['knowledge_path'],
        'scope_boundary': f'{SCOPE} {scope}', 'status': '选页原厂 PDF 的图表及文字核验。',
        'locator': '；'.join(f"PDF物理第{p['physical_page']}页，印刷第{p['printed_page']}页，{p['locator']}" for p in evidence),
        'source_pages': evidence, 'original_pdf_sha256': pdf_hash, 'body': body,
        'components': [{'component_id': component, 'part_ids': part_ids}],
        'positive': [{'model': MODEL, 'question': question, 'must': must}],
        'negative': [{'model': wrong, 'question': question, 'exclude_entry_id': eid}],
        'dedup_review_related': list(related), 'lifecycle': '审核候选，等待产品索引和检索验收',
    })

def extend(eid, scope, body, question, must, pages):
    assert eid in baseline and eid not in covered and all(term in body for term in must)
    evidence = [source_page(*page) for page in pages]
    patches.append({
        'target_entry_id': eid, 'target_title': baseline[eid]['title'],
        'operation': 'append_edition_evidence', 'new_entries_delta': 0,
        'edition_evidence': {
            'source_id': SOURCE_ID, 'models': [MODEL], 'scope_boundary': f'{SCOPE} {scope}',
            'summary': body, 'locator': '；'.join(f"PDF物理第{p['physical_page']}页，印刷第{p['printed_page']}页" for p in evidence),
            'href': evidence[0]['href'],
        },
        'source_pages': evidence, 'original_pdf_sha256': pdf_hash,
        'positive': {'model': MODEL, 'question': question, 'must': must},
    })

add('FRONT-WHEEL-10', '十孔前轮的内外两组螺栓按图 A、B 区分', '限图 LX315092 的前轮驱动桥十螺栓圈布局。',
    '前轮驱动桥采用图示十螺栓圈时，图 LX315092 的 A 组紧固至 480 N·m，B 组紧固至 265 N·m。先用箭头核对所对应的内外圈。',
    '前驱桥的十孔前轮两圈螺栓扭矩各是多少？', ['480 N·m', '265 N·m'], 'chassis', ['wheel-fastener'],
    [(325, '09001faa8548de5f', ['LX315092', '480 牛米', '265 牛米'])])
add('REAR-FLANGE-WHEEL', '法兰后轴十孔华夫轮辋的轮栓扭矩按螺栓颜色区分', '限图 LX315167 的法兰轴、十螺栓圈及华夫轮辋组合。',
    '在这种后轮上，图 LX315167 的 A 组是 600 N·m。B 组金色螺栓为 280 N·m，灰色或蓝灰色螺栓为 265 N·m。先确认实车轮辋形式与螺栓外观。',
    '十孔华夫后轮，外圈金色和灰色螺栓该拧多少？', ['600 N·m', '280 N·m', '265 N·m'], 'chassis', ['wheel-fastener', 'wheel-rim'],
    [(325,'09001faa853464b4',['LX315167','金色螺栓280','灰色/蓝灰色螺栓265'])],
    ['KB-JD-6M-OMAL235255-H1-MT-005'])
add('TRAILER-RAIL', '原厂拖车悬挂架导轨至 PTO 壳体的紧固扭矩', '仅原厂安装的拖车悬挂架且固定螺钉为灰色或灰蓝色。',
    '图 LX234630 标识导轨与动力输出轴壳体的固定点，灰色或灰蓝色固定螺钉为 475 N·m。改装拖车悬挂架须按相应安装说明查询扭矩。',
    '原厂拖车悬挂架的导轨螺钉拧到多少？后装的也用这个值吗？', ['475 N·m', '相应安装说明'], 'chassis', [],
    [(326,'09001faa849cf180',['LX234630','475 牛米','出厂安装'])],
    ['KB-CNOM-R017-002'])
add('HITCH-WEAR', '拖车悬挂架销和接收器孔按类别判定磨损极限', '按图 LX1050828 与 LX1050829 匹配销、接收器孔和实际类别。',
    '2 类销标称 31.5 mm，最小直径 29.5 mm，2 类接收器孔标称 33.0 mm，最大允许 35.0 mm。3 类销标称 40.0 mm，最小直径 37.5 mm，3 类接收器孔标称 41.0 mm，最大允许 43.0 mm。顶部和底部接收器孔均沿行驶方向测量椭圆孔径。达到或超过磨损极限的零件更换。',
    '牵引销磨细、销孔磨椭圆，2 类与 3 类的报废尺寸各是多少？', ['29.5 mm', '35.0 mm', '37.5 mm', '43.0 mm', '沿行驶方向'], 'chassis', ['drawbar'],
    [(330,'09001faa849cf19b',['29.5 毫米','37.5 毫米','35.0毫米','43.0毫米','行驶的方向上测量'])],
    ['KB-JD-6M-20261013-054','KB-CNOM-R017-002'])
add('CAB-ACTIVE-CARBON', '驾驶室活性炭滤芯的更换周期与清洁限制', '只适用于配备或改装活性炭滤芯的驾驶室。',
    '活性炭滤芯每 750 小时或最迟每年更换一次，以先到者为准。活性炭滤芯只能更换，不可清洁后复用。标准滤芯与活性炭滤芯的总成和保养期限应按随机手册分别核对。',
    '驾驶室加装活性炭滤芯后多久换一次，能吹干净接着用吗？', ['750 小时', '最迟每年', '不可清洁'], 'cab', ['cab-filter'],
    [(335,'09001faa84f2b412',['750 个工作小时','最迟每年一次','只能更换成新滤清器'])],
    ['KB-JD-6M-20261013-024','KB-JD-6M-20261013-065'])
add('COOLANT-DRAIN-TORQUE', '散热器放液塞与六缸发动机放液螺钉扭矩', '限图示六缸发动机冷却系统，冷却并按手册泄压后操作。',
    '散热器放液塞 C 的紧固扭矩为 4～5 N·m。六缸发动机放液螺钉 D 装新的 O 形圈后，紧固至 45 N·m。高温、带压力时不可开膨胀水箱盖。',
    '换防冻液时散热器放液塞和发动机放液螺钉分别拧多少？', ['4～5 N·m', '45 N·m', 'O 形圈'], 'cooling', ['radiator', 'engine-coolant'],
    [(335,'09001faa8534985c',['排放塞','4 — 5 牛米','仅适用于6 缸发动机']),
     (336,'09001faa8534985c',['45 牛米','排放螺钉到发动机'])],
    ['KB-CNOM-R006-004','KB-CNOM-R006-006'])
add('AXLE-755-OIL', '755（M60HD）悬挂前驱桥壳体的换油周期与液位', '限实车为 755（M60HD）悬挂前轮驱动车桥壳体。本条以车型页确认桥型。',
    '桥壳第一次在 100 小时、第二次在 1500 小时换油，此后 1500 小时或 2 年，以先到者为准。使用指定变速箱/液压油，车型页给出的桥壳容量为 10 L；实际以加油孔边缘为准。换密封圈后放油螺钉紧到 90 N·m。该容量对应桥壳。',
    '前桥是 755 的，桥壳多少小时换油，加几升，放油螺钉多少扭矩？', ['100 小时','1500 小时','2 年','10 L','90 N·m'],
    'chassis', ['front-axle'],
    [(341,'09001faa849cf1ad',['第一个100','第一个1500','1500 小时','90 N m','加油口孔']),
     (357,'09001faa85a55692',['755（M60HD）','车桥壳体（悬挂车桥）','10'])],
    ['KB-JD-6M-OMAL235255-H1-MT-008'])
add('AXLE-755-BRAKED-FINAL', '755 前桥带制动轮端的换油液位和容量', '仅配备带制动器的 755 前轮驱动车桥最终传动，按图 LX1045674、LX1057419 核对。',
    '放油时使轮端螺钉 A 到最低处；加油转轮 90°，把油位线 B 转至水平，再加注至螺钉孔口齐平。车型页给出每侧 2.5 L。螺钉换新 O 形圈后为 90 N·m；热油操作注意原厂防烫要求。',
    '前桥 755 带刹车，左右轮边各换多少油，放油孔转到哪看液位？', ['90°','每侧 2.5 L','90 N·m','齐平'],
    'transmission', ['axle-final-drive'],
    [(340,'09001faa84bfdce9',['LX1045674','LX1057419','90°','90 N m']),
     (358,'09001faa85a55692',['每侧的最终传动（带制动器）','2.5'])],
    ['KB-JD-6M-OMAL235255-H1-MT-010'])
add('TRANS-DUAL-FILTER', '传动和液压双滤清器的同步更换时点及油位复查', '限实车装有原册图示两只变速箱/液压油滤清器。',
    '首个 100 小时、首个 750 小时各更换一次，之后每 750 小时更换。两只滤清器同时更换，给新滤清器密封环润滑，短时运转并操作若干液压功能后停机，等 10～15 分钟再读油位观察窗，应位于两条标记之间。',
    '变速箱油滤和液压滤分别换还是一起换，首换和复查油位怎么安排？', ['100 小时','首个 750 小时','同时更换','10～15 分钟'],
    'hydraulics', ['hydraulic-filter'],
    [(342,'09001faa84e52395',['两个滤清器必须同时更换','第一个100','第一个750','10 至15 分钟'])],
    ['KB-JD-6M-OMAL235255-H1-MT-017','KB-JD-7M-OMAL249107-100001-CN-038'])
add('HYDRAULIC-PUMP-MY', '核对 MY23.5 前后版本的额定液压泵流量', '按出厂版本和液压泵实装配置核对 MY23.5 前后；手册未在该表给出 MY23.5 边界机的可套用 PIN。',
    '原厂技术规格表给出额定转速下的液压泵交付率：MY23.5 之前版本 160 L/min，MY23.5 之后版本 195 L/min。表列泵排量 85 cm³，这个数字的单位和用途不同于每分钟流量。',
    '6R-2304 的液压泵究竟是160还是195升每分钟？', ['160 L/min','195 L/min','85 cm³'],
    'hydraulics', ['hydraulic-pump'],
    [(357,'0000000005039924',['160（42.3）（MY23.5','195（51.5）（MY23.5','85（6.19）'])])
add('AUX-HYDRAULIC-DRAW', '平地和缓坡的液压外取油量按辅助油箱分列', '实车油位观察窗在最高标记，区分是否装辅助液压油箱。不用于判定坡地作业安全。',
    '拖拉机停在水平位置时，原厂最大抽油量为不带辅助箱 32 L、带辅助箱 80 L。坡度不超过 3° 且低于 3 km/h 时，两种配置同为对应的 32 L 和 80 L。坡度不超过 18° 且低于 8 km/h 的表行，两种配置均为 10 L。以上是外取油量，随姿态和液压油箱配置变化。',
    '拖拉机接液压农具，平地和坡地有无辅助液压油箱各能借多少油？', ['32 L','80 L','18°','10 L'],
    'hydraulics', ['hydraulic-oil-reservoir'],
    [(358,'09001faa85496ea9',['32.0','18°','10.0','带辅助液压油箱','最高'])])
add('PTO-ENGINE-RPM', '540、540E、1000 动力输出轴对应的发动机转速', '限实车具备表列相应 PTO 档和输出轴，匹配农具额定转速。数据用于核对仪表和档位。',
    '原厂表把 PTO 540 与 1000 档的额定发动机转速都列为 1950 r/min，540E 档列为 1721 r/min。PTO 标称转速对应输出轴，以上转速对应发动机。',
    '后动力输出轴换成540E时发动机多少转，和540、1000档有什么差别？', ['1950 r/min','1721 r/min','输出轴'],
    'pto', ['pto-shaft'], [(357,'0000000005039924',['1950','1721','540E'])])
add('AC-REFRIGERANT', '核对原厂车载空调的制冷剂型号与充注质量', '仅该版原装 R-134a 系统，先核对实车制冷剂铭牌。冷媒作业应由有相应设备的人员完成。',
    '技术规格表在空调系统列 R-134a，额定充注质量为 1225～1275 g。单位是质量；按实车铭牌以及正规回收和称重设备操作。',
    '正常原装空调加哪种制冷剂，原厂标注多少克？', ['R-134a','1225～1275 g'],
    'cab', ['air-conditioning-system'], [(358,'09001faa85a55692',['R-134a','1225-1275'])])
add('HITCH-LIFT-LOAD', '三点悬挂最大提升力与全升程持续提升力的区别', '仅原装后固定式 III 类三点悬挂，测点须与规格相同，实车应用还要核对农具、轴荷和配重条件。',
    '厂表在连接点列最大提升力 10400 kg，仅在一小段行程达到；连接点处全行程持续提升力为 7400 kg，连接点后 610 mm 的持续提升力为 7000 kg。制造公差或具体条件可能使表值偏差 5%。',
    '后悬挂写着能举10吨，接合点后610毫米还能一直举多重？', ['10400 kg','7400 kg','7000 kg','610 mm'],
    'hydraulics', ['hitch-linkage'], [(357,'0000000005039924',['10 400','7400','7000','610 毫米','5%'])])

extend('KB-JD-6M-20261013-049', '限液压系统软管，按原厂停机与液压安全程序实施。',
    '至少每年查软管有无渗漏、扭结、破口、摩擦、鼓包、腐蚀或织物裸露。有磨损或损坏的软管立即更换。',
    '液压软管鼓包或露出编织层要等到下次保养再换吗？', ['至少每年','立即更换'],
    [(329,'09001faa849cf191',['至少一年一次','织物裸露','立即更换'])])
extend('KB-JD-7M-OMAL249107-100001-CN-018', '限原厂配有并实际启用相应选择控制阀的机器。',
    '先核对 SCV 锁止时间设置。原表要求 SCV 操纵杆从锁止位置释放至中立位置应少于 0.8 秒。',
    '遥控阀锁止立刻退出，松手回中位要控制多久？', ['0.8 秒'],
    [(348,'09001faa849cf1bb',['锁止时间设置不正确','不到0.8 秒钟'])])
extend('KB-JD-7M-OMAL249107-100001-CN-004', '仅实装 AutoPowr/IVT，且进油滤网与图 LX1053398 一致。',
    '进油滤网区域的 A 排放螺钉是 50 N·m，两只 C 螺钉是 37 N·m，三只 F 螺钉是 18 N·m。装回前更换并润滑密封圈；短时运行并操作液压功能，停机 10～15 分钟后查油位。',
    '换传动液压油时两块吸油滤网和进油管的几个螺钉分别拧多少？', ['50 N·m','37 N·m','18 N·m'],
    [(343,'09001faa84f2b414',['LX1053398','50 N·m','37 N·m','18 N·m','10 至15 分钟'])])
extend('KB-JD-7M-OMAL249107-100001-CN-002', '仅有原册所示电动液压油泵。',
    '首个 100 小时和首个 750 小时各换一次，以后每 750 小时换；每次更换传动液压油滤清器也须更换泵油。容量 0.7 L。换新密封圈后放油螺钉 25 N·m，滤壳 30 N·m。',
    '换液压油滤时备用电动泵要不要同时换油，怎么核对容量和扭矩？', ['0.7 L','25 N·m','30 N·m'],
    [(341,'09001faa85345bb7',['电动液压油泵换油','第一个100','第一个750','0.7 升','25']),
     (342,'09001faa85345bb7',['壳体紧固至30 牛米'])])
extend('KB-JD-7M-OMAL249107-100001-CN-010', '限原厂故障表所述整套液压系统不响应。',
    '故障表要求查两条路径：液压油不足时纠正油位；电路开路时检查保险丝。',
    '整车液压突然不动作，是先查保险丝还是先看油位？', ['油位','保险丝'],
    [(347,'09001faa849cf1ba',['液压系统不能工作','系统中液压油不足','电路开路','检查保险丝'])])
extend('KB-JD-7M-OMAL249107-100001-CN-011', '限液压滤清器阻塞或旁路报警。',
    '液压滤清器堵塞可以触发阻塞或旁路报警，该表给出的处置为更换滤清器。',
    '液压滤一直提示阻塞和旁路，是手动复位还是应该换滤？', ['旁路报警','更换滤清器'],
    [(347,'09001faa849cf1ba',['滤清器阻塞/旁路绕过报警激活','滤清器堵塞','更换过滤器'])])

# Numeric values can recur in distinct wheel, gearbox, and axle configurations.
# Reject repeated titles, questions, candidate identifiers, and full statements.
for field in ('entry_id', 'title', 'body'):
    assert len({row[field] for row in rows}) == len(rows), field
assert len({r['positive'][0]['question'] for r in rows}) == len(rows)
assert not ({r['title'] for r in rows} & {r['title'] for r in baseline.values()})

(HERE / 'candidates.jsonl').write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows))
(HERE / 'edition-evidence-candidates.jsonl').write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in patches))
(HERE / 'baseline-and-source-audit.json').write_text(json.dumps({
    'product_checked': str(BASE.name), 'product_entry_count': len(baseline),
    'product_entries_already_covering_6R2304': covered,
    'same_source_baseline_count_including_edition_evidence': len(covered),
    'candidate_count': len(rows), 'edition_evidence_patches_count': len(patches),
    'original_title': source['title'], 'original_pdf_bytes': MANUAL.stat().st_size,
    'original_pdf_sha256': pdf_hash, 'original_pdf_pages': len(pdf),
    'page_hash_algorithm': 'SHA256 of PyMuPDF get_text() joined by single spaces and encoded as UTF-8',
    'official_chapters': provenance,
}, ensure_ascii=False, indent=2) + '\n')
print(f'{len(rows)} distinct candidates + {len(patches)} edition evidence updates from {len(covered)} baseline entries')
