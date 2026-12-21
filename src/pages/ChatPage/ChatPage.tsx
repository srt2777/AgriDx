import { sha256Hex } from '../../../shared/sha256';
import { compactAnswerBoundaries } from '../../features/chat/presentation';
import { AnswerFeedback } from './AnswerFeedback';
import { EvidenceReview } from './EvidenceReview';
import { useUiCopy } from '@/ui/useUiCopy';
import type { DiagnosisMode } from '../../../shared/diagnosis';
import { useRef, useEffect, useCallback, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react';
import { Send, Trash2, Loader2, Bot, User, Sparkles, Square, Paperclip, X, Settings2, Mic, Volume2, VolumeX } from 'lucide-react';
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
import { LiquidGlass } from '@/components/ui/liquid-glass';
import { Link, useLocation } from 'react-router-dom';
import content, { pick } from '@/data/content';
import { useLang } from '@/hooks/useLang';
import { useUiVersion } from '@/hooks/useUiVersion';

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
  const handoff: unknown = location.state;
  const lang = useLang();
  const version = useUiVersion();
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
    if (!node || version !== 'new') return;
    const fit = () => {
      const viewport = window.visualViewport;
      const available = Math.max(240, (viewport?.height ?? window.innerHeight) + (viewport?.offsetTop ?? 0) - node.getBoundingClientRect().top - 12);
      node.style.setProperty('--chat-available-height', `${available}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    if (node.parentElement) observer.observe(node.parentElement);
    window.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('resize', fit);
    return () => { observer.disconnect(); window.removeEventListener('resize', fit); window.visualViewport?.removeEventListener('resize', fit); node.style.removeProperty('--chat-available-height'); };
  }, [version]);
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
  } = useChatSession({ handoff, translate: t, focusInput, telemetrySummary, minLoadingMs: version === 'new' && PREMIUM_MOTION_ENABLED ? 900 : 0, onTurnSettled: (turn) => voiceApiRef.current?.handleTurnSettled(turn.messageId, turn.role, turn.content) });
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
  const orb = useDiagnosisOrb(PREMIUM_MOTION_ENABLED && version === 'new' && isLoading);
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
  // The classic immersive context panel starts closed on every viewport: it
  // overlays the thread instead of pushing messages down, so it is never a
  // resident row. The new-version panel also started closed.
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
    // Shared by both versions: the new-version settings/extras details only
    // exist there (their refs stay null in the classic UI), while the
    // context panel exists in both, so outside-click and Escape handling
    // must also run for the classic floating panel.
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
  }, [contextOpen, version]);

  const scrollToBottom = useCallback(() => {
    if (!followThread.current) return;
    if (version === 'new' && threadRef.current) threadRef.current.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'auto' });
    else messagesEndRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
  }, [version]);
  useEffect(() => {
    const last = messages.at(-1);
    const previous = previousLastMessage.current;
    previousLastMessage.current = last && { id: last.id, role: last.role };
    if (version === 'old' && messages.length === 0) return;
    // When a long reply replaces its loading row, start at its beginning so the
    // first diagnosis and safety guidance are not scrolled out of view.
    if (version === 'new' && followThread.current && previous?.id === last?.id && previous?.role === 'loading' && last?.role !== 'loading') {
      const thread = threadRef.current;
      const message = lastMessageRef.current;
      if (thread && message) {
        thread.scrollTo({ top: thread.scrollTop + message.getBoundingClientRect().top - thread.getBoundingClientRect().top - 12, behavior: 'auto' });
        return;
      }
    }
    scrollToBottom();
  }, [messages, scrollToBottom, version]);

  useEffect(() => {
    const timer = window.setTimeout(focusInput, 100);
    return () => window.clearTimeout(timer);
  }, [focusInput, version]);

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
  const composedLength = composeDiagnosticQuestion(input, attachment).length;
  const plate = [machineType, brand, model].filter(Boolean).join(' · ');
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
    <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2${version === 'old' ? ' rounded-md border border-border px-3 py-2' : ''}`}><input type="checkbox" checked={includeTelemetry} onChange={event => setIncludeTelemetry(event.target.checked)} disabled={isLoading || memory.busy} />{t('携带仿真监测摘要', 'Attach simulated monitoring summary')}</label>
    {includeTelemetry && <div className="min-w-0 rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2"><p>{t('发送前预览；将发送给所选模型服务。', 'Preview before sending; it will be sent to the selected model service.')}</p><pre className="mt-1 max-h-20 overflow-auto whitespace-pre-wrap">{telemetrySummary?.text}</pre><p className="mt-1 font-medium">{t('以下为仿真演示数据，不是真实设备读数，不得据此给出确定性故障结论。', 'Simulation demo data, not real device readings; do not use it for a definitive fault conclusion.')}</p></div>}
  </>;
  const clearControl = <AlertDialog>
    <AlertDialogTrigger asChild>
      <Button variant={version === 'new' ? 'ghost' : 'secondary'} size={version === 'new' ? 'icon' : 'sm'} className="chat-clear shrink-0" aria-label={t('清空对话', 'Clear conversation')} title={t('清空对话', 'Clear conversation')} disabled={isEmpty || isLoading || memory.busy}>
        <Trash2 className="h-4 w-4" />
        {version === 'old' && <span className="hidden sm:inline">{t('清空对话', 'Clear')}</span>}
      </Button>
    </AlertDialogTrigger>
    <AlertDialogContent portalContainer={version === 'old' ? document.querySelector<HTMLElement>('.classic-version-shell .fluid-body') ?? undefined : undefined}>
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
  const extraControl = <details ref={version === 'new' ? extrasRef : undefined} className={version === 'new' ? 'chat-input-extras is-popover' : 'chat-input-extras mb-2 text-xs'}>
    <summary className="cursor-pointer py-1">{version === 'new' ? t('补充资料', 'Add details') : t('补充发动机、故障码或文本报告（选填）', 'Add engine, fault codes or a text report (optional)')}{version === 'new' && (engineModel.trim() || faultCodeInput.trim()) && <span className="chat-extras-active">{t('已填写', 'Added')}</span>}</summary>
    <div className={version === 'new' ? 'chat-input-extras-panel' : undefined}>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label>{t('发动机型号', 'Engine model')}<input value={engineModel} onChange={event => setEngineModel(event.target.value)} maxLength={100} disabled={isLoading || memory.busy} className="mt-1 h-10 w-full rounded-md border border-border bg-background px-3 text-sm" /></label>
        <label>{t('故障码原文（逗号分隔）', 'Fault codes (comma separated)')}<input value={faultCodeInput} onChange={event => setFaultCodeInput(event.target.value)} maxLength={660} disabled={isLoading || memory.busy} className="mt-1 h-10 w-full rounded-md border border-border bg-background px-3 text-sm" /></label>
      </div>
      <label className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-3 py-2"><Paperclip className="h-3.5 w-3.5" />{t('添加故障文本', 'Add fault text')}<input type="file" accept=".txt,.log,.csv,.json,text/plain,text/csv,application/json" disabled={isLoading || memory.busy} className="sr-only" aria-label={t('添加故障信息文本文件', 'Add a fault information text file')} onChange={async event => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; try { setAttachment(await readDiagnosticTextAttachment(file)); } catch (error) { toast.error(error instanceof Error ? error.message : t('读取文本失败', 'Could not read text')); } }} /></label>
      <p className="mt-1 text-muted-foreground">{t('仅UTF-8的txt/log/csv/json，最多16KB；发送时文字随问题提交。暂不支持照片识别，请勿包含密钥或个人资料。', 'UTF-8 txt/log/csv/json only, up to 16KB. Text is submitted with your question when sent. Photo recognition is unavailable; omit secrets and personal information.')}</p>
    </div>
  </details>;

  return (
    <div ref={workspaceRef} className={`flex h-[calc(100dvh-5.625rem)] flex-col chat-glass${version === 'new' ? ' is-premium' : ''}`}>
      <Link to="/cognitive-twin" className="px-4 py-2 text-sm text-primary underline shrink-0">{t('发动机过热：打开认知孪生工作台 →', 'Engine overheating: open cognitive twin →')}</Link>
      {version === 'old' ? <LiquidGlass
        variant="regular"
        className="chat-bar-glass"
        contentClassName="chat-bar-content flex items-center justify-between border-b border-border/60 px-4 py-3 md:px-6"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-foreground">{t('司稼 · 拖拉机智能运维智能体', 'Sijia · Tractor Intelligent O&M Agent')}</div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground" role="status">
              <span title={configurationHint}>{serviceStatus}</span>
            </div>
          </div>
        </div>
        {clearControl}
      </LiquidGlass> : <div className="chat-toolbar">
        <strong className="chat-toolbar-title" data-shared-target="diagnosis">{t('司稼 · 拖拉机智能运维智能体', 'Sijia · Tractor Intelligent O&M Agent')}</strong>
        <div className="chat-toolbar-actions">
          <Button ref={contextTriggerRef} type="button" variant="ghost" size="sm" className="chat-machine-trigger" aria-label={`${t('机型与记录', 'Machine and history')}: ${[machineType, brand, model].filter(Boolean).join(' ') || t('选择机型', 'Choose machine')}`} aria-expanded={contextOpen} aria-controls="chat-machine-context" onClick={() => setContextOpen(open => !open)}>
            <Settings2 className="h-4 w-4" aria-hidden="true" /><span>{[machineType, brand, model].filter(Boolean).join(' ') || t('选择机型', 'Choose machine')}</span>
          </Button>
          <details ref={settingsRef} className="chat-settings">
            <summary aria-label={includeTelemetry ? t('回答设置，已附加仿真监测摘要', 'Answer settings, simulated monitoring attached') : t('回答设置', 'Answer settings')}>{t('设置', 'Settings')}{includeTelemetry && <span className="chat-settings-active">{t('仿真已附', 'Sim on')}</span>}</summary>
            <div className="chat-settings-panel">
              <p className="chat-service-status" role="status" title={configurationHint}>{serviceStatus}</p>
              <div className="chat-mode-control">{modeControl}</div>
              <div className="chat-telemetry-control">{telemetryControl}</div>
            </div>
          </details>
          {clearControl}
        </div>
      </div>}

      {/* Classic compact header: the three resident rows above (answer-mode row,
          telemetry row and current-model bar) were removed. Their controls now
          live only in the floating bar below and in its overlay panel, so the
          message list keeps the freed height. Nothing is deleted: modeControl,
          telemetryControl and MachineContext are rendered verbatim below. */}
      <div className={version === 'new' ? `chat-workspace${contextOpen ? '' : ' is-context-closed'}` : 'relative flex min-h-0 flex-1 flex-col'}>
      {version === 'old' && <div className="old-chat-compact-bar">
        <span className="old-chat-compact-plate" title={plate || t('尚未指定车型 · 可先描述现象', 'No model specified · describe the symptom first')}>{plate || t('尚未指定车型 · 可先描述现象', 'No model specified · describe the symptom first')}</span>
        <label className="old-chat-compact-mode">
          <span className="sr-only">{t('回答模式', 'Answer mode')}</span>
          <select id="diagnosis-mode-compact" aria-label={t('回答模式', 'Answer mode')} value={diagnosisMode} disabled={isLoading || memory.busy} onChange={e => setDiagnosisMode(e.target.value as DiagnosisMode)}>
            <option value="auto">{t('自动协调', 'Automatic')}</option>
            <option value="knowledge_only">{t('仅本地知识库', 'Local knowledge only')}</option>
            <option value="ai_assisted" disabled={typeof llmHealth !== 'object' || !llmHealth.configured || llmHealth.allowExternalAi === false}>{t('AI 辅助分析', 'AI-assisted analysis')}</option>
          </select>
        </label>
        <Button ref={contextTriggerRef} type="button" variant="ghost" size="sm" className="old-chat-compact-trigger shrink-0 gap-1" aria-label={`${t('机型与记录', 'Machine and history')}: ${[machineType, brand, model].filter(Boolean).join(' ') || t('选择机型', 'Choose machine')}`} aria-expanded={contextOpen} aria-controls="chat-machine-context" onClick={() => setContextOpen(open => !open)}><Settings2 className="h-4 w-4" /><span className="old-chat-compact-trigger-label">{t('机型与记录', 'Machine & history')}</span></Button>
      </div>}
      {version === 'old' && contextOpen && <aside ref={contextPanelRef} id="chat-machine-context" className="old-chat-compact-panel" aria-label={t('机型与记录', 'Machine and history')}>
        <div className="old-chat-compact-panel-section">{modeControl}</div>
        <div className="old-chat-compact-panel-section">{telemetryControl}</div>
        <MachineContext framed onClose={() => { setContextOpen(false); contextTriggerRef.current?.focus(); }} {...contextProps} />
      </aside>}
      <div className={version === 'new' ? 'chat-thread' : 'contents'}>
      {/* 消息列表 */}
      <div ref={threadRef} onScroll={() => { const node = threadRef.current; if (node) followThread.current = node.scrollHeight - node.scrollTop - node.clientHeight < 100; }} className="min-h-0 flex-1 overflow-y-auto" role="log" aria-label={t('诊断对话', 'Diagnosis conversation')} aria-live="polite">
        <div className="chat-message-list mx-auto max-w-3xl px-4 py-6 md:px-6">

          {/* 空状态 / 欢迎态 */}
          {isEmpty && (
            <div className="chat-empty flex flex-col items-center py-8 text-center">
              <div className="mb-4 flex items-center justify-center">
                {version === 'new' && PREMIUM_MOTION_ENABLED
                  ? <ThinkingOrbs state="listening" label={t('待命', 'Listening')} />
                  : <span className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary"><Sparkles className="h-7 w-7" /></span>}
              </div>
              <h2 className="font-serif text-xl font-bold text-foreground">{pick(content.CHAT_WELCOME.title, lang)}</h2>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">{pick(content.CHAT_WELCOME.desc, lang)}</p>
              <p className="mt-4 text-sm font-medium text-foreground">{version === 'new' ? t('从描述故障开始', 'Start with the symptom') : t('描述故障现象', 'Describe the fault')}</p>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">{version === 'new' ? t('可以先选择机型，也可以直接提问。', 'Choose a machine or ask a question directly.') : t('可填写品牌、型号和发生工况。', 'Include the brand, model and operating conditions.')}</p>


              {/* 快捷提问按钮 */}
              <div className="mt-6 w-full">
                <div className="mb-3 text-xs font-medium text-wheat">{version === 'new' ? t('可以这样问', 'You can ask') : t('示例问题', 'Example questions')}</div>
                <div className="grid gap-2 md:grid-cols-2">
                  {content.CHAT_QUICK_QUESTIONS.map((q) => (
                    <button
                      key={pick(q, lang)}
                      onClick={() => handleQuickQuestion(pick(q, lang))}
                      disabled={isLoading || memory.busy}
                      className="chat-chip rounded-md border border-border/60 bg-card p-3 text-left text-sm text-foreground transition-all hover:border-primary/40 hover:bg-accent/50 hover:text-primary disabled:opacity-50"
                    >
                      {pick(q, lang)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 消息列表 */}
          {messages.map((msg, position) => (
            <div
              key={msg.id}
              ref={msg.id === messages.at(-1)?.id ? lastMessageRef : undefined}
              className={`chat-message mb-4 flex ${msg.role === 'user' ? 'is-user justify-end' : 'is-reply justify-start'}${msg.role === 'loading' ? ' is-thinking' : ''}${msg.role === 'assistant' ? ' is-answer' : ''}`}
            >
              {msg.role !== 'user' && (
                <div className="mr-2 mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Bot className="h-4 w-4" />
                </div>
              )}
              {msg.role === 'assistant' && (
                <span className="mr-2 mt-1 max-w-12 shrink-0 truncate text-xs font-medium text-muted-foreground">{t('司稼', 'Sijia')}</span>
              )}
              <div
                className={`min-w-0 break-words ${msg.role === 'user' ? 'max-w-[85%] md:max-w-[75%]' : 'w-full'} rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'rounded-tr-sm bg-primary text-primary-foreground'
                    : msg.role === 'error'
                    ? 'rounded-tl-sm border border-destructive/30 bg-destructive/5 text-destructive'
                    : msg.role === 'loading'
                    ? 'rounded-tl-sm border border-border/60 bg-card text-muted-foreground'
                    : 'rounded-tl-sm border border-border/60 bg-card text-foreground'
                }`}
              >
                {msg.role === 'loading' ? (
                  version === 'new' && PREMIUM_MOTION_ENABLED ? (
                    <ThinkingOrbs
                      state={orb === 'listening' ? 'searching' : orb}
                      label={orb === 'solving' ? t('整理判断…', 'Sorting the answer…') : t('检索资料…', 'Searching evidence…')}
                    />
                  ) : (
                    <div className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{t('正在思考...', 'Thinking...')}</span>
                    </div>
                  )
                ) : msg.role === 'user' ? (
                  <div className="whitespace-pre-wrap">{msg.content}</div>
                ) : msg.role === 'error' ? (
                  <div className="whitespace-pre-wrap" role="alert">{msg.content}</div>
                ) : (
                  <DiagnosticAnswer message={msg} question={messages[position - 1]?.role === 'user' ? messages[position - 1].content : ''} t={t} onAnswer={handleQuickQuestion} disabled={isLoading || memory.busy || sendBlocked} />
                )}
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
              {msg.role === 'user' && (
                <div className="ml-2 mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/80 text-primary-foreground">
                  <User className="h-4 w-4" />
                </div>
              )}
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* 输入区：旧版改为居中悬浮卡片（见 chat-layout.css 的旧版规则），
          不再是通栏贴边条；新版 contentClassName 保持原样。 */}
      <LiquidGlass
        variant="regular"
        className="chat-input-glass"
        contentClassName={version === 'old' ? 'chat-input-content px-4 py-2 md:px-6' : 'chat-input-content border-t border-border/60 px-4 py-4 md:px-6'}
      >
        <form onSubmit={handleSubmit} className="chat-composer mx-auto max-w-3xl">
          {version === 'old' && extraControl}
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
          <div className="chat-compose-row flex items-end gap-2">
            <Textarea
              aria-label={t('故障描述', 'Fault description')}
              aria-describedby="chat-input-help"
              aria-invalid={composedLength > 2000}
              ref={textareaRef}
              value={input}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder={t('描述您遇到的农机故障现象...', 'Describe the fault symptom...')}
              className={version === 'old' ? 'min-h-[44px] resize-none' : 'min-h-[60px] resize-none'}
              rows={1}
              disabled={isLoading || memory.busy || sendBlocked}
            />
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
              disabled={(!input.trim() && !attachment) || composedLength > 2000 || memory.busy || sendBlocked}
              className={version === 'new' && PREMIUM_MOTION_ENABLED ? 'shrink-0 glass-press' : 'shrink-0'}
              data-motion={version === 'new' && PREMIUM_MOTION_ENABLED ? 'glass-press' : undefined}
              aria-label={t('发送', 'Send')}
            >
              <Send className="h-4 w-4" />
            </Button>}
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
          <div className="chat-composer-footer mt-2 flex justify-between gap-3 text-xs text-muted-foreground">
            {version === 'new' && extraControl}
            <span id="chat-input-help" className="chat-shortcut-help"><span className="hidden sm:inline">{t('Enter发送，Shift + Enter换行', 'Enter to send, Shift+Enter for newline')}</span><span className="sm:hidden">{t('点击发送；回车换行', 'Tap send; Enter adds a line')}</span></span>
            <span className={composedLength > 2000 ? 'text-destructive' : ''}>{composedLength} / 2000</span>
          </div>
          {sendError && <p role="alert" className="mt-2 text-xs text-destructive">{sendError}</p>}
        </form>
      </LiquidGlass>
      </div>
      {version === 'new' && (
        <aside ref={contextPanelRef} id="chat-machine-context" hidden={!contextOpen} className="chat-context" aria-label={t('机具上下文', 'Machine context')}>
          <MachineContext framed={false} onClose={() => { setContextOpen(false); contextTriggerRef.current?.focus(); }} {...contextProps} />
        </aside>
      )}
      </div>
    </div>
  );
}

function DiagnosticAnswer({ message, question, t, onAnswer, disabled }: {
  question: string;
  message: ChatMessage; t: (zh: string, en: string) => string; onAnswer: (answer: string) => void; disabled: boolean;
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
  const mainBackground = !!reply?.background?.length && !reply.causes.length && !reply.suggestions.length && !reply.aiSupplement;
  const manuals = used.filter(source => source.evidenceKind === 'archive' && source.referenceVerification === 'verified');
  const briefCitations = [...new Set(manuals.map(source => {
    const publication = source.version?.match(/\bOM[A-Z]+\d+[A-Z]?(?: [A-Z]\d{1,2})?\b/)?.[0];
    const page = source.pages?.pdf;
    return [publication || source.sourceTitle || source.sourceId,
      page ? t('PDF 第 ' + page + ' 页', 'PDF p. ' + page) : source.entryId].filter(Boolean).join(' · ');
  }))];
  const chart = manuals.length === 1 && manuals[0].applicability === 'matched' ? manuals[0] : undefined;
  const boundaries = chart?.answerScope && reply?.sourceNote.startsWith(chart.answerScope)
    ? [chart.answerScope]
    : [...new Set(manuals.flatMap(source =>
      compactAnswerBoundaries(source.scopeBoundary ?? '', reply?.understanding ?? '')))];
  const instructionsFirst = style === 'steps' || reply?.suggestions.some(step => step.priority === 0);
  const steps = reply?.suggestions.length ? <section className="mt-4">
    <h3 className="mb-2 font-semibold">{t('建议先做', 'Suggested next steps')}</h3>
    <ol className="list-decimal space-y-2 pl-5">{[...reply.suggestions].sort((a, b) => a.priority - b.priority)
      .map((suggestion, index) => <li key={index}>{suggestion.text}</li>)}</ol>
  </section> : null;
  const rows = evidenceRows(message.roleFlow, sources);
  const badge = chatPathBadge(message.coordination, message.fallbackReason, message.provider, reply);
  const badgeLabel = {
    'source-answer': t('来源回答', 'Source answer'),
    observation: t('现象整理', 'Reported observations'),
    clarify: t('需补充信息', 'Needs clarification'),
    'ai-assist': t('AI 辅助', 'AI assisted'),
    'safety-fallback': message.coordination?.route === 'safe' ? t('安全提醒', 'Safety advice') : t('安全降级', 'Safety fallback'),
  }[badge];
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
    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs" role="status"><span className="rounded-full border border-border px-2 py-1 font-medium">{badgeLabel}</span>{badgeReason && <span className="text-muted-foreground">{badgeReason}</span>}</div>
    {reply ? <>
      <p className="whitespace-pre-wrap">{reply.understanding}</p>
      {mainBackground && reply.background?.map((item, index) => <p key={index} className="mt-2 whitespace-pre-wrap">{item.text}</p>)}
      {briefCitations.length > 0 && <p className="chat-citation mt-2 break-words text-xs text-muted-foreground">
        {briefCitations[0]}{briefCitations.length > 1 ? ' +' + (briefCitations.length - 1) : ''}
        {style === 'evidence' && manuals[0]?.entryId ? ' · ' + manuals[0].entryId : ''}
      </p>}
      {boundaries.length > 0 && <section className="chat-answer-conditions text-sm">
        {style === 'conditions' && <h3 className="mb-1 font-semibold">{t('适用条件与例外', 'Conditions and exceptions')}</h3>}
        {boundaries.map(line => <p key={line} className="mt-1">{line}</p>)}
      </section>}
      {instructionsFirst && steps}
      {!mainBackground && !!reply.background?.length && <details className="chat-answer-extra mt-4" open={!isAnswerExtraFoldedByDefault('background')}><summary>{t('通用原理参考（非本机结论，需核对）', 'General principles (not a vehicle diagnosis; verify)')}</summary>{reply.background.map((item, index) => <p key={index} className="mt-2">{item.text}</p>)}</details>}
      {reply.causes.length > 0 && <section className="mt-4"><h3 className="mb-2 font-semibold">{t('可能原因，仍需核实', 'Possible causes to verify')}</h3><ul className="space-y-2 pl-4 list-disc">{reply.causes.map((cause, index) => <li key={index}>{cause.text}{cause.basis === 'general_hypothesis' && <span className="ml-1 text-xs text-muted-foreground">{t('（通用分析，非本机结论）', ' (general analysis, not a vehicle diagnosis)')}</span>}</li>)}</ul></section>}
      {reply.aiSupplement && <section className="mt-4"><h3 className="mb-2 font-semibold">{t('AI 补充分析（推断，需核对）', 'AI analysis (inference, verify before use)')}</h3><div className="prose prose-sm max-w-none overflow-x-auto dark:prose-invert"><DeferredMarkdown>{reply.aiSupplement}</DeferredMarkdown></div></section>}
      {!instructionsFirst && steps}
      {reply.questions.length > 0 && <section className="chat-follow-up mt-4"><h3 className="mb-2 font-semibold">{t('再确认一下', 'Follow-up')}</h3>{reply.questions.map((question, index) => <div key={index} className="mt-3"><p>{question.text}</p>{question.options?.length ? <div className="mt-2 flex flex-wrap gap-2">{question.options.map((option, optionIndex) => <button key={optionIndex} type="button" disabled={disabled} className="chat-follow-up-option rounded-lg border border-border bg-background px-3 py-2 text-left text-sm hover:border-primary disabled:opacity-50" onClick={() => onAnswer(`补充：${option}`)}>{option}</button>)}</div> : null}</div>)}</section>}
      {(reply.questions.length > 0 || style === 'conditions' && !boundaries.length) && <details className="chat-answer-extra chat-follow-up mt-4"><summary>{t('补充适用条件', 'Add applicability')}</summary><div className="mt-2 flex flex-wrap gap-2">{contextFollowups.map(option => <button key={option} type="button" disabled={disabled} className="chat-follow-up-option min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-left text-sm hover:border-primary disabled:opacity-50" onClick={() => onAnswer(`补充：${option}`)}>{option}</button>)}</div></details>}
    </> : <div className="prose prose-sm max-w-none overflow-x-auto dark:prose-invert"><DeferredMarkdown>{message.localSummary || message.content}</DeferredMarkdown></div>}
    {message.role === 'assistant' && <details className="chat-evidence mt-4 border-t border-border/50 pt-3">
      <summary className="cursor-pointer text-xs font-medium">{t('查看依据与核对项', 'View evidence and checks')}{sources.length ? ` (${sources.length})` : ''}</summary>
      <div className="chat-evidence-body mt-3 space-y-4 text-xs leading-relaxed text-muted-foreground">
        {usedLabels.length > 0 && <p>{t('依据：', 'Evidence: ')}{usedLabels.slice(0, 2).join('；')}{usedLabels.length > 2 ? t(`，另${usedLabels.length - 2}项见详情`, `; ${usedLabels.length - 2} more in details`) : ''}</p>}
        {reply?.sourceNote && <p>{compactLegacyGeneralSourceNote(reply.sourceNote)}</p>}
        <section aria-label={t('证据路径', 'Evidence path')}>
          <h3 className="mb-3 text-sm font-semibold text-foreground">{t('证据路径：现象 → 原因 → 检查 → 处理 → 复检', 'Evidence path: phenomenon → cause → check → action → retest')}</h3>
          <div className="chat-evidence-grid">{rows.map(row => <section key={row.id} className="rounded-md border border-border/60 p-2"><h4 className="font-medium text-foreground">{langLabel(row, t)}</h4>{row.items.length ? <ul className="mt-2 space-y-2 text-xs">{row.items.map(item => <li key={item.entryId}><p className="text-foreground">{item.heading}</p><p>{item.source?.sourceTitle || item.source?.source || t('来源待核实', 'Source pending')}</p><p>{item.source?.pages?.pdf ? t(`PDF第${item.source.pages.pdf}页`, `PDF p. ${item.source.pages.pdf}`) : t('页码待核实', 'Page pending')}</p><p>{item.source?.scopeBoundary || t('适用范围待核实', 'Scope pending')}</p></li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">{t('暂无资料', 'No evidence yet')}</p>}</section>)}</div>
        </section>
        <EvidenceReview sources={sources} t={t} />
        {message.coordinationMessage && <p>{message.coordinationMessage}</p>}
        <p>{[message.provider, message.model, message.answerMode].filter(Boolean).join(' · ')}{message.knowledgeChunks !== undefined ? t(` · 检索${message.knowledgeChunks}条`, ` · ${message.knowledgeChunks} snippets`) : ''}</p>
        {message.fallbackReason && <p>{message.fallbackReason === 'not_configured' ? t('外部AI未配置，本次使用本地资料。', 'External AI is not configured; using local evidence.') : t('外部AI暂不可用，本次回退本地资料。', 'External AI was unavailable; using local evidence.')}</p>}
        {(message.coordination || message.diagnosisTrace || message.roleFlow) && <><p>{t('相关性分数是未标定的检索匹配，不是诊断准确率。', 'Relevance scores are uncalibrated retrieval matches, not diagnostic accuracy.')}</p><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/50 p-3">{JSON.stringify({ coordination: message.coordination, trace: message.diagnosisTrace, roleFlow: message.roleFlow }, null, 2)}</pre></>}
        <details><summary className="cursor-pointer">{t('查看保存的完整答复', 'Saved full answer')}</summary><div className="prose prose-sm mt-2 max-w-none overflow-x-auto dark:prose-invert"><DeferredMarkdown>{message.content}</DeferredMarkdown></div></details>
      </div>
    </details>}
    {message.role === 'assistant' && reply && question && <AnswerFeedback id={reply.feedbackKey ?? ("turn_" + sha256Hex(message.id).slice(0, 32))} question={question} style={style} t={t} />}
  </div>;
}

function langLabel(row: { zh: string; en: string }, t: (zh: string, en: string) => string) { return t(row.zh, row.en); }

function MachineContext({
  framed, onClose, t, typeOptions, machineType, setMachineType, brand, setBrand, model, setModel,
  isLoading, memory, profile, deviceName, setDeviceName, hours, setHours, deviceNotes, setDeviceNotes, progress, setProgress,
}: {
  framed: boolean;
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
  const version = useUiVersion();
  const separator = version === 'old' ? ' ' : ' · ';
  const [hud, setHud] = useState<'machine' | 'scope' | 'progress'>('machine');
  const plate = [machineType, brand, model].filter(Boolean).join(separator);
  const hudSteps = [
    ['machine', t('机具', 'Machine')],
    ['scope', t('边界', 'Scope')],
    ['progress', t('进度', 'Progress')],
  ] as const;
  return (
    <div className={framed ? 'mb-6 w-full rounded-xl border border-border/60 bg-card p-4 text-left' : 'text-left'}>
      {!framed && PREMIUM_MOTION_ENABLED && (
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
        <span>{framed ? t('诊断上下文 · 请核对现场铭牌', 'Machine context · check the machine plate') : t('机具上下文', 'Machine context')}</span>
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
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{framed ? t('完整型号与配置帮助限定资料范围；系列资料不能直接代替具体机型。带入的问题仅预填，由你确认后发送。', 'The complete model and configuration define applicability. Series documents do not replace specific-model evidence. Imported questions are drafts for you to review and send.') : t('核对铭牌上的完整型号。系列资料不能代替具体机型。', 'Check the full model on the plate. Series documents do not replace a specific model.')}</p>
      <details className="chat-evidence mt-4 border-t border-border/60 pt-3">
        <summary className="cursor-pointer text-sm font-medium">{t('诊断记忆', 'Diagnosis memory')}{separator}{memory.ready ? t('已连接', 'Connected') : t('未就绪', 'Not ready')}</summary>
        <div className="chat-evidence-body">
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{typeof __AGRIDX_DEV_PREVIEW__ !== 'undefined' && __AGRIDX_DEV_PREVIEW__ ? t('开发预览的档案与对话仅保存在当前浏览器，清除网站数据会删除。检查结果是用户报告。', 'Preview profiles and chats stay in this browser. Clearing site data deletes them. Checks are user reports.') : t('档案与对话保存到后端，同一浏览器重新打开可继续。清除浏览器身份后无法自动恢复；检查结果是用户报告。', 'Profiles and chats are saved on the server for this browser. Clearing browser identity prevents automatic recovery; checks are user reports.')}</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <select aria-label={t('选择设备档案', 'Select device profile')} value={memory.deviceId} disabled={isLoading || memory.busy || !memory.ready} onChange={(event) => memory.selectDevice(event.target.value)} className="h-10 min-w-0 rounded-md border border-border bg-background px-3 text-sm">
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
            <Button variant="secondary" size="sm" disabled={isLoading || memory.busy || !memory.ready} onClick={memory.newDiagnosis}>{t('新建诊断', 'New diagnosis')}</Button>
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
