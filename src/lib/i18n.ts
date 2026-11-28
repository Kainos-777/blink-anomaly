export type Lang = "ko" | "en";

export interface LevelInfo {
  level: number;
  code: string;
  name: Record<Lang, string>;
  log: Record<Lang, string>;
  severity: "NORMAL" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | "COLLAPSE";
}

export const ANOMALY_LEVELS: LevelInfo[] = [
  {
    level: 0,
    code: "LV.0",
    name: { ko: "정상 기준선", en: "BASELINE REALITY" },
    log: {
      ko: "광학 센서 보정 완료. 방 내부 이상 징후 없음.",
      en: "Optical sensor calibrated. No spatial anomalies detected.",
    },
    severity: "NORMAL",
  },
  {
    level: 1,
    code: "LV.1",
    name: { ko: "리미널 위상 어긋남", en: "LIMINAL DESYNC" },
    log: {
      ko: "색온도 급강하 및 0.35초 반사 잔상 지연 감지.",
      en: "Color temperature drop & 0.35s reflection desync detected.",
    },
    severity: "LOW",
  },
  {
    level: 2,
    code: "LV.2",
    name: { ko: "관찰자 출현", en: "THE WATCHER" },
    log: {
      ko: "배경 사각지대에서 미확인 실루엣 포착. 접근 중.",
      en: "Unidentified silhouette spotted in dark corner. Approaching.",
    },
    severity: "MEDIUM",
  },
  {
    level: 3,
    code: "LV.3",
    name: { ko: "8번 출구 경고문", en: "WALL INSCRIPTIONS" },
    log: {
      ko: "배경 벽면에서 정체불명의 경고 문구 출현.",
      en: "Unexplained warning inscriptions manifested on background wall.",
    },
    severity: "MEDIUM",
  },
  {
    level: 4,
    code: "LV.4",
    name: { ko: "응시하는 잔상", en: "THE GAZE" },
    log: {
      ko: "이전 깜빡임의 시선 잔상이 어둠 속에서 피험자를 응시 중.",
      en: "Residual gaze from 2 blinks ago is staring back from the dark.",
    },
    severity: "HIGH",
  },
  {
    level: 5,
    code: "LV.5",
    name: { ko: "시공간 반전 경보", en: "MIRROR INVERSION" },
    log: {
      ko: "좌우 공간 반전 및 비상 적색광 점등. 타임스탬프 2089년 오염.",
      en: "Spatial axis inverted. Emergency crimson active. Clock corrupted to 2089.",
    },
    severity: "CRITICAL",
  },
  {
    level: 6,
    code: "LV.6",
    name: { ko: "복합 현실 붕괴", en: "REALITY COLLAPSE" },
    log: {
      ko: "임계치 초과. 모든 어노말리 중첩 — 절대 눈을 감지 마십시오.",
      en: "Threshold breached. Compound reality collapse — DO NOT BLINK.",
    },
    severity: "COLLAPSE",
  },
];

