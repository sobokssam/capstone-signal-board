// 로컬 실행용 서버 (npm start). Vercel 배포 시에는 사용되지 않고 api/ 폴더의 함수가 쓰임.
import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import health from './api/health.js';
import classify from './api/classify.js';
import report from './api/report.js';
import rewrite from './api/rewrite.js';
import plan from './api/plan.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.ANTHROPIC_API_KEY) {
  console.warn('⚠ ANTHROPIC_API_KEY 가 설정되지 않았습니다. .env 파일을 확인하세요.');
}

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', health);
app.post('/api/classify', classify);
app.post('/api/report', report);
app.post('/api/rewrite', rewrite);
app.post('/api/plan', plan);

app.listen(PORT, () => {
  console.log(`공모사업 문서 작성 에이전트 실행 중 → http://localhost:${PORT}`);
});
