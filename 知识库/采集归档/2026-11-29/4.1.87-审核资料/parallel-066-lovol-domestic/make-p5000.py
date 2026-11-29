from pathlib import Path
import hashlib
import json
import re
import subprocess

batch = Path(__file__).resolve().parent
workspace = batch.parent
repo = workspace / 'development-knowledge-wave8-main-20261129'
kb = next(repo.glob('知识库/**/农用拖拉机知识库/entries.jsonl')).parent
pdf = workspace / 'domestic-priority/manual-batch-audit/bulk-sources/lovol-yto-originals/lovol-p5000-training.pdf'
digest = lambda file: hashlib.sha256(file.read_bytes()).hexdigest()
source = 'SRC-LV-P5000-TRAINING'
registry = next(s for s in json.loads((kb / 'sources.json').read_text()) if s['source_id'] == source)
assert registry['sha256'] == digest(pdf) and registry['bytes'] == pdf.stat().st_size
rows = [json.loads(line) for line in (kb / 'entries.jsonl').read_text().splitlines() if line]
related = [row for row in rows if row['source_id'] == source or any(
    view.get('source_id') == source or 'P5000' in view.get('models', [])
    for view in row.get('edition_evidence', []))]
by_id = {row['entry_id']: row for row in rows}
cards = {row['knowledge_path']: (repo / row['knowledge_path']).read_text() for row in related}
same_source_sections = []
for row in related:
    card = cards[row['knowledge_path']]
    section = re.search(r'^##\s+' + re.escape(row['entry_id']) + r'[｜|][^\n]*\n(.*?)(?=^##\s|\Z)', card, re.M | re.S)
    assert section, row['entry_id']
    same_source_sections.append((row['entry_id'], row['title'] + '\n' + section[1]))
parent_scope = '仅限《阿波斯P5000拖拉机交机培训手册》图示的原始配置。先核对实车结构、铭牌及随车操作手册。具体操作以随车手册为准。'
def candidate(id_, page, section, title, content, component, parts, group, question, must, excluded, near, novelty, scope=''):
    assert not [k for k, v in same_source_sections if re.search(novelty, v, re.S)], (id_, novelty)
    assert all(k in by_id for k in near)
    return dict(
        entry_id=id_, brand='雷沃', model='P5000', models=['P5000'], source_id=source,
        entry_type='操作/维护知识', title=title, content=content, locator=f'PDF物理第{page}页，印刷第{page}页，{section}',
        source_url=registry['download_url']+f'#page={page}', scope_boundary=parent_scope+' '+scope,
        status='原件校验值一致并已核对选页扫描图文。待条目入库和产品检索验证。',
        component=component, part_ids=parts, lookup_terms=group, positive_question=question,
        expected_answer_terms=must, negative_model=excluded, negative_question=question.replace('P5000', excluded),
        near_entries=near, dedup_pattern=novelty,
        rendered_evidence={'file':f'evidence/P5000-p{page}.png','sha256':digest(batch / f'evidence/P5000-p{page}.png')},
    )
