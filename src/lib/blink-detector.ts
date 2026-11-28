import type {
  FaceLandmarker,
  NormalizedLandmark,
} from "@mediapipe/tasks-vision";

const WASM_CDN =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

// MediaPipe 468-point eye landmark indices for Eye Aspect Ratio (EAR)
// [p1 (outer), p2 (top-outer), p3 (top-inner), p4 (inner), p5 (bot-inner), p6 (bot-outer)]
const LEFT_EYE_IDX = [33, 160, 158, 133, 153, 144] as const;
const RIGHT_EYE_IDX = [362, 385, 387, 263, 373, 380] as const;

export interface EyeRegionNorm {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BlinkFrameMetrics {
  faceDetected: boolean;
  eyeOpenness: number; // 0 (closed) to 1 (wide open)
  blinkScore: number; // 0 (open) to 1 (closed)
  ear: number;
  isBlinking: boolean;
  eyesBox: EyeRegionNorm | null;
}

export interface BlinkDetectorCallbacks {
  onBlinkStart?: (timestampMs: number) => void;
  onBlinkEnd?: (timestampMs: number, durationMs: number) => void;
}

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function computeEAR(
  landmarks: NormalizedLandmark[],
  indices: readonly [number, number, number, number, number, number]
): number {
  const [p1, p2, p3, p4, p5, p6] = indices.map((i) => landmarks[i]);
  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return 0.3;
  const vertical1 = dist2D(p2, p6);
  const vertical2 = dist2D(p3, p5);
  const horizontal = dist2D(p1, p4);
  if (horizontal < 1e-5) return 0.3;
  return (vertical1 + vertical2) / (2 * horizontal);
}

function computeEyesBoundingBox(
  landmarks: NormalizedLandmark[]
): EyeRegionNorm | null {
  const allIndices = [...LEFT_EYE_IDX, ...RIGHT_EYE_IDX];
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;

  for (const idx of allIndices) {
    const pt = landmarks[idx];
    if (!pt) return null;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  const padX = (maxX - minX) * 0.22;
  const padY = Math.max((maxY - minY) * 1.15, 0.045);

  const x = Math.max(0, minX - padX);
  const y = Math.max(0, minY - padY);
  const w = Math.min(1 - x, maxX - minX + padX * 2);
  const h = Math.min(1 - y, maxY - minY + padY * 2);
  return { x, y, w, h };
}

/**
 * High-precision 60fps real-time blink detector powered by MediaPipe FaceLandmarker.
 * Combines eyeBlinkLeft/eyeBlinkRight blendshapes (> 0.45) with geometric EAR.
 */
export class BlinkDetector {
  private landmarker: FaceLandmarker | null = null;
  private isInitializing = false;
  private isClosed = false;
  private blinkStartMs = 0;
  private lastBlinkEndMs = 0;
  private lastVideoTime = -1;
  private callbacks: BlinkDetectorCallbacks;

  // Hysteresis & debounce tuning for crisp 0ms detection without chatter
  private readonly CLOSE_THRESHOLD = 0.45;
  private readonly OPEN_THRESHOLD = 0.27;
  private readonly COOLDOWN_MS = 190;

  constructor(callbacks: BlinkDetectorCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: BlinkDetectorCallbacks): void {
    this.callbacks = callbacks;
  }

  public async init(): Promise<boolean> {
    if (this.landmarker) return true;
    if (this.isInitializing) return false;
    this.isInitializing = true;

    try {
      const vision = await import("@mediapipe/tasks-vision");
      const filesetResolver = await vision.FilesetResolver.forVisionTasks(WASM_CDN);

      try {
        this.landmarker = await vision.FaceLandmarker.createFromOptions(
          filesetResolver,
          {
            baseOptions: {
              modelAssetPath: MODEL_URL,
              delegate: "GPU",
            },
            runningMode: "VIDEO",
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: false,
          }
        );
      } catch {
        // Fallback to CPU delegate if WebGL GPU delegate is unavailable
        this.landmarker = await vision.FaceLandmarker.createFromOptions(
          filesetResolver,
          {
            baseOptions: {
              modelAssetPath: MODEL_URL,
              delegate: "CPU",
            },
            runningMode: "VIDEO",
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: false,
          }
        );
      }

      this.isInitializing = false;
      return true;
    } catch (err) {
      this.isInitializing = false;
      console.error("[BlinkDetector] Failed to initialize FaceLandmarker:", err);
      return false;
    }
  }

  public detectFrame(
    video: HTMLVideoElement,
    nowMs: number
  ): BlinkFrameMetrics {
    if (
      !this.landmarker ||
      video.readyState < 2 ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return {
        faceDetected: false,
        eyeOpenness: 1,
        blinkScore: 0,
        ear: 0.3,
        isBlinking: this.isClosed,
        eyesBox: null,
      };
    }

    // Avoid redundant MediaPipe inference on identical video frame
    if (video.currentTime === this.lastVideoTime) {
      return {
        faceDetected: true,
        eyeOpenness: this.isClosed ? 0.1 : 0.92,
        blinkScore: this.isClosed ? 0.9 : 0.08,
        ear: this.isClosed ? 0.12 : 0.28,
        isBlinking: this.isClosed,
        eyesBox: null,
      };
    }
    this.lastVideoTime = video.currentTime;

    const result = this.landmarker.detectForVideo(video, nowMs);
    const landmarks = result.faceLandmarks?.[0];
    const blendshapes = result.faceBlendshapes?.[0]?.categories;

    if (!landmarks || landmarks.length < 400) {
      return {
        faceDetected: false,
        eyeOpenness: 1,
        blinkScore: 0,
        ear: 0.3,
        isBlinking: false,
        eyesBox: null,
      };
    }

    let leftBlink = 0;
    let rightBlink = 0;
    if (blendshapes) {
      for (const cat of blendshapes) {
        if (cat.categoryName === "eyeBlinkLeft") leftBlink = cat.score;
        else if (cat.categoryName === "eyeBlinkRight") rightBlink = cat.score;
      }
    }

    const avgBlendBlink = (leftBlink + rightBlink) / 2;
    const leftEar = computeEAR(landmarks, LEFT_EYE_IDX);
    const rightEar = computeEAR(landmarks, RIGHT_EYE_IDX);
    const avgEar = (leftEar + rightEar) / 2;

    // Normalize EAR into 0..1 blink probability (open ~0.27-0.34, closed ~0.10-0.17)
    const earBlinkScore = Math.max(0, Math.min(1, (0.25 - avgEar) / 0.13));

    // Combined score: blendshapes primary (>0.45), boosted by geometric EAR
    const combinedScore = Math.max(
      avgBlendBlink,
      avgBlendBlink * 0.72 + earBlinkScore * 0.28
    );

    const isTriggerClose =
      avgBlendBlink > this.CLOSE_THRESHOLD ||
      (avgEar < 0.185 && avgBlendBlink > 0.32);

    const isTriggerOpen =
      combinedScore < this.OPEN_THRESHOLD && avgEar > 0.205;

    if (!this.isClosed && isTriggerClose && nowMs - this.lastBlinkEndMs > this.COOLDOWN_MS) {
      this.isClosed = true;
      this.blinkStartMs = nowMs;
      // 0ms callback on the exact closing frame
      this.callbacks.onBlinkStart?.(nowMs);
    } else if (this.isClosed && isTriggerOpen) {
      this.isClosed = false;
      this.lastBlinkEndMs = nowMs;
      const duration = Math.max(0, nowMs - this.blinkStartMs);
      this.callbacks.onBlinkEnd?.(nowMs, duration);
    }

    const eyeOpenness = Math.max(0, Math.min(1, 1 - combinedScore));
    const eyesBox = computeEyesBoundingBox(landmarks);

    return {
      faceDetected: true,
      eyeOpenness,
      blinkScore: combinedScore,
      ear: avgEar,
      isBlinking: this.isClosed,
      eyesBox,
    };
  }

  public reset(): void {
    this.isClosed = false;
    this.blinkStartMs = 0;
    this.lastBlinkEndMs = 0;
  }

  public dispose(): void {
    try {
      this.landmarker?.close();
    } catch {
      // ignore
    }
    this.landmarker = null;
  }
}

/**
 * Renders an atmospheric virtual dark liminal room onto a canvas for Simulation Demo Mode
 * when no webcam is available or permission is denied.
 */
export function renderVirtualDemoRoom(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number,
  isBlinking: boolean
): void {
  // Deep dim room ambient backdrop
  const wallGrad = ctx.createLinearGradient(0, 0, 0, height);
  wallGrad.addColorStop(0, "#141821");
  wallGrad.addColorStop(0.58, "#1b202b");
  wallGrad.addColorStop(1, "#0d0f15");
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle breathing monitor glow from viewer side
  const breath = 0.5 + 0.5 * Math.sin(timeSec * 1.1);
  const glow = ctx.createRadialGradient(
    width * 0.5,
    height * 0.56,
    20,
    width * 0.5,
    height * 0.56,
    width * 0.52
  );
  glow.addColorStop(0, `rgba(110, 145, 185, ${0.14 + breath * 0.04})`);
  glow.addColorStop(0.6, "rgba(42, 55, 76, 0.06)");
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Architectural room lines (ceiling corner + back wall)
  ctx.strokeStyle = "rgba(255, 255, 255, 0.045)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  // Left wall perspective
  ctx.moveTo(0, 0);
  ctx.lineTo(width * 0.16, height * 0.12);
  ctx.lineTo(width * 0.16, height * 0.84);
  ctx.lineTo(0, height);
  // Right wall perspective
  ctx.moveTo(width, 0);
  ctx.lineTo(width * 0.84, height * 0.12);
  ctx.lineTo(width * 0.84, height * 0.84);
  ctx.lineTo(width, height);
  // Back wall frame
  ctx.moveTo(width * 0.16, height * 0.12);
  ctx.lineTo(width * 0.84, height * 0.12);
  ctx.moveTo(width * 0.16, height * 0.84);
  ctx.lineTo(width * 0.84, height * 0.84);
  ctx.stroke();

  // Slightly ajar dark doorway on the right-back wall
  const doorX = width * 0.67;
  const doorY = height * 0.21;
  const doorW = width * 0.135;
  const doorH = height * 0.63;
  ctx.fillStyle = "#06070a";
  ctx.fillRect(doorX, doorY, doorW, doorH);
  ctx.strokeStyle = "rgba(180, 195, 220, 0.09)";
  ctx.lineWidth = 2;
  ctx.strokeRect(doorX, doorY, doorW, doorH);

  // Faint hallway sliver of cold light inside doorway
  ctx.fillStyle = "rgba(130, 155, 190, 0.05)";
  ctx.fillRect(doorX + 2, doorY + 2, doorW * 0.18, doorH - 4);

  // Bookshelf / cabinet silhouette on left-back wall
  ctx.fillStyle = "#0e1118";
  ctx.fillRect(width * 0.19, height * 0.34, width * 0.16, height * 0.5);
  ctx.strokeStyle = "rgba(255,255,255,0.04)";
  for (let i = 1; i <= 3; i++) {
    const sy = height * (0.34 + i * 0.12);
    ctx.beginPath();
    ctx.moveTo(width * 0.19, sy);
    ctx.lineTo(width * 0.35, sy);
    ctx.stroke();
  }

  // Hanging wall frame (center-left)
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(width * 0.41, height * 0.22, width * 0.14, height * 0.19);
  ctx.fillStyle = "#10131b";
  ctx.fillRect(width * 0.415, height * 0.228, width * 0.13, height * 0.174);

  // Floating subtle dust motes
  ctx.fillStyle = "rgba(200, 220, 255, 0.16)";
  for (let i = 0; i < 14; i++) {
    const px = ((i * 97 + timeSec * (4 + (i % 3) * 2)) % width);
    const py = ((i * 61 + Math.sin(timeSec * 0.6 + i) * 22 + height) % height);
    ctx.beginPath();
    ctx.arc(px, py, 1 + (i % 2) * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subject silhouette in foreground (the viewer sitting in front of the mirror)
  const swayX = Math.sin(timeSec * 0.8) * 3;
  const swayY = Math.cos(timeSec * 1.2) * 2;
  const cx = width * 0.5 + swayX;
  const headY = height * 0.53 + swayY;
  const headRx = width * 0.072;
  const headRy = height * 0.125;

  // Shoulders
  ctx.fillStyle = "#12161f";
  ctx.beginPath();
  ctx.ellipse(cx, height * 0.94 + swayY, width * 0.22, height * 0.24, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  // Neck
  ctx.fillRect(cx - headRx * 0.36, headY + headRy * 0.65, headRx * 0.72, height * 0.12);

  // Head silhouette with soft screen rim-light
  const headGrad = ctx.createRadialGradient(
    cx,
    headY - headRy * 0.1,
    headRx * 0.15,
    cx,
    headY,
    headRy * 1.15
  );
  headGrad.addColorStop(0, "#273042");
  headGrad.addColorStop(0.7, "#161b26");
  headGrad.addColorStop(1, "#0c0f16");
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.ellipse(cx, headY, headRx, headRy, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle reflected eyes on the virtual viewer (close when blinking!)
  const eyeY = headY - headRy * 0.08;
  const eyeOffsetX = headRx * 0.36;
  if (!isBlinking) {
    ctx.fillStyle = "rgba(190, 215, 245, 0.42)";
    ctx.beginPath();
    ctx.ellipse(cx - eyeOffsetX, eyeY, headRx * 0.13, headRy * 0.055, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + eyeOffsetX, eyeY, headRx * 0.13, headRy * 0.055, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    ctx.beginPath();
    ctx.arc(cx - eyeOffsetX, eyeY, 1.8, 0, Math.PI * 2);
    ctx.arc(cx + eyeOffsetX, eyeY, 1.8, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = "rgba(150, 170, 200, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - eyeOffsetX - 6, eyeY);
    ctx.lineTo(cx - eyeOffsetX + 6, eyeY);
    ctx.moveTo(cx + eyeOffsetX - 6, eyeY);
    ctx.lineTo(cx + eyeOffsetX + 6, eyeY);
    ctx.stroke();
  }
}
