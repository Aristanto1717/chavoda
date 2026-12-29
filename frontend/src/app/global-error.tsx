"use client";

export default function GlobalError({
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="id">
      <body>
        <main
          role="alert"
          style={{
            display: "grid",
            minHeight: "100vh",
            placeContent: "center",
            gap: "12px",
            padding: "24px",
            color: "#f3e8ff",
            background: "#0b051a",
            fontFamily: "system-ui, sans-serif",
            textAlign: "center"
          }}
        >
          <h1 style={{ margin: 0 }}>Terjadi gangguan</h1>
          <p style={{ margin: 0 }}>Halaman tidak dapat dimuat. Silakan coba lagi.</p>
          <button
            type="button"
            onClick={reset}
            style={{
              justifySelf: "center",
              padding: "10px 16px",
              border: "1px solid #9a52d5",
              borderRadius: "10px",
              color: "#fff",
              background: "#321653",
              cursor: "pointer"
            }}
          >
            Coba lagi
          </button>
        </main>
      </body>
    </html>
  );
}
