from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import sys
from urllib.request import Request, urlopen

root = Path(__file__).parent
url = f'http://127.0.0.1:{int(sys.argv[1])}'
structured = '--native-text' not in sys.argv
log_name = 'p5000-live-http-verification.json' if structured else 'p5000-live-http-natural-text.json'
rows = json.loads((root/'p5000-reviewed-candidates.json').read_text())['candidates']

def run(case):
    row, positive = case
    model = 'P5000' if positive else row['negative_model']
    message = row['positive_question'] if positive else row['negative_question'].replace('阿波斯','雷沃')
    body = {'messages':[{'role':'user','content':message}]}
    if structured:
        body.update(machineType='拖拉机', brand='雷沃', model=model)
    with urlopen(Request(url+'/api/chat', json.dumps(body).encode(), {'Content-Type':'application/json'}), timeout=30) as f:
        payload = json.load(f)
        status = f.status
    answer = payload['choices'][0]['message']['content']
    coordination = payload.get('coordination') or {}
    found = [v for v in coordination.get('candidates',[]) if v.get('entryId') == row['entry_id']]
    terms = {term: term.replace(' ','') in answer.replace(' ','') for term in row['expected_answer_terms']}
    return dict(positive=positive, model=model, question=message, httpStatus=status, target=row['entry_id'],
      terms=terms,targetInSources=row['entry_id'] in json.dumps(payload.get('knowledgeSources',[]),ensure_ascii=False),
      targetInKnowledge=row['entry_id'] in coordination.get('knowledgeIds',[]),
      route=coordination.get('route'), reason=coordination.get('reason'), result=coordination.get('retrievalOutcome'),
      ids=coordination.get('knowledgeIds',[]), details=found, answer=answer)

with urlopen(url+'/api/health',timeout=15) as health:
    version = json.load(health).get('version')
with ThreadPoolExecutor(max_workers=3) as pool:
    results = list(pool.map(run, [(row,p) for row in rows for p in (True,False)]))
summary = {'version':version, 'results':results}
(root/log_name).write_text(json.dumps(summary, ensure_ascii=False, indent=2)+'\n')
for r in results:
    print(r['model'],r['route'],r['reason'],r['result'],r['targetInSources'],r['targetInKnowledge'],r['terms'],r['ids'][:3])
    print(r['answer'][:600])
