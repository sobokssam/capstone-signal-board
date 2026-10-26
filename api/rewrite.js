import { SYSTEM_BASE, buildRewritePrompt } from '../lib/prompts.js';
import { getModel, guard, streamText, getBody } from '../lib/shared.js';

// ⑤ 지정 부분 재작성 (스트리밍)
export default async function handler(req, res) {
  if (!guard(req, res)) return;
  const { fullDraft = '', selected = '', before = '', after = '', instruction = '' } = getBody(req);
  if (!String(selected).trim()) return res.status(400).json({ error: '수정할 부분을 초안에서 드래그해 선택하세요.' });
  if (!String(instruction).trim()) return res.status(400).json({ error: '수정 요청 내용을 입력하세요.' });

  await streamText(res, {
    model: getModel(),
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
}
