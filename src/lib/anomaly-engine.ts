import type { EyeRegionNorm } from "./blink-detector";
import type { Lang } from "./i18n";

export interface AnomalyRenderOptions {
  source: HTMLVideoElement | HTMLCanvasElement;
  targetCanvas: HTMLCanvasElement;
  nowMs: number;
  isBlinking: boolean;
  isDemo: boolean;
  lang: Lang;
  eyesBox: EyeRegionNorm | null;
}

interface WallGraffitiItem {
  textKo: string;
  textEn: string;
  nx: number;
  ny: number;
  rot: number;
  size: number;
  minLevel: number;
}

const WALL_GRAFFITI: WallGraffitiItem[] = [
  {
    textKo: "눈 감지 마",
    textEn: "DON'T BLINK",
    nx: 0.25,
    ny: 0.28,
    rot: -0.07,
    size: 24,
    minLevel: 3,
  },
  {
    textKo: "DON'T BLINK",
    textEn: "IT MOVES WHEN YOU BLINK",
    nx: 0.76,
    ny: 0.24,
    rot: 0.05,
    size: 16,
    minLevel: 3,
  },
  {
    textKo: "뒤를 보지 마",
    textEn: "DON'T LOOK BEHIND YOU",
    nx: 0.23,
    ny: 0.62,
    rot: 0.04,
    size: 19,
    minLevel: 4,
  },
  {
    textKo: "03:33 // 출구 없음",
    textEn: "03:33 // NO EXIT",
    nx: 0.77,
    ny: 0.68,
    rot: -0.05,
    size: 15,
    minLevel: 5,
  },
];

/**
 * Dual Reality Distortion Engine (Built-in Real-time Level 0 -> 6 + 0ms AI Overlay Swap)
 * Reality ONLY mutates during the 0.15s blink blackout window via commitBlink().
 */
export class AnomalyEngine {
  private level = 0;
  private blinkCount = 0;

  // Ring buffer for Lv 1 (0.35s delayed mirror desync ghost)
  private frameBuffer: HTMLCanvasElement[] = [];
  private readonly BUFFER_SIZE = 22; // ~0.35s at 60fps
  private bufferIdx = 0;
  private bufferFilled = false;

  // Eye capture queue for Lv 4 (eyes from 2 blinks ago staring from the dark)
  private eyeSnapshots: HTMLCanvasElement[] = [];
  private activeStareEyes: HTMLCanvasElement | null = null;
  private gazePos = { nx: 0.24, ny: 0.43 };

  // Watcher state (Lv 2+, creeps closer every blink)
  private watcherSide: "left" | "right" = "right";
  private watcherApproach = 0; // 0 -> 1+

  // Blink blackout flash window
  private blinkBlackoutUntilMs = 0;

  // AI-generated room image cache (pre-generated while eyes are open, swapped in 0ms on blink)
  private pendingAiImage: HTMLImageElement | null = null;
  private activeAiImage: HTMLImageElement | null = null;
  private aiImageLevel = 0;

  // Offscreen scratch canvas for compositing
  private workCanvas: HTMLCanvasElement | null = null;

  public getLevel(): number {
    return this.level;
  }

  public getBlinkCount(): number {
    return this.blinkCount;
  }

  public hasActiveAiOverlay(): boolean {
    return this.activeAiImage !== null;
  }

  public hasPendingAiOverlay(): boolean {
    return this.pendingAiImage !== null;
  }

  public setPendingAiImage(img: HTMLImageElement, forLevel: number): void {
    this.pendingAiImage = img;
    this.aiImageLevel = forLevel;
  }

  public clearPendingAiImage(): void {
    this.pendingAiImage = null;
  }

