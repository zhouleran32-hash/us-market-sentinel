import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { getUiPreferences } from "@/lib/preferences";
import "katex/dist/katex.min.css";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono-code",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Crash-Risk Command Center",
  description:
    "Personal single-user market risk, probability calibration, scenario analysis, and defined-risk opportunity monitor.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const prefs = await getUiPreferences();

  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} ${prefs.theme === "dark" ? "dark" : ""}`}
      suppressHydrationWarning
    >
      <body className="font-sans text-[15px] leading-relaxed antialiased">{children}</body>
    </html>
  );
}
