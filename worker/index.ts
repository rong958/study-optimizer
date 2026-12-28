/**
 * Cloudflare Worker entrypoint for Study Optimizer (时序优排)
 * Serves static SPA assets via env.ASSETS and provides a strictly allowlisted
 * /api/google-ics relay so the browser can sync Google Calendar Secret iCal URLs
 * without CORS restrictions.
 */

export interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/google-ics') {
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
      if (!target.startsWith('https://calendar.google.com/calendar/ical/')) {
        return Response.json(
          {
            error:
              '仅允许同步 Google 日历 iCal 网址 (https://calendar.google.com/calendar/ical/...)',
          },
          { status: 400 }
        );
      }

      try {
        const upstream = await fetch(target, {
          headers: { 'User-Agent': 'StudyOptimizer-CalendarSync/1.0' },
        });
        if (!upstream.ok) {
          return Response.json(
            { error: `Google 日历拉取失败 (HTTP ${upstream.status})` },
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
            error:
              err instanceof Error ? err.message : '拉取 Google 日历时发生网络错误',
          },
          { status: 502 }
        );
      }
    }

    return env.ASSETS.fetch(request);
  },
};