  /**
   * Captures the user's eyes right before or during a blink so 2 blinks later
   * their own eyes can stare back from the dark corner (Level 4).
   */
  public captureEyeSnapshot(
    source: HTMLVideoElement | HTMLCanvasElement,
    eyesBox: EyeRegionNorm | null,
    isMirrored: boolean
  ): void {
    const sw =
      source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const sh =
      source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    if (!sw || !sh) return;

    // Default center-upper face region if eyesBox is unavailable (e.g., demo mode)
    const box: EyeRegionNorm = eyesBox ?? {
      x: 0.42,
      y: 0.46,
      w: 0.16,
      h: 0.08,
    };

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = 160;
    cropCanvas.height = 64;
    const cctx = cropCanvas.getContext("2d");
    if (!cctx) return;

    const sx = box.x * sw;
    const sy = box.y * sh;
    const cropW = Math.max(20, box.w * sw);
    const cropH = Math.max(12, box.h * sh);

    cctx.save();
    if (isMirrored) {
      cctx.translate(cropCanvas.width, 0);
      cctx.scale(-1, 1);
    }
    cctx.drawImage(source, sx, sy, cropW, cropH, 0, 0, cropCanvas.width, cropCanvas.height);
    cctx.restore();

    this.eyeSnapshots.push(cropCanvas);
    if (this.eyeSnapshots.length > 5) {
      this.eyeSnapshots.shift();
    }
  }

  /**
   * Called on the exact 0ms frame when the user closes their eyes (onBlinkStart).
   * Commits the next reality distortion under the cover of the 0.15s blink blackout.
   */
  public commitBlink(nowMs: number): { level: number; blinkCount: number; aiSwapped: boolean } {
    this.blinkCount += 1;
    this.level = Math.min(6, this.blinkCount);
    this.blinkBlackoutUntilMs = nowMs + 150;

    // Creep The Watcher closer on every blink from Lv 2 onward
    if (this.level >= 2) {
      this.watcherApproach = Math.min(1.4, (this.blinkCount - 1) * 0.22);
      // Subtle shift in which corner it lurks on blink 5+
      if (this.blinkCount === 2) {
        this.watcherSide = "right";
      } else if (this.blinkCount >= 6 && this.blinkCount % 2 === 1) {
        this.watcherSide = this.watcherSide === "right" ? "left" : "right";
      }
    }

    // Activate eyes from 2 blinks ago for Level 4+
    if (this.level >= 4 && this.eyeSnapshots.length >= 2) {
      const twoAgo = this.eyeSnapshots[this.eyeSnapshots.length - 2];
      if (twoAgo) {
        this.activeStareEyes = twoAgo;
      }
      this.gazePos =
        this.watcherSide === "right"
          ? { nx: 0.22, ny: 0.42 }
          : { nx: 0.78, ny: 0.42 };
    }

    // 0ms swap of pre-generated AI room image if ready
    let aiSwapped = false;
    if (this.pendingAiImage && this.aiImageLevel <= this.level + 1) {
      this.activeAiImage = this.pendingAiImage;
      this.pendingAiImage = null;
      aiSwapped = true;
    }

    return { level: this.level, blinkCount: this.blinkCount, aiSwapped };
  }

  public reset(): void {
    this.level = 0;
    this.blinkCount = 0;
    this.watcherApproach = 0;
    this.watcherSide = "right";
    this.eyeSnapshots = [];
    this.activeStareEyes = null;
    this.pendingAiImage = null;
    this.activeAiImage = null;
    this.blinkBlackoutUntilMs = 0;
    this.bufferIdx = 0;
    this.bufferFilled = false;
  }

