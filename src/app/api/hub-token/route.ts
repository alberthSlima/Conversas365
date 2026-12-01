import { NextResponse } from 'next/server';
import { ApiClient } from '@/libs/api';
import { getTlsFetchOptions } from '@/lib/serverTls';

// Passe curto (minutos) para conectar no hub de conversas da API.
// O login Basic fica no cookie httpOnly, só no servidor: o navegador recebe apenas o passe.
export async function POST(req: Request) {
  const appAuth = req.headers.get('cookie')?.split(';').map((s) => s.trim()).find((s) => s.startsWith('app_auth='))?.split('=')[1];
  if (!appAuth) return NextResponse.json({ error: 'não autenticado' }, { status: 401 });

  let token = appAuth;
  try {
    token = decodeURIComponent(token);
    if (/%[0-9A-Fa-f]{2}/.test(token)) token = decodeURIComponent(token);
  } catch {}

  try {
    const client = new ApiClient();
    const endpoint = '/api/v2/hubs/conversations/token';
    const tlsOpts = await getTlsFetchOptions(client.getFullUrl(endpoint));
    const res = await client.postResponse(endpoint, undefined, {
      ...tlsOpts,
      headers: { Accept: 'application/json', Authorization: token.replace(/^Basic%20/i, 'Basic ') },
    });

    if (!res.ok) return NextResponse.json({ error: 'não foi possível obter o passe do hub' }, { status: res.status });

    const data = (await res.json()) as { accessToken?: string; expiresAt?: string };
    return NextResponse.json(
      { accessToken: data.accessToken, expiresAt: data.expiresAt },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json({ error: 'não foi possível obter o passe do hub' }, { status: 502 });
  }
}
