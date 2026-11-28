import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        void: "#050507",
        panel: "#0b0c10",
        "panel-border": "#1b1d26",
        crimson: "#dc2626",
        phosphor: "#34d399",
      },
      fontFamily: {
        mono: ["var(--font-jetbrains)", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
        sans: ["var(--font-inter)", "system-ui", "-apple-system", "sans-serif"],
      },
      animation: {
        "pulse-rec": "pulseRec 1.4s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        "glitch-subtle": "glitchSubtle 3.2s infinite",
      },
      keyframes: {
        pulseRec: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.2" },
        },
        glitchSubtle: {
          "0%, 94%, 100%": { transform: "translate(0, 0)" },
          "95%": { transform: "translate(-1px, 0.5px)" },
          "97%": { transform: "translate(1.5px, -0.5px)" },
          "99%": { transform: "translate(-0.5px, 0)" },
        },
      },
    },
  },
  plugins: [],
};

export default config;
