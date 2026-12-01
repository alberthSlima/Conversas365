import type { NextRequest } from 'next/server';
import { ApiClient } from '@/libs/api';
import { getTlsFetchOptions } from '@/lib/serverTls';
import { ConversationMessage } from '@/types/conversation';
import { logger } from '@/utils/logger';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const phone = req.nextUrl.searchParams.get('phone');
  if (!phone) return new Response('phone is required', { status: 400 });
  const phoneParam: string = phone;

  const client = new ApiClient();
  const endpoint = `/api/v2/conversations/${encodeURIComponent(phoneParam)}`;
  const tlsOpts = await getTlsFetchOptions(client.getFullUrl(endpoint));

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      let closed = false;

      function send(data: unknown) {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch (error) {
          logger.error('STREAM', 'Erro ao enviar dados', error);
        }
      }

      async function tick() {
        if (closed) return;
        try {
          const res = await client.getResponse(endpoint, tlsOpts);
          const raw: unknown = await res.json().catch(() => ([]));
          const list: ConversationMessage[] = Array.isArray(raw) ? (raw as ConversationMessage[]) : [];
          const mapped: ConversationMessage[] = list.map((item) => ({
            id: item.id,
            state: item.state,
            initiatedBy: item.initiatedBy,
            context: item.context,
            createdAt: item.createdAt,
            updatedAt: item.updatedAt,
          }));
          send({ type: 'conversations', data: mapped });
        } catch (error) {
          logger.error('STREAM', 'Erro no tick', error);
          if (!closed) {
            send({ type: 'error' });
          }
        }
      }

      const pingId = setInterval(() => {
        if (!closed) {
          send({ type: 'ping', t: Date.now() });
        }
      }, 15000);
      
      // Próxima consulta só 5 s depois que a anterior terminar (com setInterval, consulta lenta
      // acumulava várias ao mesmo tempo na API).
      let pollId: ReturnType<typeof setTimeout> | undefined;
      async function poll() {
        await tick();
        if (!closed) pollId = setTimeout(poll, 5000);
      }

      req.signal.addEventListener('abort', () => {
        if (!closed) {
          closed = true;
          clearTimeout(pollId);
          clearInterval(pingId);
          try {
            controller.close();
          } catch (error) {
            logger.error('STREAM', 'Erro ao fechar controller', error);
          }
        }
      });

      await poll();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}


