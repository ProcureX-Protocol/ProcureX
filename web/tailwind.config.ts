import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "var(--bg-canvas)",
        surface: "var(--bg-surface)",
        inset: "var(--bg-inset)",
        elevated: "var(--bg-elevated)",
        row: "var(--bg-row)",
        rowHover: "var(--bg-row-hover)",
        code: "var(--bg-code)",
        fg: "var(--fg-primary)",
        fgSecondary: "var(--fg-secondary)",
        fgMuted: "var(--fg-muted)",
        accent: "var(--accent)",
        accentHover: "var(--accent-hover)",
        accentFg: "var(--accent-fg)",
        accentSoft: "var(--accent-soft)",
        accentText: "var(--accent-text)",
        success: "var(--success)",
        successSoft: "var(--success-soft)",
        successText: "var(--success-text)",
        danger: "var(--danger)",
        dangerSoft: "var(--danger-soft)",
        dangerText: "var(--danger-text)",
        cta: "var(--cta-bg)",
        ctaFg: "var(--cta-fg)",
        ctaHover: "var(--cta-hover)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "-apple-system", "sans-serif"],
        mono: ["var(--font-sans)", "system-ui", "-apple-system", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
