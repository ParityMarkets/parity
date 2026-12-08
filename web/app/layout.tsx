import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Instrument_Sans, Instrument_Serif } from "next/font/google";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { Live } from "@/components/Live";
import { MarketBar } from "@/components/MarketBar";
import { WalletProvider } from "@/components/Wallet";
import { getState } from "@/lib/engine";
import { SITE } from "@/lib/site";
import "./globals.css";

const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-serif", display: "swap" });
const sans = Instrument_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-sans", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["300", "400", "500"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `Parity. ${SITE.heroLine}`, template: "%s | Parity" },
  description: SITE.description,
  applicationName: "Parity",
  openGraph: { type: "website", siteName: "Parity", title: `Parity. ${SITE.heroLine}`, description: SITE.description, images: [{ url: "/og.png", width: 1200, height: 630, alt: "Parity" }] },
  twitter: { card: "summary_large_image", title: `Parity. ${SITE.heroLine}`, description: SITE.description, images: ["/og.png"] },
  icons: { icon: [{ url: "/favicon.ico?v=p", sizes: "any" }, { url: "/icon.svg?v=p", type: "image/svg+xml" }], apple: "/apple-touch-icon.png?v=p" },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F4F1EA" }, { media: "(prefers-color-scheme: dark)", color: "#0B1020" }],
  width: "device-width",
  initialScale: 1,
};

// Stamps the saved theme before the first paint, so the page never flashes the other one.
const THEME = `(function(){var t='light';try{t=localStorage.getItem('parity-theme')||'light'}catch(e){}document.documentElement.setAttribute('data-theme',t);document.documentElement.classList.add('js')})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const state = await getState();
  return (
    <html lang="en" data-theme="light" className={`${serif.variable} ${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
      </head>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <Live initial={state}>
          <WalletProvider>
            <Header />
            <MarketBar />
            {children}
            <Footer />
          </WalletProvider>
        </Live>
      </body>
    </html>
  );
}
