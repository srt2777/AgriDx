import { exhibitReferences } from '../../features/chat/exhibit-references';
import { sha256Hex } from '../../../shared/sha256';
import { compactAnswerBoundaries, offerOverheatWorkspace, separateServiceNotice } from '../../features/chat/presentation';
import { IllustrationLink } from './IllustrationLink';
import { augustSource } from '../../../shared/service-topics';
import { articleCaution, serviceFinding } from '../../features/chat/service-presentation';
import { AnswerFeedback } from './AnswerFeedback';
import { EvidenceReview, PointLink } from './EvidenceReview';
import { DiagnosticTractor } from './DiagnosticTractor';
import { ThreadTools } from './ThreadTools';
import { useUiCopy } from '@/ui/useUiCopy';
import type { DiagnosisMode } from '../../../shared/diagnosis';
import { safetyOpening, singlePrecaution } from '../../../shared/diagnostic-presentation';
import { useRef, useLayoutEffect, useEffect, useCallback, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowUp, ArrowDown, Trash2, Loader2, BookOpen, Info, Tractor, Plus, Copy, Cloud, MoveVertical, Cog, Square, Paperclip, X, Settings2, Mic, Volume2, VolumeX, ArrowUpRight, Thermometer, Activity, ChevronDown } from 'lucide-react';
import DeferredMarkdown from '@/components/DeferredMarkdown';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import content, { pick } from '@/data/content';
import { useLang } from '@/hooks/useLang';

import type { ChatProvider } from '@shared/chat';
import { MACHINE_TYPES_ZH, MACHINE_TYPES_EN, composeDiagnosticQuestion, readDiagnosticTextAttachment, type ChatMessage } from '@/features/chat/session';
import { pendingTurnExportText } from '@/features/chat/sync-state';
import { useChatSession } from '@/features/chat/useChatSession';
import { useChatVoice } from '@/features/chat/useChatVoice';
import { VOICE_MAX_RECORD_SECONDS } from '@/features/chat/voice-api';
import { useLlmHealth } from '@/features/chat/useLlmHealth';
import { useUpdateBlocker } from '@/features/updates/useUpdateBlocker';
import { hasUnsavedProfile } from '@/features/updates/update-safety';
import { PREMIUM_MOTION_ENABLED } from '@/components/motion/flag';
import { MorphingPanel } from '@/components/motion/MorphingPanel';
import { ThinkingOrbs } from '@/components/motion/ThinkingOrbs';
import { useDiagnosisOrb } from '@/components/motion/useDiagnosisOrb';
import { chatPathBadge, evidenceRows } from '@/features/chat/evidence';
import { compactLegacyGeneralSourceNote, isAnswerExtraFoldedByDefault } from '@/features/chat/presentation';
import { useTelemetry } from '@/hooks/useTelemetry';

