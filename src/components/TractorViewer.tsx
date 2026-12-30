import { lazy, Suspense, useState, useEffect, useRef, useCallback, useId } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import { useSceneDeadline } from '@/hooks/useSceneDeadline';
import { probeWebGL } from '@/lib/webgl';
import { ErrorBoundary } from 'react-error-boundary';
import { Camera, Focus, Loader2, MapPin, MonitorPlay, Pause, Play, RotateCcw, ScanLine, X } from 'lucide-react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useStudioLight } from '@/hooks/useStudioLight';
import { EnvironmentLight, StudioBackground } from './parts-tractor/StudioBackground';
import { StudioRig } from './parts-tractor/StudioLighting';
import dieselPoster from './parts-tractor/diesel-preview.webp';
import { lightStudio } from './parts-tractor/parts-interaction';
import TractorModel from './TractorModel';
import { TRACTOR_COMPONENTS, TRACTOR_MODEL_URL, type TractorComponent } from './tractor-model-info';
import TractorFraming from './TractorFraming';
import { TRACTOR_VIEWS, type TractorView } from './tractor-view-config';
import { modelPreviewFallback } from '@/lib/scene-fallback-copy';
import {
  SCHEMATIC_HUD,
  STUDIO_LIGHTS,
  STUDIO_PRESENTATIONS,
  STUDIO_TURNTABLE_SPEED,
  type StudioLight,
  type StudioPresentation,
} from './studio-schematic';
import { useLang } from '@/hooks/useLang';
import { LiquidGlass } from '@/components/ui/liquid-glass';
import { LiquidSelection } from '@/components/ui/liquid-selection';
import { LayoutGroup, useReducedMotion } from 'framer-motion';
import '@/control-glass.css';
import './tractor-viewer.css';

const TractorOutline = lazy(() => import('./TractorOutline'));

// 相机初始配置（常量避免重渲染触发重置）
const CAMERA_CONFIG = { position: [5.2, 2.5, 5.8] as [number, number, number], fov: 27 };

// OrbitControls 内置自动旋转配置常量
const AUTO_ROTATE_SPEED = 0.8;

// Canvas 配置常量：避免每次渲染创建新对象字面量导致 R3F 重建 WebGL context（滚动闪屏主因之一）
const GL_CONFIG = { antialias: true, alpha: true } as const;
// Stable config: a fresh object each render rebuilds the WebGL context. Buffer is kept so a screenshot can read the frame.
const GL_STUDIO = { antialias: true, alpha: true, preserveDrawingBuffer: true } as const;
const DPR_CONFIG: [number, number] = [1, 1.5];
// Covers the original normalized mesh and all seven separated systems.
const LIGHT_VOLUME = { center: new THREE.Vector3(0, .4, 0), radius: 3.3, extent: 4.1, near: .22, far: 45, normalBias: .004 };

function ModelFallback({ schematic, retry }: { schematic: boolean; retry: () => void }) {
  const lang = useLang();
  return (
    <div data-graphics="error" className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-2xl border border-border/50 bg-gradient-to-br from-muted/30 to-transparent text-muted-foreground">
      {schematic && <img src={dieselPoster} alt={lang === 'zh' ? '柴油机静态示意' : 'Static diesel illustration'} className="max-h-[68%] max-w-[80%] object-contain" />}
      <div className="text-sm">{lang === 'zh' ? '3D 模型加载失败' : 'Unable to load the 3D model'}</div>
      <button type="button" onClick={retry} className="min-h-11 rounded-lg bg-primary px-5 text-sm text-primary-foreground">{lang === 'zh' ? '重试' : 'Retry'}</button>
    </div>
  );
}

