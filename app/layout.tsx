import type { Metadata } from "next";
import { Fraunces, Inter } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", display: "swap" });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "Basil & Brass Headcount",
  description: "Upload a guest list. The RSVPs run themselves, and the host gets a reliable headcount and dietary summary.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${inter.variable}`}>
      <body className="min-h-screen">
        <header className="border-b border-line bg-cream/90 backdrop-blur sticky top-0 z-10">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
            <Link href="/" className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-basil font-display text-sm text-cream">B&amp;B</span>
              <span className="font-display text-lg text-basil">
                Basil <span className="text-brass">&amp;</span> Brass <span className="text-muted">Headcount</span>
              </span>
            </Link>
            <nav className="flex items-center gap-4 text-xs text-muted">
              <a href="/#recent" className="hover:text-basil">Recent events</a>
              <a href="/BasilBrass_Input_Template.xlsx" className="hover:text-basil">Template</a>
              <a href="/api/health" className="hover:text-basil">System status</a>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
        <footer className="mx-auto max-w-6xl px-4 pb-10 text-xs text-muted">
          Basil &amp; Brass Events, Pune. The system emails guests and the host only. It never contacts the caterer.
        </footer>
      </body>
    </html>
  );
}
