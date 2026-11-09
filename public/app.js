/* 공모사업 문서 작성 에이전트 - 프런트엔드 (간단 버전) */
const $ = (s) => document.querySelector(s);
const LS_SETUP = 'gongmo.setup.v2'; // 사업명·과제·양식만 저장함 (실적 원문은 저장하지 않음)
let rewriteRange = null;

/* ---------- 유틸 ---------- */
function maskPII(text) {
  let count = 0;
  const rep = (label) => () => { count += 1; return label; };
  const out = String(text)
    .replace(/\b\d{6}[-\s]?[1-4]\d{6}\b/g, rep('[주민번호 삭제]'))
    .replace(/\b0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, rep('[연락처 삭제]'))
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, rep('[이메일 삭제]'));
  return { text: out, count };
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function headers() {
  const h = { 'Content-Type': 'application/json' };
  const code = $('#access-code').value.trim();
  if (code) h['x-access-code'] = code;
  return h;
}
function setStatus(el, msg, isErr = false) {
  el.textContent = msg || '';
  el.classList.toggle('err', Boolean(isErr));
}
function parseTasks(text) {
  return text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[ⅠⅡⅢⅣⅤ]+\.|\d+[.)]|[가-힣]\.|[-•·●○■□▶▷])\s*/, '').trim())
    .filter(Boolean)
    .map((name, i) => ({ id: `T${i + 1}`, name }));
}

/* ---------- 저장/복원 ---------- */
function saveSetup() {
  const data = {
    projectName: $('#project-name').value,
    docType: $('#doc-type').value,
    length: $('#length').value,
    useSearch: $('#use-search').checked,
    tasksText: $('#tasks-text').value,
    template: $('#template-text').value,
  };
  try { localStorage.setItem(LS_SETUP, JSON.stringify(data)); } catch {}
}
function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_SETUP) || 'null');
    if (!s) return;
    $('#project-name').value = s.projectName || '';
    if (s.docType) $('#doc-type').value = s.docType;
    if (s.length) $('#length').value = s.length;
    $('#use-search').checked = s.useSearch !== false;
    $('#tasks-text').value = s.tasksText || '';
    $('#template-text').value = s.template || '';
  } catch {}
}
['#project-name', '#doc-type', '#length', '#use-search', '#tasks-text', '#template-text'].forEach((s) =>
  $(s).addEventListener('input', saveSetup));

$('#template-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  if (!/\.(txt|md|csv)$/i.test(f.name)) {
    alert('.txt, .md, .csv 파일만 불러올 수 있음. 한글·워드 양식은 내용을 복사해 붙여 넣으세요.');
    e.target.value = '';
    return;
  }
  $('#template-text').value = await f.text();
  saveSetup();
});

