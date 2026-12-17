// A reverse proxy in front of a project's own dev server.
//
// Talkman does not build anyone's code: the project's own dev server does. This
// sits in front of it, adds Talkman's layer to every page, lets the page be shown
// in Talkman's canvas, and passes everything else through, hot reload included.
// It works the same for any framework, because it only sees HTTP.
import http from "node:http";
import net from "node:net";

const LAYER_PATH = "/__talkman/layer.js";
const TAG = `<script src="${LAYER_PATH}"></script>`;

/**
 * @param {{ host: string, port: number }} upstream  the dev server
 * @param {() => string} layer  the script added to every page
 */
export function createProxy(upstream, layer) {
  const origin = `http://localhost:${upstream.port}`;

  // The dev server should see its own address, so its same-origin checks pass.
  const forDevServer = (headers) => {
    const out = { ...headers, host: `localhost:${upstream.port}` };
    if (out.origin) out.origin = origin;
    if (out.referer) out.referer = out.referer.replace(/^https?:\/\/[^/]+/, origin);
    return out;
  };

  const server = http.createServer((req, res) => {
    if (req.url === LAYER_PATH) {
      res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" });
      return res.end(layer());
    }
    const forward = http.request(
      {
        host: upstream.host,
        port: upstream.port,
        method: req.method,
        path: req.url,
        // Uncompressed, so the page can be read and added to.
        headers: { ...forDevServer(req.headers), "accept-encoding": "identity" },
      },
      (reply) => {
        const headers = { ...reply.headers };
        // The page is shown inside Talkman's canvas, which is a frame.
        delete headers["x-frame-options"];
        delete headers["content-security-policy"];
        if (!(headers["content-type"] || "").includes("text/html")) {
          res.writeHead(reply.statusCode ?? 502, headers);
          return reply.pipe(res);
        }
        delete headers["content-length"];
        res.writeHead(reply.statusCode ?? 502, headers);
        // Pages may stream. Add the layer as soon as the head opens and pass the rest along.
        let added = false;
        reply.on("data", (chunk) => {
          if (!added) {
            const text = chunk.toString("utf8");
            const head = text.match(/<head[^>]*>/i) ?? text.match(/<html[^>]*>/i);
            if (head) {
              added = true;
              return res.write(text.replace(head[0], head[0] + TAG));
            }
          }
          res.write(chunk);
        });
        reply.on("end", () => res.end(added ? undefined : TAG));
      },
    );
    forward.on("error", (error) => {
      res.writeHead(502, { "content-type": "text/plain" });
      res.end(`The project's dev server did not answer: ${error.message}`);
    });
    req.pipe(forward);
  });

  // Hot reload runs over a WebSocket: hand the raw connection straight through.
  server.on("upgrade", (req, socket, head) => {
    const forward = net.connect(upstream.port, upstream.host, () => {
      const lines = Object.entries(forDevServer(req.headers)).map(([key, value]) => `${key}: ${value}`);
      forward.write(`${req.method} ${req.url} HTTP/1.1\r\n${lines.join("\r\n")}\r\n\r\n`);
      if (head.length) forward.write(head);
      socket.pipe(forward);
      forward.pipe(socket);
    });
    forward.on("error", () => socket.destroy());
    socket.on("error", () => forward.destroy());
  });

  return server;
}
