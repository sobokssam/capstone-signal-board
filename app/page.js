'use client';

import { useRef, useState } from 'react';
import { maskPII } from '@/lib/pii';
import { parseHwpx, fillHwpx, slotsToPromptText, hwpxToText } from '@/lib/hwpx';
import { DOC_TYPES, DOC_ORDER } from '@/lib/docTypes';
import Intro from './Intro';

function parseJsonLoose(text) {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e < s) throw new Error('AI 응답에서 채우기 정보를 찾지 못했습니다. 다시 시도해 주세요.');
  return JSON.parse(text.slice(s, e + 1));
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 마크다운 표·제목만 간단히 렌더링 (분류표 표시용)
function SimpleMarkdown({ text }) {
  const lines = text.split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <table key={blocks.length}>
          <thead><tr>{head.map((c, k) => <th key={k}>{c}</th>)}</tr></thead>
          <tbody>{body.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
        </table>
      );
      continue;
    }
    if (line.startsWith('#')) {
      blocks.push(<h3 key={blocks.length}>{line.replace(/^#+\s*/, '')}</h3>);
    } else {
      blocks.push(<div key={blocks.length}>{line || ' '}</div>);
    }
    i++;
  }
  return <div className="result">{blocks}</div>;
}

async function readTextFile(file) {
  const name = file.name.toLowerCase();
  if (!/\.(txt|md|csv)$/.test(name)) {
    throw new Error('지금은 .txt / .md / .csv 파일만 읽을 수 있습니다. 한글(.hwp) 문서는 내용을 복사해 붙여 넣어 주세요.');
  }
  return await file.text();
}

// 사진을 줄여서 JPEG로 변환 (전송량 절감 + 위치정보 등 EXIF 제거)
function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error(`${file.name}: 파일을 읽지 못했습니다.`));
    r.readAsDataURL(file);
  });
}

// 서버 요청 크기 제한(약 4.5MB) 안에 들도록 PDF는 3MB까지
const MAX_PDF_BYTES = 3 * 1024 * 1024;

async function resizeImage(file, max = 1024, quality = 0.75) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error(`${file.name}: 이 사진 형식을 열 수 없습니다. (아이폰 HEIC는 JPG로 바꿔 올려 주세요)`));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const MAX_PHOTOS = 8;
let activitySeq = 1;
const newActivity = () => ({ id: activitySeq++, name: '', note: '', images: [] });
// 문서 종류마다 따로 보관하는 내용 (탭을 바꿔도 지워지지 않음)
const emptyDoc = () => ({ reference: '', template: '', memo: '', classification: '', draft: '', hwpx: null, fillReport: null, editClass: false });

