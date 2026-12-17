import "./globals.css";
import TalkmanDials from "../talkman-dials";

export const metadata = { title: "Blank" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {/* Talkman mode's layer on the page, while developing: pi serves it when the mode is on. */}
      <head>{process.env.NODE_ENV === "development" && <script src="http://127.0.0.1:3418/talkman.js" async />}</head>
      <body>
        <TalkmanDials />
        {children}
      </body>
    </html>
  );
}
