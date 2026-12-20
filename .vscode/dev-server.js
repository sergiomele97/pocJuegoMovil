'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HOST = process.env.HOST || '127.0.0.1';
const BASE_PORT = Number(process.env.PORT) || 5500;
const MAX_PORT_TRIES = 10;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function sendError(res, status, message) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(message);
}

function isInsideRoot(targetPath) {
  const rel = path.relative(ROOT, targetPath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function hasHiddenSegment(urlPath) {
  return urlPath.split('/').some((segment) => segment.startsWith('.'));
}

function handleRequest(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendError(res, 405, 'Method Not Allowed');
    return;
  }

  let pathname;
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    pathname = decodeURIComponent(url.pathname);
  } catch {
    sendError(res, 400, 'Bad Request');
    return;
  }

  if (pathname.includes('\0') || hasHiddenSegment(pathname)) {
    sendError(res, 404, 'Not Found');
    return;
  }

  let filePath = path.resolve(ROOT, '.' + pathname);
  if (!isInsideRoot(filePath)) {
    sendError(res, 403, 'Forbidden');
    return;
  }

  fs.stat(filePath, (statErr, stats) => {
    if (statErr) {
      sendError(res, 404, 'Not Found');
      return;
    }

    if (stats.isDirectory()) {
      if (!pathname.endsWith('/')) {
        res.writeHead(302, { Location: `${pathname}/` });
        res.end();
        return;
      }
      filePath = path.join(filePath, 'index.html');
    }

    fs.stat(filePath, (fileErr, fileStats) => {
      if (fileErr || !fileStats.isFile()) {
        sendError(res, 404, 'Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': fileStats.size,
        'Cache-Control': 'no-store',
      });

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) {
          sendError(res, 500, 'Internal Server Error');
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
    });
  });
}

function startServer(port, attempt = 0) {
  const server = http.createServer(handleRequest);

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempt < MAX_PORT_TRIES) {
      startServer(port + 1, attempt + 1);
      return;
    }
    if (err.code === 'EADDRINUSE' && port !== 0) {
      startServer(0, MAX_PORT_TRIES);
      return;
    }
    console.error(`Failed to start server: ${err.message}`);
    process.exit(1);
  });

  server.listen(port, HOST, () => {
    const address = server.address();
    const activePort = typeof address === 'object' && address ? address.port : port;
    // Esta línea dispara serverReadyAction en .vscode/launch.json para abrir el navegador.
    console.log(`Server listening on port ${activePort}`);
    console.log(`Index: http://localhost:${activePort}/index.html`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer(BASE_PORT);