export default function ChatPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const handoff: unknown = location.state;
  const lang = useLang();
  const { t } = useUiCopy(lang);
  const providerLabel = (provider?: ChatProvider) =>
    provider === 'knowledge-base' ? t('本地知识库', 'Local knowledge base') :
    provider === 'gemini' ? 'Gemini' : provider === 'deepseek' ? 'DeepSeek' : provider === 'openai' ? 'OpenAI compatible' : '';
  const workspaceRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [includeTelemetry, setIncludeTelemetry] = useState(false);
  const telemetry = useTelemetry({ modelId: 'diesel', partId: 'engine', window: '5m' });
  const telemetrySummary = includeTelemetry ? {
    source: 'simulated' as const,
    text: telemetry.series.filter(row => row.latest).map(row => `${row.channel.name[lang]}: ${row.latest!.value} ${row.channel.unit}（采样源 simulated）`).join('\n') || t('当前没有可发送的已收到仿真样本。', 'No received simulated sample is available to send.'),
  } : undefined;
  useEffect(() => {
    const node = workspaceRef.current;
    if (!node) return;
    // Measure the persistent header, independent of entrance transforms,
    // browser scroll anchoring and the active message's position.
    const header = node.closest('.new-version-shell')?.querySelector('.new-version-header');
    const fit = () => {
      const viewport = window.visualViewport;
      const top = header?.getBoundingClientRect().height ?? 0;
      const available = Math.max(220, (viewport?.height ?? window.innerHeight) - top);
      node.style.setProperty('--chat-available-height', `${available}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    if (header) observer.observe(header);
    window.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('resize', fit);
    return () => { observer.disconnect(); window.removeEventListener('resize', fit); window.visualViewport?.removeEventListener('resize', fit); node.style.removeProperty('--chat-available-height'); };
  }, []);
  const focusInput = useCallback(() => {
    if (window.matchMedia('(pointer: fine)').matches) textareaRef.current?.focus({ preventScroll: true });
  }, []);
  const {
    messages, input, setInput, isLoading, currentModel, currentProvider, currentFallbackReason,
    machineType, setMachineType, brand, setBrand, model, setModel,
    sendMessage, stopRequest, handleClear, memory, profile,
    syncStatus, pendingTurn, pendingStorageFailed, recoverSavedRecord, discardPendingTurn,
    diagnosisMode, setDiagnosisMode, deviceName, setDeviceName, hours, setHours, deviceNotes, setDeviceNotes, progress, setProgress,
    engineModel, setEngineModel, faultCodeInput, setFaultCodeInput, attachment, setAttachment, sendError,
  } = useChatSession({
    handoff, translate: t, focusInput, telemetrySummary,
    onTurnSettled: turn => {
      // Navigation only supplies the initial draft. A reload after the
      // answer must resume the saved conversation, not replay the handoff.
      if (handoff && turn.role === 'assistant' && !turn.saveFailed) {
        navigate(location.pathname + location.search + location.hash, { replace: true, state: null, preventScrollReset: true });
      }
      voiceApiRef.current?.handleTurnSettled(turn.messageId, turn.role, turn.content);
    },
  });
  const voice = useChatVoice({
    translate: t,
    onTranscript: (text) => {
      voiceDraftRef.current = true;
      setInput(text);
      focusInput();
    },
  });
  useEffect(() => { voiceApiRef.current = voice; });
  // PR2 recovery gate: the send button, the textarea and the quick
  // follow-ups all share this one flag, so no entry point can send along
  // an out-of-sync record. Draft editing, copying and exporting stay on.
  const sendBlocked = syncStatus !== 'synced';
  const exportPendingTurn = useCallback(() => {
    if (!pendingTurn) return;
    const blob = new Blob([pendingTurnExportText(pendingTurn)], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = '未保存的诊断问答.txt'; anchor.click();
    URL.revokeObjectURL(url);
  }, [pendingTurn]);
  const copyPendingTurn = useCallback(async () => {
    if (!pendingTurn) return;
    try {
      await navigator.clipboard.writeText(pendingTurnExportText(pendingTurn));
      toast.success(t('已复制未保存内容', 'Unsaved content copied'));
    } catch { toast.error(t('复制失败，请使用导出保存。', 'Copy failed; use export instead.')); }
  }, [pendingTurn, t]);
  const orb = useDiagnosisOrb(PREMIUM_MOTION_ENABLED && isLoading);
  useUpdateBlocker('/chat', isLoading || memory.busy || !memory.ready || !!input.trim() || !!attachment
    || progress.trim() !== (memory.session?.progress ?? '')
    || hasUnsavedProfile(profile, memory.devices.find(device => device.id === memory.deviceId)));
  const llmHealth = useLlmHealth();
  useEffect(() => {
    if (typeof llmHealth === 'object') {
      if (llmHealth.allowExternalAi === false) setDiagnosisMode('knowledge_only');
      else if (llmHealth.defaultMode) setDiagnosisMode(llmHealth.defaultMode);
    }
  }, [llmHealth, setDiagnosisMode]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const lastMessageRef = useRef<HTMLDivElement>(null);
  const previousLastMessage = useRef<Pick<ChatMessage, 'id' | 'role'> | undefined>(undefined);
  const followThread = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const trackScroll = () => {
    const thread = threadRef.current;
    if (!thread) return;
    const distance = thread.scrollHeight - thread.scrollTop - thread.clientHeight;
    followThread.current = distance < 100;
    setShowLatest(distance > 160);
  };
  const [contextOpen, setContextOpen] = useState(false);
  const contextTriggerRef = useRef<HTMLButtonElement>(null);
  const contextPanelRef = useRef<HTMLElement>(null);
  const settingsRef = useRef<HTMLDetailsElement>(null);
  const extrasRef = useRef<HTMLDetailsElement>(null);
  // Voice draft tracking: STT fills the composer (voice origin); any manual
  // edit clears it, so only turns actually started from a voice draft are
  // read aloud. The settled-turn callback reads the voice hook through a
  // ref because useChatSession is created before the hook.
  const voiceDraftRef = useRef(false);
  const voiceApiRef = useRef<ReturnType<typeof useChatVoice> | null>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (settingsRef.current?.open && !settingsRef.current.contains(target)) settingsRef.current.open = false;
      if (extrasRef.current?.open && !extrasRef.current.contains(target)) extrasRef.current.open = false;
      if (contextOpen && !contextPanelRef.current?.contains(target) && !contextTriggerRef.current?.contains(target)) setContextOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const openDetails = [extrasRef.current, settingsRef.current].find(details => details?.open);
      if (openDetails) {
        openDetails.open = false;
        openDetails.querySelector<HTMLElement>('summary')?.focus();
      } else if (contextOpen) {
        setContextOpen(false);
        contextTriggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('pointerdown', onPointerDown); document.removeEventListener('keydown', onKeyDown); };
  }, [contextOpen]);

  const scrollToBottom = useCallback(() => {
    if (!followThread.current) return;
    if (threadRef.current) threadRef.current.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'auto' });
    else messagesEndRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
  }, []);
  useEffect(() => {
    const last = messages.at(-1);
    const previous = previousLastMessage.current;
    previousLastMessage.current = last && { id: last.id, role: last.role };
    // When a long reply replaces its loading row, start at its beginning so the
    // first diagnosis and safety guidance are not scrolled out of view.
    if (followThread.current && previous?.id === last?.id && previous?.role === 'loading' && last?.role !== 'loading') {
      const thread = threadRef.current;
      const message = lastMessageRef.current;
      if (thread && message) {
        thread.scrollTo({ top: thread.scrollTop + message.getBoundingClientRect().top - thread.getBoundingClientRect().top - 12, behavior: 'auto' });
        return;
      }
    }
    scrollToBottom();
  }, [messages, scrollToBottom]);

  useEffect(() => {
    const timer = window.setTimeout(focusInput, 100);
    return () => window.clearTimeout(timer);
  }, [focusInput]);

  // A voice draft starts a spoken turn (its reply is read aloud); a typed
  // draft never does. Either way a new turn stops any playback in progress.
  const submitCurrentInput = useCallback(() => {
    if (voiceDraftRef.current) {
      voice.beginVoiceTurn();
      voiceDraftRef.current = false;
    } else {
      voice.stopPlayback();
    }
    followThread.current = true;
    sendMessage(input);
  }, [input, sendMessage, voice]);

  const handleSubmit = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      submitCurrentInput();
    },
    [submitCurrentInput],
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229 && window.matchMedia('(pointer: fine)').matches) {
        e.preventDefault();
        submitCurrentInput();
      }
    },
    [submitCurrentInput],
  );

  const handleQuickQuestion = useCallback(
    (question: string) => {
      followThread.current = true;
      voice.stopPlayback();
      void sendMessage(question, false);
    },
    [sendMessage, voice],
  );

  const addDetail = useCallback((label: string) => {
    voiceDraftRef.current = false;
    setInput(current => current + (current.trim() ? '\n' : '') + label + t('：', ': '));
    textareaRef.current?.focus();
  }, [setInput, t]);

  const handleStopRequest = useCallback(() => {
    voice.cancelPendingSpeech();
    stopRequest();
  }, [voice, stopRequest]);

  const handleClearWithVoice = useCallback(() => {
    voice.stopPlayback();
    void handleClear();
  }, [voice, handleClear]);

  const handleInputChange = useCallback((e: ChangeEvent<HTMLTextAreaElement>) => {
    voiceDraftRef.current = false;
    setInput(e.target.value);
  }, [setInput]);

  const isEmpty = messages.length === 0;
  // field-sizing is still unavailable in some mobile browsers. Reset height
  // before measuring, so pasted text, voice drafts and clearing shrink as well.
  useLayoutEffect(() => {
    const field = textareaRef.current;
    if (!field) return;
    const resize = () => {
      field.style.height = 'auto';
      field.style.height = field.scrollHeight + 'px';
    };
    resize();
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== field.clientWidth) { width = field.clientWidth; resize(); }
    });
    if (field.parentElement) observer.observe(field.parentElement);
    return () => observer.disconnect();
  }, [input, isEmpty]);
  const composedLength = composeDiagnosticQuestion(input, attachment).length;
  const typeOptions = lang === 'zh' ? MACHINE_TYPES_ZH : MACHINE_TYPES_EN;
  const serviceStatus = currentFallbackReason === 'provider_unavailable'
    ? t('本地知识库 · LLM 暂不可用', 'Local KB · LLM temporarily unavailable')
    : currentFallbackReason === 'not_configured'
    ? t('本地知识库 · LLM 未配置', 'Local KB · LLM not configured')
    : currentProvider === 'gemini' || currentProvider === 'deepseek' || currentProvider === 'openai'
    ? t('本地知识库 + LLM', 'Local KB + LLM')
    : typeof llmHealth === 'object' && !llmHealth.configured
    ? t('本地知识库 · LLM 未配置', 'Local KB · LLM not configured')
    : typeof llmHealth === 'object' && llmHealth.configured
    ? t('本地知识库 + LLM（已配置）', 'Local KB + LLM (configured)')
    : llmHealth === 'checking'
    ? t('本地知识库 · 正在检查 LLM 配置', 'Local KB · checking LLM configuration')
    : t('本地知识库 · LLM 配置状态未知', 'Local KB · LLM configuration unknown');
  const configurationHint = typeof llmHealth === 'object' && llmHealth.configured
    ? `${llmHealth.primary ? `${t('首选模型', 'Preferred provider')}: ${providerLabel(llmHealth.primary)}. ` : ''}${t('已配置密钥；服务可用性以实际对话结果为准。', 'An API key is configured; availability is determined by actual chat requests.')}`
    : undefined;
  const machineLabel = [machineType, brand, model].filter(Boolean).join(' ') || t('选择机型', 'Choose machine');
  const showDevicePicker = () => {
    // Only reveal the existing picker. Selecting a record and resending are
    // separate user actions, even if the draft includes a file or a fault code.
    setContextOpen(true);
    window.requestAnimationFrame(() => {
      const panel = contextPanelRef.current;
      if (!panel || panel.hidden) return;
      const picker = panel.querySelector<HTMLSelectElement>('#chat-device-profile');
      const details = picker?.closest('details');
      if (!picker || !details) return;
      details.open = true;
      picker.focus({ preventScroll: true });
      picker.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  };
  const contextProps = {
    t, typeOptions, machineType, setMachineType, brand, setBrand, model, setModel,
    isLoading, memory, profile, deviceName, setDeviceName, hours, setHours,
    deviceNotes, setDeviceNotes, progress, setProgress,
  };
  const modeControl = <>
    <label htmlFor="diagnosis-mode">{t('回答模式', 'Answer mode')}</label>
    <select id="diagnosis-mode" value={diagnosisMode} disabled={isLoading || memory.busy} onChange={e => setDiagnosisMode(e.target.value as DiagnosisMode)} className="rounded-md border border-border bg-background px-2 py-1">
      <option value="auto">{t('自动协调', 'Automatic')}</option>
      <option value="knowledge_only">{t('仅本地知识库', 'Local knowledge only')}</option>
      <option value="ai_assisted" disabled={typeof llmHealth !== 'object' || !llmHealth.configured || llmHealth.allowExternalAi === false}>{t('AI 辅助分析', 'AI-assisted analysis')}</option>
    </select>
  </>;
  const telemetryControl = <>
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2"><input type="checkbox" checked={includeTelemetry} onChange={event => setIncludeTelemetry(event.target.checked)} disabled={isLoading || memory.busy} />{t('携带仿真监测摘要', 'Attach simulated monitoring summary')}</label>
    {includeTelemetry && <div className="min-w-0 rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2"><p>{t('发送前预览；将发送给所选模型服务。', 'Preview before sending; it will be sent to the selected model service.')}</p><pre className="mt-1 max-h-20 overflow-auto whitespace-pre-wrap">{telemetrySummary?.text}</pre><p className="mt-1 font-medium">{t('以下为仿真演示数据，不是真实设备读数，不得据此给出确定性故障结论。', 'Simulation demo data, not real device readings; do not use it for a definitive fault conclusion.')}</p></div>}
  </>;
  const clearControl = !isEmpty && <AlertDialog>
    <AlertDialogTrigger asChild>
      <Button variant="ghost" size="icon" className="chat-clear shrink-0" aria-label={t('清空对话', 'Clear conversation')} title={t('清空对话', 'Clear conversation')} disabled={isEmpty || isLoading || memory.busy}>
        <Trash2 className="h-4 w-4" />
      </Button>
    </AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{t('确认清空对话？', 'Clear all messages?')}</AlertDialogTitle>
        <AlertDialogDescription>{t('清空后当前所有对话记录将被删除，且无法恢复。', 'All current messages will be deleted and cannot be recovered.')}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>{t('取消', 'Cancel')}</AlertDialogCancel>
        <AlertDialogAction onClick={handleClearWithVoice}>{t('确认清空', 'Clear')}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
  const extraControl = <details ref={extrasRef} className="chat-input-extras">
    <summary><Plus size={18} aria-hidden="true" />{t('补充资料', 'Add details')}</summary>
    <div className="chat-input-extras-panel">
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label>{t('发动机型号', 'Engine model')}<input value={engineModel} onChange={event => setEngineModel(event.target.value)} maxLength={100} disabled={isLoading || memory.busy} className="mt-1 h-10 w-full rounded-md border border-border bg-background px-3 text-sm" /></label>
        <label>{t('故障码原文（逗号分隔）', 'Fault codes (comma separated)')}<input value={faultCodeInput} onChange={event => setFaultCodeInput(event.target.value)} maxLength={660} disabled={isLoading || memory.busy} className="mt-1 h-10 w-full rounded-md border border-border bg-background px-3 text-sm" /></label>
      </div>
      <label className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-3 py-2"><Paperclip className="h-3.5 w-3.5" />{t('添加故障文本', 'Add fault text')}<input type="file" accept=".txt,.log,.csv,.json,text/plain,text/csv,application/json" disabled={isLoading || memory.busy} className="sr-only" aria-label={t('添加故障信息文本文件', 'Add a fault information text file')} onChange={async event => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; try { setAttachment(await readDiagnosticTextAttachment(file, lang)); } catch (error) { toast.error(error instanceof Error ? error.message : t('读取文本失败', 'Could not read text')); } }} /></label>
      <p className="mt-1 text-muted-foreground">{t('支持 txt、log、csv、json 文本。发送时会附上文件内容，请先删去密钥和个人信息。暂不支持图片识别。', 'Attach a txt, log, csv or json file. Its text goes with your question. Remove secrets and personal information first. Images are not supported.')}</p>
    </div>
  </details>;

  const twinLink = (
    <Link to="/cognitive-twin" className="chat-twin-link shrink-0">
      <Thermometer size={16} aria-hidden="true" />{t('发动机过热 · 认知孪生演示', 'Engine overheating · Cognitive twin')}<ArrowUpRight size={15} aria-hidden="true" />
    </Link>
  );
  const hasDraft = Boolean(input.trim() || attachment);
  const promptIcons = [Thermometer, Cloud, MoveVertical, Cog];
  const examples = isEmpty && (
    <div className="chat-prompts" role="group" aria-label={t('填入示例问题', 'Insert a sample question')}
      data-has-draft={hasDraft}>
      {content.CHAT_QUICK_QUESTIONS.map((q, index) => {
        const Icon = promptIcons[index] ?? Tractor;
        return (
        <button type="button" key={q.zh} title={pick(q, lang)}
          onClick={() => {
            voiceDraftRef.current = false;
            setInput(pick(q, lang));
            textareaRef.current?.focus();
          }}
          disabled={hasDraft || isLoading || memory.busy || voice.isTranscribing || voice.isRecording}
          className="chat-chip">
          <Icon size={16} aria-hidden="true" />{pick(q.label, lang)}
        </button>
        );
      })}
    </div>
  );

  return (
    <div ref={workspaceRef} className="chat-glass">
      <div className="chat-toolbar">
        <h1 className="chat-toolbar-title" data-shared-target="diagnosis">
          <Activity aria-hidden="true" size={18} />{t('智能诊断', 'Diagnosis')}
        </h1>
        <div className="chat-toolbar-actions">
          <Button ref={contextTriggerRef} type="button" variant="ghost" size="sm" className="chat-machine-trigger"
            data-has-model={!!model.trim() || undefined} title={machineLabel}
            aria-label={`${t('机型与记录', 'Machine and history')}: ${machineLabel}`} aria-expanded={contextOpen} aria-controls="chat-machine-context" onClick={() => setContextOpen(open => !open)}>
            <Tractor size={17} aria-hidden="true" />
            <span className="chat-machine-name">{machineLabel}</span>
            <span className="chat-machine-key">{model.trim() || brand.trim() || machineLabel}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </Button>
          {!isEmpty && <ThreadTools key={memory.session?.id} t={t} messages={messages} thread={threadRef} busy={isLoading || memory.busy} />}
          <details ref={settingsRef} className="chat-settings">
            <summary aria-label={includeTelemetry ? t('回答设置，已附加仿真监测摘要', 'Answer settings, simulated monitoring attached') : t('回答设置', 'Answer settings')}><Settings2 size={17} aria-hidden="true" /><span>{t('设置', 'Settings')}</span>{includeTelemetry && <span className="chat-settings-active">{t('仿真已附', 'Sim on')}</span>}</summary>
            <div className="chat-settings-panel">
              <p className="chat-service-status" role="status" title={configurationHint}>{serviceStatus}</p>
              <div className="chat-mode-control">{modeControl}</div>
              <div className="chat-telemetry-control">{telemetryControl}</div>
            </div>
          </details>
          {clearControl}
        </div>
      </div>
      <div className="chat-workspace">
      <div className={isEmpty ? 'chat-thread chat-start' : 'chat-thread'}>
      <div ref={threadRef} onScroll={trackScroll} className="chat-scroll" role="log" aria-label={t('诊断对话', 'Diagnosis conversation')} aria-live="polite">
        <div className="chat-message-list">
          {isEmpty && <div className="chat-empty">
            <DiagnosticTractor />
            <h2>{t('农机遇到了什么问题？', 'What’s happening with your machine?')}</h2>
            <p>{t('说说哪里不对劲，记不清型号也可以。', 'Describe what feels off. A model number is optional.')}</p>
          </div>}
          {messages.map((msg, position) => (
            <div
              key={msg.id} data-chat-index={position}
              ref={msg.id === messages.at(-1)?.id ? lastMessageRef : undefined}
              className={`chat-message ${msg.role === 'user' ? 'is-user' : msg.role === 'error' ? 'is-error' : msg.role === 'loading' ? 'is-thinking' : 'is-answer'}`}
            >
              <span className="sr-only">{msg.role === 'user' ? t('你', 'You') : t('司稼', 'Sijia')}</span>
              <div className="chat-message-body">
                {msg.role === 'loading' ? (
                  PREMIUM_MOTION_ENABLED ? (
                    <ThinkingOrbs
                      state={orb === 'listening' ? 'searching' : orb}
                      label={orb === 'solving' ? t('整理判断…', 'Sorting the answer…') : t('检索资料…', 'Searching evidence…')}
                    />
                  ) : (
                    <div className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{t('正在核对资料…', 'Checking the evidence…')}</span>
                    </div>
                  )
                ) : msg.role === 'user' ? (
                  <div className="whitespace-pre-wrap">{msg.content}</div>
                ) : msg.role === 'error' ? (
                  <div>
                    <div className="whitespace-pre-wrap" role="alert">{msg.content}</div>
                    {msg.needsDeviceSelection && position === messages.length - 1 && (
                      <Button type="button" variant="secondary" size="sm" className="mt-3 gap-2"
                        aria-controls="chat-machine-context" aria-expanded={contextOpen} onClick={showDevicePicker}
                        disabled={isLoading || memory.busy || !memory.ready || sendBlocked || voice.isTranscribing || voice.isRecording}>
                        <Tractor className="h-4 w-4" aria-hidden="true" />{t('选择或新建设备', 'Choose or add a machine')}
                      </Button>
                    )}
                  </div>
                ) : (
                  <DiagnosticAnswer message={msg} current={position === messages.length - 1} question={messages[position - 1]?.role === 'user' ? messages[position - 1].content : ''} t={t} onAnswer={handleQuickQuestion} onDetail={addDetail} disabled={isLoading || memory.busy || sendBlocked || voice.isRecording || voice.isTranscribing} />
                )}
                {msg.role === 'assistant' && position === messages.length - 1 && messages[position - 1]?.role === 'user'
                  && offerOverheatWorkspace(messages[position - 1].content) && twinLink}
                {msg.role === 'assistant' && voice.hasVoiceControls(msg.id) && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/50 pt-2 text-xs">
                    {voice.playingMessageId === msg.id ? (
                      <button type="button" onClick={() => voice.stopPlayback()} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border px-2 py-1 text-foreground hover:border-primary" aria-label={t('停止播报', 'Stop playback')}>
                        <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />{t('停止播报', 'Stop')}
                      </button>
                    ) : (
                      <button type="button" onClick={() => voice.replayReply(msg.id, msg.content)} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border px-2 py-1 text-foreground hover:border-primary" aria-label={t('重播语音回答', 'Replay spoken answer')}>
                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />{t('重播', 'Replay')}
                      </button>
                    )}
                    {voice.ttsTruncatedMessageId === msg.id && <span className="text-muted-foreground">{t('朗读已截取前 600 字', 'Spoken reply truncated to the first 600 characters')}</span>}
                    {voice.ttsFailedMessageId === msg.id && <span className="text-muted-foreground">{t('语音播报失败，已只显示文字', 'Spoken reply failed; showing text only')}</span>}
                  </div>
                )}
              </div>
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>
      </div>

      <div className="chat-input-content">
        {!isEmpty && showLatest && <button type="button" className="chat-latest" aria-label={t('回到最新回答', 'Go to latest answer')} onClick={() => {
          followThread.current = true;
          setShowLatest(false);
          scrollToBottom();
        }}><ArrowDown size={17} /></button>}
        <form onSubmit={handleSubmit} className="chat-composer">
          {!memory.ready && memory.error && <div className="chat-memory-error" role="alert">
            <span>{t('诊断记忆暂不可用，尚未发送。', 'Diagnosis memory unavailable. Nothing sent.')}</span>
            <button type="button" onClick={memory.retry}>{t('重试连接', 'Retry connection')}</button>
          </div>}
          {attachment && <div className="chat-attachment mb-2 rounded-md border border-border p-2 text-xs"><div className="flex items-center justify-between gap-2"><span className="truncate">{attachment.name} · {attachment.text.length} {t('字符', 'characters')}</span><Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={isLoading} aria-label={t('移除文本报告', 'Remove text report')} onClick={() => setAttachment(undefined)}><X className="h-3.5 w-3.5" /></Button></div><details><summary className="cursor-pointer">{t('预览将发送的文本', 'Preview text to send')}</summary><pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words">{attachment.text}</pre></details></div>}
          {pendingTurn && (syncStatus === 'unsaved' || syncStatus === 'recovering' || pendingTurn.recovered) && <div role="alert" className="mb-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-xs leading-relaxed">
            <p className="font-medium">{pendingTurn.recovered
              ? t('已重新载入已保存记录。未保存内容仍保留在下方副本中，原问题已恢复为草稿。', 'The saved record has been reloaded. The unsaved content is kept in the copy below and the original question restored as a draft.')
              : syncStatus === 'recovering'
                ? t('正在重新载入已保存记录…', 'Reloading the saved record…')
                : pendingTurn.uncertain
                  ? t('网络中断，本轮保存结果未确认；继续发送已阻止，请先重新载入已保存记录核对。', 'The network was interrupted and this turn\'s save outcome is unconfirmed; further sending is blocked, please reload the saved record first to check.')
                  : t('本轮未保存到诊断记录；继续发送已阻止，请先重新载入已保存记录。', 'This turn was not saved to the diagnosis record; further sending is blocked, please reload the saved record first.')}</p>
            <p className="mt-1 text-muted-foreground">{t('原问题：', 'Original question: ')}{pendingTurn.question}</p>
            {pendingTurn.answer && <p className="mt-1 text-muted-foreground">{t('未保存的回答（仅页面副本）：', 'Unsaved answer (page copy only): ')}{pendingTurn.answer.slice(0, 200)}{pendingTurn.answer.length > 200 ? '…' : ''}</p>}
            {pendingStorageFailed && <p className="mt-1 font-medium text-destructive">{t('浏览器存储也失败，未保存内容仅保留在当前页面；请先导出，离开页面后将丢失。', 'Browser storage also failed, so the unsaved content is kept in this page only; export it first, it will be lost when you leave the page.')}</p>}
            <p className="mt-1 text-muted-foreground">{t('重新提交会生成新的回答，原回答不会自动保存到记录中。', 'Resubmitting will generate a new answer; the original answer will not be saved to the record automatically.')}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {!pendingTurn.recovered && <Button type="button" variant="secondary" size="sm" disabled={syncStatus === 'recovering' || memory.busy} onClick={() => void recoverSavedRecord()}>{t('重新载入已保存记录', 'Reload saved record')}</Button>}
              <Button type="button" variant="secondary" size="sm" onClick={exportPendingTurn}>{t('导出未保存内容', 'Export unsaved content')}</Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => void copyPendingTurn()}>{t('复制未保存内容', 'Copy unsaved content')}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => { if (window.confirm(t('丢弃未保存的问答副本？该轮将只留在已保存记录中，无法恢复。', 'Discard the unsaved copy? That turn will only remain in the saved record and cannot be recovered.'))) discardPendingTurn(); }}>{t('丢弃未保存副本', 'Discard unsaved copy')}</Button>
            </div>
          </div>}
          <div className="chat-compose-row">
            <Textarea
              aria-label={t('故障描述', 'Fault description')}
              aria-describedby="chat-input-help"
              aria-invalid={composedLength > 2000}
              ref={textareaRef}
              value={input}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder={isEmpty ? t('描述故障现象，或输入机型和故障码', 'Describe a symptom or enter a model and fault code') : t('补充情况或继续提问', 'Add details or ask a follow-up')}
              className="chat-draft"
              rows={1}
              disabled={isLoading || memory.busy || sendBlocked}
            />
            <div className="chat-composer-footer">
            {extraControl}
            <span id="chat-input-help" className="sr-only">{t('电脑上按 Enter 发送，Shift + Enter 换行。手机上点发送按钮。', 'Enter to send, Shift+Enter for a new line. On a phone, tap send.')}</span>
            <span className={`chat-character-count${composedLength > 2000 ? ' text-destructive' : ''}`} hidden={composedLength < 1500}>{composedLength} / 2000</span>
            {voice.voiceSupported !== false && (
              <Button
                type="button"
                size="icon"
                variant={voice.isRecording ? 'destructive' : 'ghost'}
                onClick={voice.toggleRecording}
                disabled={voice.voiceSupported !== true || isLoading || memory.busy || sendBlocked || voice.isTranscribing}
                className="shrink-0"
                aria-pressed={voice.isRecording}
                aria-label={voice.isRecording ? t('停止录音', 'Stop recording') : voice.isTranscribing ? t('正在识别语音', 'Transcribing speech') : t('开始语音输入', 'Start voice input')}
                title={voice.isRecording ? t('停止录音', 'Stop recording') : voice.voiceSupported === null ? t('正在检查语音服务…', 'Checking voice service…') : t('开始语音输入', 'Start voice input')}
              >
                {voice.isTranscribing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className={`h-4 w-4${voice.isRecording ? ' animate-pulse' : ''}`} />}
              </Button>
            )}
            {isLoading ? (
              <Button type="button" size="icon" onClick={handleStopRequest} aria-label={t('停止等待', 'Stop waiting')} title={t('停止等待', 'Stop waiting')}>
                <Square className="h-4 w-4" />
              </Button>
            ) : <Button
              type="submit"
              size="icon"
              disabled={(!input.trim() && !attachment) || composedLength > 2000 || !memory.ready || memory.busy || sendBlocked}
              className={PREMIUM_MOTION_ENABLED ? 'shrink-0 glass-press' : 'shrink-0'}
              data-motion={PREMIUM_MOTION_ENABLED ? 'glass-press' : undefined}
              aria-label={t('发送', 'Send')}
            >
              <ArrowUp size={21} aria-hidden="true" />
            </Button>}
            </div>
          </div>
          {(voice.isRecording || voice.isTranscribing) && (
            <p role="status" className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
              {voice.isRecording ? (
                <>
                  <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-destructive" aria-hidden="true" />
                  <span>{t('录音中', 'Recording')} {Math.floor(voice.recordSeconds)} / {VOICE_MAX_RECORD_SECONDS} {t('秒', 's')} · {t('再点一次结束', 'Tap again to stop')}</span>
                </>
              ) : (
                <span>{t('正在识别语音…', 'Transcribing speech…')}</span>
              )}
            </p>
          )}
          {sendError && <p role="alert" className="mt-2 text-xs text-destructive">{sendError}</p>}
        </form>
      </div>
      {examples}
      </div>
        <aside ref={contextPanelRef} id="chat-machine-context" hidden={!contextOpen} className="chat-context" aria-label={t('机具上下文', 'Machine context')}>
          <MachineContext onClose={() => { setContextOpen(false); contextTriggerRef.current?.focus(); }} {...contextProps} />
        </aside>
      </div>
    </div>
  );
}

// Only the summary needs to exist for a collapsed turn. Keep the native
// disclosure semantics and discard costly traces and Markdown on close.
function AnswerDetail({ className, summaryClass, summary, label, children }: {
  className: string; summaryClass?: string; label?: string; summary: ReactNode; children: () => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return <details className={className} onToggle={event => {
    if (event.target === event.currentTarget) setOpen(event.currentTarget.open);
  }}>
    <summary className={summaryClass ?? 'cursor-pointer'} title={label}>{summary}</summary>
    {open && children()}
  </details>;
}

function DiagnosticAnswer({ message, current, question, t, onAnswer, onDetail, disabled }: {
  question: string; current: boolean;
  message: ChatMessage; t: (zh: string, en: string) => string; onAnswer: (answer: string) => void; onDetail: (label: string) => void; disabled: boolean;
}) {
  const reply = message.diagnosticReply;
  const sources = message.knowledgeSources || [];
  const sourceLabel = (source: typeof sources[number]) => source.evidenceKind === 'general-knowledge' || source.entryType === '通识学习'
    ? t('通识（无手册页码）', 'General knowledge (no manual pages)')
    : source.evidenceKind === 'prompt' ? t('信息收集提示（非手册）', 'Information prompt (not a manual)')
    : [source.sourceTitle || source.sourceId || source.source, source.pages?.pdf ? t(`PDF第${source.pages.pdf}页`, `PDF p. ${source.pages.pdf}`) : '', source.pages?.printed ? t(`印刷第${source.pages.printed}页`, `Printed p. ${source.pages.printed}`) : ''].filter(Boolean).join(' · ');
  const used = sources.filter(source => source.usage === 'answer-evidence');
  const usedLabels = [...new Set(used.map(sourceLabel))];
  const style = reply?.answerStyle ?? 'balanced';
  const manuals = used.filter(source => source.evidenceKind === 'archive' && source.referenceVerification === 'verified');
  // A safety step can accompany a read-only fault table. Its cited rows
  // still answer the question, so keep them visible above the evidence drawer.
  const referenceList = reply?.supportLevel === 'reference_only' && !!reply.background?.length &&
    reply.background.every(item => item.evidenceIds.length && item.evidenceIds.every(id =>
      manuals.some(source => source.entryId === id)));
  const mainBackground = !!reply?.background?.length && !reply.causes.length && !reply.aiSupplement &&
    (referenceList || !reply.suggestions.length);
  const exhibit = exhibitReferences(reply);
  const briefCitations = [...new Set(manuals.map(source => {
    if (source.sourceId === 'SRC-HH-T70-20250414' && source.version === '2025-04-14') {
      return t('湖北省农业农村厅 · ', 'Hubei Agriculture Department · ') + source.version;
    }
    const publication = source.version?.match(/\bOM[A-Z]+\d+[A-Z]?(?: [A-Z]\d{1,2})?\b/)?.[0];
    const page = source.pages?.pdf;
    return [publication || source.sourceTitle || source.sourceId,
      page ? t('PDF 第 ' + page + ' 页', 'PDF p. ' + page) : source.entryId].filter(Boolean).join(' · ');
  }))];
  for (const ref of exhibit?.links ?? []) briefCitations.push(ref.title);
  const chart = manuals.length === 1 && manuals[0].applicability === 'matched' ? manuals[0] : undefined;
  const { finding: originalFinding, notice } = separateServiceNotice(reply?.understanding ?? '');
  const opening = message.coordination?.route === 'safe' && reply ? safetyOpening(reply, originalFinding) : undefined;
  const finding = opening?.finding ?? originalFinding;
  const localReference = chart && reply?.supportLevel === 'reference_only' && message.provider === 'knowledge-base' &&
    reply.sourceNote.endsWith(' ' + chart.entryId);
  const service = localReference && (chart.sourceId === 'SRC-JD-6M-OMAL249104-100001-CN' || chart.sourceId === augustSource)
    ? serviceFinding(finding, chart.scopeBoundary, chart.sourceId === augustSource) : undefined;
  const article = localReference && articleCaution(chart, reply.sourceNote);
  const boundaries = article ? [article] : service ? [service.remaining].filter(Boolean) : chart?.answerScope && reply?.sourceNote.startsWith(chart.answerScope)
    ? [chart.answerScope]
    : [...new Set(manuals.flatMap(source =>
      compactAnswerBoundaries(source.scopeBoundary ?? '', reply?.understanding ?? '')))];
  // The row's original application condition remains in the visible
  // answer. Keep the complete publication notes and evidence accessible.
  const printedConditions = referenceList && manuals.length > 0 && !!reply?.understanding.includes('\n适用条件为') &&
    manuals.every(source => source.entryId?.startsWith('TF1000-') && source.applicability === 'matched');
  const instructionsFirst = style === 'steps' || reply?.suggestions.some(step => step.priority === 0);
  const generalCauses = reply?.causes.every(cause => cause.basis === 'general_hypothesis');
  const precaution = reply && singlePrecaution(reply);
  const steps = precaution ? <p className="chat-precaution">{precaution}</p> : !opening && reply?.suggestions.length ? <section className="chat-steps mt-4">
    <h3 className="mb-2 font-semibold">{t('建议先做', 'Suggested next steps')}</h3>
    <ol className="list-decimal space-y-2 pl-5">{[...reply.suggestions].sort((a, b) => a.priority - b.priority)
      .map((suggestion, index) => <li key={index} data-urgent={suggestion.priority === 0 || undefined}>{suggestion.text}</li>)}</ol>
  </section> : null;
  const badge = chatPathBadge(message.coordination, message.fallbackReason, message.provider, reply);
  const badgeLabel = {
    'source-answer': t('来源回答', 'Source answer'),
    observation: t('现象整理', 'Reported observations'),
    clarify: t('需补充信息', 'Needs clarification'),
    'ai-assist': t('AI 辅助', 'AI assisted'),
    'safety-fallback': message.coordination?.route === 'safe' ? t('安全提醒', 'Safety advice') : t('本地回答', 'Local answer'),
  }[badge];
  const safety = badge === 'safety-fallback' && message.coordination?.route === 'safe';
  const alreadyDisclosed = /未配置外部 AI|已尝试外部 AI|当前环境只启用本地|本次没有调用外部/.test(reply?.understanding ?? '');
  const badgeReason = alreadyDisclosed ? undefined : message.fallbackReason === 'not_configured'
    ? t('外部AI未配置，使用本地资料。', 'External AI is not configured; local evidence is used.')
    : message.fallbackReason === 'provider_unavailable'
    ? t('外部AI不可用，已回退本地资料。', 'External AI was unavailable; local evidence is used.')
    : message.coordination?.reason === 'identity_required'
    ? t('需要先确认机型和配置。', 'Confirm the machine and configuration first.')
    : message.coordination?.reason === 'high_risk_restricted'
    ? t('高风险动作需核对手册与专业人员。', 'High-risk actions require the manual and a professional.')
    : undefined;
  const contextFollowups = [
    t('驾驶室 / 防翻架配置', 'Cab / ROPS configuration'),
    t('驱动形式（两驱 / 四驱）', 'Driveline (2WD / 4WD)'),
    t('排放阶段或市场', 'Emission stage or market'),
  ];
  return <div className="chat-answer" data-answer-style={style}>
    {opening ? <section className="chat-safety-opening">
      <p className="chat-safety" role="status">{t('安全提醒', 'Safety advice')}
        {badgeReason && message.coordination?.reason !== 'high_risk_restricted' && ' · ' + badgeReason}</p>
      <p>{opening.warning}</p>
      <p>{opening.advice}</p>
    </section> : safety && <p className="chat-safety" role="status">{badgeLabel}{badgeReason && ' · ' + badgeReason}</p>}
    {reply ? <>
      {service ? <>
        {service.torques && <dl className="chat-torques" aria-label={reply.topic}>
          {service.torques.map(part => <div key={part.name}>
            <dt>{part.name}</dt>
            <dd><strong>{part.value}</strong><span>{part.tool}</span></dd>
          </div>)}
        </dl>}
        <p className="chat-lead whitespace-pre-wrap">{service.body}</p>
        <p className="chat-service-scope">{service.applicability}</p>
      </> : <p className="chat-lead whitespace-pre-wrap">{finding}</p>}
      {mainBackground && (referenceList
        ? <ul className="mt-2 list-disc space-y-1 pl-5">{reply.background?.map((item, index) =>
          <li key={index} className="whitespace-pre-wrap">{item.text}</li>)}</ul>
        : reply.background?.map((item, index) => <p key={index} className="mt-2 whitespace-pre-wrap">{item.text}</p>))}
      {printedConditions && boundaries.length > 0 && <details className="chat-answer-extra mt-3" open={style === 'conditions'}>
        <summary>{t('手册版本与适用范围', 'Manual edition and scope')}</summary>
        {boundaries.map(line => <p key={line} className="mt-2">{line}</p>)}
      </details>}
      {!printedConditions && boundaries.length > 0 && <section className="chat-answer-conditions text-sm">
        {style === 'conditions' && <h3 className="mb-1 font-semibold">{t('适用条件与例外', 'Conditions and exceptions')}</h3>}
        {boundaries.map(line => <p key={line} className="mt-1">{line}</p>)}
      </section>}
      {instructionsFirst && steps}
      {!mainBackground && !!reply.background?.length && <details className="chat-answer-extra mt-4" open={!isAnswerExtraFoldedByDefault('background')}><summary>{t('通用原理参考（非本机结论，需核对）', 'General principles (not a vehicle diagnosis; verify)')}</summary>{reply.background.map((item, index) => <p key={index} className="mt-2">{item.text}</p>)}</details>}
      {reply.causes.length > 0 && <section className="mt-4"><h3 className="mb-2 font-semibold">{generalCauses ? t('可能原因（通用分析，需核实）', 'Possible causes to verify · general analysis') : t('可能原因，仍需核实', 'Possible causes to verify')}</h3><ul className="space-y-2 pl-4 list-disc">{reply.causes.map((cause, index) => <li key={index}>{cause.text}{!generalCauses && cause.basis === 'general_hypothesis' && <span className="ml-1 text-xs text-muted-foreground">{t('（通用分析，非本机结论）', ' (general analysis, not a vehicle diagnosis)')}</span>}</li>)}</ul></section>}
      {reply.aiSupplement && <section className="mt-4"><h3 className="mb-2 font-semibold">{t('AI 补充分析（推断，需核对）', 'AI analysis (inference, verify before use)')}</h3><div className="prose prose-sm max-w-none overflow-x-auto dark:prose-invert"><DeferredMarkdown>{reply.aiSupplement}</DeferredMarkdown></div></section>}
      {!instructionsFirst && steps}
      {reply.questions.length > 0 && <section className="chat-follow-up">
        <h3 className="sr-only">{t('再确认一下', 'Follow-up')}</h3>
        {reply.questions.map((question, index) => <div key={index}>
          <p>{question.text}</p>
          {current && !!question.options?.length && <div className="chat-options">
            {question.options.map((option, optionIndex) => <button key={optionIndex} type="button"
              disabled={disabled} className="chat-follow-up-option"
              onClick={() => onAnswer(/^[A-Z].+\?$/.test(question.text) ? option : `补充：${option}`)}>{option}</button>)}
          </div>}
        </div>)}
      </section>}
    </> : <div className="prose prose-sm max-w-none overflow-x-auto dark:prose-invert"><DeferredMarkdown>{message.localSummary || message.content}</DeferredMarkdown></div>}
    {!safety && (notice || badgeReason || badge === 'ai-assist') && <p className="chat-origin">
      {badge === 'ai-assist' && <span>{badgeLabel}</span>}{notice ? t('本次仅用本地资料', 'Local evidence only') : badgeReason}
    </p>}
    {reply?.illustration && <IllustrationLink value={reply.illustration} t={t} source={chart?.sourceId} />}
    <div className="chat-response-footer" data-has-citations={!!briefCitations.length}>
    {message.role === 'assistant' && <AnswerDetail className="chat-evidence mt-4" summaryClass="chat-citation"
      label={t('查看依据与核对项', 'View evidence and checks')} summary={<>
        {briefCitations.length ? <BookOpen size={15} aria-hidden="true" /> : <Info size={16} aria-hidden="true" />}
        <span>{briefCitations.length ? <>
          {briefCitations[0]}{briefCitations.length > 1 ? ' +' + (briefCitations.length - 1) : ''}
          {style === 'evidence' && manuals[0]?.entryId ? ' · ' + manuals[0].entryId : ''}
          <span className="sr-only">{t('查看依据与核对项', 'View evidence and checks')}</span>
        </> : <span className="sr-only">{t('查看依据与核对项', 'View evidence and checks')}</span>}</span>
      </>}>
      {() => {
        const rows = evidenceRows(message.roleFlow, sources).filter(row => row.items.length);
        return <div className="chat-evidence-body mt-3 space-y-4 text-xs leading-relaxed text-muted-foreground">
          <p>{badgeLabel}{opening && message.coordination?.reason === 'high_risk_restricted' && badgeReason && ' · ' + badgeReason}</p>
          {notice && <p>{notice}</p>}
          {usedLabels.length > 0 && <p>{t('依据：', 'Evidence: ')}{usedLabels.slice(0, 2).join('；')}{usedLabels.length > 2 ? t(`，另${usedLabels.length - 2}项见详情`, `; ${usedLabels.length - 2} more in details`) : ''}</p>}
          {exhibit ? <><div className="chat-manual-refs">{exhibit.links.map(link => {
            const { page } = link;
            return <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">
              <BookOpen size={16} aria-hidden="true" />
              <span>{link.title}{page && ' · ' + t('PDF 第 ' + page + ' 页', 'PDF p. ' + page)}
                <small>{link.source}</small></span>
              <span>{page ? t('原厂手册', 'Manual') : t('规格资料', 'Specifications')} ↗</span>
            </a>;
          })}</div>{exhibit.note && <p>{exhibit.note}</p>}</>
            : reply?.sourceNote && <p>{compactLegacyGeneralSourceNote(reply.sourceNote)}</p>}
          {rows.length > 0 && <section aria-label={t('证据路径', 'Evidence path')}>
            <h3 className="mb-3 text-sm font-semibold text-foreground">{t('证据路径：现象 → 原因 → 检查 → 处理 → 复检', 'Evidence path: phenomenon → cause → check → action → retest')}</h3>
            <div className="chat-evidence-grid">{rows.map(row => <section key={row.id} className="rounded-md border border-border/60 p-2"><h4 className="font-medium text-foreground">{langLabel(row, t)}</h4><ul className="mt-2 space-y-2 text-xs">{row.items.map(item => <li key={item.entryId}><p className="text-foreground">{item.heading}</p><p>{item.source?.sourceTitle || item.source?.source || t('来源待核实', 'Source pending')}</p><p>{item.source?.pages?.pdf ? t(`PDF第${item.source.pages.pdf}页`, `PDF p. ${item.source.pages.pdf}`) : t('页码待核实', 'Page pending')}</p><p>{item.source?.scopeBoundary || t('适用范围待核实', 'Scope pending')}</p></li>)}</ul></section>)}</div>
          </section>}
          <EvidenceReview sources={sources} t={t} />
          {current && reply && !safety && (reply.questions.length > 0 || style === 'conditions' && !boundaries.length) &&
            <details className="chat-answer-extra">
              <summary>{t('补充适用条件', 'Add applicability')}</summary>
              <div className="chat-options">{contextFollowups.map(option => <button key={option}
                type="button" disabled={disabled} className="chat-follow-up-option"
                onClick={() => onDetail(option)}>{option}</button>)}</div>
            </details>}
          {message.coordinationMessage && <p>{message.coordinationMessage}</p>}
          <p>{[message.provider, message.model, message.answerMode].filter(Boolean).join(' · ')}{message.knowledgeChunks !== undefined ? t(` · 检索${message.knowledgeChunks}条`, ` · ${message.knowledgeChunks} snippets`) : ''}</p>
          {!notice && message.fallbackReason && <p>{message.fallbackReason === 'not_configured' ? t('外部AI未配置，本次使用本地资料。', 'External AI is not configured; using local evidence.') : t('外部AI暂不可用，本次回退本地资料。', 'External AI was unavailable; using local evidence.')}</p>}
          {(message.coordination || message.diagnosisTrace || message.roleFlow) && (
            <AnswerDetail className="chat-trace" summary={t('检索详情', 'Retrieval details')}>
              {() => <>
                <p>{t('相关性分数是未标定的检索匹配，不是诊断准确率。', 'Relevance scores are uncalibrated retrieval matches, not diagnostic accuracy.')}</p>
                <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/50 p-3">{JSON.stringify({ coordination: message.coordination, trace: message.diagnosisTrace, roleFlow: message.roleFlow }, null, 2)}</pre>
              </>}
            </AnswerDetail>
          )}
          <AnswerDetail className="chat-saved-answer" summary={t('查看保存的完整答复', 'Saved full answer')}>
            {() => <div className="prose prose-sm mt-2 max-w-none overflow-x-auto dark:prose-invert"><DeferredMarkdown>{message.content}</DeferredMarkdown></div>}
          </AnswerDetail>
        </div>;
      }}
    </AnswerDetail>}
    <div className="chat-response-actions">
      <button type="button" className="chat-copy" title={t('复制完整回答', 'Copy full answer')} aria-label={t('复制完整回答', 'Copy full answer')}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(message.content);
            toast.success(t('回答已复制', 'Answer copied'));
          } catch { toast.error(t('浏览器未允许复制，请选中文字复制。', 'Select the answer to copy it manually.')); }
        }}><Copy size={16} aria-hidden="true" /></button>
      {manuals.length > 0 && <PointLink source={manuals[0]} compact t={t} />}
      {reply && question && <AnswerFeedback id={reply.feedbackKey ?? ('turn_' + sha256Hex(message.id).slice(0, 32))} question={question} style={style} t={t} />}
    </div>
    </div>
  </div>;
}

function langLabel(row: { zh: string; en: string }, t: (zh: string, en: string) => string) { return t(row.zh, row.en); }

function MachineContext({
  onClose, t, typeOptions, machineType, setMachineType, brand, setBrand, model, setModel,
  isLoading, memory, profile, deviceName, setDeviceName, hours, setHours, deviceNotes, setDeviceNotes, progress, setProgress,
}: {
  onClose?: () => void;
  t: (zh: string, en: string) => string;
  typeOptions: readonly string[];
  machineType: string;
  setMachineType: (value: string) => void;
  brand: string;
  setBrand: (value: string) => void;
  model: string;
  setModel: (value: string) => void;
  isLoading: boolean;
  memory: ReturnType<typeof useChatSession>['memory'];
  profile: Parameters<ReturnType<typeof useChatSession>['memory']['saveProfile']>[0];
  deviceName: string;
  setDeviceName: (value: string) => void;
  hours: string;
  setHours: (value: string) => void;
  deviceNotes: string;
  setDeviceNotes: (value: string) => void;
  progress: string;
  setProgress: (value: string) => void;
}) {
  const separator = ' · ';
  const [hud, setHud] = useState<'machine' | 'scope' | 'progress'>('machine');
  const plate = [machineType, brand, model].filter(Boolean).join(separator);
  const hudSteps = [
    ['machine', t('机具', 'Machine')],
    ['scope', t('边界', 'Scope')],
    ['progress', t('进度', 'Progress')],
  ] as const;
  return (
    <div className="text-left">
      {PREMIUM_MOTION_ENABLED && (
        <section className="chat-hud" aria-label={t('诊断步骤', 'Diagnosis steps')}>
          <div className="morph-steps" role="tablist" aria-label={t('诊断步骤', 'Diagnosis steps')}>
            {hudSteps.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={hud === id} onClick={() => setHud(id)}>{label}</button>
            ))}
          </div>
          <MorphingPanel stepKey={hud}>
            <div role="tabpanel">
              {hud === 'machine' && <p>{plate || t('尚未填写铭牌', 'No plate yet')}<br />{t('核对铭牌上的完整型号。', 'Check the full model on the plate.')}</p>}
              {hud === 'scope' && <p>{t('回答依据是已索引资料。系列资料不能代替具体机型，适用范围仍需核对。', 'Answers follow indexed evidence. Series documents do not replace a specific model, and scope still needs a check.')}</p>}
              {hud === 'progress' && <p>{progress.trim() || t('还没有本次检查进度。', 'No check progress yet.')}<br />{t('保存后留在这台设备的诊断记忆里。', 'After you save it, it stays with this device’s diagnosis memory.')}</p>}
            </div>
          </MorphingPanel>
        </section>
      )}
      <div className="mb-3 flex items-center justify-between gap-3 text-xs font-medium text-primary">
        <span>{t('机型与记录', 'Machine and history')}</span>
        <div className="flex items-center gap-2"><Link to="/knowledge" className="underline underline-offset-4">{t('浏览资料', 'Browse evidence')}</Link>{onClose && <button type="button" className="chat-context-close" aria-label={t('关闭机型设置', 'Close machine settings')} onClick={onClose}><X className="h-4 w-4" /></button>}</div>
      </div>
      <div className="chat-fields grid grid-cols-1 gap-2 sm:grid-cols-3">
        <select aria-label={t('农机类型', 'Machine type')} value={machineType} onChange={(event) => setMachineType(event.target.value)} disabled={isLoading || memory.busy} className="h-10 rounded-md border border-border bg-background px-3 text-sm text-foreground disabled:opacity-60">
          <option value="">{t('类型', 'Type')}</option>
          {typeOptions.map((label, index) => <option key={MACHINE_TYPES_ZH[index]} value={MACHINE_TYPES_ZH[index]}>{label}</option>)}
        </select>
        <input aria-label={t('品牌', 'Brand')} maxLength={100} value={brand} onChange={(event) => setBrand(event.target.value)} placeholder={t('品牌（选填）', 'Brand (optional)')} disabled={isLoading || memory.busy} className="h-10 rounded-md border border-border bg-background px-3 text-sm text-foreground disabled:opacity-60" />
        <input aria-label={t('型号', 'Model')} maxLength={100} value={model} onChange={(event) => setModel(event.target.value)} placeholder={t('型号（选填）', 'Model (optional)')} disabled={isLoading || memory.busy} className="h-10 rounded-md border border-border bg-background px-3 text-sm text-foreground disabled:opacity-60" />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{t('完整型号与配置帮助限定资料范围；系列资料不能直接代替具体机型。带入的问题仅预填，由你确认后发送。', 'The complete model and configuration define applicability. Series documents do not replace specific-model evidence. Imported questions are drafts for you to review and send.')}</p>
      <details className="chat-evidence mt-4 border-t border-border/60 pt-3">
        <summary className="cursor-pointer text-sm font-medium">{t('诊断记忆', 'Diagnosis memory')}{separator}{memory.ready ? t('已连接', 'Connected') : t('未就绪', 'Not ready')}</summary>
        <div className="chat-evidence-body">
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{typeof __AGRIDX_DEV_PREVIEW__ !== 'undefined' && __AGRIDX_DEV_PREVIEW__ ? t('开发预览的档案与对话仅保存在当前浏览器，清除网站数据会删除。检查结果是用户报告。', 'Preview profiles and chats stay in this browser. Clearing site data deletes them. Checks are user reports.') : t('档案与对话保存到后端，同一浏览器重新打开可继续。清除浏览器身份后无法自动恢复；检查结果是用户报告。', 'Profiles and chats are saved on the server for this browser. Clearing browser identity prevents automatic recovery; checks are user reports.')}</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <select id="chat-device-profile" aria-label={t('选择设备档案', 'Select device profile')} value={memory.deviceId} disabled={isLoading || memory.busy || !memory.ready} onChange={(event) => memory.selectDevice(event.target.value)} className="h-10 min-w-0 rounded-md border border-border bg-background px-3 text-sm">
              <option value="">{t('新设备（独立档案）', 'New device (separate profile)')}</option>
              {memory.devices.map((device) => <option key={device.id} value={device.id}>{device.name}{separator}{device.model || device.brand}</option>)}
            </select>
            <select aria-label={t('继续历史诊断', 'Resume diagnosis')} value={memory.session?.id || ''} disabled={isLoading || memory.busy || !memory.ready} onChange={(event) => { if (event.target.value) void memory.restore(event.target.value); }} className="h-10 min-w-0 rounded-md border border-border bg-background px-3 text-sm">
              <option value="">{t('继续历史诊断…', 'Resume a diagnosis…')}</option>
              {memory.sessions.map((session) => <option key={session.id} value={session.id}>{memory.devices.find((device) => device.id === session.deviceId)?.name}{separator}{session.title}</option>)}
            </select>
            <label className="text-xs">{t('设备名称（区分不同车辆）', 'Device name (identify the vehicle)')}<input maxLength={100} value={deviceName} onChange={(event) => setDeviceName(event.target.value)} disabled={isLoading || memory.busy} className="mt-1 h-10 w-full rounded-md border border-border bg-background px-3 text-sm" /></label>
            <label className="text-xs">{t('使用小时数（选填）', 'Operating hours (optional)')}<input type="number" min="0" max="1000000" step="any" value={hours} onChange={(event) => setHours(event.target.value)} disabled={isLoading || memory.busy} className="mt-1 h-10 w-full rounded-md border border-border bg-background px-3 text-sm" /></label>
          </div>
          <label className="mt-3 block text-xs">{t('设备维护记录（用户提供）', 'Maintenance notes (user reported)')}<Textarea value={deviceNotes} maxLength={2000} onChange={(event) => setDeviceNotes(event.target.value)} disabled={isLoading || memory.busy} className="mt-1" rows={2} /></label>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" disabled={isLoading || memory.busy || !memory.ready || !deviceName.trim()} onClick={() => void memory.action(async () => { await memory.saveProfile(profile); })}>{t('保存设备档案', 'Save device profile')}</Button>
            <Button variant="secondary" size="sm" disabled={isLoading || memory.busy || !memory.ready} onClick={memory.newDiagnosis}>{t('本机新建诊断', 'New diagnosis for this machine')}</Button>
            <Button variant="ghost" size="sm" disabled={isLoading || memory.busy || !memory.deviceId} onClick={() => { if (window.confirm(t('删除此设备及其全部诊断记录？无法恢复。', 'Delete this device and all its diagnoses? This cannot be undone.'))) void memory.deleteDevice(); }}>{t('删除设备及记录', 'Delete device and records')}</Button>
          </div>
          <label className="mt-3 block text-xs">{t('本次检查进度（已检查项目、结果、待检查项）', 'Progress (checks done, results, remaining checks)')}<Textarea value={progress} maxLength={2000} onChange={(event) => setProgress(event.target.value)} disabled={isLoading || memory.busy || !memory.session} placeholder={t('例如：电瓶已检查正常；下一步检查接线。', 'Example: Battery checked, reported normal; wiring check pending.')} className="mt-1" rows={2} /></label>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" disabled={isLoading || memory.busy || !memory.session || progress.trim() === memory.session.progress} onClick={() => void memory.saveProgress(progress)}>{t('保存检查进度', 'Save progress')}</Button>
            <Button variant="ghost" size="sm" disabled={isLoading || memory.busy || !memory.session} onClick={() => { if (window.confirm(t('删除本次诊断及检查进度？设备档案保留。', 'Delete this diagnosis and progress? Keep the device profile.'))) void memory.deleteDiagnosis(); }}>{t('删除本次诊断', 'Delete diagnosis')}</Button>
          </div>
          {memory.session?.summary && <details className="mt-3 text-xs"><summary className="cursor-pointer">{t('查看历史用户报告节选', 'Older user report excerpts')}</summary><p className="mt-2 whitespace-pre-wrap text-muted-foreground">{memory.session.summary}</p></details>}
          {memory.error && <p role="alert" className="mt-2 text-xs text-destructive">{memory.error}</p>}
          {!memory.ready && <Button variant="secondary" size="sm" className="mt-2" onClick={memory.retry}>{t('重试连接记忆', 'Retry memory connection')}</Button>}
        </div>
      </details>
    </div>
  );
}
