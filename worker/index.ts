/**
 * Cloudflare Worker entrypoint for Study Optimizer (时序优排)
 * Serves static SPA assets via env.ASSETS and provides a strictly allowlisted
 * /api/ics-proxy (and legacy /api/google-ics) relay for read-only .ics feeds:
 *   - NYCU E3 Moodle Calendar (https://e3p.nycu.edu.tw/, https://e3.nycu.edu.tw/)
 *   - Google Calendar Secret iCal (https://calendar.google.com/calendar/ical/)
 * Never handles or stores user passwords.
 */

export interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

const ALLOWED_ICS_PREFIXES = [
  'https://e3p.nycu.edu.tw/',
  'https://e3.nycu.edu.tw/',
  'https://calendar.google.com/calendar/ical/',
];

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/ics-proxy' || url.pathname === '/api/google-ics') {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
          },
        });
      }

      const target = url.searchParams.get('url') ?? '';
      const allowed = ALLOWED_ICS_PREFIXES.some((prefix) => target.startsWith(prefix));
      if (!allowed) {
        return Response.json(
          {
            error:
              '仅允许同步 NYCU E3 行事历 (e3p.nycu.edu.tw) 或 Google 日历 iCal 唯读网址',
          },
          { status: 400 }
        );
      }

      try {
        const upstream = await fetch(target, {
          headers: { 'User-Agent': 'StudyOptimizer-CalendarSync/2.0' },
        });
        if (!upstream.ok) {
          return Response.json(
            { error: `行事历拉取失败 (HTTP ${upstream.status})` },
            { status: upstream.status }
          );
        }
        const icsText = await upstream.text();
        return new Response(icsText, {
          status: 200,
          headers: {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      } catch (err) {
        return Response.json(
          {
            error: err instanceof Error ? err.message : '拉取行事历时发生网络错误',
          },
          { status: 502 }
        );
      }
    }

    return env.ASSETS.fetch(request);
  },
};
