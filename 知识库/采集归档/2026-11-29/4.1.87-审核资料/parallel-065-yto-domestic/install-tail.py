from pathlib import Path
import hashlib, json, os, tempfile
from collections import OrderedDict

root=Path(__file__).resolve().parents[1]
repo=root/"development-knowledge-wave9-20261129"
reg=repo/"知识库/整理后的知识库/农用拖拉机知识库"
definitions = json.loads(Path(__file__).with_name("ln2104-candidates.json").read_text())["entries"]
extra = definitions[-2:]
assert [x["candidate_id"][-2:] for x in extra] == ["08","09"]
entries=reg/"entries.jsonl"
hierarchy=reg/"hierarchy.json"
sources=reg/"sources.json"
card=reg/"机型知识卡/YTO-LN2104-OM2018_2026-11-14.md"
record=repo/"知识库/原始农机说明书/东方红/YTO-LN2104-OM2018/来源记录.md"
original={p:p.read_bytes() for p in [entries,hierarchy,sources,card,record]}
draft=dict(original)
previous="未确认故障前不得凭单一症状直接换件"
replacement="需先依据检测结果确认故障，不能凭单一症状直接换件"
e = original[entries].decode().splitlines(keepends=True)
for i,line in enumerate(e):
    if json.loads(line)["entry_id"]=="KB-YTO-LN2104-OM2018-D065-03":
        assert line.count(previous)==1
        e[i]=line.replace(previous,replacement)
        break
else: raise ValueError("missing 03")
h=json.loads(original[hierarchy])
s=json.loads(original[sources])
source=next(x for x in s if x["source_id"]=="SRC-YTO-LN2104-OM2018")
c=original[card].decode()
title="## KB-YTO-LN2104-OM2018-D065-03｜"
a,b=c.split(title,1)
first,sep,rest=b.partition("\n## ")
assert first.count(previous)==1
c=a+title+first.replace(previous,replacement)+sep+rest
r=original[record].decode().rstrip()+"\n"
terms={
 "08": "行驶制动储液罐、行驶制动油箱、制动储液罐、制动油箱＋低液位、油面、补液、补油、红灯＋哪条、什么、最高、刻线、怎么办、怎么查",
 "09": "动力输出轴、PTO轴、动力输出＋壳体螺栓、壳体固定、壳体连接＋多少、力矩、扭矩、牛米",
}
for x in extra:
    k=x["candidate_id"][-2:];eid=x["candidate_id"]
    assert not any(json.loads(line)["entry_id"]==eid for line in e)
    assert not any(z["entry_id"]==eid for z in h["entries"])
    assert eid not in c
    link=x["proof"]["url"][0];num=x["proof"]["pages"][0]
    citation=f'{x["locator"]}。[原册物理第{num}页]({link})'
    status="引用选页已核对，适用部件及周期见对应原页。"
    e.append(json.dumps(dict(entry_id=eid,source_id=x["source_id"],brand=x["brand"],model=x["models"][0],models=x["models"],title=x["title"],locator=x["locator"],knowledge_path=str(card.relative_to(repo)),entry_type=x["entry_type"],status=status,scope_boundary=x["scope_boundary"]),ensure_ascii=False)+"\n")
    h["entries"].append(dict(entry_id=eid,components=x["hierarchy"]))
    lookup=x["summary"] if k=="09" else "原册图5-3把该行驶制动液位红灯点亮与储液罐液面低于下限对应。本册列明先查明漏油原因，油面恢复后核对罐体的最高标记线。"
    c+=f'\n\n## {eid}｜{x["title"]}\n\n- 手册要点：{x["summary"]}\n- 图表查值：{terms[k]}｜{lookup}\n- 适用限制：{x["scope_boundary"]}\n- 证据：{x["source_id"]}；{citation}\n'
    assert x["locator"] not in r
    r+=f"\n- {citation}\n"
    kpage=str(num)
    source["verified_pdf_pages"][kpage]+=" "+x["locator"].split("页，",2)[-1]+"。"
draft[entries]="".join(e).encode()
draft[hierarchy]=(json.dumps(h,ensure_ascii=False,indent=2)+"\n").encode()
draft[card]=c.encode()
draft[record]=r.encode()
source["sha256"]=hashlib.sha256(draft[record]).hexdigest()
source["bytes"]=len(draft[record])
draft[sources]=(json.dumps(s,ensure_ascii=False,indent=2)+"\n").encode()
tmp={}
try:
    for p, content in draft.items():
        out=tempfile.NamedTemporaryFile(dir=p.parent,prefix=f".{p.name}.065-",delete=False)
        with out: out.write(content)
        tmp[p]=Path(out.name)
        tmp[p].chmod(p.stat().st_mode & 0o777)
    assert all(p.read_bytes()==content for p,content in original.items()), "file changed since read"
    for p,t in tmp.items():
        assert p.read_bytes()==original[p],f"content raced: {p}"
        os.replace(t,p)
finally:
    for t in tmp.values(): t.unlink(missing_ok=True)
