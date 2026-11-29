from pathlib import Path
import hashlib
import json
import re
import subprocess

import pymupdf

batch = Path(__file__).resolve().parent
root = batch.parent
repo = root / 'development-knowledge-wave9-20261129'
pdf = root / 'domestic-priority/manual-batch-audit/bulk-sources/lovol-dongfeng-manuals-20261121/lovol-ta-550-854.pdf'
kb = next(repo.glob('知识库/**/农用拖拉机知识库/entries.jsonl')).parent
rows = [json.loads(line) for line in (kb/'entries.jsonl').read_text().splitlines() if line]
sid = 'SRC-LOVOL-TA550-854-EN'
registry = next(s for s in json.loads((kb/'sources.json').read_text()) if s['source_id']==sid)
related = [r for r in rows if r['source_id']==sid or
           set(r.get('models',[])) & set(registry['models']) or
           any(x.get('source_id')==sid for x in r.get('edition_evidence',[]))]
existing = [r['entry_id'] for r in related]
scope = '只适用英文手册封面列明的雷沃TA机型和实装对应结构。出版年月及中国排放阶段未确认，先核对铭牌、随车手册和实车部件。'
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
doc = pymupdf.open(pdf)
assert digest(pdf)==registry['manual_sha256'] and pdf.stat().st_size==registry['manual_bytes'] and len(doc)==registry['manual_pdf_pages']
parts = {p['id']:(c['id'],p['evidence_terms']) for c in json.loads((kb/'hierarchy.json').read_text())['components'] for p in c['parts']}
def candidate(suffix,title,body,pages,section,tail,part_ids,query,expected,excluded,near,novelty,models=None,flags=None):
    id_='KB-LOVOL-TA-EN-MT-'+suffix
    assert all(n in existing for n in near)
    for p in part_ids:
        assert any(term in body+' '+title for term in parts[p][1]), p
    for r in related:
        card=(repo/r['knowledge_path']).read_text()
        m=re.search(r'^##\s+'+re.escape(r['entry_id'])+r'[｜|][^\n]*\n(.*?)(?=^##\s|\Z)',card,re.M|re.S)
        assert m and not re.search(novelty,m[1],re.S),(id_,r['entry_id'])
    return dict(entry_id=id_,brand='雷沃',model=' / '.join(models or registry['models']),models=models or registry['models'],source_id=sid,
                entry_type='维护/故障知识',title=title,content=body,scope_boundary=scope+' '+tail,
                locator='、'.join(f'PDF物理第{p}页（印刷第{p-9}页）' for p in pages)+'，'+section,
                source_url=registry['download_url']+f'#page={pages[-1]}',status='原件SHA-256一致，选页表格和插图已经复核。',
                component=parts[part_ids[0]][0],part_ids=part_ids,positive_question=query,expected_answer_terms=expected,
                negative_model=excluded,near_entries=near,
                rendered_evidence=[dict(file=f'evidence/TA-p{p}.png',sha256=digest(batch/f'evidence/TA-p{p}.png')) for p in pages],
                **(flags or {}))
