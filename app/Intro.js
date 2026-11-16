'use client';

import { useEffect, useState } from 'react';

// 처음 들어올 때 한 번: 망치가 쾅 → 보고서가 뚝딱 나타나는 인트로
// 같은 탭에서 다시 열면 생략, 화면을 누르면 바로 건너뜀, '동작 줄이기' 설정이면 표시하지 않음
const KEY = 'ttukttak-intro-seen';
const DURATION = 2700;

export default function Intro() {
  const [show, setShow] = useState(true);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let seen = false;
    try { seen = sessionStorage.getItem(KEY) === '1'; } catch {}
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (seen || reduce) { setShow(false); return; }
    try { sessionStorage.setItem(KEY, '1'); } catch {}
    const t = setTimeout(() => setShow(false), DURATION);
    return () => clearTimeout(t);
  }, []);

  function skip() {
    setLeaving(true);
    setTimeout(() => setShow(false), 250);
  }

  if (!show) return null;

  return (
    <div className={`intro ${leaving ? 'leaving' : ''}`} onClick={skip} role="presentation">
      <div className="intro-stage">
        <svg viewBox="0 0 260 220" width="260" height="220" aria-hidden="true">
          {/* 바닥 */}
          <ellipse className="intro-shadow" cx="130" cy="186" rx="92" ry="11" fill="#d9eabf" />

          {/* 보고서 */}
          <g className="intro-doc">
            <rect x="94" y="62" width="72" height="98" rx="10" fill="#fff" stroke="#8cc152" strokeWidth="3" />
            <rect className="intro-line l1" x="106" y="78" width="34" height="7" rx="3.5" fill="#8cc152" />
            <rect className="intro-line l2" x="106" y="96" width="48" height="5" rx="2.5" fill="#cfe5ac" />
            <rect className="intro-line l3" x="106" y="108" width="40" height="5" rx="2.5" fill="#cfe5ac" />
            <rect className="intro-line l4" x="106" y="120" width="48" height="5" rx="2.5" fill="#cfe5ac" />
            <rect className="intro-line l5" x="106" y="132" width="28" height="5" rx="2.5" fill="#cfe5ac" />
            <path className="intro-check" d="M136 140l6 6 11-13" fill="none" stroke="#47812c" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          </g>

          {/* 반짝이 */}
          <path className="intro-spark s1" d="M70 70l3 9 9 3-9 3-3 9-3-9-9-3 9-3z" fill="#f6d55c" />
          <path className="intro-spark s2" d="M196 56l2.5 7 7 2.5-7 2.5-2.5 7-2.5-7-7-2.5 7-2.5z" fill="#b5d97a" />
          <path className="intro-spark s3" d="M192 128l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill="#f6d55c" />
          <path className="intro-spark s4" d="M60 136l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#b5d97a" />

          {/* 쾅! 충격 */}
          <g className="intro-burst">
            <path d="M130 170l-10-22M146 172l12-18M114 178l-22-6M150 180l22-4M122 174l-20-16"
              stroke="#f6c343" strokeWidth="4" strokeLinecap="round" />
          </g>
          <text className="intro-bang" x="62" y="150" fontSize="26" fontWeight="900" fill="#e8742c">쾅!</text>

          {/* 망치 (손잡이 끝을 축으로 회전) */}
          <g className="intro-hammer">
            <rect x="150" y="161" width="82" height="10" rx="5" fill="#c98a4b" />
            <rect x="214" y="160" width="20" height="12" rx="5" fill="#a96d34" />
            <rect x="116" y="140" width="40" height="40" rx="8" fill="#47812c" />
            <rect x="116" y="140" width="40" height="10" rx="5" fill="#6aa83f" />
            <rect x="112" y="146" width="6" height="28" rx="3" fill="#3c6f24" />
            <rect x="154" y="146" width="6" height="28" rx="3" fill="#3c6f24" />
          </g>
        </svg>
        <div className="intro-title">보고서 뚝딱!</div>
        <div className="intro-sub">신청서 · 계획서 · 보고서, 초안부터 가볍게</div>
      </div>
      <span className="intro-skip">화면을 누르면 건너뜁니다</span>
    </div>
  );
}
