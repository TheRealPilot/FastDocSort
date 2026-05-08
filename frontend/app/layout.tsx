import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FastDocSort",
  description: "Classify and rename pay stubs to a bank's naming convention.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
