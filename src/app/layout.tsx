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
      className="min-h-full bg-[#f7f5ef] [color-scheme:light] [&_:focus-visible]:outline-3 [&_:focus-visible]:outline-solid [&_:focus-visible]:outline-[#245a48] [&_:focus-visible]:outline-offset-2 [&_button]:cursor-pointer [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-[0.58]"
    >
      <body className="min-h-screen bg-[#f7f5ef] font-['Segoe_UI','Helvetica_Neue',Arial,sans-serif] text-[#25332e] antialiased">{children}</body>
    </html>
  );
}
