import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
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
  const [panel, setPanel] = useState<'reasons' | 'privacy' | 'reset' | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const helpful = useRef<HTMLButtonElement>(null);
  const improve = useRef<HTMLButtonElement>(null);
  const details = useRef<HTMLButtonElement>(null);
  const reasonId = useId();
  const privacyId = useId();
  const reveal = useRef(false);
  const [error, setError] = useState(false);
  // Follow this user's action only. A stored vote, another tab or a
  // language change must not pull a reader away from a historical message.
  useLayoutEffect(() => {
    if (!reveal.current) return;
    reveal.current = false;
    const target = root.current;
    const log = target?.closest('.chat-scroll');
    if (!target || !log) return;
    const bounds = log.getBoundingClientRect();
    const body = target.getBoundingClientRect();
    const offset = body.height > bounds.height - 24 || body.top < bounds.top
      ? body.top - bounds.top - 12 : Math.max(0, body.bottom - bounds.bottom + 12);
    if (offset) log.scrollBy({ top: offset, behavior: 'instant' });
  }, [panel, vote, error]);

  const show = (next: typeof panel) => {
    reveal.current = true;
    setPanel(next);
  };
  const reasons: Record<Exclude<FeedbackReason, 'helpful'>, string> = {
    missing: t('缺条件或步骤', 'Missing details'),
    irrelevant: t('没有答到点上', 'Off topic'),
    repetitive: t('内容重复', 'Repetitive'),
    incorrect: t('事实或引用有误', 'Incorrect fact or citation'),
    unsafe: t('存在安全风险', 'Unsafe advice'),
  };
  const change = (reason: FeedbackReason | 'reset' | null) => {
    reveal.current = true;
    try {
      if (reason === 'reset') window.localStorage.removeItem(ANSWER_VOTES_KEY);
      else if (!updateVote(window.localStorage, id, reason ? { topic, style, reason } : null, Date.now())) {
        setError(true);
        return;
      }
      // Choosing a reason, undoing it or confirming reset unmounts the
      // pressed control. Keep keyboard focus on the corresponding action.
      if (panel === 'reasons') improve.current?.focus({ preventScroll: true });
      else if (!reason || reason === 'reset') (vote === 'helpful' ? helpful : improve).current?.focus({ preventScroll: true });
      window.dispatchEvent(new Event(FEEDBACK_CHANGE));
      setPanel(null);
      setError(false);
    } catch { setError(true); }
  };
  const negative = vote && vote !== 'helpful' ? vote : undefined;
  return <div ref={root} className="chat-feedback" role="group" onKeyDown={event => {
    if (event.key !== 'Escape' || !panel) return;
    event.stopPropagation();
    (panel === 'reasons' ? improve : details).current?.focus({ preventScroll: true });
    show(null);
  }} aria-label={t('评价这条回答', 'Rate this answer')}>
    <div className="chat-feedback-actions">
      <button ref={helpful} type="button" title={t('有帮助', 'Helpful')} aria-pressed={vote === 'helpful'} onClick={() => change(vote === 'helpful' ? null : 'helpful')}>
        <ThumbsUp size={16} aria-hidden="true" /><span className="sr-only">{t('有帮助', 'Helpful')}</span>
      </button>
      <button ref={improve} type="button" title={t('需改进', 'Needs work')} aria-pressed={!!negative} aria-expanded={panel === 'reasons'}
        aria-controls={panel === 'reasons' ? reasonId : undefined}
        onClick={() => show(panel === 'reasons' ? null : 'reasons')}>
        <ThumbsDown size={16} aria-hidden="true" /><span className="sr-only">{t('需改进', 'Needs work')}</span>
      </button>
      {vote && <button type="button" onClick={() => change(null)}>
        <Undo2 size={14} aria-hidden="true" />{t('撤销', 'Undo')}
      </button>}
    </div>
    {panel === 'reasons' && <div id={reasonId} className="chat-feedback-actions chat-vote-options" role="group" aria-label={t('需要改进的方面', 'What could be improved?')}>
      {(Object.keys(reasons) as (keyof typeof reasons)[]).map(key =>
        <button type="button" key={key} aria-pressed={vote === key} onClick={() => change(key)}>{reasons[key]}</button>)}
    </div>}
    <div role="status" aria-live="polite">
      {error ? t('浏览器未能保存反馈。', 'Your browser could not save feedback.')
        : vote && panel !== 'reasons' && <p>{negative ? reasons[negative] + ' · ' : ''}{t('已记下，会参考这次反馈调整同类回答。', 'Saved for similar answers on this device.')}</p>}
      {!error && negative === 'unsafe' && <p className="font-medium">{t('先暂停相关操作，按本机安全规程联系专业人员。', 'Pause the operation and consult a qualified technician.')}</p>}
      {!error && negative === 'incorrect' && <p className="font-medium">{t('使用前请先核对适用机型和原件页码。', 'Check the machine scope and cited page before use.')}</p>}
    </div>
    {(vote || panel) && <div className="chat-feedback-actions chat-vote-privacy">
      <button ref={details} type="button" aria-expanded={panel === 'privacy' || panel === 'reset'}
        aria-controls={panel === 'privacy' || panel === 'reset' ? privacyId : undefined}
        onClick={() => show(panel === 'privacy' || panel === 'reset' ? null : 'privacy')}>
        {t('本机反馈设置', 'Feedback on this device')}
      </button>
      {panel === 'reset' ? <div id={privacyId} className="chat-feedback-actions">
        <span>{t('清除本机所有回答反馈？', 'Clear all answer feedback on this device?')}</span>
        <button type="button" onClick={() => change('reset')}>{t('确认清除', 'Clear all')}</button>
        <button type="button" onClick={() => { show('privacy'); details.current?.focus({ preventScroll: true }); }}>{t('取消', 'Cancel')}</button>
      </div> : panel === 'privacy' && <div id={privacyId} className="chat-feedback-actions">
        <span>{t('反馈在本机保留 90 天，只调整表达，不更改知识库。', 'Feedback stays here for up to 90 days. It affects presentation only and cannot edit the library.')}</span>
        <button type="button" onClick={() => { show('reset'); details.current?.focus({ preventScroll: true }); }}>{t('清除反馈', 'Clear feedback')}</button>
      </div>}
    </div>}
  </div>;
}
