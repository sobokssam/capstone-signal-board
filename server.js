import 'dotenv/config';
import express from 'express';
import Anthropic from '@anthropic-ai/sdk';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYSTEM_BASE, buildClassifyPrompt, buildReportPrompt, buildRewritePrompt } from './prompts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const ACCESS_CODE = process.env.ACCESS_CODE || '';

if (!process.env.ANTHROPIC_API_KEY) {
  console.warn('⚠ ANTHROPIC_API_KEY 가 설정되지 않았습니다. .env 파일을 확인하세요.');
}
const client = new Anthropic(); // ANTHROPIC_API_KEY 환경변수 사용

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- 공통 유틸 ----------

// 서버 측 개인정보 1차 마스킹 (프런트에서도 한 번 수행함 - 이중 방어)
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

function checkAccess(req, res, next) {
  if (ACCESS_CODE && req.get('x-access-code') !== ACCESS_CODE) {
    return res.status(401).json({ error: '접속 코드가 올바르지 않음. 화면 상단에 접속 코드를 입력하세요.' });
  }
  next();
}

function friendlyError(err) {
  const status = err?.status;
  if (status === 401) return 'API 키가 올바르지 않음. 서버의 .env 설정을 확인하세요.';
  if (status === 429) return '요청이 많아 잠시 제한됨. 잠시 후 다시 시도하세요.';
  if (status === 529 || status === 503) return 'AI 서버가 일시적으로 혼잡함. 잠시 후 다시 시도하세요.';
  return err?.message || '알 수 없는 오류가 발생함.';
}

// 텍스트 스트리밍 응답 (일반 chunked 텍스트)
async function streamText(res, params) {
  res.status(200);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Accel-Buffering', 'no');
  try {
    const stream = client.messages.stream(params);
    stream.on('text', (delta) => res.write(delta));
    await stream.finalMessage();
    res.end();
  } catch (err) {
    console.error(err);
    res.write(`\n[[ERROR]]${friendlyError(err)}`);
    res.end();
  }
}

function webSearchTools(use) {
  return use ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }] : undefined;
}

function sanitizeTasks(tasks) {
  if (!Array.isArray(tasks)) return [];
  return tasks
    .slice(0, 30)
    .map((t, i) => ({ id: String(t.id || `T${i + 1}`), name: String(t.name || '').slice(0, 200) }))
    .filter((t) => t.name);
}

// ---------- API ----------

app.get('/api/health', (req, res) => {
  res.json({ ok: true, model: MODEL, needsAccessCode: Boolean(ACCESS_CODE), hasKey: Boolean(process.env.ANTHROPIC_API_KEY) });
});

// ② 실적 분류
app.post('/api/classify', checkAccess, async (req, res) => {
  try {
    const { projectName = '', rawText = '' } = req.body || {};
    const tasks = sanitizeTasks(req.body?.tasks);
    if (!tasks.length) return res.status(400).json({ error: '추진과제 목록을 먼저 입력하세요.' });
    if (!rawText.trim()) return res.status(400).json({ error: '분류할 실적 메모를 붙여 넣으세요.' });
    if (rawText.length > 30000) return res.status(400).json({ error: '한 번에 분류할 수 있는 분량(30,000자)을 초과함. 나누어 입력하세요.' });

    const masked = maskPII(rawText);
    const stream = client.messages.stream({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM_BASE,
      messages: [{ role: 'user', content: buildClassifyPrompt({ projectName, tasks, rawText: masked.text }) }],
    });
    const msg = await stream.finalMessage();
    const raw = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end < 0) throw new Error('분류 결과를 해석하지 못함. 다시 시도하세요.');
    const parsed = JSON.parse(raw.slice(start, end + 1));
    const valid = new Set(tasks.map((t) => t.id));

    const items = (parsed.items || []).map((it, i) => {
      const taskId = valid.has(it.taskId) ? it.taskId : null;
      const check = maskPII(String(it.text || ''));
      return {
        id: `R${Date.now().toString(36)}${i}`,
        text: check.text,
        taskId,
        kind: ['정성', '정량', '혼합'].includes(it.kind) ? it.kind : '정성',
        figures: maskPII(String(it.figures || '')).text,
        holdReason: taskId ? '' : String(it.holdReason || '분류 근거가 부족함'),
        piiMasked: Boolean(it.piiMasked) || masked.count > 0 || check.count > 0,
      };
    });
    res.json({ items, maskedCount: masked.count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: friendlyError(err) });
  }
});

// ④ 보고서 초안 (스트리밍)
app.post('/api/report', checkAccess, async (req, res) => {
  const { projectName, docType, template = '', length = 'medium', useSearch = false } = req.body || {};
  const tasks = sanitizeTasks(req.body?.tasks);
  if (!tasks.length) return res.status(400).json({ error: '추진과제 목록이 비어 있음.' });

  const items = (Array.isArray(req.body?.items) ? req.body.items : [])
    .slice(0, 500)
    .filter((i) => i.taskId)
    .map((i) => ({
      taskId: String(i.taskId),
      kind: String(i.kind || '정성'),
      text: maskPII(String(i.text || '')).text,
      figures: maskPII(String(i.figures || '')).text,
    }));
  const emptyTaskIds = tasks.filter((t) => !items.some((i) => i.taskId === t.id)).map((t) => t.id);

  const prompt = buildReportPrompt({
    projectName,
    docType,
    tasks,
    template: String(template).slice(0, 10000),
    length,
    items,
    emptyTaskIds,
    useSearch: Boolean(useSearch),
  });

  await streamText(res, {
    model: MODEL,
    max_tokens: 8000,
    system: SYSTEM_BASE,
    tools: webSearchTools(useSearch),
    messages: [{ role: 'user', content: prompt }],
  });
});

// ⑤ 지정 부분 재작성 (스트리밍)
app.post('/api/rewrite', checkAccess, async (req, res) => {
  const { fullDraft = '', selected = '', before = '', after = '', instruction = '' } = req.body || {};
  if (!selected.trim()) return res.status(400).json({ error: '수정할 부분을 초안에서 드래그해 선택하세요.' });
  if (!instruction.trim()) return res.status(400).json({ error: '수정 요청 내용을 입력하세요.' });

  await streamText(res, {
    model: MODEL,
    max_tokens: 4000,
    system: SYSTEM_BASE,
    messages: [
      {
        role: 'user',
        content: buildRewritePrompt({
          fullDraft: String(fullDraft).slice(0, 20000),
          selected: String(selected).slice(0, 5000),
          before: String(before).slice(-600),
          after: String(after).slice(0, 600),
          instruction: String(instruction).slice(0, 1000),
        }),
      },
    ],
  });
});

app.listen(PORT, () => {
  console.log(`공모사업 문서 작성 에이전트 실행 중 → http://localhost:${PORT}  (model: ${MODEL})`);
});
