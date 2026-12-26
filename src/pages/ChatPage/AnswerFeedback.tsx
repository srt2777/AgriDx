import { useState, useSyncExternalStore } from 'react';
import { ThumbsDown, ThumbsUp, Undo2 } from 'lucide-react';
import { answerTopic, type AnswerStyle } from '../../../shared/answer-preference';
import { type FeedbackReason } from '../../../agent/learning/answer-rewards';
import { ANSWER_VOTES_KEY, currentVote, FEEDBACK_CHANGE, updateVote } from '../../features/chat/answer-feedback';

function subscribe(refresh: () => void) {
  const storage = (event: StorageEvent) => {
    if (!event.key || event.key === ANSWER_VOTES_KEY) refresh();
  };
  window.addEventListener('storage', storage);
  window.addEventListener(FEEDBACK_CHANGE, refresh);
  return () => {
    window.removeEventListener('storage', storage);
    window.removeEventListener(FEEDBACK_CHANGE, refresh);
  };
}

type Translate = (zh: string, en: string) => string;

export function AnswerFeedback({ id, question, style, t }: {
  id: string; question: string; style: AnswerStyle; t: Translate;
}) {
  const topic = answerTopic(question);
  const vote = useSyncExternalStore(subscribe, () => currentVote(id, topic), () => undefined);
  const [panel, setPanel] = useState<'reasons' | 'reset' | null>(null);
  const [error, setError] = useState(false);
  const reasons: Record<Exclude<FeedbackReason, 'helpful'>, string> = {
    missing: t('缺条件或步骤', 'Missing details'),
    irrelevant: t('没有答到点上', 'Off topic'),
    repetitive: t('内容重复', 'Repetitive'),
    incorrect: t('事实或引用有误', 'Incorrect fact or citation'),
    unsafe: t('存在安全风险', 'Unsafe advice'),
  };
  const change = (reason: FeedbackReason | 'reset' | null) => {
    try {
      if (reason === 'reset') window.localStorage.removeItem(ANSWER_VOTES_KEY);
      else if (!updateVote(window.localStorage, id, reason ? { topic, style, reason } : null, Date.now())) {
        setError(true);
        return;
      }
      window.dispatchEvent(new Event(FEEDBACK_CHANGE));
      setPanel(null);
      setError(false);
    } catch { setError(true); }
  };
  const negative = vote && vote !== 'helpful' ? vote : undefined;
  return <div className="chat-feedback" role="group" aria-label={t('评价这条回答', 'Rate this answer')}>
    <div className="chat-feedback-actions">
      <button type="button" title={t('有帮助', 'Helpful')} aria-pressed={vote === 'helpful'} onClick={() => change(vote === 'helpful' ? null : 'helpful')}>
        <ThumbsUp size={16} aria-hidden="true" /><span className="sr-only">{t('有帮助', 'Helpful')}</span>
      </button>
      <button type="button" title={t('需改进', 'Needs work')} aria-pressed={!!negative} aria-expanded={panel === 'reasons'}
        onClick={() => setPanel(panel === 'reasons' ? null : 'reasons')}>
        <ThumbsDown size={16} aria-hidden="true" /><span className="sr-only">{t('需改进', 'Needs work')}</span>
      </button>
      {vote && <button type="button" onClick={() => change(null)}>
        <Undo2 size={14} aria-hidden="true" />{t('撤销', 'Undo')}
      </button>}
    </div>
    {panel === 'reasons' && <div className="chat-feedback-actions">
      {(Object.keys(reasons) as (keyof typeof reasons)[]).map(key =>
        <button type="button" key={key} aria-pressed={vote === key} onClick={() => change(key)}>{reasons[key]}</button>)}
    </div>}
    <div role="status" aria-live="polite">
      {error ? t('浏览器未能保存反馈。', 'Your browser could not save feedback.')
        : vote && <p>{negative ? reasons[negative] + ' · ' : ''}{t('已记录，将调整本机同类回答的表达。', 'Saved for similar answers in this browser.')}</p>}
      {!error && negative === 'unsafe' && <p className="font-medium">{t('先暂停相关操作，按本机安全规程联系专业人员。', 'Pause the operation and consult a qualified technician.')}</p>}
      {!error && negative === 'incorrect' && <p className="font-medium">{t('使用前请先核对适用机型和原件页码。', 'Check the machine scope and cited page before use.')}</p>}
    </div>
    {(vote || panel) && <div className="chat-feedback-actions">
      {panel === 'reset' ? <>
        <span>{t('清除本机所有回答反馈？', 'Clear all answer feedback in this browser?')}</span>
        <button type="button" onClick={() => change('reset')}>{t('确认清除', 'Clear all')}</button>
        <button type="button" onClick={() => setPanel(null)}>{t('取消', 'Cancel')}</button>
      </> : <>
        <span>{t('反馈保存在本机，90 天内有效，不更改知识库。', 'Feedback stays here for up to 90 days. It cannot edit the library.')}</span>
        <button type="button" onClick={() => setPanel('reset')}>{t('清除反馈', 'Clear feedback')}</button>
      </>}
    </div>}
  </div>;
}