export const UI_TEXT = {
  title: { ko: "블링크 어노말리", en: "BLINK ANOMALY" },
  subtitle: {
    ko: "눈을 깜빡이는 0.15초 사이, 당신의 방이 바뀝니다.",
    en: "In the 0.15s you blink, your room changes.",
  },
  startWebcam: { ko: "웹캠 거울 시작", en: "START WEBCAM MIRROR" },
  startDemo: { ko: "시뮬레이션 데모 체험", en: "TRY SIMULATION DEMO" },
  webcamPermissionHint: {
    ko: "카메라 영상은 브라우저 내에서만 처리되며 외부로 저장되지 않습니다.",
    en: "Camera feed is processed locally in your browser and never stored.",
  },
  rec: { ko: "녹화중", en: "REC" },
  camLabel: { ko: "CAM-04 // MIRROR FEED", en: "CAM-04 // MIRROR FEED" },
  demoCamLabel: { ko: "SIM-04 // VIRTUAL ROOM", en: "SIM-04 // VIRTUAL ROOM" },
  eyeOpenness: { ko: "눈 열림 게이지", en: "EYE OPENNESS" },
  blinkDetected: { ko: "깜빡임 감지!", en: "BLINK DETECTED!" },
  noFace: { ko: "얼굴을 화면 중앙에 맞춰주세요", en: "Align your face in frame" },
  survivalTimer: { ko: "눈 안 깜빡이기 생존", en: "NO-BLINK SURVIVAL" },
  bestRecord: { ko: "최고 기록", en: "BEST RECORD" },
  blinkCount: { ko: "깜빡임 횟수", en: "BLINK COUNT" },
  anomalyLevel: { ko: "어노말리 레벨", en: "ANOMALY LEVEL" },
  anomalyLog: { ko: "어노말리 감지 로그", en: "ANOMALY DETECTION LOG" },
  manualBlink: { ko: "깜빡이기 (SPACE)", en: "BLINK (SPACE)" },
  resetReality: { ko: "현실 초기화", en: "RESET REALITY" },
  downloadEvidence: { ko: "증거 카드 저장", en: "SAVE EVIDENCE CARD" },
  settings: { ko: "AI 엔진 설정", en: "AI ENGINE" },
  soundOn: { ko: "사운드 켜짐", en: "AUDIO ON" },
  soundOff: { ko: "음소거", en: "MUTED" },
  switchToDemo: { ko: "데모 모드 전환", en: "SWITCH TO DEMO" },
  switchToWebcam: { ko: "웹캠 모드 전환", en: "SWITCH TO WEBCAM" },
  aiModeTitle: { ko: "Gemini 생성형 룸 변조 모드", en: "Gemini Generative Room Engine" },
  aiModeDesc: {
    ko: "API 키를 입력하면 눈을 뜨고 있는 동안 다음 변조 방을 백그라운드에서 선행 생성해, 깜빡이는 순간 0ms로 교체합니다. 비워두면 내장 실시간 변조 엔진으로 동작합니다.",
    en: "Provide a Gemini API key to pre-generate AI-altered room frames while your eyes are open and swap them in 0ms on blink. Leave blank to use the built-in real-time engine.",
  },
  apiKeyLabel: { ko: "Gemini API 키 (선택)", en: "Gemini API Key (Optional)" },
  apiKeyPlaceholder: { ko: "AIza... (브라우저 메모리에만 보관)", en: "AIza... (stored in memory only)" },
  aiStatusStandby: { ko: "내장 실시간 엔진 활성", en: "Built-in Real-time Engine" },
  aiStatusGenerating: { ko: "AI 다음 현실 선행 생성 중...", en: "Pre-generating AI reality..." },
  aiStatusReady: { ko: "AI 변조 프레임 대기 완료 (0ms 스왑)", en: "AI Frame Ready (0ms swap)" },
  aiStatusFallback: { ko: "AI 폴백 → 내장 엔진 사용 중", en: "AI Fallback → Built-in Engine" },
  loadingModel: {
    ko: "MediaPipe 안면 랜드마크 모델 로딩 중...",
    en: "Loading MediaPipe FaceLandmarker model...",
  },
  webcamFailed: {
    ko: "웹캠에 접근할 수 없어 시뮬레이션 데모 모드로 전환했습니다.",
    en: "Webcam unavailable. Switched to Simulation Demo Mode.",
  },
  demoInstruction: {
    ko: "스페이스바를 누르거나 아래 [깜빡이기] 버튼으로 눈 깜빡임을 시뮬레이션하세요.",
    en: "Press SPACEBAR or click [BLINK] below to simulate a blink.",
  },
  webcamInstruction: {
    ko: "화면을 응시하세요. 눈을 깜빡일 때마다 방의 현실이 변조됩니다.",
    en: "Stare into the mirror. Every blink warps the reality of your room.",
  },
  evidenceSaved: {
    ko: "증거 카드 PNG가 저장되었습니다.",
    en: "Evidence Card PNG downloaded.",
  },
  close: { ko: "닫기", en: "CLOSE" },
  save: { ko: "적용", en: "APPLY" },
  clearKey: { ko: "키 지우기", en: "CLEAR KEY" },
  demoBadge: { ko: "시뮬레이션 데모", en: "SIMULATION DEMO" },
  liveBadge: { ko: "실시간 웹캠", en: "LIVE WEBCAM" },
} as const;
