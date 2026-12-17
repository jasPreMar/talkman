import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Talkman",
  description: "A design tool that keeps you in the flow.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="h-full">{children}</body>
    </html>
  );
}
