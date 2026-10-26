// Vercel 함수와 로컬 서버가 함께 쓰는 공통 코드
import Anthropic from '@anthropic-ai/sdk';

export const getModel = () => process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';

let _client;
export function getClient() {
  if (!_client) _client = new Anthropic(); // ANTHROPIC_API_KEY 환경변수 사용
  return _client;
}

// 개인정보 1차 마스킹 (프런트에서도 한 번 수행함 - 이중 방어)
export function maskPII(text = '') {
  let count = 0;
  const rep = (label) => () => {
    count += 1;
    return label;
  };
  const out = String(text)
    .replace(/\b\d{6}[-\s]?[1-4]\d{6}\b/g, rep('[주민번호 삭제]'))
    .replace(/\b0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, rep('[연락처 삭제]'))
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, rep('[이메일 삭제]'));
  return { text: out, count };
}

// POST 전용 + 접속 코드 확인. 통과하면 true, 아니면 응답을 보내고 false
export function guard(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST 요청만 지원함.' });
    return false;
  }
  const code = process.env.ACCESS_CODE || '';
  if (code && req.headers['x-access-code'] !== code) {
    res.status(401).json({ error: '접속 코드가 올바르지 않음. 화면 상단에 접속 코드를 입력하세요.' });
    return false;
  }
  return true;
}

export function friendlyError(err) {
  const status = err?.status;
  if (status === 401) return 'API 키가 올바르지 않음. 환경변수 ANTHROPIC_API_KEY 설정을 확인하세요.';
  if (status === 429) return '요청이 많아 잠시 제한됨. 잠시 후 다시 시도하세요.';
  if (status === 529 || status === 503) return 'AI 서버가 일시적으로 혼잡함. 잠시 후 다시 시도하세요.';
  return err?.message || '알 수 없는 오류가 발생함.';
}

// 텍스트 스트리밍 응답 (일반 chunked 텍스트)
export async function streamText(res, params) {
  res.status(200);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  try {
    const stream = getClient().messages.stream(params);
    stream.on('text', (delta) => res.write(delta));
    await stream.finalMessage();
    res.end();
  } catch (err) {
    console.error(err);
    res.write(`\n[[ERROR]]${friendlyError(err)}`);
    res.end();
  }
}

export function webSearchTools(use) {
  return use ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }] : undefined;
}

export function sanitizeTasks(tasks) {
  if (!Array.isArray(tasks)) return [];
  return tasks
    .slice(0, 30)
    .map((t, i) => ({ id: String(t.id || `T${i + 1}`), name: String(t.name || '').slice(0, 200) }))
    .filter((t) => t.name);
}

// 요청 본문 (Vercel은 자동 파싱, 혹시 문자열이면 직접 파싱)
export function getBody(req) {
  const b = req.body;
  if (!b) return {};
  if (typeof b === 'string') {
    try { return JSON.parse(b); } catch { return {}; }
  }
  return b;
}
