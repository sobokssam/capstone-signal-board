import { SYSTEM_BASE, buildReportPrompt } from '../lib/prompts.js';
import { getModel, maskPII, guard, streamText, webSearchTools, sanitizeTasks, getBody } from '../lib/shared.js';

// 보고서 초안 (스트리밍) - 실적 원문을 받아 분류와 작성을 한 번에 처리
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  const body = getBody(req);
  const { projectName, docType, template = '', length = 'medium', useSearch = false } = body;
  const rawText = String(body.rawText || '');
  const tasks = sanitizeTasks(body.tasks);
  if (!tasks.length) return res.status(400).json({ error: '추진과제 목록을 입력하세요.' });
  if (!rawText.trim()) return res.status(400).json({ error: '교사 실적 메모를 붙여 넣으세요.' });
  if (rawText.length > 30000) return res.status(400).json({ error: '실적 분량(30,000자)이 너무 많음. 나누어 입력하세요.' });

  const prompt = buildReportPrompt({
    projectName,
    docType,
    tasks,
    template: String(template).slice(0, 10000),
    length,
    rawText: maskPII(rawText).text,
    useSearch: Boolean(useSearch),
  });

  await streamText(res, {
    model: getModel(),
    max_tokens: 8000,
    system: SYSTEM_BASE,
    tools: webSearchTools(useSearch),
    messages: [{ role: 'user', content: prompt }],
  });
}
