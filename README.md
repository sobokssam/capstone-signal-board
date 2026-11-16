# 공모사업 결과 보고서 초안 도우미 (1단계)

사업명·추진과제·표준 양식·실적 메모를 넣으면
① 추진과제별 분류표(실적 없는 과제, 분류 보류 항목 포함) → ② 개조식 결과 보고서 초안 → ③ 지정 부분 다시 쓰기
순서로 작업하는 웹앱입니다.

## 구조
```
app/page.js               화면 (입력 → 분류표 → 초안 → 부분 다시 쓰기)
app/api/generate/route.js AI 호출 (API 키는 서버에만 보관)
lib/prompts.js            작성 원칙(기호 체계·문체·사실성·개인정보) ← 규칙을 바꾸려면 여기 수정
lib/pii.js                전송 전 개인정보 1차 가명 처리
```

## 배포 순서 (처음 한 번)

### 1) Anthropic API 키 발급
1. https://console.anthropic.com 가입 → Billing에서 결제 수단 등록(소액 충전)
2. API Keys → Create Key → `sk-ant-...` 값을 복사해 안전한 곳에 보관

### 2) GitHub에 올리기
1. https://github.com/new 에서 저장소 생성 (이름 예: `gongmo-report`, **Private** 권장)
2. 이 폴더에서 터미널 실행:
```bash
git init
git add .
git commit -m "first commit"
git branch -M main
git remote add origin https://github.com/<내아이디>/gongmo-report.git
git push -u origin main
```
> 터미널이 낯설면: 저장소 화면의 **"uploading an existing file"** 링크를 눌러 폴더 안 파일들을 드래그해도 됩니다. (`node_modules`, `.env.local`은 올리지 마세요)

### 3) Vercel 배포
1. https://vercel.com → GitHub 계정으로 로그인
2. **Add New → Project** → 방금 만든 저장소 **Import**
3. Framework는 자동으로 **Next.js** 선택됨
4. **Environment Variables**에 다음 두 개 추가
   - `ANTHROPIC_API_KEY` = 발급받은 키
   - `APP_PASSWORD` = 앱 접속 비밀번호 (주소가 공개되므로 꼭 설정)
5. **Deploy** → 1~2분 뒤 `https://gongmo-report-xxxx.vercel.app` 주소 발급

이후에는 GitHub에 코드를 올릴(push) 때마다 Vercel이 자동으로 다시 배포합니다.
환경변수를 바꾼 뒤에는 Vercel의 **Deployments → Redeploy**를 눌러야 반영됩니다.

## 내 컴퓨터에서 먼저 실행해 보기 (선택)
Node.js 20 이상 설치 후:
```bash
npm install
cp .env.example .env.local   # 값 채우기
npm run dev                  # http://localhost:3000
```

## 자주 생기는 문제
| 증상 | 해결 |
|---|---|
| 배포 시 `maxDuration` 관련 오류 | `app/api/generate/route.js`의 `maxDuration = 300`을 `60`으로 변경 |
| 초안이 중간에 끊김 | 위 시간 제한 때문일 수 있음. Vercel 프로젝트 Settings → Functions에서 Fluid Compute 켜기 |
| "비밀번호가 맞지 않습니다" | Vercel 환경변수 `APP_PASSWORD` 확인 후 Redeploy |
| AI 호출 오류 401 | API 키 오타 또는 결제 수단 미등록 |
| AI 호출 오류 404 (model) | 환경변수 `ANTHROPIC_MODEL`에 콘솔에서 확인한 모델명 지정 |

## 개인정보 처리
- 전송 직전 브라우저에서 주민번호·전화번호·이메일 삭제, "홍길동 교사" 형태의 이름을 "A교사"로 바꿉니다.
- 정규식 기반이라 모든 이름을 잡지는 못합니다. AI에도 가명 처리를 지시하지만, **실명은 처음부터 넣지 않는 것**이 가장 안전합니다.
- 입력 내용은 서버에 저장되지 않으며 AI 호출에만 사용됩니다.

## 사진·활동명으로 실적 메모 만들기
- 활동마다 활동명, 짧은 메모(선택), 사진(최대 8장)을 넣고 **AI로 실적 메모 만들기**를 누릅니다.
- AI는 사진에서 보이는 사실(활동 형태, 장소, 도구, 현수막·화면 글자)만 정리합니다. 인원·날짜·효과는 지어내지 않고 빈칸으로 남깁니다.
- 결과를 확인한 뒤 **실적 메모에 추가** → 빈칸 채우기 → 분류표 → 초안 순서로 진행합니다.
- 사진은 브라우저에서 1024px JPEG로 줄여 보내며, 이 과정에서 위치정보(EXIF)가 지워집니다. 아이폰 HEIC 사진은 JPG로 바꿔 올려 주세요.
- 학생 얼굴이 크게 나온 사진보다 현수막·활동지·전경 사진을 쓰는 것이 좋습니다. 사진은 서버에 저장되지 않고 AI 분석에만 쓰입니다.

## 한글 양식(.hwpx)에 채워 넣기
1. 교육청 양식이 .hwp라면 한글에서 **[파일] → [다른 이름으로 저장하기] → 파일 형식 "한글 표준 문서(*.hwpx)"** 로 저장합니다.
2. 1단계 '표준 양식'에 .hwpx를 올리면 양식 목차를 읽어 초안을 그 순서에 맞춰 씁니다.
3. 3단계에서 **양식에 채워서 내려받기**를 누르면 AI가 빈칸·자리표시(○○○, ※ 작성 요령 등) 위치를 골라 채운 `양식이름_작성.hwpx`가 내려받아집니다.
- 원본 양식의 글꼴·표·쪽 설정은 건드리지 않고 글자만 넣습니다. 제목·항목명·표 머리글은 바꾸지 않습니다.
- 성명·연락처·서명 칸은 비워 두고 '직접 입력 필요'로 알려 줍니다.
- 양식이 복잡하면(병합 셀이 많은 표, 글상자 안 칸 등) 일부 칸이 비거나 위치가 어긋날 수 있으니, 한글에서 열어 확인한 뒤 제출하세요.

## 2단계(신청서·계획서, 파일 저장) 확장 메모
- `lib/prompts.js`에 `mode: 'application'`, `mode: 'plan'` 추가
- 파일 저장: 초안을 .docx로 내려받기(`docx` 패키지) 또는 .hwpx 변환 검토
