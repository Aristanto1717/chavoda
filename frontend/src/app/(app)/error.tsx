"use client";

import { RefreshCw } from "lucide-react";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="app-error-state" role="alert">
      <strong>Halaman belum dapat dimuat</strong>
      <p>Terjadi gangguan sementara. Silakan coba lagi.</p>
      <button type="button" onClick={reset}><RefreshCw size={15} /> Coba lagi</button>
    </main>
  );
}
