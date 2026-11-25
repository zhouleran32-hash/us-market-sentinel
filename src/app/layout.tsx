import type { Metadata } from "next";
import { Fira_Code, Fira_Sans } from "next/font/google";
import { getUiPreferences } from "@/lib/preferences";
import "./globals.css";

const firaSans = Fira_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-fira-sans",
  display: "swap",
});

const firaCode = Fira_Code({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-fira-code",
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
      className={`${firaSans.variable} ${firaCode.variable} ${prefs.theme === "dark" ? "dark" : ""}`}
      suppressHydrationWarning
    >
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
