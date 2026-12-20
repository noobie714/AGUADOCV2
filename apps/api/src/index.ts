import http from 'node:http';
import { env } from './config.js';
import { buildApp } from './app.js';
import { startDebtDueSmsScheduler } from './services/debt-due-sms.service.js';

try {
  const app = await buildApp();
  await app.listen({ port: env.port, host: '0.0.0.0' });
  startDebtDueSmsScheduler();
  console.log(`AguaDoc API listening on ${env.backendPublicUrl} (port ${env.port})`);
} catch (err) {
  const message = err instanceof Error ? err.stack || err.message : String(err);
  console.error('[aguadoc] API boot failure:', message);
  const port = Number(process.env.PORT || 3001);
  http
    .createServer((_req, res) => {
      res.writeHead(503, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="font-family:system-ui;padding:2rem">
        <h1>AguaDoc API failed to start</h1>
        <pre>${message.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</pre>
      </body></html>`);
    })
    .listen(port, '0.0.0.0');
}