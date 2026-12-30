import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kod Klemze",
  description: "Rezervirajte svoj termin za striženje. Book your haircut online.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="sl"
      className="min-h-full bg-canvas [color-scheme:light] [&_:focus-visible]:outline-3 [&_:focus-visible]:outline-solid [&_:focus-visible]:outline-brand-dark [&_:focus-visible]:outline-offset-2 [&_button]:cursor-pointer [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-[0.58]"
    >
      <body className="min-h-screen bg-canvas font-['Segoe_UI','Helvetica_Neue',Arial,sans-serif] text-ink antialiased">{children}</body>
    </html>
  );
}
