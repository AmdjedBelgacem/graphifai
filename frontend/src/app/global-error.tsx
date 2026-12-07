"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            minHeight: "100vh",
            fontFamily: "system-ui, -apple-system, sans-serif",
            padding: "2rem",
            backgroundColor: "#fafafa",
          }}
        >
          <div style={{ textAlign: "center", maxWidth: "28rem" }}>
            <div
              style={{
                height: "3rem",
                width: "3rem",
                borderRadius: "1rem",
                backgroundColor: "#fef2f2",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 1.5rem",
              }}
            >
              <span style={{ fontSize: "1.5rem" }}>!</span>
            </div>
            <h1
              style={{
                fontSize: "1.25rem",
                fontWeight: 600,
                marginBottom: "0.5rem",
                color: "#0a0a0a",
              }}
            >
              Something went wrong
            </h1>
            <p style={{ color: "#666", marginBottom: "1.5rem", fontSize: "0.875rem" }}>
              {error?.message || "An unexpected error occurred."}
            </p>
            <button
              onClick={reset}
              style={{
                padding: "0.5rem 1.25rem",
                borderRadius: "0.5rem",
                border: "1px solid #e5e5e5",
                background: "#fff",
                cursor: "pointer",
                fontSize: "0.875rem",
                fontWeight: 500,
                color: "#0a0a0a",
                transition: "all 0.15s ease",
              }}
            >
              Try again
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
