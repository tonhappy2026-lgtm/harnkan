const TARGET_URL = 'https://api.iapp.co.th/v3/llm/openthai2p0/chat/completions'
const ALLOWED_ORIGIN = 'https://tonhappy2026-lgtm.github.io'

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || ''
  const allow = origin === ALLOWED_ORIGIN || origin.startsWith('http://localhost:') ? origin : ALLOWED_ORIGIN
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, apikey, Authorization',
    'Access-Control-Max-Age': '86400',
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) })
    }
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers: corsHeaders(request) })
    }

    const apikey = request.headers.get('apikey') || env.IAPP_API_KEY || ''
    const upstream = await fetch(TARGET_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey,
      },
      body: await request.text(),
    })

    const headers = new Headers(corsHeaders(request))
    headers.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json')
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers,
    })
  },
}
