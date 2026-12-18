import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AuthProvider } from "@/context/AuthContext";
import "./globals.css";

export const metadata: Metadata = {
  title: "PiTalk | Voice, Gift, dan Komunitas",
  description: "Platform voice chat sosial PiTalk untuk ngobrol, kirim gift, reward, dan event komunitas.",
  applicationName: "PiTalk",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id" className="h-full antialiased">
      <body className="min-h-full">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
