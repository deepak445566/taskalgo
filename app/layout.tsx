import type { Metadata } from "next";
import { Anek_Latin, Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Logo } from "@/components/icon";
import { NavLinks } from "@/components/nav";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const anek = Anek_Latin({
  variable: "--font-anek",
  subsets: ["latin"],
});

/** Seconds. Leaves time for lib/background.ts after a page is sent. */
export const maxDuration = 60;

export const metadata: Metadata = {
  title: { default: "ParikshaHub", template: "%s | ParikshaHub" },
  description: "Application, admit card and result for the Saptagiri State Recruitment Board exam",
};

const LINKS = [["/apply", "Apply"], ["/dashboard", "My application"], ["/admin", "Admin"]] as const;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${anek.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="border-b border-line bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 px-4 sm:px-6">
            <Link href="/" className="flex items-center gap-2.5 py-3">
              <Logo />
              <span className="leading-tight">
                <span className="block font-display text-xl leading-none font-bold text-ink">ParikshaHub</span>
                <span className="block text-xs text-slate-500">Saptagiri State Recruitment Board</span>
              </span>
            </Link>
            <nav aria-label="Main" className="flex gap-6 text-sm font-medium">
              <NavLinks links={[...LINKS]} linkClass="border-b-2 py-3 sm:py-5" activeClass="border-brand text-brand" idleClass="border-transparent text-slate-600 hover:text-brand" />
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">{children}</main>
        <footer className="border-t border-line bg-white">
          <p className="mx-auto max-w-6xl px-4 py-5 text-sm text-slate-500 sm:px-6">
            Demo project. The board, the payments and the messages are not real. Please do not enter real personal details.
          </p>
        </footer>
      </body>
    </html>
  );
}
