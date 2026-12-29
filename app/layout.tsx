import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Capstone Generator",
  description: "Draft Chapter 1 of a Philippine IT or IS capstone through Telegram.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          fontFamily: "system-ui, -apple-system, sans-serif",
          background: "#f5f6fa",
          color: "#172033",
          lineHeight: 1.6,
        }}
      >
        {children}
      </body>
    </html>
  );
}
