import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AuthProvider } from "@/context/AuthContext";
import "./globals.css";

export const metadata: Metadata = {
  title: "Chavoda | Chat Voice Dating",
  description: "Chavoda — Chat Voice Dating. Ngobrol, bertemu teman baru, dan bergabung dalam komunitas suara.",
  applicationName: "Chavoda",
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
