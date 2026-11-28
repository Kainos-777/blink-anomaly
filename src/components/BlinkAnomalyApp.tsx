"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Download,
  Eye,
  EyeOff,
  Globe,
  MonitorPlay,
  RotateCcw,
  Settings,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  BlinkDetector,
  EyeRegionNorm,
  renderVirtualDemoRoom,
} from "@/lib/blink-detector";
import { AnomalyEngine } from "@/lib/anomaly-engine";
import { SoundEngine } from "@/lib/sound-engine";
import { downloadEvidenceCard } from "@/lib/evidence-card";
import { ANOMALY_LEVELS, Lang, UI_TEXT } from "@/lib/i18n";

type AppMode = "idle" | "webcam" | "demo";
type AiStatus = "standby" | "generating" | "ready" | "fallback";

interface LogEntry {
  id: number;
  time: string;
  level: number;
  message: string;
  isAi?: boolean;
}

const BEST_RECORD_KEY = "blink_anomaly_best_sec_v1";

function formatClock(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(
    date.getSeconds()
  )}`;
}

function formatTimer(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, "0")}:${rem.toFixed(1).padStart(4, "0")}`;
}

export default function BlinkAnomalyApp() {
  const [lang, setLang] = useState<Lang>("ko");
  const [mode, setMode] = useState<AppMode>("idle");
  const [isLoadingModel, setIsLoadingModel] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Live telemetry state
  const [level, setLevel] = useState(0);
  const [blinkCount, setBlinkCount] = useState(0);
  const [eyeOpenness, setEyeOpenness] = useState(1);
  const [faceDetected, setFaceDetected] = useState(true);
  const [blinkFlash, setBlinkFlash] = useState(false);
  const [survivalSec, setSurvivalSec] = useState(0);
  const [bestSec, setBestSec] = useState(0);
  const [clockText, setClockText] = useState("");
  const [logs, setLogs] = useState<LogEntry[]>([]);

  // Audio & AI settings state
  const [muted, setMuted] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [aiStatus, setAiStatus] = useState<AiStatus>("standby");
  const [aiActiveOnScreen, setAiActiveOnScreen] = useState(false);

  // Refs for 60fps loop (no React re-render overhead per frame)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const demoSourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const baselineCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const detectorRef = useRef<BlinkDetector | null>(null);
  const engineRef = useRef<AnomalyEngine | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);

  const rafRef = useRef<number | null>(null);
  const modeRef = useRef<AppMode>("idle");
  const langRef = useRef<Lang>("ko");
  const apiKeyRef = useRef<string>("");
  const isSimBlinkingRef = useRef(false);
  const lastEyesBoxRef = useRef<EyeRegionNorm | null>(null);
  const survivalStartMsRef = useRef<number>(0);
  const bestSecRef = useRef<number>(0);
  const baselineCapturedRef = useRef(false);
  const aiInFlightLevelRef = useRef<number | null>(null);
  const logIdRef = useRef(1);

  // Keep refs synced with state
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    apiKeyRef.current = apiKey;
  }, [apiKey]);

  // Load best survival record from localStorage
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(BEST_RECORD_KEY);
      if (saved) {
        const parsed = parseFloat(saved);
        if (!Number.isNaN(parsed) && parsed > 0) {
          setBestSec(parsed);
          bestSecRef.current = parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Update CCTV clock every 500ms
  useEffect(() => {
    const updateClock = () => {
      setClockText(formatClock(new Date()));
    };
    updateClock();
    const id = window.setInterval(updateClock, 500);
    return () => window.clearInterval(id);
  }, []);

  // Initialize singletons lazily
  const ensureEngines = useCallback(() => {
    if (!engineRef.current) engineRef.current = new AnomalyEngine();
    if (!soundRef.current) soundRef.current = new SoundEngine();
    if (!detectorRef.current) detectorRef.current = new BlinkDetector();
    if (!demoSourceCanvasRef.current) {
      const c = document.createElement("canvas");
      c.width = 960;
      c.height = 600;
      demoSourceCanvasRef.current = c;
    }
    if (!baselineCanvasRef.current) {
      const c = document.createElement("canvas");
      c.width = 960;
      c.height = 600;
      baselineCanvasRef.current = c;
    }
  }, []);

  const appendLog = useCallback((lvl: number, message: string, isAi = false) => {
    const time =
      lvl >= 5 ? "03:33:33" : new Date().toTimeString().slice(0, 8);
    const id = logIdRef.current++;
    setLogs((prev) => [{ id, time, level: lvl, message, isAi }, ...prev].slice(0, 24));
  }, []);

  const showTempNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  // Background AI room pre-generation (while eyes are open -> 0ms swap on next blink)
  const prefetchAiFrame = useCallback(async (nextLevel: number) => {
    const key = apiKeyRef.current.trim();
    if (!key) return;
    if (aiInFlightLevelRef.current === nextLevel) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    aiInFlightLevelRef.current = nextLevel;
    setAiStatus("generating");

    try {
      // Capture current clean/room frame at modest resolution for fast Gemini image edit
      const snap = document.createElement("canvas");
      snap.width = 512;
      snap.height = 320;
      const sctx = snap.getContext("2d");
      if (!sctx) return;
      sctx.drawImage(canvas, 0, 0, snap.width, snap.height);
      const imageBase64 = snap.toDataURL("image/jpeg", 0.78);

      const res = await fetch("/api/anomaly", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64,
          level: Math.min(6, Math.max(1, nextLevel)),
          apiKey: key,
        }),
      });

      const data = (await res.json()) as {
        fallback?: boolean;
        imageDataUrl?: string;
        level?: number;
      };

      if (!data.fallback && data.imageDataUrl) {
        const img = new Image();
        img.onload = () => {
          engineRef.current?.setPendingAiImage(img, nextLevel);
          setAiStatus("ready");
        };
        img.onerror = () => {
          setAiStatus("fallback");
        };
        img.src = data.imageDataUrl;
      } else {
        setAiStatus("fallback");
      }
    } catch {
      setAiStatus("fallback");
    } finally {
      aiInFlightLevelRef.current = null;
    }
  }, []);

  // Core 0ms blink event handler (triggered by MediaPipe OR manual Spacebar/Button)
  const handleBlinkStart = useCallback(
    (nowMs: number) => {
      const engine = engineRef.current;
      const sound = soundRef.current;
      if (!engine) return;

      // Capture eye region before committing so Lv 4 can show eyes from 2 blinks ago
      const src =
        modeRef.current === "webcam" ? videoRef.current : demoSourceCanvasRef.current;
      if (src) {
        engine.captureEyeSnapshot(
          src,
          lastEyesBoxRef.current,
          modeRef.current === "webcam"
        );
      }

      const result = engine.commitBlink(nowMs);
      setLevel(result.level);
      setBlinkCount(result.blinkCount);
      setBlinkFlash(true);
      setAiActiveOnScreen(engine.hasActiveAiOverlay());

      window.setTimeout(() => setBlinkFlash(false), 420);

      // Update survival best record & reset stopwatch
      const elapsed = (nowMs - survivalStartMsRef.current) / 1000;
      if (elapsed > bestSecRef.current) {
        bestSecRef.current = elapsed;
        setBestSec(elapsed);
        try {
          window.localStorage.setItem(BEST_RECORD_KEY, elapsed.toFixed(2));
        } catch {
          // ignore
        }
      }
      survivalStartMsRef.current = nowMs;
      setSurvivalSec(0);

      // Sound feedback
      sound?.setLevel(result.level);
      sound?.triggerBlinkSnap(result.level);

      // Append anomaly detection log
      const info = ANOMALY_LEVELS[Math.min(result.level, ANOMALY_LEVELS.length - 1)];
      appendLog(
        result.level,
        info.log[langRef.current],
        result.aiSwapped
      );

      // If AI mode is configured, pre-generate next anomaly frame while eyes are open
      if (apiKeyRef.current.trim()) {
        setAiStatus("standby");
        const nextLvl = Math.min(6, result.level + 1);
        window.setTimeout(() => {
          void prefetchAiFrame(nextLvl);
        }, 350);
      }
    },
    [appendLog, prefetchAiFrame]
  );

  // Trigger a simulated 150ms blink (Spacebar or Blink button)
  const triggerManualBlink = useCallback(() => {
    if (modeRef.current === "idle") return;
    if (isSimBlinkingRef.current) return;

    isSimBlinkingRef.current = true;
    setEyeOpenness(0.04);
    handleBlinkStart(performance.now());

    window.setTimeout(() => {
      isSimBlinkingRef.current = false;
      setEyeOpenness(0.96);
    }, 155);
  }, [handleBlinkStart]);

  // Spacebar shortcut for simulated blinking
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen) return;
      if (e.code === "Space" && modeRef.current !== "idle") {
        e.preventDefault();
        triggerManualBlink();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen, triggerManualBlink]);

  const stopWebcamStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  // Main 60fps optical detection & distortion render loop
  const startRenderLoop = useCallback(() => {
    stopLoop();
    let lastUiSyncMs = 0;

    const tick = (nowMs: number) => {
      const activeMode = modeRef.current;
      if (activeMode === "idle") return;

      const canvas = canvasRef.current;
      const engine = engineRef.current;
      if (!canvas || !engine) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      let isBlinkingNow = isSimBlinkingRef.current;
      let opennessNow = isBlinkingNow ? 0.05 : 0.95;
      let faceNow = true;
      let source: HTMLVideoElement | HTMLCanvasElement | null = null;

      if (activeMode === "webcam" && videoRef.current) {
        const video = videoRef.current;
        if (video.readyState >= 2) {
          source = video;
          if (detectorRef.current && !isSimBlinkingRef.current) {
            const metrics = detectorRef.current.detectFrame(video, nowMs);
            faceNow = metrics.faceDetected;
            opennessNow = metrics.eyeOpenness;
            isBlinkingNow = metrics.isBlinking;
            if (metrics.eyesBox) {
              lastEyesBoxRef.current = metrics.eyesBox;
            }
          }
        }
      } else if (activeMode === "demo" && demoSourceCanvasRef.current) {
        const dCanvas = demoSourceCanvasRef.current;
        const dctx = dCanvas.getContext("2d");
        if (dctx) {
          renderVirtualDemoRoom(
            dctx,
            dCanvas.width,
            dCanvas.height,
            nowMs * 0.001,
            isBlinkingNow
          );
        }
        source = dCanvas;
      }

      if (source) {
        engine.renderFrame({
          source,
          targetCanvas: canvas,
          nowMs,
          isBlinking: isBlinkingNow,
          isDemo: activeMode === "demo",
          lang: langRef.current,
          eyesBox: lastEyesBoxRef.current,
        });

        // Capture clean Lv.0 BEFORE baseline frame once rendered
        if (!baselineCapturedRef.current && baselineCanvasRef.current) {
          const bctx = baselineCanvasRef.current.getContext("2d");
          if (bctx) {
            bctx.drawImage(
              canvas,
              0,
              0,
              baselineCanvasRef.current.width,
              baselineCanvasRef.current.height
            );
            baselineCapturedRef.current = true;
          }
        }
      }

      // Throttle React HUD state updates to ~15Hz for ultra-smooth 60fps canvas
      if (nowMs - lastUiSyncMs > 66) {
        lastUiSyncMs = nowMs;
        setEyeOpenness(opennessNow);
        setFaceDetected(faceNow);

        const elapsed = Math.max(0, (nowMs - survivalStartMsRef.current) / 1000);
        setSurvivalSec(elapsed);
        if (elapsed > bestSecRef.current) {
          bestSecRef.current = elapsed;
          setBestSec(elapsed);
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [stopLoop]);

  const resetSessionState = useCallback(() => {
    engineRef.current?.reset();
    detectorRef.current?.reset();
    soundRef.current?.setLevel(0);
    baselineCapturedRef.current = false;
    survivalStartMsRef.current = performance.now();
    setLevel(0);
    setBlinkCount(0);
    setSurvivalSec(0);
    setAiActiveOnScreen(false);
    setAiStatus(apiKeyRef.current.trim() ? "standby" : "standby");
    setLogs([
      {
        id: logIdRef.current++,
        time: new Date().toTimeString().slice(0, 8),
        level: 0,
        message: ANOMALY_LEVELS[0].log[langRef.current],
      },
    ]);
  }, []);

  const startDemoMode = useCallback(() => {
    ensureEngines();
    stopWebcamStream();
    soundRef.current?.start();
    resetSessionState();
    modeRef.current = "demo";
    setMode("demo");
    startRenderLoop();

    if (apiKeyRef.current.trim()) {
      window.setTimeout(() => void prefetchAiFrame(1), 600);
    }
  }, [ensureEngines, prefetchAiFrame, resetSessionState, startRenderLoop, stopWebcamStream]);

  const startWebcamMode = useCallback(async () => {
    ensureEngines();
    soundRef.current?.start();
    setIsLoadingModel(true);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("MediaDevices API not available");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      detectorRef.current?.setCallbacks({
        onBlinkStart: (ts) => handleBlinkStart(ts),
      });

      const ok = await detectorRef.current?.init();
      setIsLoadingModel(false);

      if (!ok) {
        showTempNotice(UI_TEXT.webcamFailed[langRef.current]);
        startDemoMode();
        return;
      }

      resetSessionState();
      modeRef.current = "webcam";
      setMode("webcam");
      startRenderLoop();

      if (apiKeyRef.current.trim()) {
        window.setTimeout(() => void prefetchAiFrame(1), 900);
      }
    } catch {
      setIsLoadingModel(false);
      stopWebcamStream();
      showTempNotice(UI_TEXT.webcamFailed[langRef.current]);
      startDemoMode();
    }
  }, [
    ensureEngines,
    handleBlinkStart,
    prefetchAiFrame,
    resetSessionState,
    showTempNotice,
    startDemoMode,
    startRenderLoop,
    stopWebcamStream,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopLoop();
      stopWebcamStream();
      detectorRef.current?.dispose();
      soundRef.current?.stop();
    };
  }, [stopLoop, stopWebcamStream]);

  const handleToggleMute = () => {
    ensureEngines();
    const next = !muted;
    setMuted(next);
    soundRef.current?.setMuted(next);
  };

  const handleDownloadEvidence = () => {
    const afterCanvas = canvasRef.current;
    const beforeCanvas = baselineCanvasRef.current;
    if (!afterCanvas || !beforeCanvas) return;

    downloadEvidenceCard({
      beforeCanvas,
      afterCanvas,
      survivalSeconds: survivalSec,
      bestSeconds: bestSec,
      blinkCount,
      level,
      isDemo: mode === "demo",
      isAiEnhanced: aiActiveOnScreen,
      lang,
    });
    showTempNotice(UI_TEXT.evidenceSaved[lang]);
  };

  const handleSaveApiKey = () => {
    const trimmed = apiKeyDraft.trim();
    setApiKey(trimmed);
    apiKeyRef.current = trimmed;
    setSettingsOpen(false);
    if (trimmed && mode !== "idle") {
      void prefetchAiFrame(Math.min(6, level + 1));
    } else if (!trimmed) {
      engineRef.current?.clearPendingAiImage();
      setAiStatus("standby");
    }
  };

  const currentLevelInfo =
    ANOMALY_LEVELS[Math.min(level, ANOMALY_LEVELS.length - 1)];

  const levelAccentClass =
    level >= 5
      ? "text-red-500 border-red-500/40 bg-red-950/35"
      : level >= 3
        ? "text-amber-400 border-amber-500/35 bg-amber-950/25"
        : level >= 1
          ? "text-cyan-300 border-cyan-500/30 bg-cyan-950/20"
          : "text-emerald-400 border-emerald-500/30 bg-emerald-950/20";

  return (
    <div className="relative min-h-screen bg-[#050507] text-zinc-100 flex flex-col">
      {/* Global subtle scanline sheen */}
      <div className="cctv-scanlines fixed inset-0 z-40 opacity-30" />

      {/* Hidden video element for MediaPipe & canvas source */}
      <video
        ref={videoRef}
        playsInline
        muted
        className="hidden"
      />

      {/* Top Navigation / CCTV Header */}
      <header className="relative z-30 border-b border-zinc-800/80 bg-[#07080c]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 rounded border border-red-500/35 bg-red-950/30 px-2.5 py-1 font-mono text-xs font-bold tracking-widest text-red-400">
              <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse-rec" />
              {UI_TEXT.rec[lang]}
            </div>
            <div>
              <h1 className="font-mono text-sm font-bold tracking-[0.2em] text-zinc-100 sm:text-base">
                {UI_TEXT.title[lang]}
              </h1>
            </div>
            {mode !== "idle" && (
              <span className="hidden rounded border border-zinc-700/70 bg-zinc-900/90 px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-zinc-400 sm:inline-block">
                {mode === "demo" ? UI_TEXT.demoBadge[lang] : UI_TEXT.liveBadge[lang]}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang((l) => (l === "ko" ? "en" : "ko"))}
              className="flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 font-mono text-xs text-zinc-300 transition hover:border-zinc-600 hover:text-white"
              title="Switch Language"
            >
              <Globe className="h-3.5 w-3.5 text-zinc-400" />
              {lang === "ko" ? "KO" : "EN"}
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              className="flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 font-mono text-xs text-zinc-300 transition hover:border-zinc-600 hover:text-white"
            >
              {muted ? (
                <VolumeX className="h-3.5 w-3.5 text-red-400" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
              )}
              <span className="hidden sm:inline">
                {muted ? UI_TEXT.soundOff[lang] : UI_TEXT.soundOn[lang]}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setApiKeyDraft(apiKey);
                setSettingsOpen(true);
              }}
              className={`flex items-center gap-1.5 rounded border px-2.5 py-1.5 font-mono text-xs transition ${
                apiKey
                  ? "border-purple-500/50 bg-purple-950/30 text-purple-200 hover:border-purple-400"
                  : "border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-600 hover:text-white"
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{UI_TEXT.settings[lang]}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Floating Status Toast */}
      {statusNotice && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-md border border-zinc-700 bg-zinc-950/95 px-4 py-2.5 font-mono text-xs text-zinc-200 shadow-2xl">
          {statusNotice}
        </div>
      )}

      {/* Main Content */}
      <main className="relative z-20 mx-auto flex w-full max-w-7xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6 lg:flex-row">
        {/* LEFT: Primary CCTV Mirror Viewport */}
        <section className="flex flex-1 flex-col gap-3">
          <div
            className={`relative aspect-[16/10] w-full overflow-hidden rounded-lg border bg-[#030305] shadow-[0_0_60px_rgba(0,0,0,0.9)] transition-colors duration-300 ${
              level >= 5
                ? "border-red-600/60 shadow-[0_0_45px_rgba(220,38,38,0.2)]"
                : "border-zinc-800/90"
            }`}
          >
            {/* Live Distorted Mirror Canvas */}
            <canvas
              ref={canvasRef}
              width={960}
              height={600}
              className={`h-full w-full object-cover ${
                mode === "idle" ? "opacity-0" : "opacity-100"
              }`}
            />

            {/* Corner CCTV Targeting Reticles */}
            <div className="pointer-events-none absolute inset-3">
              <div className="absolute left-0 top-0 h-5 w-5 border-l-2 border-t-2 border-zinc-500/40" />
              <div className="absolute right-0 top-0 h-5 w-5 border-r-2 border-t-2 border-zinc-500/40" />
              <div className="absolute bottom-0 left-0 h-5 w-5 border-b-2 border-l-2 border-zinc-500/40" />
              <div className="absolute bottom-0 right-0 h-5 w-5 border-b-2 border-r-2 border-zinc-500/40" />
            </div>

            {/* Active Mode HUD Overlays */}
            {mode !== "idle" && (
              <>
                {/* Top-Left Camera Feed & AI Engine Status */}
                <div className="pointer-events-none absolute left-5 top-5 flex flex-wrap items-center gap-2">
                  <span className="rounded bg-black/65 px-2 py-1 font-mono text-[11px] tracking-wider text-zinc-200 backdrop-blur-sm">
                    {mode === "demo"
                      ? UI_TEXT.demoCamLabel[lang]
                      : UI_TEXT.camLabel[lang]}
                  </span>
                  <span
                    className={`flex items-center gap-1 rounded px-2 py-1 font-mono text-[10px] backdrop-blur-sm ${
                      aiStatus === "ready"
                        ? "bg-purple-950/75 text-purple-200 border border-purple-500/40"
                        : aiStatus === "generating"
                          ? "bg-amber-950/75 text-amber-200 border border-amber-500/30"
                          : "bg-black/60 text-zinc-400"
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    {aiStatus === "ready"
                      ? UI_TEXT.aiStatusReady[lang]
                      : aiStatus === "generating"
                        ? UI_TEXT.aiStatusGenerating[lang]
                        : aiStatus === "fallback"
                          ? UI_TEXT.aiStatusFallback[lang]
                          : UI_TEXT.aiStatusStandby[lang]}
                  </span>
                </div>

                {/* Top-Right CCTV Timestamp (corrupts to 2089-11-29 03:33:33 at Lv 5+) */}
                <div className="pointer-events-none absolute right-5 top-5 rounded bg-black/65 px-2.5 py-1 font-mono text-xs tracking-wider backdrop-blur-sm">
                  <span
                    className={
                      level >= 5
                        ? "font-bold text-red-500 animate-glitch-subtle inline-block"
                        : "text-zinc-300"
                    }
                  >
                    {level >= 5 ? "2089-11-29 03:33:33" : clockText}
                  </span>
                </div>

                {/* No Face Warning in Webcam Mode */}
                {mode === "webcam" && !faceDetected && (
                  <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded border border-amber-500/40 bg-black/80 px-4 py-2 font-mono text-xs text-amber-300">
                    {UI_TEXT.noFace[lang]}
                  </div>
                )}

                {/* Bottom-Left Real-Time Eye Openness Gauge */}
                <div className="pointer-events-none absolute bottom-5 left-5 w-48 sm:w-56 rounded border border-zinc-800/80 bg-black/75 p-2.5 backdrop-blur-sm">
                  <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] tracking-wider">
                    <span className="flex items-center gap-1.5 text-zinc-400">
                      {eyeOpenness < 0.45 ? (
                        <EyeOff className="h-3 w-3 text-red-400" />
                      ) : (
                        <Eye className="h-3 w-3 text-emerald-400" />
                      )}
                      {UI_TEXT.eyeOpenness[lang]}
                    </span>
                    <span
                      className={
                        blinkFlash
                          ? "font-bold text-red-400"
                          : "text-zinc-300"
                      }
                    >
                      {blinkFlash
                        ? UI_TEXT.blinkDetected[lang]
                        : `${Math.round(eyeOpenness * 100)}%`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className={`h-full transition-all duration-75 ${
                        eyeOpenness < 0.45
                          ? "bg-red-500"
                          : eyeOpenness < 0.65
                            ? "bg-amber-400"
                            : "bg-emerald-400"
                      }`}
                      style={{ width: `${Math.round(eyeOpenness * 100)}%` }}
                    />
                  </div>
                </div>

                {/* Bottom-Right Current Anomaly Level Badge */}
                <div
                  className={`pointer-events-none absolute bottom-5 right-5 rounded border px-3 py-1.5 font-mono backdrop-blur-sm ${levelAccentClass}`}
                >
                  <div className="text-[10px] uppercase tracking-widest opacity-80">
                    {currentLevelInfo.code} // {currentLevelInfo.severity}
                  </div>
                  <div className="text-xs font-bold tracking-wide">
                    {currentLevelInfo.name[lang]}
                  </div>
                </div>
              </>
            )}

            {/* Idle / Landing Overlay */}
            {mode === "idle" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[radial-gradient(circle_at_center,_rgba(24,28,40,0.55)_0%,_rgba(5,5,7,0.97)_72%)] p-6 text-center">
                <div className="mb-4 flex items-center gap-2 rounded-full border border-red-500/30 bg-red-950/25 px-3 py-1 font-mono text-[11px] tracking-[0.2em] text-red-400">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  OPTICAL ANOMALY PROTOCOL
                </div>

                <h2 className="mb-2 font-mono text-2xl font-bold tracking-[0.18em] text-white sm:text-4xl">
                  {UI_TEXT.title[lang]}
                </h2>

                <p className="mb-8 max-w-md text-sm text-zinc-400 sm:text-base">
                  {UI_TEXT.subtitle[lang]}
                </p>

                {isLoadingModel ? (
                  <div className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/90 px-5 py-3 font-mono text-xs text-zinc-300">
                    <span className="h-3 w-3 animate-spin rounded-full border-2 border-zinc-500 border-t-red-500" />
                    {UI_TEXT.loadingModel[lang]}
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => void startWebcamMode()}
                      className="flex items-center justify-center gap-2 rounded-md border border-red-500/60 bg-red-600/90 px-6 py-3 font-mono text-xs font-bold tracking-wider text-white shadow-[0_0_25px_rgba(220,38,38,0.35)] transition hover:bg-red-500"
                    >
                      <Camera className="h-4 w-4" />
                      {UI_TEXT.startWebcam[lang]}
                    </button>

                    <button
                      type="button"
                      onClick={startDemoMode}
                      className="flex items-center justify-center gap-2 rounded-md border border-zinc-700 bg-zinc-900/90 px-6 py-3 font-mono text-xs font-bold tracking-wider text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-800"
                    >
                      <MonitorPlay className="h-4 w-4" />
                      {UI_TEXT.startDemo[lang]}
                    </button>
                  </div>
                )}

                <p className="mt-6 font-mono text-[11px] text-zinc-500">
                  {UI_TEXT.webcamPermissionHint[lang]}
                </p>
              </div>
            )}
          </div>

          {/* Instruction Strip & Primary Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800/80 bg-[#0b0c10] px-4 py-3">
            <p className="font-mono text-xs text-zinc-400">
              {mode === "demo"
                ? UI_TEXT.demoInstruction[lang]
                : UI_TEXT.webcamInstruction[lang]}
            </p>

            {mode !== "idle" && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={triggerManualBlink}
                  className="flex items-center gap-1.5 rounded border border-red-500/50 bg-red-950/40 px-3 py-1.5 font-mono text-xs font-semibold text-red-200 transition hover:bg-red-900/50"
                >
                  <EyeOff className="h-3.5 w-3.5" />
                  {UI_TEXT.manualBlink[lang]}
                </button>

                <button
                  type="button"
                  onClick={handleDownloadEvidence}
                  className="flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-950/30 px-3 py-1.5 font-mono text-xs font-semibold text-emerald-200 transition hover:bg-emerald-900/45"
                >
                  <Download className="h-3.5 w-3.5" />
                  {UI_TEXT.downloadEvidence[lang]}
                </button>

                <button
                  type="button"
                  onClick={resetSessionState}
                  className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-300 transition hover:border-zinc-500 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {UI_TEXT.resetReality[lang]}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    mode === "webcam" ? startDemoMode() : void startWebcamMode()
                  }
                  className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11px] text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-200"
                >
                  {mode === "webcam"
                    ? UI_TEXT.switchToDemo[lang]
                    : UI_TEXT.switchToWebcam[lang]}
                </button>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT: Telemetry, Stopwatch, Level Meter & Anomaly Detection Log */}
        <aside className="flex w-full flex-col gap-4 lg:w-80 xl:w-96">
          {/* Survival Stopwatch Card */}
          <div className="rounded-lg border border-zinc-800/90 bg-[#0b0c10] p-4">
            <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-zinc-500">
              <span>{UI_TEXT.survivalTimer[lang]}</span>
              <span>
                {UI_TEXT.bestRecord[lang]}:{" "}
                <strong className="text-zinc-300">{formatTimer(bestSec)}</strong>
              </span>
            </div>
            <div className="mt-2 font-mono text-4xl font-bold tracking-wider text-zinc-100 tabular-nums">
              {formatTimer(survivalSec)}
            </div>

            {/* Blink Count & Level Summary */}
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-zinc-800/80 pt-3">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                  {UI_TEXT.blinkCount[lang]}
                </div>
                <div className="mt-0.5 font-mono text-xl font-bold text-zinc-100">
                  {blinkCount}
                </div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                  {UI_TEXT.anomalyLevel[lang]}
                </div>
                <div
                  className={`mt-0.5 font-mono text-xl font-bold ${
                    level >= 5
                      ? "text-red-500"
                      : level >= 3
                        ? "text-amber-400"
                        : "text-zinc-100"
                  }`}
                >
                  LV.{level} <span className="text-xs text-zinc-500">/ 6</span>
                </div>
              </div>
            </div>

            {/* 6-Stage Escalation Segmented Bar */}
            <div className="mt-3 grid grid-cols-6 gap-1.5">
              {[1, 2, 3, 4, 5, 6].map((stage) => {
                const active = level >= stage;
                const barColor =
                  stage >= 5
                    ? "bg-red-500"
                    : stage >= 3
                      ? "bg-amber-400"
                      : "bg-cyan-400";
                return (
                  <div
                    key={stage}
                    className={`h-1.5 rounded-sm transition-all duration-300 ${
                      active ? barColor : "bg-zinc-800"
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {/* Anomaly Detection Log */}
          <div className="flex flex-1 flex-col rounded-lg border border-zinc-800/90 bg-[#0b0c10] p-4">
            <div className="mb-3 flex items-center justify-between border-b border-zinc-800/80 pb-2">
              <span className="font-mono text-xs font-bold tracking-wider text-zinc-300">
                {UI_TEXT.anomalyLog[lang]}
              </span>
              <span className="font-mono text-[10px] text-zinc-500">
                {logs.length} EVENTS
              </span>
            </div>

            <div className="flex max-h-72 flex-1 flex-col gap-2 overflow-y-auto pr-1 font-mono text-xs lg:max-h-[380px]">
              {logs.length === 0 ? (
                <div className="py-8 text-center text-zinc-600">
                  -- STANDBY --
                </div>
              ) : (
                logs.map((entry) => (
                  <div
                    key={entry.id}
                    className={`rounded border px-2.5 py-2 leading-relaxed ${
                      entry.level >= 5
                        ? "border-red-900/60 bg-red-950/20 text-red-200"
                        : entry.level >= 3
                          ? "border-amber-900/50 bg-amber-950/15 text-amber-100"
                          : "border-zinc-800/80 bg-zinc-950/60 text-zinc-300"
                    }`}
                  >
                    <div className="mb-0.5 flex items-center justify-between text-[10px] opacity-75">
                      <span>
                        [{entry.time}] LV.{entry.level}
                      </span>
                      {entry.isAi && (
                        <span className="rounded bg-purple-900/60 px-1.5 py-0.2 text-[9px] text-purple-200">
                          AI SWAP
                        </span>
                      )}
                    </div>
                    <div>{entry.message}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </main>

      {/* AI Engine Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-lg border border-zinc-700/80 bg-[#0b0c10] p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 font-mono text-sm font-bold text-zinc-100">
                <Sparkles className="h-4 w-4 text-purple-400" />
                {UI_TEXT.aiModeTitle[lang]}
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mb-4 text-xs leading-relaxed text-zinc-400">
              {UI_TEXT.aiModeDesc[lang]}
            </p>

            <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-zinc-400">
              {UI_TEXT.apiKeyLabel[lang]}
            </label>
            <input
              type="password"
              value={apiKeyDraft}
              onChange={(e) => setApiKeyDraft(e.target.value)}
              placeholder={UI_TEXT.apiKeyPlaceholder[lang]}
              className="mb-4 w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder-zinc-600 focus:border-purple-500 focus:outline-none"
            />

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setApiKeyDraft("")}
                className="rounded border border-zinc-800 px-3 py-1.5 font-mono text-xs text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
              >
                {UI_TEXT.clearKey[lang]}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="rounded border border-zinc-700 px-3 py-1.5 font-mono text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  {UI_TEXT.close[lang]}
                </button>
                <button
                  type="button"
                  onClick={handleSaveApiKey}
                  className="rounded bg-purple-600 px-4 py-1.5 font-mono text-xs font-bold text-white hover:bg-purple-500"
                >
                  {UI_TEXT.save[lang]}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
