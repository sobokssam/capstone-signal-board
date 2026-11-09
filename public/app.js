/* 공모사업 문서 작성 에이전트 - 프런트엔드 */
const $ = (s) => document.querySelector(s);
const LS_SETUP = 'gongmo.setup.v1'; // 사업명·과제·양식만 저장함 (실적 원문은 저장하지 않음)

const state = {
  tasks: [],      // [{id:'T1', name:'...'}]
  rewrite: null,  // {start,end}
};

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
    planYear: $('#plan-year').value,
    schoolName: $('#school-name').value,
    planNotes: $('#plan-notes').value,
    planTemplate: $('#plan-template').value,
    planAuto: $('#plan-auto').checked,
  };
  try { localStorage.setItem(LS_SETUP, JSON.stringify(data)); } catch {}
}
function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_SETUP) || 'null');
    if (s) {
      $('#project-name').value = s.projectName || '';
      if (s.docType) $('#doc-type').value = s.docType;
      if (s.length) $('#length').value = s.length;
      $('#use-search').checked = s.useSearch !== false;
      $('#tasks-text').value = s.tasksText || '';
      $('#template-text').value = s.template || '';
      if (s.planYear) $('#plan-year').value = s.planYear;
      $('#school-name').value = s.schoolName || '';
      $('#plan-notes').value = s.planNotes || '';
      if (s.planTemplate) $('#plan-template').value = s.planTemplate;
      $('#plan-auto').checked = s.planAuto !== false;
    }
  } catch {}
}

/* ---------- 1단계: 설정 ---------- */
function refreshTasks() {
  state.tasks = parseTasks($('#tasks-text').value);
  $('#task-chips').innerHTML = state.tasks.map((t) => `<span class="chip">${t.id} · ${esc(t.name)}</span>`).join('');
}
['#project-name', '#doc-type', '#length', '#use-search', '#template-text',
  '#plan-year', '#school-name', '#plan-notes', '#plan-template', '#plan-auto'].forEach((s) =>
  $(s).addEventListener('input', saveSetup));

/* 문서 종류에 따라 화면 전환: 운영 계획서는 실적 붙여 넣기를 쓰지 않음 */
const isPlan = () => $('#doc-type').value === '운영 계획서';
function applyMode() {
  const plan = isPlan();
  $('#step-plan').classList.toggle('hidden', !plan);
  $('#step2').classList.toggle('hidden', plan);
  $('#report-template-box').classList.toggle('hidden', plan);
  $('#step4 h2').lastChild.textContent = plan ? ' 계획서 초안' : ' 보고서 초안';
}
$('#doc-type').addEventListener('change', applyMode);
$('#tasks-text').addEventListener('input', () => { saveSetup(); refreshTasks(); });

