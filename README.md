# BLINK ANOMALY (블링크 어노말리)

> **"눈을 깜빡이는 0.15초 사이, 당신의 방이 바뀝니다."**
> *"In the 0.15s you blink, your room changes."*

**Blink Anomaly** is a real-time browser-based psychological liminal horror mirror experience built with Next.js, TypeScript, Tailwind CSS, MediaPipe `FaceLandmarker`, Web Audio API, and optional Gemini Generative Image Editing (`gemini-2.5-flash-image`).

---

## Core Features

1. **60fps Real-Time Blink Detection (`src/lib/blink-detector.ts`)**
   - Uses `@mediapipe/tasks-vision` `FaceLandmarker` with `eyeBlinkLeft` / `eyeBlinkRight` blendshapes (`> 0.45`) combined with geometric Eye Aspect Ratio (EAR).
   - Fires a `0ms` callback on the exact closing frame (`onBlinkStart`) so reality shifts exclusively during the 0.15s blink blackout.
   - Includes a full **Simulation Demo Mode** (virtual dark liminal room + Spacebar / Blink button) so anyone can experience it even without a webcam.

2. **Dual Reality Distortion Engine (`src/lib/anomaly-engine.ts` + `src/app/api/anomaly/route.ts`)**
   - **Built-in Real-Time Mode (Works 100% offline / zero API key required)**:
     - **LV.0**: Clean normal mirror baseline.
     - **LV.1**: Cold liminal color shift + 0.35s delayed mirror desync ghosting.
     - **LV.2**: **The Watcher** shadow silhouette appears in the dark corner and creeps closer every blink.
     - **LV.3**: *Exit 8*-style unsettling wall inscriptions (`눈 감지 마`, `DON'T BLINK`, `뒤를 보지 마`).
     - **LV.4**: Your own eyes captured from 2 blinks ago stare back at you from the dark background.
     - **LV.5**: Horizontal mirror inversion + crimson emergency lighting + corrupted CCTV clock (`2089-11-29 03:33:33`).
     - **LV.6**: Compound reality collapse (Watcher + crimson pulse + micro-glitches + scanlines).
   - **Optional AI Generative Room Mode (`POST /api/anomaly`)**:
     - Provide a Gemini API key in the in-app **AI Engine** modal (or set `GEMINI_API_KEY` in `.env.local`).
     - While your eyes are open, the next distorted room frame is pre-generated in the background via `gemini-2.5-flash-image` and swapped in at `0ms` when you blink. Automatically falls back to the built-in engine on error.

3. **Procedural Horror Soundscape (`src/lib/sound-engine.ts`)**
   - 100% Web Audio API synthesis (zero external audio files): escalating low-frequency liminal room drone, filtered CCTV static floor, high-level tension harmonic, and sub-bass blink snap.

4. **Viral Evidence Card Generator (`src/lib/evidence-card.ts`)**
   - 1-click download of a CCTV / Polaroid-style PNG comparing your **BEFORE (LV.0)** baseline frame and **AFTER (LV.X)** anomaly frame, complete with survival time, blink count, peak level, and `BLINK ANOMALY` watermark.

5. **Cinematic Dark CCTV UI (`src/components/BlinkAnomalyApp.tsx`)**
   - Deep `#050507` dark CCTV interface, live eye openness gauge, No-Blink survival stopwatch with `localStorage` best record, anomaly detection log, and `KO / EN` language toggle.

---

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Production Build

```bash
npm run build
npm start
```

### Optional Environment Variable

```env
GEMINI_API_KEY=your_gemini_api_key_here
```
