import { SYSTEM_BASE, buildClassifyPrompt } from '../lib/prompts.js';
import { getClient, getModel, maskPII, guard, friendlyError, sanitizeTasks, getBody } from '../lib/shared.js';

// ② 실적 분류
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  try {
    const body = getBody(req);
    const { projectName = '', rawText = '' } = body;
    const tasks = sanitizeTasks(body.tasks);
    if (!tasks.length) return res.status(400).json({ error: '추진과제 목록을 먼저 입력하세요.' });
    if (!String(rawText).trim()) return res.status(400).json({ error: '분류할 실적 메모를 붙여 넣으세요.' });
    if (rawText.length > 30000) return res.status(400).json({ error: '한 번에 분류할 수 있는 분량(30,000자)을 초과함. 나누어 입력하세요.' });

    const masked = maskPII(rawText);
    const stream = getClient().messages.stream({
      model: getModel(),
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
    res.status(200).json({ items, maskedCount: masked.count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: friendlyError(err) });
  }
}