$('#template-file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  if (!/\.(txt|md|csv)$/i.test(f.name)) {
    alert('.txt, .md, .csv 파일만 불러올 수 있음. 한글(hwp)·워드 양식은 내용을 복사해 붙여 넣으세요.');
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

/* ---------- 보고서 초안 (실적 원문 → 한 번에 작성) ---------- */
$('#btn-report').addEventListener('click', async () => {
  refreshTasks();
  const status = $('#report-status');
  const raw = $('#raw-text').value;
  if (!state.tasks.length) return setStatus(status, '1단계에서 추진과제 목록을 입력하세요.', true);
  if (!raw.trim()) return setStatus(status, '교내 실적을 붙여 넣으세요.', true);

  const btn = $('#btn-report');
  btn.disabled = true;
  $('#draft').value = '';
  setStatus(status, '초안 작성 중… (1~2분 걸릴 수 있음)');
  $('#step4').scrollIntoView({ behavior: 'smooth' });
  try {
    await streamPost('/api/report', {
      projectName: $('#project-name').value,
      docType: $('#doc-type').value || '최종 결과 보고서',
      length: $('#length').value,
      useSearch: $('#use-search').checked,
      template: $('#template-text').value,
      tasks: state.tasks,
      rawText: maskPII(raw).text,
    }, (t) => { $('#draft').value = t; updateDraftInfo(); });
    setStatus(status, "초안 작성 완료. 아래 '제출 전 확인할 것'을 살펴보세요.");
    runChecklist();
  } catch (err) {
    setStatus(status, err.message, true);
  } finally {
    btn.disabled = false;
  }
});

/* ---------- 운영 계획서 초안 ---------- */
$('#btn-plan').addEventListener('click', async () => {
  refreshTasks();
  const status = $('#plan-status');
  const notes = $('#plan-notes').value;
  const auto = $('#plan-auto').checked;
  if (!state.tasks.length && !notes.trim() && !$('#project-name').value.trim()) {
    return setStatus(status, '사업명이나 키워드를 한 줄이라도 입력하세요.', true);
  }
  if (!auto && !state.tasks.length && !notes.trim()) {
    return setStatus(status, '자동 보완을 끈 상태에서는 추진과제 목록이나 계획 메모가 필요함.', true);
  }

  const btn = $('#btn-plan');
  btn.disabled = true;
  $('#draft').value = '';
  setStatus(status, '계획서 초안 작성 중… (자료 검색을 켠 경우 더 걸릴 수 있음)');
  $('#step4').scrollIntoView({ behavior: 'smooth' });
  try {
    await streamPost('/api/plan', {
      projectName: $('#project-name').value,
      schoolName: $('#school-name').value,
      year: $('#plan-year').value,
      length: $('#length').value,
      useSearch: $('#use-search').checked,
      auto,
      template: $('#plan-template').value,
      notes: maskPII(notes).text,
      tasks: state.tasks,
    }, (t) => { $('#draft').value = t; updateDraftInfo(); });
    setStatus(status, "초안 작성 완료. 아래 점검 목록과 '확인 필요' 칸을 확인하세요.");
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
  if (!text.trim()) { box.innerHTML = '<p class="muted">초안이 생성되면 자동으로 점검합니다.</p>'; return; }

  const lines = text.split('\n');
  const marks = [];
  lines.forEach((l, i) => { if (/확인 필요|수치 입력/.test(l)) marks.push({ n: i + 1, l: l.trim() }); });
  const missingTasks = state.tasks.filter((t) => !text.includes(t.name.slice(0, Math.min(8, t.name.length))));
  const piiLeft = maskPII(text).count;
  const bad = /(입니다|합니다|했습니다|해요|있어요)/.test(text);
  const hasSearchSrc = /에 따르면/.test(text);
  const anMarks = (text.match(/\(안\)/g) || []).length;

  const li = (cls, html) => `<li class="${cls}">${html}</li>`;
  let h = '<ul>';
  h += marks.length
    ? li('bad', `직접 채워야 할 <b>'확인 필요/수치 입력' ${marks.length}곳</b>: ${marks.slice(0, 12).map((m) => `<br>· ${m.n}행 <code>${esc(m.l.slice(0, 60))}</code>`).join('')}${marks.length > 12 ? '<br>…외 더 있음' : ''}`)
    : li('ok', "'확인 필요' 표시가 없음 (수치·일정이 모두 채워졌는지 직접 재확인)");
  if (anMarks) h += li('bad', `AI가 제안한 <b>'(안)' 표시 ${anMarks}곳</b>: 실제 계획에 맞게 확정하거나 고친 뒤 '(안)'을 지우세요`);
  h += missingTasks.length
    ? li('bad', `초안에서 과제명이 보이지 않는 추진과제(실적 누락 가능): ${missingTasks.map((t) => esc(t.name)).join(', ')}`)
    : li('ok', '모든 추진과제가 초안에 포함됨');
  if (text.includes('※ 담당자 확인 사항')) h += li('bad', "맨 아래 <b>'※ 담당자 확인 사항'</b>을 읽고(실적이 없는 과제, 반영 못 한 실적 안내), 제출 전에 그 부분은 지우세요");
  h += piiLeft ? li('bad', `개인정보로 보이는 문자열 ${piiLeft}건 발견 - 삭제하세요`) : li('ok', '연락처·주민번호·이메일 패턴 없음 (실명은 눈으로 재확인)');
  h += bad ? li('bad', "구어체 종결('~습니다/~해요')이 보임 - 개조식(~함, ~실시)으로 수정 필요") : li('ok', '구어체 종결어미 없음');
  h += hasSearchSrc ? li('ok', "외부 자료 인용('~에 따르면') 포함 - 출처 기관·연도가 실제와 맞는지 확인") : li('', "외부 자료 인용 없음 (필요 시 '자료 검색' 옵션을 켜고 다시 생성)");
  h += li('', '공모사업 선정 관점: 목적 부합성·추진 체계 타당성·성과 구체성·지속 가능성·확산 가능성이 드러나는지 확인');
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
  if (!instruction) return setStatus(status, '수정 요청 내용을 입력하세요.', true);

  state.rewrite = { start, end };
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
  if (!state.rewrite) return;
  const ta = $('#draft');
  const { start, end } = state.rewrite;
  const repl = $('#rewrite-preview').value;
  ta.value = ta.value.slice(0, start) + repl + ta.value.slice(end);
  state.rewrite = null;
  $('#rewrite-result').classList.add('hidden');
  setStatus($('#rewrite-status'), '적용 완료.');
  updateDraftInfo();
  runChecklist();
});
$('#btn-cancel').addEventListener('click', () => {
  state.rewrite = null;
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
    pill.textContent = h.needsAccessCode ? `연결됨 · 접속 코드 필요` : `연결됨 · ${h.model}`;
    pill.className = 'pill ok';
  } catch { pill.textContent = '서버 연결 실패'; pill.className = 'pill bad'; }
}

/* ---------- 시작 ---------- */
try { $('#access-code').value = sessionStorage.getItem('gongmo.code') || ''; } catch {}
restore();
applyMode();
refreshTasks();
health();
