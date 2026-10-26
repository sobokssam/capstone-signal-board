import { SYSTEM_BASE, buildReportPrompt } from '../lib/prompts.js';
import { getModel, maskPII, guard, streamText, webSearchTools, sanitizeTasks, getBody } from '../lib/shared.js';

// ④ 보고서 초안 (스트리밍)
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  const body = getBody(req);
  const { projectName, docType, template = '', length = 'medium', useSearch = false } = body;
  const tasks = sanitizeTasks(body.tasks);
  if (!tasks.length) return res.status(400).json({ error: '추진과제 목록이 비어 있음.' });

  const items = (Array.isArray(body.items) ? body.items : [])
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
    model: getModel(),
    max_tokens: 8000,
    system: SYSTEM_BASE,
    tools: webSearchTools(useSearch),
    messages: [{ role: 'user', content: prompt }],
  });
}
