import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Local dev-server relay strictly allowlisted to Google Calendar public/secret .ics URLs
 * so the browser can refresh a pasted Google Calendar iCal URL without CORS errors.
 */
function googleIcsRelayPlugin(): Plugin {
  return {
    name: 'google-ics-relay',
    configureServer(server) {
      server.middlewares.use('/api/google-ics', async (req, res) => {
        try {
          const urlObj = new URL(req.url ?? '', 'http://localhost');
          const target = urlObj.searchParams.get('url') ?? '';
          if (!target.startsWith('https://calendar.google.com/calendar/ical/')) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: '仅允许同步 Google 日历 iCal 网址 (https://calendar.google.com/calendar/ical/...)',
              })
            );
            return;
          }
          const upstream = await fetch(target);
          if (!upstream.ok) {
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: `Google 日历拉取失败 (HTTP ${upstream.status})` }));
            return;
          }
          const text = await upstream.text();
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
          res.end(text);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : '拉取 Google 日历时发生网络错误',
            })
          );
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), googleIcsRelayPlugin()],
  server: {
    port: 5173,
    host: true,
  },
});