export default function Home() {
  const [activities, setActivities] = useState([newActivity()]);
  const [activityOut, setActivityOut] = useState('');
  const [password, setPassword] = useState('');
  const [projectName, setProjectName] = useState('');
  const [tasks, setTasks] = useState('');
  const [guideline, setGuideline] = useState('');
  const [docType, setDocType] = useState('report');
  const [docs, setDocs] = useState(() => Object.fromEntries(DOC_ORDER.map((k) => [k, emptyDoc()])));
  const T = DOC_TYPES[docType];
  const { reference, template, memo, classification, draft, hwpx, fillReport, editClass } = docs[docType];
  const patchDoc = (type, patch) =>
    setDocs((d) => ({ ...d, [type]: { ...d[type], ...(typeof patch === 'function' ? patch(d[type]) : patch) } }));
  const setter = (key) => (v) => patchDoc(docType, (cur) => ({ [key]: typeof v === 'function' ? v(cur[key]) : v }));
  const setTemplate = setter('template');
  const setMemo = setter('memo');
  const setReference = setter('reference');
  const setClassification = setter('classification');
  const setEditClass = setter('editClass');
  const setDraft = setter('draft');
  const [instruction, setInstruction] = useState('');
  const [selection, setSelection] = useState(null);

  const [loading, setLoading] = useState('');
  const [message, setMessage] = useState(null);
  const draftRef = useRef(null);

  function prepareInputs() {
    let total = 0;
    const m = (t) => { const r = maskPII(t); total += r.count; return r.text; };
    const masked = { docType, projectName: m(projectName), guideline: m(guideline), tasks: m(tasks), template: m(template), memo: m(memo), reference: m(reference) };
    if (total > 0) {
      setTasks(masked.tasks); setTemplate(masked.template); setMemo(masked.memo); setProjectName(masked.projectName); setGuideline(masked.guideline); setReference(masked.reference);
    }
    return { masked, total };
  }

  async function callApi(payload, onChunk) {
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...payload, password }),
    });
    if (!res.ok) throw new Error(await res.text());
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let acc = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      acc += decoder.decode(value, { stream: true });
      onChunk(acc);
    }
    return acc;
  }

  async function runClassify() {
    // 추진과제가 비어 있어도 참고 문서(계획서·신청서)가 있으면 거기서 과제를 가져옴
    const needTasks = T.tasksRequired && !reference.trim();
    if ((needTasks && !tasks.trim()) || !memo.trim()) {
      setMessage({ type: 'error', text: needTasks ? `추진과제 목록(또는 참고 문서)과 ${T.memoLabel}를 입력해 주세요.` : `${T.memoLabel}를 입력해 주세요.` });
      return;
    }
    const { masked, total } = prepareInputs();
    setMessage(total ? { type: 'info', text: `개인정보로 보이는 항목 ${total}건을 가명·삭제 처리한 뒤 전송했습니다. 입력란에서 결과를 확인하세요.` } : null);
    const type = docType;
    setLoading('classify'); patchDoc(type, { classification: '', editClass: false });
    try {
      await callApi({ mode: 'classify', ...masked }, (acc) => patchDoc(type, { classification: acc }));
    } catch (e) {
      setMessage({ type: 'error', text: e.message });
    } finally { setLoading(''); }
  }

  async function runDraft() {
    const { masked } = prepareInputs();
    const type = docType;
    setLoading('draft'); patchDoc(type, { draft: '' });
    try {
      await callApi({ mode: 'draft', ...masked, classification }, (acc) => patchDoc(type, { draft: acc }));
    } catch (e) {
      setMessage({ type: 'error', text: e.message });
    } finally { setLoading(''); }
  }

  function captureSelection() {
    const el = draftRef.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    setSelection(e > s ? { start: s, end: e, text: draft.slice(s, e) } : null);
  }

  async function runRewrite() {
    if (!selection) return;
    const { start, end, text } = selection;
    const before = draft.slice(0, start);
    const after = draft.slice(end);
    const type = docType;
    setLoading('rewrite');
    try {
      await callApi(
        { mode: 'rewrite', projectName, draft, target: text, instruction },
        (acc) => patchDoc(type, { draft: before + acc + after })
      );
      setSelection(null);
    } catch (e) {
      setMessage({ type: 'error', text: e.message });
      patchDoc(type, { draft: before + text + after });
    } finally { setLoading(''); }
  }

  function updateActivity(id, patch) {
    setActivities((list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }

  async function addPhotos(id, files) {
    const target = activities.find((a) => a.id === id);
    const room = MAX_PHOTOS - target.images.length;
    const picked = Array.from(files).slice(0, room);
    if (files.length > room) setMessage({ type: 'error', text: `활동 하나에 사진은 ${MAX_PHOTOS}장까지 넣을 수 있습니다.` });
    try {
      const resized = [];
      for (const f of picked) resized.push(await resizeImage(f));
      setActivities((list) => list.map((a) => (a.id === id ? { ...a, images: [...a.images, ...resized] } : a)));
    } catch (e) {
      setMessage({ type: 'error', text: e.message });
    }
  }

  async function runDescribe() {
    const targets = activities.filter((a) => a.name.trim() || a.images.length);
    if (!targets.length) {
      setMessage({ type: 'error', text: '활동명이나 사진을 하나 이상 넣어 주세요.' });
      return;
    }
    setLoading('describe'); setActivityOut(''); setMessage(null);
    const m = (t) => maskPII(t).text;
    let done = '';
    try {
      // 요청 크기 제한을 피하려고 활동 하나씩 차례로 보냄
      for (const a of targets) {
        const result = await callApi(
          {
            mode: 'describe', projectName: m(projectName), tasks: m(tasks),
            activity: { name: m(a.name), note: m(a.note), images: a.images },
          },
          (acc) => setActivityOut(done + acc)
        );
        done += result.trim() + '\n\n';
        setActivityOut(done);
      }
    } catch (e) {
      setMessage({ type: 'error', text: e.message });
    } finally { setLoading(''); }
  }

  function appendToMemo() {
    setMemo((prev) => (prev.trim() ? prev.trimEnd() + '\n\n' : '') + activityOut.trim());
    setActivityOut('');
    setMessage({ type: 'info', text: '정리한 내용을 실적 메모에 추가했습니다. [수치 입력]·[확인 필요] 칸을 채운 뒤 분류표를 만드세요.' });
  }

  async function onFile(e, setter) {
    const f = e.target.files?.[0];
    if (!f) return;
    try { setter(await readTextFile(f)); }
    catch (err) { setMessage({ type: 'error', text: err.message }); }
    e.target.value = '';
  }

  async function onTemplateFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const name = f.name.toLowerCase();
    if (name.endsWith('.hwp')) {
      setMessage({ type: 'error', text: '.hwp 파일은 바로 읽을 수 없습니다. 한글에서 [파일] → [다른 이름으로 저장하기] → 파일 형식 "한글 표준 문서(*.hwpx)"로 저장한 뒤 그 파일을 올려 주세요.' });
      return;
    }
    if (name.endsWith('.hwpx')) {
      try {
        const buffer = await f.arrayBuffer();
        const { slots, outline, tableCount } = await parseHwpx(buffer);
        patchDoc(docType, { hwpx: { name: f.name, buffer, slots, tableCount }, template: outline, fillReport: null });
        const blanks = slots.filter((s) => s.fillable && !s.text).length;
        setMessage({ type: 'info', text: `한글 양식을 읽었습니다: 문단·칸 ${slots.length}개, 표 ${tableCount}개, 빈칸 ${blanks}개. 초안을 만든 뒤 3단계에서 이 양식에 채워 넣을 수 있습니다.` });
      } catch (err) {
        setMessage({ type: 'error', text: err.message });
      }
      return;
    }
    try { const text = await readTextFile(f); patchDoc(docType, { template: text, hwpx: null }); }
    catch (err) { setMessage({ type: 'error', text: err.message }); }
  }

  async function onReferenceFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const name = f.name.toLowerCase();
    const type = docType;
    const isPdf = name.endsWith('.pdf') || f.type === 'application/pdf';
    const isImage = /\.(png|jpe?g|webp|gif|bmp)$/.test(name) || f.type.startsWith('image/');
    try {
      if (name.endsWith('.hwp')) throw new Error('.hwp 파일은 바로 읽을 수 없습니다. 한글에서 "한글 표준 문서(*.hwpx)"나 PDF로 저장한 뒤 올리거나, 내용을 복사해 붙여 넣어 주세요.');

      if (isPdf || isImage) {
        // PDF·사진은 AI가 글자를 그대로 옮겨 적음
        if (isPdf && f.size > MAX_PDF_BYTES) {
          throw new Error(`PDF가 ${(f.size / 1048576).toFixed(1)}MB로 커서 올릴 수 없습니다(3MB까지). 필요한 쪽만 따로 저장하거나, 내용을 복사해 붙여 넣어 주세요.`);
        }
        const file = isPdf
          ? { kind: 'pdf', data: await readAsDataURL(f) }
          : { kind: 'image', data: await resizeImage(f, 2000, 0.85) }; // 글자가 읽히도록 크게
        const prev = docs[type].reference;
        const head = (prev.trim() ? prev.trimEnd() + '\n\n' : '') + `[${f.name}]\n`;
        setLoading('extract'); setMessage({ type: 'info', text: `'${f.name}'의 글자를 읽는 중입니다…` });
        const text = await callApi({ mode: 'extract', file }, (acc) => patchDoc(type, { reference: head + acc }));
        patchDoc(type, { reference: head + text.trim() });
        setMessage({ type: 'info', text: `'${f.name}'의 글자를 옮겨 적었습니다. [판독 불가] 표시가 있으면 원문을 보고 고쳐 주세요.` });
        return;
      }

      const text = name.endsWith('.hwpx') ? await hwpxToText(await f.arrayBuffer()) : await readTextFile(f);
      setReference((prev) => (prev.trim() ? prev.trimEnd() + '\n\n' : '') + `[${f.name}]\n` + text);
      setMessage({ type: 'info', text: `참고 문서 '${f.name}'를 읽었습니다.` });
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setLoading((l) => (l === 'extract' ? '' : l));
    }
  }

  function importDraft(from) {
    const d = docs[from].draft.trim();
    if (!d) return;
    setReference((prev) => (prev.trim() ? prev.trimEnd() + '\n\n' : '') + `[이 앱에서 쓴 ${DOC_TYPES[from].label} 초안]\n` + d);
    setMessage({ type: 'info', text: `${DOC_TYPES[from].label} 초안을 참고 문서에 넣었습니다.` });
  }

  async function runFill() {
    if (!hwpx || !draft.trim()) return;
    const type = docType;
    setLoading('fill'); patchDoc(type, { fillReport: null }); setMessage(null);
    try {
      const raw = await callApi(
        {
          mode: 'fill',
          docType: type,
          projectName: maskPII(projectName).text,
          draft: maskPII(draft).text,
          memo: maskPII(memo).text,
          slotText: slotsToPromptText(hwpx.slots),
        },
        () => {}
      );
      const plan = parseJsonLoose(raw);
      const { blob, applied, skipped } = await fillHwpx(hwpx.buffer, plan);
      const filename = `${hwpx.name.replace(/\.hwpx$/i, '')}_${DOC_TYPES[type].label}_작성.hwpx`;
      downloadBlob(blob, filename);
      patchDoc(type, { fillReport: { applied, skipped, notes: Array.isArray(plan.notes) ? plan.notes : [], blob, filename } });
    } catch (e) {
      setMessage({ type: 'error', text: e.message });
    } finally { setLoading(''); }
  }

  async function copyDraft() {
    await navigator.clipboard.writeText(draft);
    setMessage({ type: 'info', text: '초안을 복사했습니다. 한글 문서에 붙여 넣으세요.' });
  }

  const stage = draft ? 3 : classification ? 2 : 1;
  function switchDoc(type) {
    setDocType(type); setSelection(null); setMessage(null);
  }
  const stageClass = (n) => (n === stage ? 'on' : n < stage ? 'done' : '');

  return (
    <>
    <Intro />
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand">
          <span className="brand-mark"><Sprout size={22} /></span>
          보고서 뚝딱!
        </div>
        <ol className="progress">
          <li className={stageClass(1)}>① 자료 입력</li>
          <li className={stageClass(2)}>② {T.step2}</li>
          <li className={stageClass(3)}>③ {T.label} 초안</li>
        </ol>
      </div>
    </header>
    <main>
      <nav className="doc-tabs" aria-label="문서 종류">
        {DOC_ORDER.map((k) => {
          const d = docs[k];
          const state = d.draft ? '초안 있음' : d.classification ? '정리 중' : d.memo ? '입력 중' : '';
          return (
            <button key={k} className={k === docType ? 'on' : ''} onClick={() => switchDoc(k)} aria-pressed={k === docType}>
              <span className="tab-icon" aria-hidden="true">{DOC_TYPES[k].icon}</span>
              {DOC_TYPES[k].label}
              {state && <span className="tab-state">{state}</span>}
            </button>
          );
        })}
      </nav>

      <div className="hero">
        <div>
          <h1>{T.hero[0]}</h1>
          <p>{T.hero[1]}<br />
            입력하지 않은 수치는 지어내지 않고 빈칸으로 남겨 둡니다.</p>
        </div>
        <HeroArt />
      </div>

      <section>
        <h2><span className="step">1</span>자료 입력</h2>
        <p className="section-desc">사업명·공고문·추진과제는 세 문서가 함께 쓰고, 참고 문서·양식·메모·초안은 문서마다 따로 보관됩니다. (새로고침하면 지워져요)</p>
        <label>접속 비밀번호</label>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />

        <label>사업명</label>
        <input type="text" value={projectName} onChange={(e) => setProjectName(e.target.value)}
          placeholder="예: 2026 디지털 선도학교 운영" />

        <label>공고문·운영 지침 요약<span className="hint">신청 자격, 필수 활동, 심사 기준, 예산 기준 등 (선택)</span></label>
        <textarea rows={3} value={guideline} onChange={(e) => setGuideline(e.target.value)}
          placeholder={'- 신청 자격: 1인 1기기 보급 완료교\n- 필수: 교원 연수 연 2회 이상, 수업 공개 1회\n- 심사 기준: 필요성 20, 계획 구체성 40, 추진 역량 20, 확산 20'} />

        <div className="ref-box">
          <label style={{ marginTop: 0 }}>📎 {T.refLabel}</label>
          <p className="section-desc">{T.refHint}</p>
          <textarea rows={5} value={reference} onChange={(e) => setReference(e.target.value)}
            placeholder="이전에 낸 문서 내용을 붙여 넣거나 파일을 올려 주세요. (한글 .hwpx · PDF · 사진 PNG/JPG · 텍스트 .txt)" />
          <div className="row" style={{ marginTop: 8 }}>
            <input className="file" type="file" accept=".hwpx,.hwp,.pdf,.txt,.md,.csv,image/*" onChange={onReferenceFile} style={{ marginTop: 0 }} disabled={!!loading} />
            {loading === 'extract' && <span className="hint">파일 글자 읽는 중…</span>}
            {T.refFrom.map((k) => docs[k].draft.trim() && (
              <button key={k} className="ghost small" onClick={() => importDraft(k)} disabled={!!loading}>
                {DOC_TYPES[k].icon} 이 앱의 {DOC_TYPES[k].label} 초안 가져오기
              </button>
            ))}
            {reference && <span className="hint">{reference.length.toLocaleString()}자</span>}
          </div>
        </div>

        <label>추진과제 목록<span className="hint">{T.tasksHint}{T.tasksRequired ? ' · 비워 두면 참고 문서의 과제를 씁니다' : ''}</span></label>
        <textarea rows={5} value={tasks} onChange={(e) => setTasks(e.target.value)}
          placeholder={'1. 교원 디지털 역량 강화\n2. AI 활용 수업 모델 개발\n3. 학부모·지역 연계 디지털 소양 교육'} />

        <label>{T.label} 양식<span className="hint">교육청 한글 양식(.hwpx)을 올리거나 목차를 붙여 넣으세요 (없으면 기본 목차)</span></label>
        {hwpx && (
          <div className="hwpx-badge">
            <span>📄 {hwpx.name}</span>
            <span className="hint">이 양식에 맞춰 초안을 쓰고, 3단계에서 양식 파일에 채워 넣습니다</span>
            <button className="ghost small" onClick={() => patchDoc(docType, { hwpx: null, template: '', fillReport: null })}>양식 빼기</button>
          </div>
        )}
        <textarea rows={6} value={template} onChange={(e) => setTemplate(e.target.value)}
          placeholder={T.templatePlaceholder} />
        <input className="file" type="file" accept=".hwpx,.hwp,.txt,.md" onChange={onTemplateFile} />

        {T.showPhotos && (<>
        <label>활동 사진·활동명<span className="hint">AI가 사진에서 확인되는 사실만 정리해 실적 메모로 만들어 줍니다</span></label>
        {activities.map((a, idx) => (
          <div key={a.id} className="activity">
            <div className="row" style={{ marginTop: 0 }}>
              <strong>활동 {idx + 1}</strong>
              {activities.length > 1 && (
                <button className="ghost small" onClick={() => setActivities((l) => l.filter((x) => x.id !== a.id))}>삭제</button>
              )}
            </div>
            <input type="text" value={a.name} onChange={(e) => updateActivity(a.id, { name: e.target.value })}
              placeholder="활동명 (예: 4학년 AI 활용 과학 수업 공개)" style={{ marginTop: 8 }} />
            <input type="text" value={a.note} onChange={(e) => updateActivity(a.id, { note: e.target.value })}
              placeholder="짧은 메모 (선택, 예: 6.12. 학부모 20명 참관)" style={{ marginTop: 6 }} />
            <input className="file" type="file" accept="image/*" multiple
              onChange={(e) => { addPhotos(a.id, e.target.files); e.target.value = ''; }} style={{ marginTop: 6 }} />
            {a.images.length > 0 && (
              <div className="thumbs">
                {a.images.map((src, k) => (
                  <div key={k} className="thumb">
                    <img src={src} alt={`활동 ${idx + 1} 사진 ${k + 1}`} />
                    <button onClick={() => updateActivity(a.id, { images: a.images.filter((_, j) => j !== k) })}>×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        <div className="row">
          <button className="ghost" onClick={() => setActivities((l) => [...l, newActivity()])} disabled={!!loading}>+ 활동 추가</button>
          <button onClick={runDescribe} disabled={!!loading}>
            {loading === 'describe' ? '사진 정리 중…' : 'AI로 실적 메모 만들기'}
          </button>
        </div>
        {activityOut && (
          <div className="activity-out">
            <div className="result">{activityOut}</div>
            <div className="row">
              <button onClick={appendToMemo} disabled={!!loading}>실적 메모에 추가</button>
              <button className="ghost" onClick={() => setActivityOut('')} disabled={!!loading}>버리기</button>
            </div>
          </div>
        )}
        </>)}

        <label>{T.memoLabel}<span className="hint">{T.memoHint}</span></label>
        <textarea rows={8} value={memo} onChange={(e) => setMemo(e.target.value)}
          placeholder={T.memoPlaceholder} />
        <input className="file" type="file" accept=".txt,.md,.csv" onChange={(e) => onFile(e, setMemo)} />

        <div className="row">
          <button onClick={runClassify} disabled={!!loading}>
            {loading === 'classify' ? '정리 중…' : T.classifyButton}
          </button>
        </div>
        {message && <div className={`notice ${message.type === 'error' ? 'error' : ''}`}>{message.text}</div>}
      </section>

      {classification && (
        <section>
          <h2><span className="step">2</span>{T.step2Title}</h2>
          {editClass ? (
            <textarea rows={16} value={classification} onChange={(e) => setClassification(e.target.value)} />
          ) : (
            <SimpleMarkdown text={classification} />
          )}
          <div className="row">
            <button className="ghost" onClick={() => setEditClass(!editClass)} disabled={!!loading}>
              {editClass ? '표로 보기' : `${T.step2} 직접 고치기`}
            </button>
            <button onClick={runDraft} disabled={!!loading}>
              {loading === 'draft' ? '초안 작성 중…' : T.draftButton}
            </button>
          </div>
        </section>
      )}

      {draft && (
        <section>
          <h2><span className="step">3</span>{T.label} 초안</h2>
          <textarea ref={draftRef} className="doc" value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onSelect={captureSelection} onMouseUp={captureSelection} onKeyUp={captureSelection} />
          <div className="row">
            <button className="ghost" onClick={copyDraft} disabled={!!loading}>전체 복사</button>
            <span className="hint">{draft.length.toLocaleString()}자 ({T.lengthHint})</span>
          </div>

          <div className="fill-box">
            <strong>한글 양식에 채워 넣기</strong>
            {hwpx ? (
              <>
                <p className="section-desc">초안 내용을 <b>{hwpx.name}</b>의 빈칸과 항목에 맞춰 넣은 .hwpx 파일을 내려받습니다. 원래 양식의 글꼴·표·쪽 설정은 그대로 둡니다.</p>
                <div className="row" style={{ marginTop: 8 }}>
                  <button onClick={runFill} disabled={!!loading}>
                    {loading === 'fill' ? '양식에 채우는 중…' : '양식에 채워서 내려받기 (.hwpx)'}
                  </button>
                  {fillReport && (
                    <button className="ghost" onClick={() => downloadBlob(fillReport.blob, fillReport.filename)}>다시 내려받기</button>
                  )}
                </div>
                {fillReport && (
                  <div className="notice">
                    {fillReport.applied}곳을 채웠습니다.
                    {fillReport.skipped.length > 0 && ` (찾지 못한 위치 ${fillReport.skipped.length}곳은 건너뜀)`}
                    {fillReport.notes.length > 0 && (
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                        {fillReport.notes.map((n, i) => <li key={i}>{n}</li>)}
                      </ul>
                    )}
                  </div>
                )}
              </>
            ) : (
              <p className="section-desc">1단계 '양식'에 교육청 한글 양식(.hwpx)을 올리면, 이 초안을 그 양식 파일에 채워서 내려받을 수 있습니다.</p>
            )}
          </div>

          <label>부분 다시 쓰기<span className="hint">초안에서 고칠 부분을 마우스로 드래그한 뒤 요청을 적으세요</span></label>
          {selection
            ? <div className="notice">선택됨: <mark>{selection.text.slice(0, 120)}{selection.text.length > 120 ? '…' : ''}</mark></div>
            : <div className="notice">선택된 부분이 없습니다.</div>}
          <input type="text" value={instruction} onChange={(e) => setInstruction(e.target.value)}
            placeholder="예: 정량 실적이 드러나게 / 더 간결하게 / 시사점을 구체적으로" style={{ marginTop: 8 }} />
          <div className="row">
            <button onClick={runRewrite} disabled={!selection || !!loading}>
              {loading === 'rewrite' ? '다시 쓰는 중…' : '선택 부분만 다시 쓰기'}
            </button>
          </div>
        </section>
      )}
      <p className="footer-note">실명·전화번호 등 개인정보는 전송 전에 가려집니다 · 입력 내용은 저장되지 않습니다</p>
    </main>
    </>
  );
}

function Sprout({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 21v-8" stroke="#47812c" strokeWidth="2" strokeLinecap="round" />
      <path d="M12 13c0-4-3-6-7-6 0 4 3 6 7 6z" fill="#8cc152" />
      <path d="M12 12c0-4 3-7 8-7 0 5-3 7-8 7z" fill="#b5d97a" />
    </svg>
  );
}

function HeroArt() {
  return (
    <svg width="150" height="110" viewBox="0 0 150 110" aria-hidden="true">
      <ellipse cx="75" cy="100" rx="62" ry="7" fill="#d9eabf" />
      <rect x="38" y="14" width="64" height="82" rx="10" fill="#fff" stroke="#c5d9a8" strokeWidth="2" />
      <rect x="50" y="28" width="30" height="5" rx="2.5" fill="#b5d97a" />
      <rect x="50" y="41" width="40" height="4" rx="2" fill="#e3f1cf" />
      <rect x="50" y="51" width="34" height="4" rx="2" fill="#e3f1cf" />
      <rect x="50" y="61" width="40" height="4" rx="2" fill="#e3f1cf" />
      <rect x="50" y="71" width="26" height="4" rx="2" fill="#e3f1cf" />
      <circle cx="44" cy="31" r="2.5" fill="#8cc152" />
      <path d="M118 96V74" stroke="#47812c" strokeWidth="3" strokeLinecap="round" />
      <path d="M118 76c0-9-7-14-16-14 0 9 7 14 16 14z" fill="#8cc152" />
      <path d="M118 72c0-10 7-16 18-16 0 11-7 16-18 16z" fill="#b5d97a" />
      <rect x="108" y="92" width="20" height="10" rx="3" fill="#f0e2a6" />
      <circle cx="26" cy="24" r="4" fill="#fff1a8" />
      <circle cx="134" cy="22" r="3" fill="#e3f1cf" />
      <circle cx="20" cy="70" r="3" fill="#e3f1cf" />
    </svg>
  );
}
