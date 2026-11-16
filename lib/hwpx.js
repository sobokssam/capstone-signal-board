// 한글 표준 문서(.hwpx) 읽기·채우기 — 브라우저에서 실행
// HWPX = zip 안에 Contents/section0.xml … (OWPML). 문단은 <hp:p>, 글자는 <hp:run><hp:t>.
import JSZip from 'jszip';

const HP = 'http://www.hancom.co.kr/hwpml/2011/paragraph';
const OBJECT_TAGS = ['tbl', 'pic', 'equation', 'ole', 'container', 'rect', 'ellipse', 'line', 'arc', 'polygon', 'curve', 'textart', 'chart'];

const isHP = (n, name) => n && n.nodeType === 1 && n.namespaceURI === HP && n.localName === name;

function closestP(node) {
  let n = node.parentNode;
  while (n && !isHP(n, 'p')) n = n.parentNode;
  return n;
}

function ownElements(p, name) {
  return Array.from(p.getElementsByTagNameNS(HP, name)).filter((el) => closestP(el) === p);
}

function ownText(p) {
  return ownElements(p, 't').map((t) => t.textContent).join('');
}

function hasObject(p) {
  return OBJECT_TAGS.some((tag) => ownElements(p, tag).length > 0);
}

function sectionNames(zip) {
  return Object.keys(zip.files)
    .filter((n) => /^Contents\/section\d+\.xml$/i.test(n))
    .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
}

function parseXml(xml, name) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(`${name} 문서 구조를 읽지 못했습니다.`);
  return doc;
}

// 문서 순서대로 모든 문단에 P1, P2 … 번호를 붙임 (읽기·채우기 모두 같은 규칙)
function indexParagraphs(docs) {
  const list = [];
  let n = 0;
  let tableNo = 0;
  for (const doc of docs) {
    const tableIndex = new Map();
    for (const tbl of Array.from(doc.getElementsByTagNameNS(HP, 'tbl'))) tableIndex.set(tbl, ++tableNo);
    for (const p of Array.from(doc.getElementsByTagNameNS(HP, 'p'))) {
      n++;
      let cell = null;
      let a = p.parentNode;
      while (a && !isHP(a, 'tc')) a = a.parentNode;
      if (a) {
        let tbl = a.parentNode;
        while (tbl && !isHP(tbl, 'tbl')) tbl = tbl.parentNode;
        const addr = Array.from(a.childNodes).find((c) => isHP(c, 'cellAddr'));
        cell = {
          table: tableIndex.get(tbl) || 0,
          row: addr ? Number(addr.getAttribute('rowAddr')) + 1 : 0,
          col: addr ? Number(addr.getAttribute('colAddr')) + 1 : 0,
        };
      }
      list.push({ id: `P${n}`, p, cell });
    }
  }
  return { list, tableCount: tableNo };
}

async function loadDocs(buffer) {
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('HWPX 파일을 열 수 없습니다. 한글에서 "다른 이름으로 저장 → 한글 표준 문서(*.hwpx)"로 저장한 파일인지 확인해 주세요.');
  }
  const names = sectionNames(zip);
  if (!names.length) throw new Error('HWPX 본문(Contents/section0.xml)을 찾지 못했습니다.');
  const docs = [];
  for (const name of names) docs.push(parseXml(await zip.file(name).async('string'), name));
  return { zip, names, docs };
}

/** 양식 읽기: 칸 목록(slots)과 미리보기용 개요 텍스트를 돌려줌 */
export async function parseHwpx(buffer) {
  const { docs } = await loadDocs(buffer);
  const { list, tableCount } = indexParagraphs(docs);
  const slots = list.map(({ id, p, cell }) => ({
    id,
    text: ownText(p).replace(/\s+/g, ' ').trim(),
    cell,
    fillable: !hasObject(p),
  }));

  const outline = [];
  for (const s of slots) {
    if (!s.text) continue;
    outline.push(s.cell ? `[표${s.cell.table} ${s.cell.row}행${s.cell.col}열] ${s.text}` : s.text);
  }
  return { slots, outline: outline.join('\n'), tableCount };
}

/** AI에게 보낼 칸 목록 텍스트 */
export function slotsToPromptText(slots) {
  return slots
    .map((s) => {
      const where = s.cell ? ` [표${s.cell.table} ${s.cell.row}행${s.cell.col}열]` : '';
      if (!s.fillable) return `${s.id}${where}: (표·그림 위치 — 채우지 말 것)`;
      const t = s.text.length > 200 ? s.text.slice(0, 200) + '…' : s.text;
      return `${s.id}${where}: ${t || '(빈칸)'}`;
    })
    .join('\n');
}

function textCharPr(p) {
  const t = ownElements(p, 't')[0];
  if (t && t.parentNode.getAttribute('charPrIDRef')) return t.parentNode.getAttribute('charPrIDRef');
  const run = Array.from(p.childNodes).find((c) => isHP(c, 'run'));
  return (run && run.getAttribute('charPrIDRef')) || '0';
}

function prefixOf(p) {
  return p.prefix ? p.prefix + ':' : '';
}