  /**
   * Renders the current frame with all active anomaly layers onto targetCanvas.
   */
  public renderFrame(opts: AnomalyRenderOptions): void {
    const { source, targetCanvas, nowMs, isBlinking, isDemo, lang } = opts;
    const ctx = targetCanvas.getContext("2d");
    if (!ctx) return;

    const w = targetCanvas.width;
    const h = targetCanvas.height;
    const timeSec = nowMs * 0.001;

    // Ensure scratch canvas matches dimensions
    if (!this.workCanvas || this.workCanvas.width !== w || this.workCanvas.height !== h) {
      this.workCanvas = document.createElement("canvas");
      this.workCanvas.width = w;
      this.workCanvas.height = h;
    }

    // Determine horizontal mirror:
    // Normal webcam is mirrored like a real mirror.
    // Level 5+ flips horizontal reality (un-mirrored disorientation)!
    const baseMirror = !isDemo;
    const shouldMirror = this.level >= 5 ? !baseMirror : baseMirror;

    // 1. Draw base live source into workCanvas (cover-fit)
    const wctx = this.workCanvas.getContext("2d");
    if (!wctx) return;
    wctx.save();
    if (shouldMirror) {
      wctx.translate(w, 0);
      wctx.scale(-1, 1);
    }
    drawCoverSource(wctx, source, w, h);
    wctx.restore();

    // Update ring buffer for Lv 1+ delayed ghost reflection
    this.pushFrameToBuffer(this.workCanvas, w, h);

    // 2. Render to targetCanvas with level-based color grading
    ctx.save();
    if (this.level === 0) {
      ctx.filter = "contrast(1.03) saturate(0.98)";
    } else if (this.level === 1) {
      ctx.filter = "contrast(1.08) saturate(0.76) brightness(0.94) hue-rotate(-8deg)";
    } else if (this.level === 2) {
      ctx.filter = "contrast(1.12) saturate(0.68) brightness(0.89) hue-rotate(-10deg)";
    } else if (this.level === 3) {
      ctx.filter = "contrast(1.16) saturate(0.62) brightness(0.86) hue-rotate(-12deg)";
    } else if (this.level === 4) {
      ctx.filter = "contrast(1.22) saturate(0.54) brightness(0.82) hue-rotate(-14deg)";
    } else if (this.level === 5) {
      ctx.filter = "contrast(1.26) saturate(0.68) brightness(0.8) sepia(0.18) hue-rotate(-36deg)";
    } else {
      ctx.filter = "contrast(1.34) saturate(0.72) brightness(0.76) sepia(0.24) hue-rotate(-42deg)";
    }

    ctx.drawImage(this.workCanvas, 0, 0, w, h);
    ctx.restore();

    // 3. AI-Generated Room Overlay (if swapped in on blink)
    if (this.activeAiImage && this.level >= 1) {
      ctx.save();
      // Blend AI altered room over the background while preserving live motion feel
      ctx.globalAlpha = this.level >= 5 ? 0.56 : 0.45;
      if (shouldMirror !== baseMirror) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      drawCoverImageElement(ctx, this.activeAiImage, w, h);
      ctx.restore();
    }

    // 4. Level 1+: 0.35s Delayed Mirror Desync Ghosting
    if (this.level >= 1 && this.bufferFilled) {
      const delayedIdx = (this.bufferIdx + 1) % this.BUFFER_SIZE;
      const delayedFrame = this.frameBuffer[delayedIdx];
      if (delayedFrame) {
        ctx.save();
        ctx.globalAlpha = this.level >= 6 ? 0.24 : 0.16;
        ctx.globalCompositeOperation = "screen";
        const jitterX = this.level >= 5 ? Math.sin(timeSec * 19) * 3 : 2;
        ctx.drawImage(delayedFrame, jitterX, 0, w, h);
        ctx.restore();
      }

      // Cold liminal cyan-slate tint overlay
      ctx.save();
      ctx.fillStyle =
        this.level >= 5
          ? "rgba(85, 10, 18, 0.22)"
          : "rgba(18, 42, 58, 0.16)";
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 5. Level 2+: The Watcher (creeping shadow figure in dark corner)
    if (this.level >= 2) {
      this.drawWatcher(ctx, w, h, timeSec);
    }

    // 6. Level 3+: Exit 8 Wall Graffiti / Warnings
    if (this.level >= 3) {
      this.drawWallGraffiti(ctx, w, h, lang, timeSec);
    }

    // 7. Level 4+: Residual Gaze (user's own eyes from 2 blinks ago staring back)
    if (this.level >= 4) {
      this.drawStaringEyes(ctx, w, h, timeSec);
    }

    // 8. Level 5+: Crimson Emergency Lighting Pulse
    if (this.level >= 5) {
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * (this.level >= 6 ? 4.4 : 2.6));
      const redGrad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.45,
        w * 0.14,
        w * 0.5,
        h * 0.5,
        w * 0.72
      );
      redGrad.addColorStop(0, `rgba(180, 12, 22, ${0.06 + pulse * 0.08})`);
      redGrad.addColorStop(0.7, `rgba(155, 8, 18, ${0.18 + pulse * 0.16})`);
      redGrad.addColorStop(1, `rgba(70, 0, 8, ${0.42 + pulse * 0.18})`);
      ctx.fillStyle = redGrad;
      ctx.fillRect(0, 0, w, h);
    }

