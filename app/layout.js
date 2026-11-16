import './globals.css';

export const metadata = {
  title: '보고서 뚝딱! — 공모사업 신청서·계획서·보고서 초안',
  description: '공모사업 신청서, 운영 계획서, 결과 보고서 개조식 초안 작성',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <head>
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