// R3F Canvas 内部的 loading 占位：必须用 three.js 对象，不能用 HTML div
function CanvasLoadingPlaceholder() {
  return (
    <mesh>
      <sphereGeometry args={[0.001, 8, 8]} />
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}

export default function TractorViewer({ component = 'all', exploded = false, modelUrl = TRACTOR_MODEL_URL, controls = false, studio = false, onComponentChange, focusRequest = 0 }: {
  component?: TractorComponent;
  exploded?: boolean;
  modelUrl?: string;
  controls?: boolean;
  studio?: boolean;
  onComponentChange?: (component: TractorComponent) => void;
  focusRequest?: number;
}) {
  const selectionGroup = useId();
  const lang = useLang();
  const labels = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const [view, setView] = useState<TractorView>('isometric');
  const [hotspotChoice, setShowHotspots] = useState<boolean | null>(null);
  const showHotspots = hotspotChoice ?? exploded;
  const [outlineEnabled, setOutlineEnabled] = useState(() => window.innerWidth >= 640 && !window.matchMedia('(pointer: coarse)').matches);
  const [outlineFailed, setOutlineFailed] = useState(false);
  const [localFocusRequest, setLocalFocusRequest] = useState(0);
  const [layoutRevision, setLayoutRevision] = useState(0);
  const interactive = controls && modelUrl === TRACTOR_MODEL_URL && !!onComponentChange;
  const selectedComponent = modelUrl === TRACTOR_MODEL_URL ? component : 'all';
  const selectedInfo = TRACTOR_COMPONENTS.find(item => item.id === selectedComponent)!;
  // Keep the fitted product angle until the user starts the turntable.
  const [autoRotate, setAutoRotate] = useState(false);
  const [light, setLight] = useState<StudioLight>('studio');
  const [presentation, setPresentation] = useState<StudioPresentation>('solid');
  const [shareNote, setShareNote] = useState('');
  const [constrained] = useState(lightStudio);
  const [webglSupported] = useState(probeWebGL);
  const [modelError, setModelError] = useState<string | null>(null);
  const [loadedModel, setLoadedModel] = useState<{ url: string; object: THREE.Object3D } | null>(null);
  const modelObject = loadedModel?.url === modelUrl ? loadedModel.object : null;
  const modelLoaded = !!modelObject;
  const fail = useCallback(() => {
    setModelError(modelUrl);
    setLoadedModel(null);
  }, [modelUrl]);
  useSceneDeadline(webglSupported && !modelLoaded && modelError !== modelUrl, modelUrl, fail);
  useEffect(() => () => {
    if (modelUrl.startsWith('blob:')) useGLTF.clear(modelUrl);
  }, [modelUrl]);
  function retry() {
    if (modelUrl.startsWith('blob:')) useGLTF.clear(modelUrl);
    setModelError(null);
    refitAfterLayout.current = true;
  }
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const autoRotateTimerRef = useRef<number | null>(null);
  const refitAfterLayout = useRef(true);
  useEffect(() => { refitAfterLayout.current = true; }, [modelUrl, exploded]);

  const pixels = useStudioLight(webglSupported);
  const schematic = modelUrl === TRACTOR_MODEL_URL;
  const rotateSpeed = studio ? STUDIO_TURNTABLE_SPEED : AUTO_ROTATE_SPEED;
  const showStudio = studio && controls;
  useEffect(() => {
    if (!schematic) setPresentation('solid');
  }, [schematic]);

  // 通过 ref 直接启停 OrbitControls 内置自动旋转
  // 不用 React state 驱动 prop，避免 prop 变化触发组件重渲染导致相机重置
  const setAutoRotateByRef = useCallback((enabled: boolean) => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = enabled;
    }
  }, []);

  useEffect(() => {
    if (selectedComponent !== 'all' || reducedMotion) {
      setAutoRotate(false);
      setAutoRotateByRef(false);
      if (autoRotateTimerRef.current) window.clearTimeout(autoRotateTimerRef.current);
      autoRotateTimerRef.current = null;
    }
  }, [selectedComponent, reducedMotion, focusRequest, localFocusRequest, view, setAutoRotateByRef]);

  // 用户停止交互后延迟 3 秒恢复自动旋转
  const handleInteractionEnd = useCallback(() => {
    if (autoRotateTimerRef.current) {
      window.clearTimeout(autoRotateTimerRef.current);
    }
    autoRotateTimerRef.current = window.setTimeout(() => {
      setAutoRotateByRef(autoRotate && view === 'isometric');
    }, 3000);
  }, [setAutoRotateByRef, autoRotate, view]);

  // 用户开始交互时停止自动旋转
  const handleInteractionStart = useCallback(() => {
    // A later exploded-layout completion must not steal a user's manual view.
    refitAfterLayout.current = false;
    if (autoRotateTimerRef.current) {
      window.clearTimeout(autoRotateTimerRef.current);
      autoRotateTimerRef.current = null;
    }
    setAutoRotateByRef(false);
  }, [setAutoRotateByRef]);

  // 清理定时器
  useEffect(() => {
    return () => {
      if (autoRotateTimerRef.current) {
        window.clearTimeout(autoRotateTimerRef.current);
      }
    };
  }, [autoRotate, view]);

  // OrbitControls remains the single manual controller.
  const handleControlsRef = useCallback(
    (node: OrbitControlsImpl | null) => {
      controlsRef.current = node;
      if (node) {
        node.autoRotate = autoRotate && view === 'isometric';
        node.autoRotateSpeed = rotateSpeed;
      }
    },
    [autoRotate, view, rotateSpeed],
  );
  useEffect(() => {
    const orbit = controlsRef.current;
    if (!orbit) return;
    orbit.autoRotateSpeed = rotateSpeed;
    orbit.autoRotate = autoRotate && view === 'isometric';
  }, [rotateSpeed, autoRotate, view]);

  const handleModelLoaded = useCallback(
    (object: THREE.Object3D) => {
      setLoadedModel({ url: modelUrl, object });
    },
    [modelUrl],
  );
  const handleLayoutSettled = useCallback(() => {
    if (!refitAfterLayout.current) return;
    refitAfterLayout.current = false;
    setLayoutRevision(value => value + 1);
  }, []);
  const saveIllustration = useCallback(async () => {
    const canvas = stageRef.current?.querySelector('canvas');
    const title = lang === 'zh' ? SCHEMATIC_HUD.zh.title : SCHEMATIC_HUD.en.title;
    if (!canvas) {
      setShareNote(lang === 'zh' ? '画布还没准备好' : 'Canvas is not ready');
      return;
    }
    setShareNote(lang === 'zh' ? '正在保存结构示意…' : 'Saving structure illustration…');
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob || blob.size < 32) {
      setShareNote(lang === 'zh' ? '这一帧是空的，请等模型出现后再保存' : 'This frame is empty. Wait for the model, then save again.');
      return;
    }
    const file = new File([blob], 'sijia-structure-schematic.png', { type: 'image/png' });
    const shareData = { files: [file], title };
    try {
      if (navigator.canShare?.(shareData)) {
        await navigator.share(shareData);
        setShareNote(lang === 'zh' ? '已准备分享结构示意' : 'Structure illustration is ready to share');
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setShareNote(lang === 'zh' ? '已取消分享' : 'Share cancelled');
        return;
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sijia-structure-schematic.png';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setShareNote(lang === 'zh' ? '已保存结构示意' : 'Structure illustration saved');
  }, [lang]);

  const focusSelected = () => {
    setAutoRotate(false);
    setAutoRotateByRef(false);
    if (autoRotateTimerRef.current) window.clearTimeout(autoRotateTimerRef.current);
    autoRotateTimerRef.current = null;
    setLocalFocusRequest(value => value + 1);
  };
  const handleComponentSelect = (next: TractorComponent) => {
    focusSelected();
    onComponentChange?.(next);
  };

  if (!webglSupported) {
    const preview = modelPreviewFallback(lang);
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-2xl border border-border/50 bg-gradient-to-br from-muted/30 to-transparent text-muted-foreground">
        {schematic ? <img src={dieselPoster} alt={lang === 'zh' ? '柴油机静态示意' : 'Static diesel illustration'} className="max-h-[64%] max-w-[80%] object-contain" /> :
          <MonitorPlay className="size-16 opacity-40" />}
        <div className="text-sm font-medium">{preview.title}</div>
        <div className="text-xs opacity-60">{preview.note}</div>
        <div className="text-xs opacity-60">{preview.hint}</div>
      </div>
    );
  }

  if (modelError === modelUrl) return <ModelFallback schematic={schematic} retry={retry} />;


  return (
    <div className={`tractor-viewer relative h-full w-full${showStudio ? ' is-studio' : ''}`} data-component={selectedComponent} data-model-state={modelLoaded ? 'ready' : 'loading'} data-studio-light={showStudio ? light : undefined} data-presentation={showStudio ? presentation : undefined}>
      {showStudio && <div className="studio-bar">
        <div className="studio-bar-group" role="group" aria-label={lang === 'zh' ? '棚拍灯光' : 'Studio lighting'}>
          {STUDIO_LIGHTS.map(item => <button key={item.id} type="button" className="studio-chip" aria-pressed={light === item.id} onClick={() => setLight(item.id)}>{lang === 'zh' ? item.zh : item.en}</button>)}
        </div>
        <div className="studio-bar-group" role="group" aria-label={lang === 'zh' ? '部件显示' : 'Part display'}>
          {STUDIO_PRESENTATIONS.map(item => <button key={item.id} type="button" className="studio-chip" aria-pressed={presentation === item.id} disabled={!schematic && item.id !== 'solid'} onClick={() => setPresentation(item.id)}>{lang === 'zh' ? item.zh : item.en}</button>)}
        </div>
        <button type="button" className="studio-save" disabled={!modelLoaded} onClick={() => { void saveIllustration(); }}>
          <Camera size={16} />{lang === 'zh' ? '保存结构示意' : 'Save structure illustration'}
        </button>
        <p className="studio-share-note" aria-live="polite">{shareNote}</p>
      </div>}
      <div className="tractor-stage" ref={stageRef}>
      <ErrorBoundary
        resetKeys={[modelUrl]}
        fallback={<ModelFallback schematic={schematic} retry={retry} />}
        onError={fail}
      >
        <Canvas
          key={modelUrl}
          className="tractor-canvas"
          frameloop={autoRotate && view === 'isometric' ? 'always' : 'demand'}
          shadows
          camera={CAMERA_CONFIG}
          gl={studio ? GL_STUDIO : GL_CONFIG}
          dpr={DPR_CONFIG}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.AgXToneMapping;
            gl.toneMappingExposure = 1.15;
            gl.outputColorSpace = THREE.SRGBColorSpace;
            gl.shadowMap.type = THREE.PCFShadowMap;
          }}
        >
          <StudioBackground light={light} onLost={fail} />
          <StudioRig light={light} volume={LIGHT_VOLUME} shadowSize={constrained ? 768 : 1536} />
          {pixels !== undefined && <EnvironmentLight pixels={pixels} size={constrained ? 64 : 128} />}

          {/* Suspense fallback 必须是 three.js 对象，不能放 HTML 元素 */}
          <Suspense fallback={<CanvasLoadingPlaceholder />}>
              <TractorModel onLoaded={handleModelLoaded} onLayoutSettled={handleLayoutSettled} component={selectedComponent}
                exploded={exploded} modelUrl={modelUrl} interactive={interactive} showHotspots={interactive && showHotspots}
                presentation={studio && schematic ? presentation : 'solid'} labels={labels}
                onComponentSelect={handleComponentSelect} />
              <TractorFraming original={schematic} model={modelObject} component={selectedComponent} view={view}
                request={focusRequest + localFocusRequest} layoutRevision={layoutRevision} />
          </Suspense>

          {interactive && modelObject && selectedComponent !== 'all' && outlineEnabled && !outlineFailed && <ErrorBoundary
            fallback={null} onError={() => setOutlineFailed(true)}>
            <Suspense fallback={null}><TractorOutline model={modelObject} component={selectedComponent} /></Suspense>
          </ErrorBoundary>}

          <OrbitControls
            makeDefault
            ref={handleControlsRef}
            enableDamping={!reducedMotion}
            dampingFactor={.15}
            minDistance={2}
            maxDistance={18}
            maxPolarAngle={Math.PI / 2.2}
            minPolarAngle={0.03}
            autoRotateSpeed={rotateSpeed}
            onStart={handleInteractionStart}
            onEnd={handleInteractionEnd}
          />
        </Canvas>
      </ErrorBoundary>

      {/* HTML loading 提示放在 Canvas 外部（DOM 层），避免 R3F 校验 HTML 元素 */}
      {!modelLoaded && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-muted/95">
          {schematic && <img src={dieselPoster} alt="" className="max-h-[70%] max-w-[90%] object-contain" />}
          <div role="status" className="flex items-center gap-2 rounded-full bg-card/80 px-4 py-2 text-xs text-muted-foreground backdrop-blur-sm shadow-sm">
            <Loader2 className="size-4 animate-spin" />
            {lang === 'zh' ? '模型加载中…' : 'Loading model…'}
          </div>
        </div>
      )}

      {interactive && showHotspots && modelLoaded && <div className="tractor-hotspots" ref={labels}>
        {TRACTOR_COMPONENTS.filter(info => info.id !== 'all' && (selectedComponent === 'all' || selectedComponent === info.id)).map(info => {
          const name = lang === 'zh' ? info.zh : info.en;
          return <button key={info.id} data-system={info.id} type="button" className="tractor-hotspot"
            aria-pressed={selectedComponent === info.id} aria-label={lang === 'zh' ? '选择' + name : 'Select ' + name}
            onClick={() => handleComponentSelect(info.id)}>
            <span className="tractor-leader-line" />
            <span className="tractor-hotspot-dot" />
            <span className="tractor-hotspot-label">{name}</span>
          </button>;
        })}
      </div>}
      {interactive && <div className="tractor-viewer-tools" role="group" aria-label={lang === 'zh' ? '模型标注与描边' : 'Model annotations and outline'}>
        <button type="button" className="tractor-tool-button" aria-label={lang === 'zh' ? '显示部件热点' : 'Show component hotspots'}
          title={lang === 'zh' ? '部件热点' : 'Component hotspots'} aria-pressed={showHotspots} onClick={() => setShowHotspots(!showHotspots)}><MapPin size={16} /></button>
        <button type="button" className="tractor-tool-button" aria-label={lang === 'zh' ? '选中部件描边' : 'Selected component outline'}
          title={lang === 'zh' ? '选中描边' : 'Selection outline'} aria-pressed={outlineEnabled && !outlineFailed}
          disabled={selectedComponent === 'all' || outlineFailed} onClick={() => setOutlineEnabled(value => !value)}><ScanLine size={16} /></button>
      </div>}
      {interactive && selectedComponent !== 'all' && <section className="tractor-component-card" aria-label={lang === 'zh' ? '所选部件说明' : 'Selected component details'}>
        <header><h3>{lang === 'zh' ? selectedInfo.zh : selectedInfo.en}</h3>
          <button type="button" className="tractor-card-close" aria-label={lang === 'zh' ? '返回整机' : 'Return to whole machine'} onClick={() => handleComponentSelect('all')}><X size={14} /></button>
        </header>
        <button type="button" className="tractor-card-focus" onClick={focusSelected}><Focus size={13} />{lang === 'zh' ? '聚焦部件' : 'Focus component'}</button>
      </section>}
      {controls && <div className="model-control-shell" role="group" aria-label={lang === 'zh' ? '模型视角与旋转控制' : 'Model view and rotation controls'}><LiquidGlass variant="regular" lens displacementScale={36} className="model-control-glass" contentClassName="model-control-content">
        <button type="button" onClick={() => setAutoRotate(value => !value)} aria-label={lang === 'zh' ? autoRotate ? '暂停自转' : '开启自转' : autoRotate ? 'Pause rotation' : 'Start rotation'} aria-pressed={autoRotate} className="model-icon-button">
          {autoRotate ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <LayoutGroup id={selectionGroup}><div className="model-view-segment" role="group" aria-label={lang === 'zh' ? '选择模型视角' : 'Select model view'}>
          {TRACTOR_VIEWS.map(item => <button key={item.id} type="button" aria-pressed={view === item.id} onClick={() => setView(item.id)} className="model-view-button">
            {view === item.id && <LiquidSelection className="model-view-indicator" />}
            <span className="model-view-label">{lang === 'zh' ? item.zh : item.en}</span>
          </button>)}
        </div></LayoutGroup>
        <button type="button" aria-label={lang === 'zh' ? '恢复模型视角' : 'Reset model view'} onClick={() => { setView('isometric'); handleComponentSelect('all'); }} className="model-icon-button"><RotateCcw size={16} /></button>
      </LiquidGlass></div>}

      </div>
    </div>
  );
}
