import './globals.css';

export const metadata = {
  title: '공모사업 결과 보고서 초안 도우미',
  description: '추진과제별 분류표와 개조식 결과 보고서 초안 작성',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
