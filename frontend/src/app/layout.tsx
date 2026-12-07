import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";
import { Providers } from "./providers";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: {
    default: "Graphifai — Collaborative Data Science Platform",
    template: "%s | Graphifai",
  },
  description:
    "Upload, analyze, train, and predict with your team in real-time. The modern ML platform for collaborative data science.",
  keywords: [
    "data science",
    "machine learning",
    "collaboration",
    "predictions",
    "model training",
    "analytics",
  ],
  authors: [{ name: "Graphifai" }],
  creator: "Graphifai",
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: "Graphifai",
    title: "Graphifai — Collaborative Data Science Platform",
    description:
      "Upload, analyze, train, and predict with your team in real-time.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Graphifai — Collaborative Data Science Platform",
    description:
      "Upload, analyze, train, and predict with your team in real-time.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0f" },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning className={inter.variable}>
      <head>
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var theme = localStorage.getItem('theme');
                  var systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                  var mode = localStorage.getItem('theme-mode');
                  var isDark = mode ? mode === 'dark' : (theme ? theme === 'dark' : systemDark);
                  document.documentElement.classList.toggle('dark', isDark);
                } catch(e) {}
              })();
            `,
          }}
        />
      </head>
      <body className="font-sans antialiased" suppressHydrationWarning>
        <Providers>
          {children}
          <Toaster
            richColors
            position="top-right"
            toastOptions={{
              className: "text-sm",
            }}
          />
        </Providers>
      </body>
    </html>
  );
}
