/**
 * 3D 智能农机装备农田展场 — standalone route /#/showroom (fullscreen,
 * with the shared workspace controls).
 *
 * Tractor chase camera, field driving, weather and four interactive exhibits.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Camera, CircleHelp, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudRainWind,
  CloudSnow, CloudSun, Orbit, ScanLine, Sun, Volume2, VolumeX, Wind, X,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import './showroom.css';
import { useLang } from '@/hooks/useLang';
import { ErrorBoundary } from 'react-error-boundary';
import { useSceneDeadline } from '@/hooks/useSceneDeadline';
import { probeWebGL } from '@/lib/webgl';
import preview from '@/components/parts-tractor/t70.webp';
import ShowroomScene from './ShowroomScene';
import { canDrive, fieldInspection, fieldLink, fieldParts, fieldTitle, fieldTractors, type FieldTractor } from './field-fleet';
import { exhibitPath } from '@/features/campus-equipment/inspection';
import { publicAsset } from '@/lib/public-asset';
import DiagnosisKiosk from './DiagnosisKiosk';
import { FIELD, NANJING, QUALITY_TIERS, startingQuality, SHOWROOM_ZONES, SUITABILITY_COPY, WEATHER_PRESETS, forecast24h, forecastBarHeightPx, FORECAST_CHART_HEIGHT_PX, suitabilityFor, weatherById, zoneById, type QualityId, type WeatherId, type ZoneId } from './showroom-data';
import { blendWeather, nanjingForecastUrl, nextWeatherId, parseNanjingLive, WEATHER_TRANSITION_SECONDS, type NanjingLive } from './showroom-weather';
import type { BlendedWeather } from './showroom-weather';
import { planGuideRoute } from './showroom-drive';
import { createSim } from './showroom-state';

const FieldPreviewLinks = typeof __AGRIDX_DEV_PREVIEW__ !== 'undefined' && __AGRIDX_DEV_PREVIEW__
  ? lazy(async () => ({ default: (await import('@/dev-preview/PreviewStatus')).PreviewLinks })) : null;

function WeatherMark({ id }: { id: WeatherId }) {
  const Icon = {
    sunny: Sun, cloudy: CloudSun, overcast: Cloud, fog: CloudFog, drizzle: CloudDrizzle,
    rain: CloudRain, moderate: CloudRainWind, storm: CloudLightning, windy: Wind, snow: CloudSnow,
  }[id];
  return <Icon size={18} aria-hidden="true" />;
}

type Unavailable = 'unsupported' | 'lost' | 'error';

function FieldCover({ machineId, reason, retry }: { machineId: FieldTractor; reason?: Unavailable; retry?: () => void }) {
  const zh = useLang() === 'zh';
  const message = !reason ? (zh ? '正在进入农田展场…' : 'Opening the farm…')
    : reason === 'lost' ? (zh ? '三维显示已中断。' : 'The 3D view was interrupted.')
    : reason === 'unsupported' ? (zh ? '当前设备暂时无法显示三维场景。' : '3D is unavailable on this device.')
    : (zh ? '暂时无法加载农田展场。' : 'The field could not load.');
  return <section className={'showroom-cover ' + (reason ? 'showroom-unavailable' : 'showroom-loader')} data-reason={reason}>
    <img src={machineId === 't70' ? preview : publicAsset(exhibitPath(machineId, 'webp'))} alt="" />
    <strong>{fieldTitle(machineId, zh)}</strong>
    <p role="status">{message}</p>
    <nav>
      {retry && <button type="button" onClick={retry}>{zh ? '重试' : 'Retry'}</button>}
      {reason && <Link to={fieldInspection(machineId)}>{zh ? '浏览部件' : 'Browse parts'}</Link>}
      <Link to="/">{zh ? '返回首页' : 'Back home'}</Link>
    </nav>
  </section>;
}

export default function ShowroomPage() {
  const id = new URLSearchParams(useLocation().search).get('machine');
  const machineId = canDrive(id) ? id : 't70';
  return <Exhibit key={machineId} machineId={machineId} />;
}

function Exhibit({ machineId }: { machineId: FieldTractor }) {
  const [unavailable, setUnavailable] = useState<Unavailable | null>(() => probeWebGL() ? null : 'unsupported');
  const lost = useCallback(() => setUnavailable('lost'), []);
  const retry = () => setUnavailable(probeWebGL() ? null : 'unsupported');
  if (unavailable) return <FieldCover machineId={machineId} reason={unavailable} retry={retry} />;
  return <ErrorBoundary fallback={<FieldCover machineId={machineId} reason="error" retry={retry} />} onError={() => setUnavailable('error')}>
    <Field machineId={machineId} onLost={lost} onFailure={() => setUnavailable('error')} />
  </ErrorBoundary>;
}

function Field({ machineId, onLost, onFailure }: { machineId: FieldTractor; onLost: () => void; onFailure: () => void }) {
  const { search } = useLocation();
  const navigate = useNavigate();
  const lang = useLang();
  const zh = lang === 'zh';
  const [sim] = useState(() => createSim(new URLSearchParams(search).get('at') === 'field'));
  const [initialWeather] = useState(() => {
    const choice = new URLSearchParams(search).get('weather');
    return WEATHER_PRESETS.find(preset => preset.id === choice)?.id ?? 'sunny';
  });

  const [ready, setReady] = useState(false);
  useSceneDeadline(!ready, machineId, onFailure);
  const [weatherId, setWeatherId] = useState<WeatherId>(initialWeather);
  const [weather, setWeather] = useState<BlendedWeather>({ ...weatherById(initialWeather), blend: 1 });
  const [autoCycle, setAutoCycle] = useState(false);
  // 南京实时天气（Open-Meteo 免 key）：成功时覆盖面板数值与 24 h
  // 预报；失败/超时则为 null，面板明确标注“演示”，不编造数值。
  const [live, setLive] = useState<NanjingLive | null>(null);
  const [weatherMode, setWeatherMode] = useState<'live' | 'demo'>('demo');
  // 屏幕雨滴（镜头/窗玻璃上的雨滴凝结滑落）可开关，默认开。
  const [rainDrops, setRainDrops] = useState(true);
  const engineRef = useRef<{ ctx: AudioContext; osc: OscillatorNode; gain: GainNode } | null>(null);
  const [weatherOpen, setWeatherOpen] = useState(false);
  const [quality, setQuality] = useState<QualityId>(() => startingQuality(
    window.innerWidth, navigator.hardwareConcurrency, (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
  ));
  const [photoRequest, setPhotoRequest] = useState(0);
  const [focusZone, setFocusZone] = useState<ZoneId | null>(null);
  const [partId, setPartId] = useState<string | null>(null);
  const [kioskOpen, setKioskOpen] = useState(false);
  const [hud, setHud] = useState({ x: sim.tractor.x, z: sim.tractor.z, speedKmh: 0 });
  const [inspect, setInspect] = useState(true);
  const [sensors, setSensors] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const help = useRef<HTMLDialogElement>(null);
  const [readingHelp, setReadingHelp] = useState(false);
  const liveRequest = useRef<AbortController | null>(null);
  const weatherFromRef = useRef(weatherById(initialWeather));
  const audioRef = useRef<{ ctx: AudioContext; gain: GainNode; source: AudioBufferSourceNode } | null>(null);

  // Weather transitions: blend 3–5 s toward the target preset.
  const requestWeather = useCallback((id: WeatherId) => {
    weatherFromRef.current = weatherById(weatherId);
    liveRequest.current?.abort();
    setWeatherId(id);
  }, [weatherId]);

  // 南京实时天气按需从 Open-Meteo 获取，8 秒超时。
  // 抽成回调，面板里的“使用南京实时天气”也能复用。weatherId 经 ref
  // 读取，回调本身保持稳定，不会因天气切换而重复请求。
  const weatherIdRef = useRef(weatherId);
  useEffect(() => {
    weatherIdRef.current = weatherId;
  });
  const fetchLive = useCallback(() => {
    liveRequest.current?.abort();
    const controller = new AbortController();
    liveRequest.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 8000);
    void fetch(nanjingForecastUrl(), { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
        return res.json() as Promise<unknown>;
      })
      .then((payload) => {
        const parsed = parseNanjingLive(payload);
        if (!parsed || controller.signal.aborted) return;
        setLive(parsed);
        setWeatherMode('live');
        weatherFromRef.current = weatherById(weatherIdRef.current);
        setWeatherId(parsed.id);
      })
      .catch(() => {
        // Offline / timeout / malformed: stay on the local preset and
        // label it as demo in the panel. Never fabricate live numbers.
      })
      .finally(() => {
        window.clearTimeout(timer);
        if (liveRequest.current === controller) liveRequest.current = null;
      });
  }, []);

  useEffect(() => () => liveRequest.current?.abort(), []);

  useEffect(() => {
    const from = weatherFromRef.current;
    const to = weatherById(weatherId);
    if (from.id === to.id) {
      setWeather({ ...to, blend: 1 });
      return;
    }
    const start = performance.now();
    let raf = 0;
    let lastSet = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / (WEATHER_TRANSITION_SECONDS * 1000));
      if (now - lastSet > 66 || t >= 1) {
        lastSet = now;
        setWeather(blendWeather(from, to, t));
      }
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [weatherId]);

  // Auto weather cycle.
  useEffect(() => {
    if (!autoCycle) return;
    const timer = window.setInterval(() => {
      setWeatherId((current) => nextWeatherId(current));
    }, 30000);
    return () => window.clearInterval(timer);
  }, [autoCycle]);

  // Ambient sound: WebAudio filtered noise (rain/wind), off by default.
  useEffect(() => {
    if (!soundOn) {
      audioRef.current?.ctx.close().catch(() => undefined);
      audioRef.current = null;
      return;
    }
    const ctx = new AudioContext();
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = weather.particleKind === 'rain' ? 2400 : 700;
    const gain = ctx.createGain();
    gain.gain.value = weather.precipitationMm > 0 ? 0.05 : 0.02;
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start();
    audioRef.current = { ctx, gain, source };
    return () => {
      source.stop();
      void ctx.close();
      audioRef.current = null;
    };
  }, [soundOn, weather.particleKind, weather.precipitationMm]);

  // Engine sound: a low sawtooth whose pitch follows tractor speed
  // (55 Hz idle → ~145 Hz at field top speed), only while the ambient
  // sound toggle is on; gain stays low and it silences when parked.
  useEffect(() => {
    if (!soundOn) {
      engineRef.current = null;
      return;
    }
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start();
    engineRef.current = { ctx, osc, gain };
    const timer = window.setInterval(() => {
      const speed = Math.abs(sim.tractor.speed);
      const boosting = sim.keys.has('ShiftLeft') || sim.keys.has('ShiftRight');
      gain.gain.setTargetAtTime(0.012 + Math.min(0.02, speed * 0.0025), ctx.currentTime, 0.15);
      osc.frequency.setTargetAtTime(55 + speed * 13 + (boosting ? 18 : 0), ctx.currentTime, 0.15);
    }, 150);
    return () => {
      window.clearInterval(timer);
      osc.stop();
      void ctx.close().catch(() => undefined);
      engineRef.current = null;
    };
  }, [soundOn, sim]);

  useEffect(() => {
    if (!ready) return;
    const driveKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight']);
    const down = (event: KeyboardEvent) => {
      if (help.current?.open || !driveKeys.has(event.code) || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable ||
        target.closest('input, textarea, select, dialog, [role="dialog"]'))) return;
      if (event.code === 'Space' && target instanceof Element && target.closest('button, a')) return;
      if (event.code.startsWith('Arrow') || /^Key[WASD]$/.test(event.code)) setInspect(false);
      if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
      sim.keys.add(event.code);
    };
    const up = (event: KeyboardEvent) => sim.keys.delete(event.code);
    const clearKeys = () => sim.keys.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', clearKeys);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clearKeys);
      document.removeEventListener('visibilitychange', clearKeys);
      clearKeys();
    };
  }, [ready, sim]);

  const onZoneSelect = useCallback((id: ZoneId) => {
    setFocusZone(id);
    setPartId(null);
    if (id === 'agridex') setKioskOpen(true);
  }, []);

  const autoDriveTo = useCallback((id: ZoneId) => {
    setInspect(false);
    sim.autopilot = { zone: id, route: planGuideRoute(sim.tractor, id), index: 0 };
  }, [sim]);

  const onPosition = useCallback((x: number, z: number, speedKmh: number) => {
    setHud(prev => (
      Math.abs(prev.x - x) < .01 && Math.abs(prev.z - z) < .01 && Math.abs(prev.speedKmh - speedKmh) < .01
        ? prev : { x, z, speedKmh }
    ));
  }, []);

  const onReady = useCallback(() => setReady(true), []);

  const onPartSelect = useCallback((id: string) => {
    setPartId(id);
    setFocusZone(null);
  }, []);

  // Touch joystick.
  const joyRef = useRef<HTMLDivElement>(null);
  const joyActive = useRef(false);
  const updateJoystick = useCallback((clientX: number, clientY: number) => {
    const el = joyRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = Math.max(-1, Math.min(1, (clientX - cx) / (rect.width / 2)));
    const dy = Math.max(-1, Math.min(1, (clientY - cy) / (rect.height / 2)));
    if (Math.hypot(dx, dy) > .12) setInspect(false);
    sim.joystick = { x: dx, y: dy };
    const knob = el.querySelector<HTMLElement>('.showroom-joy-knob');
    if (knob) knob.style.transform = `translate(${dx * 28}px, ${dy * 28}px)`;
  }, [sim]);
  const endJoystick = useCallback(() => {
    joyActive.current = false;
    sim.joystick = { x: 0, y: 0 };
    const knob = joyRef.current?.querySelector<HTMLElement>('.showroom-joy-knob');
    if (knob) knob.style.transform = 'translate(0, 0)';
  }, [sim]);

  // Live Nanjing values override the preset's panel numbers (the 3D
  // scene still blends toward the mapped preset for sky/light/particles),
  // including the real wind direction for the shader wind field.
  const displayWeather: BlendedWeather = live
    ? { ...weather, tempC: live.tempC, humidity: live.humidity, windKmh: live.windKmh, windDir: live.windDir, precipitationMm: live.precipitationMm }
    : weather;
  const sceneWeather: BlendedWeather = live ? { ...weather, windDeg: live.windDeg } : weather;
  const suitability = suitabilityFor(displayWeather);
  const forecast = live && live.forecast.length === 8 ? live.forecast : forecast24h(weather);
  const forecastMin = Math.min(...forecast.map((f) => f.tempC));
  const forecastMax = Math.max(...forecast.map((f) => f.tempC));
  const zone = focusZone ? zoneById(focusZone) : null;
  const part = partId ? fieldParts(machineId).find(item => item.id === partId) : null;
  const title = fieldTitle(machineId, zh);
  const conventional = machineId !== 't70';
  const sensorName = conventional ? (zh ? '部件标注' : 'Part labels') : (zh ? '传感器标注' : 'Sensor labels');
  const changeMachine = (next: string) => {
    if (!canDrive(next) || next === machineId) return;
    const params = new URLSearchParams(search);
    if (weatherMode === 'demo') params.set('weather', weatherId);
    navigate(fieldLink(next, params.toString()), { replace: true });
  };
  const wheelExhibit = zone?.id === 'tractor' && conventional;
  const mapX = ((hud.x + FIELD.halfX) / (FIELD.halfX * 2)) * 100;
  const mapZ = ((hud.z + FIELD.halfZ) / (FIELD.halfZ * 2)) * 100;

  return (
    <>
    {!ready && <FieldCover machineId={machineId} />}
    <div className={zone || part ? 'showroom-page showroom-has-card' : 'showroom-page'} inert={!ready}>
      <div className="showroom-canvas">
        <ShowroomScene
          machineId={machineId}
          sim={sim}
          inspect={inspect}
          sensors={sensors}
          weather={sceneWeather}
          quality={quality}
          paused={readingHelp}
          photoRequest={photoRequest}
          onPosition={onPosition}
          onReady={onReady}
          onLost={onLost}
          onPartSelect={onPartSelect}
          onZoneSelect={onZoneSelect}
          onAutopilotArrived={setFocusZone}
        />
      </div>

      {/* Top navigation */}
      <header className="showroom-topbar">
        <Link className="showroom-back" to="/" aria-label={zh ? '返回首页' : 'Back home'}>
          <ArrowLeft size={18} aria-hidden="true" /><span>{zh ? '首页' : 'Home'}</span>
        </Link>
        <strong className="showroom-title">{title}</strong>
        <nav className="showroom-zonenav" aria-label={zh ? '展区' : 'Zones'}>
          {SHOWROOM_ZONES.map((item) => (
            <button key={item.id} type="button" className={focusZone === item.id ? 'active' : ''} onClick={() => onZoneSelect(item.id)}>
              {item.id === 'tractor' ? zh ? '切换展机' : 'Machines' : zh ? item.zh : item.en}
            </button>
          ))}
        </nav>
        <select className="showroom-zone-select" aria-label={zh ? '选择展机或展区' : 'Select tractor or zone'}
          value={focusZone ?? ''} onChange={event => {
            if (canDrive(event.target.value)) return changeMachine(event.target.value);
            const choice = SHOWROOM_ZONES.find(item => item.id === event.target.value);
            if (choice) onZoneSelect(choice.id);
            else setFocusZone(null);
          }}>
          <option value="">{title.split(' ').at(-1)}</option>
          <optgroup label={zh ? '切换展机' : 'Machines'}>
            {fieldTractors.map(id => <option key={id} value={id} disabled={id === machineId}>{fieldTitle(id, zh)}</option>)}
          </optgroup>
          <optgroup label={zh ? '展区' : 'Zones'}>
            {SHOWROOM_ZONES.map(item => <option key={item.id} value={item.id}>{item.id === 'tractor' ? title : zh ? item.zh : item.en}</option>)}
          </optgroup>
        </select>
        <div className="showroom-top-actions">
          <button type="button" className="showroom-inspect" aria-pressed={inspect}
            onClick={() => setInspect(active => !active)}
            aria-label={zh ? '绕车查看' : 'Orbit tractor'}
            title={zh ? '绕车查看，拖动旋转、双指缩放。开始驾驶后自动跟车。' : 'Drag to orbit, pinch to zoom. Driving restores the chase view.'}>
            <Orbit size={18} aria-hidden="true" /><span>{zh ? '看车' : 'Orbit'}</span>
          </button>
          <button type="button" onClick={() => setSensors(visible => !visible)} aria-pressed={sensors}
            aria-label={sensorName} title={sensorName}>
            <ScanLine size={18} aria-hidden="true" /><span>{zh ? '标注' : 'Labels'}</span>
          </button>
          <button type="button" onClick={() => setSoundOn((v) => !v)} aria-pressed={soundOn} aria-label={zh ? '环境音' : 'Ambient sound'} title={zh ? '环境音（雨声/风声），默认关闭' : 'Ambient sound, off by default'}>
            {soundOn ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
          </button>
          <button type="button" aria-haspopup="dialog" onClick={() => {
            sim.keys.clear();
            help.current?.showModal();
            setReadingHelp(true);
          }} aria-label={zh ? '操作说明' : 'Help'}><CircleHelp size={18} aria-hidden="true" /></button>
        </div>
      </header>

      {/* Weather panel — Nanjing (Open-Meteo live, local preset fallback) */}
      <section className="showroom-weather" aria-label={zh ? '天气与监测' : 'Weather'}>
        <button type="button" className="showroom-weather-summary" aria-expanded={weatherOpen} onClick={() => setWeatherOpen((v) => !v)}>
          <span className="showroom-weather-icon"><WeatherMark id={displayWeather.id} /></span>
          <span><strong>{displayWeather.tempC.toFixed(0)}°C</strong> {zh ? displayWeather.zh : displayWeather.en}</span>
          <span className="showroom-weather-city">{zh ? NANJING.nameZh : NANJING.nameEn}{weatherMode === 'live' ? (zh ? ' · 实时' : ' · Live') : (zh ? ' · 演示' : ' · Demo')}</span>
          <span className={`showroom-suit suit-${suitability}`}>{zh ? SUITABILITY_COPY[suitability].zh : SUITABILITY_COPY[suitability].en}</span>
        </button>
        {weatherOpen && (
          <div className="showroom-weather-detail">
            <div className="showroom-weather-grid">
              <span>{zh ? '湿度' : 'Humidity'} {displayWeather.humidity.toFixed(0)}%</span>
              <span>{zh ? '风速' : 'Wind'} {displayWeather.windKmh.toFixed(0)} km/h {displayWeather.windDir}</span>
              <span>{zh ? '降水' : 'Precip'} {displayWeather.precipitationMm.toFixed(1)} mm</span>
              <span>{zh ? '作业适宜度' : 'Suitability'} {zh ? SUITABILITY_COPY[suitability].zh : SUITABILITY_COPY[suitability].en}</span>
            </div>
            <p className="showroom-weather-note">{zh ? displayWeather.noteZh : displayWeather.noteEn}</p>
            <p className="showroom-weather-source">
              {live
                ? (zh ? `南京实时天气（Open-Meteo，观测 ${live.observedAt || '—'}），切换天气会覆盖为手动预设（演示模式）。` : `Live Nanjing weather (Open-Meteo, observed ${live.observedAt || '—'}). Switching weather overrides with a manual preset (demo mode).`)
                : (zh ? '演示模式：当前使用本地天气预设。' : 'Demo mode: using a local weather preset.')}
            </p>
            <div className="showroom-weather-switch">
              {WEATHER_PRESETS.map((preset) => (
                <button key={preset.id} type="button" className={weatherId === preset.id ? 'active' : ''} onClick={() => { setLive(null); setWeatherMode('demo'); requestWeather(preset.id); }} aria-label={zh ? preset.zh : preset.en} aria-pressed={weatherId === preset.id} title={zh ? preset.zh : preset.en}>
                  <WeatherMark id={preset.id} />
                </button>
              ))}
            </div>
            <div className="showroom-weather-actions">
              <button type="button" onClick={() => fetchLive()}>{zh ? '使用南京实时天气' : 'Use live Nanjing weather'}</button>
              {weather.particleKind === 'rain' && (
                <label className="showroom-cycle">
                  <input type="checkbox" checked={rainDrops} onChange={(e) => setRainDrops(e.target.checked)} />
                  {zh ? '屏幕雨滴' : 'Screen droplets'}
                </label>
              )}
            </div>
            <label className="showroom-cycle">
              <input type="checkbox" checked={autoCycle} onChange={(e) => setAutoCycle(e.target.checked)} />
              {zh ? '自动循环（每 30 秒）' : 'Auto-cycle (30 s)'}
            </label>
            <div className="showroom-forecast">
              {forecast.map((f) => (
                <div key={f.hour} className="showroom-forecast-bar">
                  <div className="showroom-forecast-chart" style={{ height: `${FORECAST_CHART_HEIGHT_PX}px` }}>
                    <i style={{ height: `${forecastBarHeightPx(f.tempC, forecastMin, forecastMax)}px` }} />
                  </div>
                  <span>+{f.hour}h</span>
                  <span>{f.tempC.toFixed(0)}°</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Rain on the screen: streaks + droplets over the canvas when it rains (toggleable). */}
      {weather.particleKind === 'rain' && weather.droplets > 0 && rainDrops && (
        <div className="showroom-rain-overlay" aria-hidden="true" style={{ opacity: weather.droplets }}>
          <div className="showroom-rain-streaks" />
          <div className="showroom-rain-drops" />
        </div>
      )}

      {/* Minimap */}
      <aside className="showroom-minimap" aria-label={zh ? '小地图' : 'Minimap'}>
        <div className="showroom-map">
          {SHOWROOM_ZONES.map((item) => {
            const zx = ((item.dock[0] + FIELD.halfX) / (FIELD.halfX * 2)) * 100;
            const zy = ((item.dock[1] + FIELD.halfZ) / (FIELD.halfZ * 2)) * 100;
            return (
              <button
                key={item.id}
                type="button"
                className="showroom-map-zone"
                style={{ left: `${zx}%`, top: `${zy}%`, background: item.color }}
                title={zh ? item.zh : item.en}
                onClick={() => onZoneSelect(item.id)}
              />
            );
          })}
          <span className="showroom-map-player" style={{ left: `${mapX}%`, top: `${mapZ}%` }} />
        </div>
        <span>{inspect ? (zh ? '绕车查看' : 'Inspecting') : zh ? '驾驶中' : 'Driving'} · {hud.speedKmh.toFixed(1)} km/h</span>
      </aside>

      <div className="showroom-drive-hud">
        <div className="showroom-speedo">
          <strong>{hud.speedKmh.toFixed(0)}</strong><span>km/h</span>
        </div>
        <div
          ref={joyRef}
          className="showroom-joystick"
          onPointerDown={(e) => { joyActive.current = true; e.currentTarget.setPointerCapture(e.pointerId); updateJoystick(e.clientX, e.clientY); }}
          onPointerMove={(e) => { if (joyActive.current) updateJoystick(e.clientX, e.clientY); }}
          onPointerUp={endJoystick}
          onPointerCancel={endJoystick}
          onLostPointerCapture={endJoystick}
        >
          <span className="showroom-joy-knob" />
        </div>
      </div>

      {/* Quality + photo */}
      <div className="showroom-quality">
        <select aria-label={zh ? '显示画质' : 'Quality'} value={quality}
          onChange={event => setQuality(event.target.value as QualityId)}>
          {(Object.keys(QUALITY_TIERS) as QualityId[]).map(id =>
            <option key={id} value={id}>{zh ? QUALITY_TIERS[id].zh : QUALITY_TIERS[id].en}</option>)}
        </select>
        {(Object.keys(QUALITY_TIERS) as QualityId[]).map((id) => (
          <button key={id} type="button" className={quality === id ? 'active' : ''} aria-pressed={quality === id} onClick={() => setQuality(id)}>
            {zh ? QUALITY_TIERS[id].zh : QUALITY_TIERS[id].en}
          </button>
        ))}
        <button type="button" aria-label={zh ? '导出 4K 图像' : 'Save 4K image'} onClick={() => setPhotoRequest((n) => n + 1)} title={zh ? '高质量出图：3840×2160 PNG（离屏高分辨率渲染）' : 'Photo mode: 3840×2160 PNG'}>
          <Camera size={17} aria-hidden="true" /><span>4K</span>
        </button>
      </div>

      {/* Zone card */}
      {zone && (
        <article className="showroom-card">
          <button type="button" className="showroom-icon-btn" onClick={() => setFocusZone(null)} aria-label={zh ? '关闭' : 'Close'}><X size={17} aria-hidden="true" /></button>
          <span className="showroom-card-tag" style={{ background: zone.color }}>{wheelExhibit ? title : zh ? zone.taglineZh : zone.taglineEn}</span>
          <h2>{zh ? zone.zh : zone.en}</h2>
          <p>{wheelExhibit ? zh ? '环绕查看整机，打开标注定位部件。驾驶和天气效果为场景演示。'
            : 'Orbit the tractor and switch on labels to find parts. Driving and weather are illustrative.'
            : zh ? zone.bodyZh : zone.bodyEn}</p>
          {zone.id === 'tractor' && <div className="showroom-machines">
            <select aria-label={zh ? '切换展机' : 'Change tractor'} value={machineId} onChange={e => changeMachine(e.target.value)}>
              {fieldTractors.map(id => <option key={id} value={id}>{fieldTitle(id, zh)}</option>)}
            </select>
            <Link to={fieldInspection(machineId)}>{zh ? '查看结构' : 'Explore parts'}</Link>
          </div>}
          <div className="showroom-card-actions">
            {zone.id !== 'tractor' && <button type="button" onClick={() => autoDriveTo(zone.id)}>{zh ? '自动驾驶前往' : 'Auto-drive there'}</button>}
            {zone.id === 'agridex' && <button type="button" onClick={() => setKioskOpen(true)}>{zh ? '打开诊断台' : 'Open diagnosis desk'}</button>}
          </div>
        </article>
      )}

      {/* Keep the part label and catalogue tied to the vehicle in view. */}
      {part && (
        <article className="showroom-card showroom-part-card">
          <button type="button" className="showroom-icon-btn" onClick={() => setPartId(null)} aria-label={zh ? '关闭' : 'Close'}><X size={17} aria-hidden="true" /></button>
          <span className="showroom-card-tag">{title}{zh ? ' · 部件' : ' · Part'}</span>
          <h2>{zh ? part.zh : part.en}</h2>
          <p>{zh ? part.detailZh : part.detailEn}</p>
          <Link className="showroom-part-link" to={fieldInspection(machineId, part.id)}>{zh ? '查看这个部件' : 'Inspect this part'}</Link>
        </article>
      )}

      {kioskOpen && <DiagnosisKiosk lang={lang} onClose={() => setKioskOpen(false)} />}

      <dialog className="showroom-help" ref={help} onClose={() => setReadingHelp(false)} aria-label={zh ? '操作说明' : 'Controls'}
        onClick={event => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right ||
              event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
        }}>
          <button type="button" className="showroom-icon-btn" onClick={() => help.current?.close()} aria-label={zh ? '关闭' : 'Close'}><X size={17} aria-hidden="true" /></button>
          <h2>{zh ? '操作说明' : 'Controls'}</h2>
          <ul>
            <li>{zh ? '↑/↓ 或 W/S 前进后退，←/→ 或 A/D 转向，空格刹车；触屏使用左下摇杆' : '↑/↓ or W/S to drive, ←/→ or A/D to steer, Space to brake. Use the joystick on touchscreens.'}</li>
            <li>{zh ? '点击展区查看介绍，可选择自动驾驶前往，方向键或摇杆可接管' : 'Select a zone for details. Start auto-drive from its card and take over with the keys or joystick.'}</li>
            <li>{zh ? '点“看车”后拖动环视，滚轮或双指缩放。打开标注查看部件。开始驾驶后自动跟车。'
              : 'Select Orbit and drag to look around. Pinch or scroll to zoom. Labels identify parts. Driving restores the chase view.'}</li>
            <li>{zh ? '露天农田展场：沿土路驾驶，Shift 加速（最高约 8.8 m/s），雨雪天路面较滑' : 'Open-air farm field: drive along the dirt track, Shift to boost (top ≈ 8.8 m/s), slippery when wet or snowy'}</li>
            <li>{zh ? '天气面板可切换演示天气和南京实时天气，雨天可关闭镜头水滴。点相机保存 4K 画面。' : 'Use the weather panel for demo presets or live Nanjing weather. Toggle lens drops in the rain. Select the camera to save a 4K image.'}</li>
            <li>{zh ? '田里分区种植水稻、小麦和玉米。画面卡顿时可以调低画质。' : 'The plots contain rice, wheat and corn. Lower the quality if the view stutters.'}</li>
          </ul>
          {readingHelp && FieldPreviewLinks && <Suspense fallback={null}><FieldPreviewLinks /></Suspense>}
      </dialog>
    </div>
    </>
  );
}