candidates = [
    candidate('KB-LV-P5000-OP-WHEEL-TORQUE',32,'紧固车轮固定螺栓与配图',
        'P5000前后车轮轮辋、辐板与轮毂螺栓分别用多少紧固扭矩',
        '每日检查车轮固定螺栓。图示前轮的轮辋与辐板连接螺栓、辐板与轮毂连接螺栓，均为265～311 N·m。图示后轮的轮辋与辐板连接螺栓为265～311 N·m，辐板与轮毂连接螺栓为530～650 N·m。原资料规定按所列扭矩完成初紧，行驶约100米后，再按所列扭矩复紧全部车轮固定螺栓。',
        'chassis',['wheel-rim','wheel-fastener'],'前轮、后轮、车轮、轮辋、轮毂＋螺栓、辐板、扭矩、力矩＋多少、复紧、拧紧、100米',
        '阿波斯P5000的后轮辐板接轮毂螺栓要多少扭矩，轮辋螺栓和前轮一样吗？什么时候复紧？',
        ['530～650 N·m','265～311 N·m','100米'],'TD904',
        ['KB2000-20261015-LVP5000-055','KB2000-20261015-LVP5000-056'],
        '265.{0,8}311|530.{0,8}650|车轮固定螺栓.{0,15}扭矩',
        '限图示轮辋、辐板和轮毂连接件。先区分前后轮和两类紧固位置。'),
    candidate('KB-LV-P5000-OP-WHEEL-TREAD',36,'轮距的调整与轮辋、辐板安装示图',
        'P5000四驱轮距改装后核对前轮挡泥板间隙、左右对称和胎纹方向',
        '同型四驱车通过图示轮辋与辐板安装位置等选项改变轮距。前轮装完后，培训资料要求轮胎与挡泥板留有25毫米间隙，两侧轮胎到整机中心线等距。左右车轮总成互换后，要确认轮胎V字形胎纹指向前进方向。资料建议后轮外侧比前轮外侧略宽，具体轮胎、轮辋与可调轮距组合查随车操作手册的表E16.1。',
        'chassis',['wheel-rim','tyre'],'轮距、车轮总成、前轮、挡泥板＋间隙、中心线、胎纹、对调、互换＋多少、核对、怎么、什么',
        '阿波斯P5000改轮距后，前轮和挡泥板留多少间隙？左右对调后V形胎纹朝哪里？',
        ['25毫米','中心线等距','前进方向'],'TB平台',
        ['KB2000-20261015-LVP5000-052','KB2000-20261015-LVP5000-056','KB2000-20261015-JD6M-098'],
        r'挡泥板.{0,12}25\s*(?:毫米|mm)|轮距的调整',
        '只限图示阿波斯P5000四驱轮组，25毫米为该培训资料的装配核对值，不延伸到其他车型或防滑链配置。'),
    candidate('KB-LV-P5000-OP-TFT-ALARMS',8,'TFT组合仪表指示图示，第13至22号',
        'P5000 TFT组合仪表怎样区分机油、齿轮油、制动与燃油系统告警图标',
        '同款TFT仪表图中，13号是发动机机油压力指示报警灯；14号是齿轮油压力报警，15号是齿轮油温度报警。16号表示发动机空滤报警；17号是制动系统压力报警，18号是制动油报警；19号是燃油滤清报警，20号是油水分离报警；21号是故障报警提示，22号是信息提示。图中编号用于对照插图，不能当作整机的电子故障码。机油及制动报警以随车操作手册确认停机检查要求。',
        'electrical',['instrument-panel'],'仪表、TFT、报警灯、指示图标＋机油、齿轮油、制动、空滤、油水分离、燃油滤清＋哪个、区分、表示、意思、编号、几号',
        '阿波斯P5000的TFT仪表，机油压力、齿轮油温、制动压力、油水分离告警分别是几号图标？',
        ['13号','15号','17号','20号'],'TX平台',
        ['KB2000-20261015-LVP5000-007','KB2000-20261015-LVP5000-014'],
        '齿轮油压力报警.{0,60}齿轮油温度报警|油水分离报警',
        '须核对TFT屏与图中布置一致；第23、24号的图示引线和文字对应不清，本卡不引用这两项。'),
]
enrichments = [
    {'existing_id':'KB-LV-P5000-TRAINING-007','page':28,'decision':'原卡已有膨胀箱液位、检查时机和冷却液清理。若补防冻液期限，应保留“培训资料原页记载2年或1000小时，不能代替实车更换规范”，不计新增。'},
    {'existing_id':'KB-LOVOL-TD-TL2-SM-02-EN-MT-007','page':32,'decision':'绿足、黑充、白更换与已有雷沃TD观测卡相同，另有跨品牌颜色对照不同。只可复核原车标签后考虑追加P5000分册证据，不计新增。'},
    {'existing_id':'KB2000-20261015-LVTD-025','page':23,'decision':'断电并拔发动机ECU接头、转动锁止手柄的保护方法与已有TD卡重合。不能整体继承TD卡的诊断口位置；仅保留背书，不计新增。'},
    {'existing_id':'KB2000-20261015-LVP5000-037','page':27,'decision':'换滤芯后应排气已存在。培训资料所列带压油路操作未与对应发动机维修手册核对，暂不采纳实际拆接步骤，不计新增。'},
]
assert all(e['existing_id'] in by_id for e in enrichments)
out = dict(
    base_commit=subprocess.check_output(['git','rev-parse','HEAD'], cwd=repo, text=True).strip(),
    source=dict(id=source,title=registry['title'],url=registry['download_url'],sha256=digest(pdf),bytes=pdf.stat().st_size,pdf_pages=40,
                source_class='厂家交机培训手册',limits='图示配置适用，正式版次、子型号与排放档未获确认'),
    review=dict(same_source_or_edition_count=len(related),source_cards=len(cards),candidate_count=len(candidates),
                duplicate_or_enrichment_count=len(enrichments),catalog_added=0),
    candidates=candidates, duplicate_or_enrichment=enrichments,
)
(batch / 'p5000-reviewed-candidates.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(out['review'],ensure_ascii=False))