data = [
    candidate('AIR-DRY','TA干式双级空气滤清器的保养触发和安全滤芯更换比例',
       '干式空气滤清器堵塞报警点亮后要保养。积尘多时，手册建议每8小时维护一次。每日或加燃油时检查空滤至发动机进气连接、软管接头和空滤壳端盖是否密封。手册建议主滤芯更换3次时更换1次安全滤芯。提前保养发现安全滤芯清洁时，保持原来的固定状态。清理空滤壳时留装安全滤芯，手册禁止用压缩空气吹空滤壳，也禁止用油或水冲洗滤芯。',
       [106,107],'第5.13节，图5-48','仅适用图5-48所示干式双级空滤，滤芯规格以实装铭牌为准。',
       ['air-filter'],'雷沃TA854装干式双级空滤，尘土大时几小时注意保养？主滤芯换几回换一次安全滤芯？',
       ['8小时','3次','1次'],'TD904',[],'8小时.{0,45}安全滤芯|安全滤芯.{0,40}3次'),
    candidate('AIR-WET','TA油浴式空气滤清器的按工况保养周期',
       '油浴式空气滤清器堵塞报警点亮后保养。第5.14节按工况给出空滤日常保养间隔，少尘常规环境为50小时，严重扬尘环境建议15～30小时。每日或加燃油时检查进气软管接头和空滤壳端盖的密封。第5.1节维护表另列油浴式空滤油盆每200小时清洁维护，按轮班和环境做的日常检查同时适用。',
       [80,107],'表5-1第21项与第5.14节','仅适用配油浴式空滤的实车。15～30小时是严重扬尘环境建议，200小时对应定期油盆维护。',
       ['air-filter'],'雷沃TA550配油浴式空气滤清器，少尘和严重扬尘环境各多久保养？油盆维护周期呢？',
       ['50小时','15～30小时','200小时'],'TX平台',[],'油浴.{0,55}15.{0,6}30|15.{0,6}30小时.{0,70}油盆'),
    candidate('AXLE-OIL','TA四驱前驱动桥主传动、左右终传动的油位检查和换油周期',
       '对应四驱前驱动桥，主传动和左右终传动的油位每400小时检查一次，润滑油每1600小时更换一次。图5-22标注两侧轮边终传动油塞。判定左右轮边油位时以油塞孔位于轮中心对应高度为检油位置，正常油面到达油塞孔，油种和加注量按随车资料确认。',
       [80,91],'表5-1第29、31、40、41项和第5.7.3.2节图5-22','只限八个4WD型号及图示轮边油室，核对油塞位置和各油腔，四驱车的周期与检查位置须符合实车资料。',
       ['front-axle'],'雷沃TA854四驱前驱桥主传动和两边终传动什么时候查油、什么时候换油？轮边油位怎么看？',
       ['400小时','1600小时','油塞孔'],'TA850',
       ['KB-LOVOL-TA-EN-TS-046'],'1600小时|400小时.{0,65}轮边',
       models=[m for m,t in registry['model_drive_types'].items() if t=='4WD'],flags={'drive_configuration':'4WD'}),
    candidate('REAR-TRACK','TA按后轮胎规格查询有级后轮距',
       '在第5.9.1.2节图表对应的有级轮距配置下，TA550用12.4-28后轮胎，列出的后轮距为1330、1430、1530、1630、1730、1830毫米，常用1530毫米。TA554、TA600、TA604用14.9-28后轮胎；TA650至TA854各列名型号用14.9-30后轮胎。这两组均列出1430、1530、1630、1730、1830毫米，常用1530毫米。图中通过轮辋、辐板和轮毂安装位置区别有级轮距。手册注明左右轮互换后核对轮胎旋向标记与车辆前进滚动方向一致。',
       [92],'第5.9.1.2节图5-24及原页标记Fig.5-2的规格表','仅限图示有级后轮距及对应的轮辋和轮胎规格。无级轮距、前轮距和其他轮胎用各自资料核对。',
       ['tyre','wheel-rim'],'雷沃TA550配12.4-28后轮胎，有级后轮距的六档是多少？1530毫米常用吗？',
       ['1330','1830毫米','常用1530毫米'],'TD904',[],r'12\.4-28.{0,80}1330|1530毫米.{0,35}1830'),
    candidate('FUSE','TA平地板9路和非平地板10路保险丝区别',
       '先核对实车图示及保险丝盒标识。图5-37非平地板为10路：1制动灯和喇叭10A，2转向灯15A，3加热空调、风机和雨刮30A，4近光10A，5远光10A，6仪表与继电器线圈电源15A，7位置灯15A，8顶灯15A，9预热装置20A，10后灯10A。图5-38平地板为9路：1制动灯和喇叭10A，2转向警示灯10A，3雨刮和空调20A，4近光10A，5远光10A，6附件电源20A，7位置灯5A，8灯光继电器15A，9后灯10A。确认保险丝损坏后使用同额定电流的保险丝，手册禁止用铜线代替。',
       [99,100],'第5.10.6节图5-37、图5-38和表5-3、表5-4','平地板和非平地板各按实车保险丝盒，表5-4印刷的两行行头互换，根据各格的A单位和负载名配对复核。',
       ['fuse'],'雷沃TA854平地板保险丝盒位置灯和附件供电是几号几安，有没有与非平地板不一样？',
       ['7位置灯5A','6附件电源20A','7位置灯15A'],'TD904',['KB-LOVOL-TA-EN-TS-044'],'平地板|9路.{0,30}保险丝')
]
out = dict(base_commit=subprocess.check_output(['git','rev-parse','HEAD'], cwd=repo, text=True).strip(),
           source=dict(id=sid,title=registry['title'],sha256=digest(pdf),url=registry['download_url'],pages=len(doc),original_bytes=pdf.stat().st_size),
           review=dict(previousTARecords=len(related),newCandidates=len(data),catalogAdded=0,
             excluded=['物理第91页两驱有级前轮距正文1350～1650毫米与第92页型号表1400～1700毫米矛盾，且另有无级配置，未采纳前轮距','物理第106页半分置式提升器滤油器50小时与总表200小时关系可能依零件或配置不同，未泛化','不转录涉及燃油清洗、喷油泵压力调节、地面举升和拆卸的操作步骤']),
           candidates=data)
(batch/'ta-maint-reviewed-candidates.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(out['review'],ensure_ascii=False))
