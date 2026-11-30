import { SYSTEM_PROMPT, buildUserMessage } from '@/lib/prompts';

export const runtime = 'nodejs';
// Vercel 함수 최대 실행 시간(초). 배포 시 오류가 나면 60으로 낮추세요.
export const maxDuration = 300;

// 비용 관리: Sonnet·Haiku 계열만 허용. 환경변수에 다른 모델(Opus 등)을 적어도 Sonnet으로 씀
const DEFAULT_MODEL = 'claude-sonnet-5-5';
function pickModel() {
  const m = (process.env.ANTHROPIC_MODEL || '').trim();
  return /^claude-(sonnet|haiku)-/.test(m) ? m : DEFAULT_MODEL;
}

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return new Response('잘못된 요청입니다.', { status: 400 });
  }

  if (process.env.APP_PASSWORD && body.password !== process.env.APP_PASSWORD) {
    return new Response('비밀번호가 맞지 않습니다.', { status: 401 });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return new Response('서버에 ANTHROPIC_API_KEY가 설정되지 않았습니다.', { status: 500 });
  }

  let userMessage;
  try {
    userMessage = buildUserMessage(body);
  } catch (e) {
    return new Response(e.message, { status: 400 });
  }

  const apiRes = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: pickModel(),
      max_tokens: body.mode === 'fill' || body.mode === 'extract' ? 16000 : 8000,
      stream: true,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userMessage }],
    }),
  });

  if (!apiRes.ok) {
    const t = await apiRes.text();
    return new Response(`AI 호출 오류 (${apiRes.status}): ${t}`, { status: 502 });
  }

  // Anthropic SSE 스트림에서 텍스트만 뽑아 그대로 흘려보냄
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const stream = new ReadableStream({
    async start(controller) {
      const reader = apiRes.body.getReader();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data) continue;
          try {
            const ev = JSON.parse(data);
            if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
              controller.enqueue(encoder.encode(ev.delta.text));
            } else if (ev.type === 'error') {
              controller.enqueue(encoder.encode(`\n[오류] ${ev.error?.message || ''}`));
            }
          } catch {
            /* 불완전한 줄은 무시 */
          }
        }
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' },
  });
}
