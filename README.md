# 공모사업 문서 작성 에이전트

초등학교 선도학교·교육청 공모사업의 **교내 실적 취합 → 추진과제별 분류 → 결과 보고서 초안** 작성을 돕는 웹앱입니다.
Claude API를 사용하며, 목표는 문서 한 건당 작성 시간을 **10시간 → 2시간**으로 줄이는 것입니다.

## 기능

| 단계 | 기능 |
|---|---|
| 1 | 사업명·추진과제 목록·표준 양식 입력 (양식과 기호 체계 `Ⅰ. 1. 가. 1) 가) (1) (가) ①` 준수) |
| 2 | 교사 실적 메모·설문 결과 붙여 넣기 → 추진과제별 자동 분류 (애매한 실적은 **분류 보류**로 분리) |
| 3 | 분류표 확인·수정 (과제 이동, 내용 수정, 삭제, 직접 추가). **실적 없는 추진과제는 초안 작성 전에 먼저 경고** |
| 4 | 확인된 분류표로 `추진 내용 / 주요 실적(정성·정량) / 시사점 및 제언` 구조의 개조식 보고서 초안 생성 |
| 5 | 초안에서 드래그로 선택한 부분만 문맥을 유지해 다시 쓰기 |

- **개인정보**: 연락처·주민번호·이메일은 브라우저와 서버에서 정규식으로 삭제하고, 실명은 AI가 `A교사` 등으로 가명 처리합니다. 실적 원문은 브라우저에 저장하지 않고, 가명 처리된 분류표만 `localStorage`에 저장합니다.
- **사실 보존**: 입력되지 않은 수치·날짜·인원은 `확인 필요` / `수치 입력`으로 표시합니다.
- **제출 전 점검 목록**: `확인 필요` 위치, 과제 누락, 구어체 종결어미, 개인정보 패턴을 자동 점검합니다.
- **외부 자료**: 옵션을 켜면 OECD 등 공신력 있는 기관의 최신 자료를 검색해 `~에 따르면` 형태로 출처를 표기합니다.
- 한글(HWP) 파일을 직접 만들지는 않습니다. **클립보드 복사**로 한글 문서에 붙여 넣어 제출합니다.

## 실행 방법

```bash
npm install
cp .env.example .env     # .env 에 ANTHROPIC_API_KEY 입력
npm start                # http://localhost:3000
```

Node.js 18 이상이 필요합니다.

## GitHub에 올리기

`.env`는 `.gitignore`에 포함되어 있어 API 키는 올라가지 않습니다. (웹에서 파일을 끌어다 올릴 때는 `.env`, `node_modules`를 직접 제외하세요.)

```bash
git init
git add .
git commit -m "공모사업 문서 작성 에이전트 초기 버전"
git branch -M main
git remote add origin https://github.com/<계정>/<저장소>.git
git push -u origin main
```

## Vercel 배포

1. https://vercel.com 에 GitHub 계정으로 로그인
2. **Add New → Project** → 이 저장소 **Import** (앱이 저장소의 하위 폴더에 있으면 **Root Directory**를 그 폴더로 지정)
3. Framework Preset은 **Other** 그대로 두고, Build/Output 설정은 비워 둠
4. **Environment Variables**에 입력
   - `ANTHROPIC_API_KEY` : Anthropic API 키 (필수)
   - `ACCESS_CODE` : 접속 비밀번호 (외부 공개 시 필수 권장)
   - `CLAUDE_MODEL` : 모델 변경 시에만 (기본 `claude-sonnet-5-5`)
5. **Deploy** → 발급된 `https://○○.vercel.app` 주소로 접속
6. 이후 GitHub에 `push`하면 자동으로 다시 배포됨

참고
- 구조: `public/`은 정적 화면, `api/*.js`는 Vercel 서버리스 함수로 동작함. 로컬 `npm start`는 `server.js`가 같은 함수를 불러 씀.
- `vercel.json`에서 함수 최대 실행 시간을 300초로 지정함. 계정 플랜별 허용 한도는 Vercel 문서에서 확인하고, 초과 시 값을 낮추거나 실적을 나눠 입력할 것.
- 환경변수를 바꾼 뒤에는 **Redeploy**를 해야 반영됨.

## 구조

```
api/             Vercel 서버리스 함수 (classify · report · rewrite · health)
lib/prompts.js   시스템·단계별 프롬프트 (개인정보·어투·용어·출처 규칙)
lib/shared.js    공통 코드 (개인정보 마스킹, 접속 코드 확인, 스트리밍)
server.js        로컬 실행용 서버 (npm start)
public/          화면 (index.html, style.css, app.js)
vercel.json      함수 실행 시간 설정
.env.example     환경변수 예시
```

프롬프트 규칙(어투, 기호 체계, 분량, 심사 관점 등)은 `lib/prompts.js`에서 수정할 수 있습니다.

## 로드맵

- 신청서·계획서 초안 (화면에 "준비 중"으로 표시됨)
- 사진 분류
- 문서 파일(.hwpx/.docx) 저장 및 컴퓨터 폴더 연동