    // 9. Level 6: Compound Reality Collapse (micro-glitch slices + chromatic split)
    if (this.level >= 6) {
      this.drawRealityGlitch(ctx, targetCanvas, w, h, timeSec);
    }

    // 10. Vignette & subtle CCTV scanlines
    this.drawCctvAtmosphere(ctx, w, h, timeSec);

    // 11. Subtle 0.15s blink blackout curtain (hides the exact reality swap frame!)
    if (isBlinking || nowMs < this.blinkBlackoutUntilMs) {
      ctx.fillStyle = "rgba(3, 3, 5, 0.94)";
      ctx.fillRect(0, 0, w, h);
    }
  }

  private pushFrameToBuffer(src: HTMLCanvasElement, w: number, h: number): void {
    const bw = Math.floor(w * 0.5);
    const bh = Math.floor(h * 0.5);
    if (!this.frameBuffer[this.bufferIdx]) {
      const c = document.createElement("canvas");
      c.width = bw;
      c.height = bh;
      this.frameBuffer[this.bufferIdx] = c;
    }
    const slot = this.frameBuffer[this.bufferIdx];
    if (slot.width !== bw || slot.height !== bh) {
      slot.width = bw;
      slot.height = bh;
    }
    const sctx = slot.getContext("2d");
    sctx?.drawImage(src, 0, 0, bw, bh);

    this.bufferIdx = (this.bufferIdx + 1) % this.BUFFER_SIZE;
    if (this.bufferIdx === 0) {
      this.bufferFilled = true;
    }
  }

  private drawWatcher(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number
  ): void {
    const progress = Math.min(1.35, this.watcherApproach);
    const scale = 0.62 + progress * 0.52;
    const baseOpacity = Math.min(0.86, 0.24 + progress * 0.44);

    // Subtle unnatural stillness with micro-sway
    const sway = Math.sin(timeSec * 0.7) * 2.5;
    const anchorX =
      this.watcherSide === "right"
        ? w * (0.78 - progress * 0.08) + sway
        : w * (0.22 + progress * 0.08) + sway;
    const anchorY = h * (0.56 - progress * 0.04);

    ctx.save();
    ctx.globalAlpha = baseOpacity;
    ctx.filter = `blur(${Math.max(1.2, 4.5 - progress * 2.4)}px)`;

    // Soft dark aura behind silhouette
    const aura = ctx.createRadialGradient(
      anchorX,
      anchorY,
      10,
      anchorX,
      anchorY,
      110 * scale
    );
    aura.addColorStop(0, "rgba(0, 0, 0, 0.85)");
    aura.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(anchorX, anchorY, 110 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Tall humanoid silhouette (head + elongated neck + narrow hunched shoulders)
    ctx.fillStyle = "#030306";
    // Head
    ctx.beginPath();
    ctx.ellipse(
      anchorX,
      anchorY - 58 * scale,
      20 * scale,
      27 * scale,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Neck + Torso
    ctx.beginPath();
    ctx.moveTo(anchorX - 10 * scale, anchorY - 36 * scale);
    ctx.lineTo(anchorX + 10 * scale, anchorY - 36 * scale);
    ctx.quadraticCurveTo(
      anchorX + 44 * scale,
      anchorY - 12 * scale,
      anchorX + 48 * scale,
      anchorY + 135 * scale
    );
    ctx.lineTo(anchorX - 48 * scale, anchorY + 135 * scale);
    ctx.quadraticCurveTo(
      anchorX - 44 * scale,
      anchorY - 12 * scale,
      anchorX - 10 * scale,
      anchorY - 36 * scale
    );
    ctx.closePath();
    ctx.fill();

    // Faint pale pinpoint eyes appearing at Lv 3+
    if (this.level >= 3) {
      ctx.filter = "none";
      const eyeGlow = this.level >= 5 ? "rgba(255, 195, 195, 0.72)" : "rgba(225, 235, 255, 0.48)";
      ctx.fillStyle = eyeGlow;
      ctx.beginPath();
      ctx.arc(anchorX - 7 * scale, anchorY - 60 * scale, 1.8 * scale, 0, Math.PI * 2);
      ctx.arc(anchorX + 7 * scale, anchorY - 60 * scale, 1.8 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawWallGraffiti(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    lang: Lang,
    timeSec: number
  ): void {
    ctx.save();
    for (const item of WALL_GRAFFITI) {
      if (this.level < item.minLevel) continue;
      const text = lang === "ko" ? item.textKo : item.textEn;
      const x = item.nx * w;
      const y = item.ny * h;
      const flicker =
        this.level >= 6 ? 0.55 + 0.25 * Math.sin(timeSec * 14 + item.nx * 10) : 0.42;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(item.rot);
      ctx.font = `700 ${Math.round(item.size * (w / 960))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = "center";

      // Dark etched shadow
      ctx.fillStyle = `rgba(0, 0, 0, ${flicker * 0.9})`;
      ctx.fillText(text, 2, 2);

      // Faded chalk / dried crimson pigment
      ctx.fillStyle =
        this.level >= 5
          ? `rgba(220, 45, 55, ${flicker})`
          : `rgba(215, 222, 235, ${flicker * 0.72})`;
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawStaringEyes(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number
  ): void {
    const gx = this.gazePos.nx * w;
    const gy = this.gazePos.ny * h;
    const eyeW = w * 0.14;
    const eyeH = eyeW * 0.4;
    const pulse = 0.52 + 0.16 * Math.sin(timeSec * 2.2);

    ctx.save();
    // Dark shadow pocket so the eyes emerge from darkness
    const pocket = ctx.createRadialGradient(gx, gy, eyeW * 0.1, gx, gy, eyeW * 0.75);
    pocket.addColorStop(0, "rgba(0, 0, 0, 0.78)");
    pocket.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = pocket;
    ctx.beginPath();
    ctx.ellipse(gx, gy, eyeW * 0.85, eyeH * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();

    if (this.activeStareEyes) {
      // Soft elliptical clip around the user's real captured eyes
      ctx.beginPath();
      ctx.ellipse(gx, gy, eyeW * 0.5, eyeH * 0.52, 0, 0, Math.PI * 2);
      ctx.clip();

      ctx.globalAlpha = pulse;
      ctx.filter = "grayscale(0.85) contrast(1.85) brightness(1.05)";
      ctx.drawImage(
        this.activeStareEyes,
        gx - eyeW * 0.5,
        gy - eyeH * 0.52,
        eyeW,
        eyeH * 1.04
      );
    } else {
      // Fallback eerie staring eyes if snapshot hasn't been captured yet
      ctx.globalAlpha = pulse;
      ctx.fillStyle = "rgba(220, 230, 245, 0.65)";
      ctx.beginPath();
      ctx.ellipse(gx - eyeW * 0.22, gy, eyeW * 0.14, eyeH * 0.22, 0, 0, Math.PI * 2);
      ctx.ellipse(gx + eyeW * 0.22, gy, eyeW * 0.14, eyeH * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#050507";
      ctx.beginPath();
      ctx.arc(gx - eyeW * 0.22, gy, eyeH * 0.14, 0, Math.PI * 2);
      ctx.arc(gx + eyeW * 0.22, gy, eyeH * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawRealityGlitch(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    w: number,
    h: number,
    timeSec: number
  ): void {
    // Periodic subtle horizontal tear slices
    const phase = Math.sin(timeSec * 7.3) * Math.cos(timeSec * 17.1);
    if (Math.abs(phase) > 0.52) {
      const sliceCount = 3;
      for (let i = 0; i < sliceCount; i++) {
        const sy = Math.floor(((Math.sin(timeSec * 13 + i * 4.1) * 0.5 + 0.5) * 0.85) * h);
        const sh = 6 + (i % 3) * 10;
        const offsetX = Math.sin(timeSec * 41 + i * 3) * 14;
        ctx.drawImage(canvas, 0, sy, w, sh, offsetX, sy, w, sh);
      }
    }

    // Subtle red/cyan chromatic aberration fringe
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.09;
    ctx.fillStyle = "#ff1a2b";
    ctx.fillRect(0, 0, 6, h);
    ctx.fillStyle = "#00f0ff";
    ctx.fillRect(w - 6, 0, 6, h);
    ctx.restore();
  }

  private drawCctvAtmosphere(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number
  ): void {
    // Edge vignette
    const vig = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      w * 0.28,
      w * 0.5,
      h * 0.5,
      w * 0.72
    );
    vig.addColorStop(0, "rgba(0, 0, 0, 0)");
    vig.addColorStop(1, `rgba(0, 0, 0, ${0.42 + this.level * 0.06})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // Subtle scanlines (stronger at higher anomaly levels)
    const scanAlpha = 0.07 + this.level * 0.025;
    ctx.fillStyle = `rgba(0, 0, 0, ${scanAlpha})`;
    const step = this.level >= 6 ? 3 : 4;
    for (let y = 0; y < h; y += step) {
      ctx.fillRect(0, y, w, 1);
    }

    // Moving faint tracking bar at Level 5+
    if (this.level >= 5) {
      const barY = ((timeSec * 48) % (h + 40)) - 20;
      ctx.fillStyle = "rgba(255, 255, 255, 0.035)";
      ctx.fillRect(0, barY, w, 14);
    }
  }
}

function drawCoverSource(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLCanvasElement,
  dw: number,
  dh: number
): void {
  const sw =
    source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const sh =
    source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!sw || !sh) return;

  const srcRatio = sw / sh;
  const dstRatio = dw / dh;

  let sx = 0;
  let sy = 0;
  let sWidth = sw;
  let sHeight = sh;

  if (srcRatio > dstRatio) {
    sWidth = sh * dstRatio;
    sx = (sw - sWidth) / 2;
  } else {
    sHeight = sw / dstRatio;
    sy = (sh - sHeight) / 2;
  }

  ctx.drawImage(source, sx, sy, sWidth, sHeight, 0, 0, dw, dh);
}

function drawCoverImageElement(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dw: number,
  dh: number
): void {
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  if (!sw || !sh) return;

  const srcRatio = sw / sh;
  const dstRatio = dw / dh;

  let sx = 0;
  let sy = 0;
  let sWidth = sw;
  let sHeight = sh;

  if (srcRatio > dstRatio) {
    sWidth = sh * dstRatio;
    sx = (sw - sWidth) / 2;
  } else {
    sHeight = sw / dstRatio;
    sy = (sh - sHeight) / 2;
  }

  ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, dw, dh);
}
