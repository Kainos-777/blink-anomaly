import { ANOMALY_LEVELS, Lang } from "./i18n";

export interface EvidenceCardOptions {
  beforeCanvas: HTMLCanvasElement;
  afterCanvas: HTMLCanvasElement;
  survivalSeconds: number;
  bestSeconds: number;
  blinkCount: number;
  level: number;
  isDemo: boolean;
  isAiEnhanced: boolean;
  lang: Lang;
}

function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, "0")}:${rem.toFixed(1).padStart(4, "0")}`;
}

/**
 * Generates a viral CCTV / Polaroid-style PNG Evidence Card comparing
 * the initial clean frame (BEFORE) vs the current anomaly frame (AFTER)
 * and triggers a 1-click browser download.
 */
export function downloadEvidenceCard(opts: EvidenceCardOptions): void {
  const width = 1280;
  const height = 780;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // 1. Dark CCTV background
  ctx.fillStyle = "#050507";
  ctx.fillRect(0, 0, width, height);

  // Subtle vignette
  const bgGrad = ctx.createRadialGradient(
    width / 2,
    height / 2,
    180,
    width / 2,
    height / 2,
    width * 0.72
  );
  bgGrad.addColorStop(0, "rgba(18, 20, 28, 0.35)");
  bgGrad.addColorStop(1, "rgba(0, 0, 0, 0.92)");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Outer border
  ctx.strokeStyle = "#222531";
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, width - 40, height - 40);

  // 2. Top CCTV Header
  ctx.fillStyle = "#dc2626";
  ctx.beginPath();
  ctx.arc(54, 58, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = "#f4f4f5";
  ctx.fillText("REC  //  BLINK ANOMALY — EVIDENCE REPORT", 72, 64);

  const nowStr =
    opts.level >= 5
      ? "2089-11-29 03:33:33"
      : new Date().toISOString().replace("T", " ").slice(0, 19);
  ctx.font = "500 15px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = opts.level >= 5 ? "#ef4444" : "#71717a";
  ctx.textAlign = "right";
  ctx.fillText(`CASE #BA-${String(opts.blinkCount).padStart(3, "0")}  |  ${nowStr}`, width - 44, 64);
  ctx.textAlign = "left";

  // Header divider
  ctx.strokeStyle = "#1f222d";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(40, 86);
  ctx.lineTo(width - 40, 86);
  ctx.stroke();

  // 3. Polaroid / CCTV Side-by-Side Frames
  const frameW = 576;
  const frameH = 432; // 4:3 aspect
  const leftX = 48;
  const rightX = width - 48 - frameW;
  const frameY = 124;

  // Frame labels
  ctx.font = "700 14px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = "#34d399";
  ctx.fillText("● BEFORE // BASELINE (LV.0)", leftX, frameY - 12);

  ctx.fillStyle = opts.level >= 5 ? "#ef4444" : "#f59e0b";
  ctx.fillText(
    `▲ AFTER // ANOMALY DETECTED (LV.${opts.level})`,
    rightX,
    frameY - 12
  );

  // Draw BEFORE frame
  drawCoverImage(ctx, opts.beforeCanvas, leftX, frameY, frameW, frameH);
  ctx.strokeStyle = "#27272a";
  ctx.lineWidth = 2;
  ctx.strokeRect(leftX, frameY, frameW, frameH);

  // Draw AFTER frame
  drawCoverImage(ctx, opts.afterCanvas, rightX, frameY, frameW, frameH);
  ctx.strokeStyle = opts.level >= 5 ? "#dc2626" : "#52525b";
  ctx.lineWidth = 2;
  ctx.strokeRect(rightX, frameY, frameW, frameH);

  // Subtle scanlines over both frames
  ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
  for (let y = frameY; y < frameY + frameH; y += 4) {
    ctx.fillRect(leftX, y, frameW, 1);
    ctx.fillRect(rightX, y, frameW, 1);
  }

  // Center arrow / divider
  ctx.fillStyle = "#52525b";
  ctx.font = "700 22px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText("→", width / 2, frameY + frameH / 2 + 8);
  ctx.textAlign = "left";

  // 4. Stats Strip
  const statsY = frameY + frameH + 34;
  ctx.fillStyle = "#0b0c10";
  ctx.fillRect(48, statsY, width - 96, 112);
  ctx.strokeStyle = "#1f222d";
  ctx.lineWidth = 1;
  ctx.strokeRect(48, statsY, width - 96, 112);

  const levelInfo = ANOMALY_LEVELS[Math.min(opts.level, ANOMALY_LEVELS.length - 1)];
  const stats = [
    {
      label: opts.lang === "ko" ? "생존 시간" : "SURVIVAL TIME",
      value: formatTime(opts.survivalSeconds),
      color: "#f4f4f5",
    },
    {
      label: opts.lang === "ko" ? "깜빡임 횟수" : "TOTAL BLINKS",
      value: `${opts.blinkCount}`,
      color: "#f4f4f5",
    },
    {
      label: opts.lang === "ko" ? "도달 어노말리" : "PEAK ANOMALY",
      value: `LV.${opts.level} / 6`,
      color: opts.level >= 5 ? "#ef4444" : "#f59e0b",
    },
    {
      label: opts.lang === "ko" ? "감지 상태" : "CLASSIFICATION",
      value: levelInfo.name[opts.lang],
      color: "#e4e4e7",
    },
  ];

  const colW = (width - 96) / stats.length;
  stats.forEach((st, idx) => {
    const x = 48 + idx * colW + 24;
    if (idx > 0) {
      ctx.strokeStyle = "#1b1d26";
      ctx.beginPath();
      ctx.moveTo(48 + idx * colW, statsY + 18);
      ctx.lineTo(48 + idx * colW, statsY + 94);
      ctx.stroke();
    }
    ctx.font = "600 12px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "#71717a";
    ctx.fillText(st.label, x, statsY + 38);

    ctx.font = "700 24px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = st.color;
    ctx.fillText(st.value, x, statsY + 78);
  });

  // 5. Footer Watermark
  const modeTag = opts.isAiEnhanced
    ? "AI GENERATIVE ENGINE"
    : opts.isDemo
      ? "SIMULATION DEMO"
      : "REAL-TIME OPTICAL ENGINE";

  ctx.font = "600 13px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = "#52525b";
  ctx.fillText(
    opts.lang === "ko"
      ? `MODE: ${modeTag}  //  눈을 깜빡이는 0.15초 사이, 현실이 바뀐다.`
      : `MODE: ${modeTag}  //  IN THE 0.15S YOU BLINK, REALITY SHIFTS.`,
    48,
    height - 38
  );

  ctx.textAlign = "right";
  ctx.font = "800 16px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = "#dc2626";
  ctx.fillText("BLINK ANOMALY", width - 48, height - 38);
  ctx.textAlign = "left";

  // Trigger download
  const dataUrl = canvas.toDataURL("image/png");
  const link = document.createElement("a");
  link.download = `blink-anomaly-evidence-lv${opts.level}-${Date.now()}.png`;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  const sw = source.width || 1;
  const sh = source.height || 1;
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

  ctx.drawImage(source, sx, sy, sWidth, sHeight, dx, dy, dw, dh);
}
