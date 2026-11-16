// 브라우저에서 API로 보내기 전에 1차로 개인정보를 가린다.
// (정규식 기반이라 완벽하지 않음 — AI 쪽 프롬프트에서도 2차로 가명 처리)

const ROLE_WORDS = '교사|선생님|교감|교장|부장|주무관|실무사|강사|학생|학부모|어머니|아버지';

export function maskPII(text) {
  if (!text) return { text: '', count: 0 };
  let count = 0;
  let out = text;

  // 주민등록번호
  out = out.replace(/\b\d{6}\s?-\s?[1-4]\d{6}\b/g, () => { count++; return '[주민번호 삭제]'; });
  // 휴대전화·일반전화
  out = out.replace(/\b0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, () => { count++; return '[전화번호 삭제]'; });
  // 이메일
  out = out.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, () => { count++; return '[이메일 삭제]'; });

  // "홍길동 교사", "홍길동선생님" → "A교사"
  const nameMap = new Map();
  let next = 0;
  const re = new RegExp(`([가-힣]{2,4})\\s?(${ROLE_WORDS})`, 'g');
  out = out.replace(re, (m, name, role) => {
    // 흔한 일반 명사 오탐 방지
    if (/^(담임|전체|모든|해당|참여|우리|본교|각|학년|교과|전담|보건|영양|사서|상담)/.test(name)) return m;
    if (!nameMap.has(name)) {
      nameMap.set(name, String.fromCharCode(65 + (next % 26)) + (next >= 26 ? Math.floor(next / 26) : ''));
      next++;
    }
    count++;
    return `${nameMap.get(name)}${role}`;
  });

  return { text: out, count };
}