function makeRun(doc, prefix, charPr, text) {
  const run = doc.createElementNS(HP, `${prefix}run`);
  run.setAttribute('charPrIDRef', charPr);
  const t = doc.createElementNS(HP, `${prefix}t`);
  t.textContent = text.replace(/\t/g, ' ');
  run.appendChild(t);
  return run;
}

function dropLayoutCache(p) {
  // 줄 배치 캐시는 한글이 파일을 열 때 다시 계산함
  for (const c of Array.from(p.childNodes)) if (isHP(c, 'linesegarray')) p.removeChild(c);
}

function setParagraphText(p, text, charPr) {
  const doc = p.ownerDocument;
  for (const t of ownElements(p, 't')) t.parentNode.removeChild(t);
  // 글자가 빠져 비어 버린 run 정리 (구역 설정 등 다른 요소가 든 run은 유지)
  for (const r of Array.from(p.childNodes)) {
    if (isHP(r, 'run') && !Array.from(r.childNodes).some((c) => c.nodeType === 1)) p.removeChild(r);
  }
  dropLayoutCache(p);
  p.appendChild(makeRun(doc, prefixOf(p), charPr, text));
}

function newParagraphLike(src, text, charPr) {
  const doc = src.ownerDocument;
  const np = doc.createElementNS(HP, src.tagName);
  for (const attr of Array.from(src.attributes)) np.setAttribute(attr.name, attr.value);
  if (np.hasAttribute('pageBreak')) np.setAttribute('pageBreak', '0');
  if (np.hasAttribute('columnBreak')) np.setAttribute('columnBreak', '0');
  np.appendChild(makeRun(doc, prefixOf(src), charPr, text));
  return np;
}

const splitLines = (text) => String(text ?? '').replace(/\r/g, '').replace(/\n+$/, '').split('\n');

/**
 * 양식 채우기
 * fills:   [{ id, text }]                  — 그 문단(칸)의 글자를 바꿈. 여러 줄이면 같은 서식 문단을 아래에 추가
 * inserts: [{ after, text, styleFrom? }]   — after 문단 다음에 새 문단 추가 (서식은 styleFrom 문단을 따름)
 */
export async function fillHwpx(buffer, { fills = [], inserts = [] }) {
  const { zip, names, docs } = await loadDocs(buffer);
  const { list } = indexParagraphs(docs);
  const byId = new Map(list.map((x) => [x.id, x]));
  const charPrs = new Map(list.map((x) => [x.id, textCharPr(x.p)]));
  const lastNode = new Map();
  const skipped = [];
  let applied = 0;

  const insertAfter = (anchorId, styleId, lines) => {
    const anchor = byId.get(anchorId);
    const style = byId.get(styleId) || anchor;
    let ref = lastNode.get(anchorId) || anchor.p;
    for (const line of lines) {
      const np = newParagraphLike(style.p, line, charPrs.get(style.id));
      ref.parentNode.insertBefore(np, ref.nextSibling);
      ref = np;
    }
    lastNode.set(anchorId, ref);
  };

  for (const f of fills) {
    const target = byId.get(f.id);
    if (!target || hasObject(target.p)) { skipped.push(f.id); continue; }
    const [first, ...rest] = splitLines(f.text);
    setParagraphText(target.p, first, charPrs.get(f.id));
    if (rest.length) insertAfter(f.id, f.id, rest);
    applied++;
  }
  for (const ins of inserts) {
    const anchor = byId.get(ins.after);
    if (!anchor || !anchor.p.parentNode) { skipped.push(ins.after); continue; }
    const styleId = byId.has(ins.styleFrom) && !hasObject(byId.get(ins.styleFrom).p) ? ins.styleFrom : ins.after;
    insertAfter(ins.after, styleId, splitLines(ins.text));
    applied++;
  }

  // 새 zip 작성: mimetype은 맨 앞·무압축이어야 한글이 인식함
  const out = new JSZip();
  const opts = { createFolders: false };
  const mime = zip.file('mimetype');
  out.file('mimetype', mime ? await mime.async('string') : 'application/hwp+zip', { ...opts, compression: 'STORE' });
  const serializer = new XMLSerializer();
  const changed = new Map(
    names.map((n, i) => [
      n,
      '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>' +
        serializer.serializeToString(docs[i]).replace(/^<\?xml[^>]*\?>\s*/, ''),
    ])
  );
  const entries = [];
  zip.forEach((path, file) => entries.push([path, file]));
  for (const [path, file] of entries) {
    if (file.dir || path === 'mimetype') continue;
    const data = changed.has(path) ? changed.get(path) : await file.async('uint8array');
    out.file(path, data, { ...opts, compression: 'DEFLATE' });
  }
  const blob = await out.generateAsync({ type: 'blob', mimeType: 'application/hwp+zip' });
  return { blob, applied, skipped };
}

// 참고 문서용: 한글 문서의 글자만 줄 단위로 뽑기
export async function hwpxToText(buffer) {
  const { slots } = await parseHwpx(buffer);
  return slots.map((x) => x.text).filter((t) => t && t.trim()).join('\n');
}