/* ---------- 스트리밍 호출 ---------- */
async function streamPost(url, body, onChunk) {
  const res = await fetch(url, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw new Error(e.error || `요청 실패 (${res.status})`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let full = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    full += dec.decode(value, { stream: true });
    onChunk(full.split('\n[[ERROR]]')[0]);
  }
  const idx = full.indexOf('[[ERROR]]');
  if (idx >= 0) throw new Error(full.slice(idx + 9).trim() || '생성 중 오류가 발생함');
  return full;
}

/* ---------- 보고서 초안 ---------- */
$('#btn-report').addEventListener('click', async () => {
  const status = $('#report-status');
  const tasks = parseTasks($('#tasks-text').value);
  const raw = $('#raw-text').value;
  if (!tasks.length) return setStatus(status, '1단계에서 추진과제 목록을 입력하세요.', true);
  if (!raw.trim()) return setStatus(status, '교내 실적을 붙여 넣으세요.', true);

  const btn = $('#btn-report');
  btn.disabled = true;
  $('#draft').value = '';
  setStatus(status, '초안 작성 중… (1~2분 걸릴 수 있음)');
  $('#step3').scrollIntoView({ behavior: 'smooth' });
  try {
    await streamPost('/api/report', {
      projectName: $('#project-name').value,
      docType: $('#doc-type').value,
      length: $('#length').value,
      useSearch: $('#use-search').checked,
      template: $('#template-text').value,
      tasks,
      rawText: maskPII(raw).text,
    }, (t) => { $('#draft').value = t; updateDraftInfo(); });
    setStatus(status, '초안이 만들어졌음. 아래 "제출 전 확인할 것"을 살펴보세요.');
    runChecklist();
  } catch (err) {
    setStatus(status, err.message, true);
  } finally {
    btn.disabled = false;
  }
});

function updateDraftInfo() {
  const n = $('#draft').value.replace(/\s/g, '').length;
  $('#draft-count').textContent = `공백 제외 ${n.toLocaleString()}자 (A4 1장 ≈ 1,500~1,800자)`;
}
$('#draft').addEventListener('input', () => { updateDraftInfo(); runChecklist(); });

/* ---------- 제출 전 점검 ---------- */
function runChecklist() {
  const text = $('#draft').value;
  const box = $('#checklist');
  if (!text.trim()) { box.innerHTML = '<p class="muted">초안이 만들어지면 자동으로 점검합니다.</p>'; return; }

  const marks = [];
  text.split('\n').forEach((l, i) => { if (/확인 필요|수치 입력/.test(l)) marks.push({ n: i + 1, l: l.trim() }); });
  const piiLeft = maskPII(text).count;
  const informal = /(입니다|합니다|했습니다|해요|있어요)/.test(text);
  const hasMemo = text.includes('※ 담당자 확인 사항');

  const li = (cls, html) => `<li class="${cls}">${html}</li>`;
  let h = '<ul>';
  h += marks.length
    ? li('bad', `직접 채워야 할 곳 <b>${marks.length}곳</b> ('확인 필요' / '수치 입력'):${marks.slice(0, 12).map((m) => `<br>· ${m.n}행 <code>${esc(m.l.slice(0, 60))}</code>`).join('')}${marks.length > 12 ? '<br>…외 더 있음' : ''}`)
    : li('ok', "'확인 필요' 표시가 없음 (수치·일정이 맞는지 직접 한 번 더 확인)");
  h += hasMemo ? li('bad', "맨 아래 <b>'※ 담당자 확인 사항'</b>을 읽고, 제출 전에 그 부분은 지우세요 (실적이 없는 과제, 반영 못 한 실적 안내)") : '';
  h += piiLeft ? li('bad', `연락처·주민번호로 보이는 글자 ${piiLeft}건 - 삭제하세요`) : li('ok', '연락처·주민번호·이메일 없음 (실명이 남아 있지 않은지 눈으로 확인)');
  h += informal ? li('bad', "'~습니다/~해요' 같은 말투가 보임 - '~함, ~실시'로 고치세요") : li('ok', '공문서 말투(개조식) 유지');
  h += /에 따르면/.test(text) ? li('ok', "외부 자료 인용('~에 따르면') 포함 - 기관·연도가 맞는지 확인") : li('', '외부 자료 인용 없음');
  h += li('', '선정 가능성: 목적과의 연결, 추진 체계, 성과의 구체성, 지속 가능성, 다른 학교 확산 가능성이 드러나는지 확인');
  h += '</ul>';
  box.innerHTML = h;
}

/* ---------- 복사/저장 ---------- */
$('#btn-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#draft').value); $('#draft-count').textContent = '복사됨. 한글 문서에 붙여 넣으세요.'; }
  catch { $('#draft').select(); document.execCommand('copy'); }
});
$('#btn-download').addEventListener('click', () => {
  const name = ($('#project-name').value || '보고서초안').replace(/[\\/:*?"<>|]/g, '_');
  const blob = new Blob([$('#draft').value], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}_초안.txt`;
  a.click();
  URL.revokeObjectURL(a.href);
});

/* ---------- 부분 다시 쓰기 ---------- */
$('#btn-rewrite').addEventListener('click', async () => {
  const ta = $('#draft');
  const status = $('#rewrite-status');
  const start = ta.selectionStart;
  const end = ta.selectionEnd;
  if (end - start < 2) return setStatus(status, '위 초안에서 다시 쓸 부분을 드래그로 선택하세요.', true);
  const instruction = $('#rewrite-instruction').value.trim();
  if (!instruction) return setStatus(status, '원하는 수정 내용을 입력하세요.', true);

  rewriteRange = { start, end };
  const full = ta.value;
  const btn = $('#btn-rewrite');
  btn.disabled = true;
  $('#rewrite-result').classList.remove('hidden');
  $('#rewrite-preview').value = '';
  setStatus(status, '다시 쓰는 중…');
  try {
    await streamPost('/api/rewrite', {
      fullDraft: full,
      selected: full.slice(start, end),
      before: full.slice(Math.max(0, start - 600), start),
      after: full.slice(end, end + 600),
      instruction,
    }, (t) => { $('#rewrite-preview').value = t; });
    setStatus(status, '수정안을 확인하고 적용하세요.');
  } catch (err) {
    setStatus(status, err.message, true);
  } finally {
    btn.disabled = false;
  }
});
$('#btn-apply').addEventListener('click', () => {
  if (!rewriteRange) return;
  const ta = $('#draft');
  const { start, end } = rewriteRange;
  ta.value = ta.value.slice(0, start) + $('#rewrite-preview').value + ta.value.slice(end);
  rewriteRange = null;
  $('#rewrite-result').classList.add('hidden');
  setStatus($('#rewrite-status'), '적용 완료.');
  updateDraftInfo();
  runChecklist();
});
$('#btn-cancel').addEventListener('click', () => {
  rewriteRange = null;
  $('#rewrite-result').classList.add('hidden');
  setStatus($('#rewrite-status'), '');
});

/* ---------- 접속 코드 / 서버 상태 ---------- */
$('#access-code').addEventListener('input', (e) => { try { sessionStorage.setItem('gongmo.code', e.target.value); } catch {} });
async function health() {
  const pill = $('#health');
  try {
    const h = await (await fetch('/api/health')).json();
    if (!h.hasKey) { pill.textContent = 'API 키 없음'; pill.className = 'pill bad'; return; }
    pill.textContent = h.needsAccessCode ? '연결됨 · 접속 코드 필요' : `연결됨 · ${h.model}`;
    pill.className = 'pill ok';
  } catch { pill.textContent = '서버 연결 실패'; pill.className = 'pill bad'; }
}

/* ---------- 시작 ---------- */
try { $('#access-code').value = sessionStorage.getItem('gongmo.code') || ''; } catch {}
restore();
health();
