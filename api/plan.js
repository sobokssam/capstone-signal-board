import { SYSTEM_BASE, buildPlanPrompt } from '../lib/prompts.js';
import { getModel, maskPII, guard, streamText, webSearchTools, sanitizeTasks, getBody } from '../lib/shared.js';

// ⑥ 운영 계획서 초안 (스트리밍)
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  const body = getBody(req);
  const {
    projectName = '',
    schoolName = '',
    year = '',
    notes = '',
    template = '',
    length = 'medium',
    useSearch = false,
    auto = true,
  } = body;
  const tasks = sanitizeTasks(body.tasks);
  const cleanNotes = maskPII(String(notes).slice(0, 15000)).text;

  if (!tasks.length && !cleanNotes.trim() && !String(projectName).trim()) {
    return res.status(400).json({ error: '사업명이나 키워드를 한 줄이라도 입력하세요.' });
  }

  const prompt = buildPlanPrompt({
    projectName: String(projectName).slice(0, 200),
    schoolName: String(schoolName).slice(0, 100),
    year: String(year).slice(0, 10),
    tasks,
    notes: cleanNotes,
    template: String(template).slice(0, 10000),
    length,
    useSearch: Boolean(useSearch),
    auto: auto !== false,
  });

  await streamText(res, {
    model: getModel(),
    max_tokens: 8000,
    system: SYSTEM_BASE,
    tools: webSearchTools(useSearch),
    messages: [{ role: 'user', content: prompt }],
  });
}
