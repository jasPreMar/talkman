import "./globals.css";
import TalkmanDials from "../talkman-dials";

/** Talkman's tag: it asks for the layer, and again every two seconds while Talkman is not running. */
const TAG = `(function ask(){var s=document.createElement("script");s.src="http://127.0.0.1:3418/talkman.js";s.onerror=function(){s.remove();setTimeout(ask,2000)};document.head.appendChild(s)})()`;

export const metadata = { title: "Blank" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {/* Talkman mode's layer on the page, while developing: pi serves it when the mode is on. */}
      <head>{process.env.NODE_ENV === "development" && <script dangerouslySetInnerHTML={{ __html: TAG }} />}</head>
      <body>
        <TalkmanDials />
        {children}
      </body>
    </html>
  );
}
