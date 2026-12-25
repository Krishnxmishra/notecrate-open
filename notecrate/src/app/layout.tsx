import type { Metadata } from "next";
import "@fontsource-variable/schibsted-grotesk";
import "@fontsource-variable/jetbrains-mono";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SetupNudgeServer } from "@/components/setup-nudge-server";
import "./globals.css";

export const metadata: Metadata = {
  title: "NoteCrate",
  description: "A shared place for decisions, open questions and unfinished plans. Your team's AIs can read it and update it.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <TooltipProvider delayDuration={200}>
          {children}
          <SetupNudgeServer />
        </TooltipProvider>
      </body>
    </html>
  );
}
