import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BLINK ANOMALY // 블링크 어노말리",
  description:
    "눈을 깜빡이는 0.15초 사이, 당신의 방이 바뀝니다. Real-time blink-triggered liminal horror mirror experience.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className={`${inter.variable} ${jetbrainsMono.variable} dark`}>
      <body className="min-h-screen bg-void font-sans text-zinc-100 selection:bg-red-600/40 selection:text-white">
        {children}
      </body>
    </html>
  );
}
