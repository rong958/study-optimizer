import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const ALLOWED_ICS_PREFIXES = [
  'https://e3p.nycu.edu.tw/',
  'https://e3.nycu.edu.tw/',
  'https://calendar.google.com/calendar/ical/',
];

function calendarIcsRelayPlugin(): Plugin {
  return {
    name: 'calendar-ics-relay',
    configureServer(server) {
      const handler = async (req: { url?: string }, res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (s: string) => void }) => {
        try {
          const urlObj = new URL(req.url ?? '', 'http://localhost');
          const target = urlObj.searchParams.get('url') ?? '';
          if (!ALLOWED_ICS_PREFIXES.some((p) => target.startsWith(p))) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: '仅允许同步 NYCU E3 行事历 (e3p.nycu.edu.tw) 或 Google 日历 iCal 唯读网址',
              })
            );
            return;
          }
          const upstream = await fetch(target);
          if (!upstream.ok) {
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: `行事历拉取失败 (HTTP ${upstream.status})` }));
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
              error: err instanceof Error ? err.message : '拉取行事历时发生网络错误',
            })
          );
        }
      };

      server.middlewares.use('/api/ics-proxy', handler);
      server.middlewares.use('/api/google-ics', handler);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), calendarIcsRelayPlugin()],
  server: {
    port: 5173,
    host: true,
  },
});
