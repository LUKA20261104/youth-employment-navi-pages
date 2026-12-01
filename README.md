# 청년 취업 Navi

KOSIS 청년 고용통계 대시보드와 인사혁신처 공공채용 공고 검색을 제공하는 GitHub Pages 프로젝트입니다.

## PC에서 배포하기

1. ZIP을 풀고 [GitHub Desktop](https://desktop.github.com/download/)에 로그인합니다.
2. GitHub Desktop에서 **File → New repository**를 선택합니다. 이름은 `youth-employment-navi-pages`로 입력하고 저장소를 생성합니다.
3. ZIP 안의 파일과 폴더를 새 저장소 폴더에 복사합니다. `package.json`과 `.github/workflows/pages.yml`이 저장소 최상위 기준으로 보여야 합니다.
4. GitHub Desktop의 Changes에서 커밋한 뒤 **Publish repository**를 클릭합니다. 무료 계정에서 Pages를 사용하려면 **Keep this code private** 체크를 해제해 공개로 발행합니다.
5. GitHub 웹에서 해당 저장소의 **Settings → Secrets and variables → Actions → New repository secret**을 엽니다. Name에 `PUBLIC_JOBS_SERVICE_KEY`, Secret에 공공데이터포털에서 발급한 일반 인증키(Decoding)를 입력합니다. 대화에 공유했던 키는 재발급 후 등록해 주세요. 키는 파일, 커밋 또는 워크플로 입력란에 붙여넣지 않습니다.
6. **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 설정합니다.
7. **Actions → Deploy Youth Employment Navi → Run workflow**를 열고 기본 브랜치에서 실행합니다. 배포가 성공하면 **Settings → Pages**의 **Visit site**를 클릭합니다.

`LUKA20261104` 계정에서 위 저장소 이름을 사용하면 주소는
`https://luka20261104.github.io/youth-employment-navi-pages/`입니다. 배포 성공 후 이 주소를 PC와 갤럭시 탭 Chrome에서 열 수 있습니다.

## 채용 데이터

[인사혁신처_공공취업정보 조회 서비스](https://www.data.go.kr/data/15156780/openapi.do)의
`GET https://apis.data.go.kr/1760000/PblJobService/getList`를 GitHub Actions에서 호출합니다.
`serviceKey`는 실행 중에만 사용합니다. `Pblanc_ty`, `Instt_se`는 공식 문서의 유형 및 기관 코드를 보내고, `Sort_order`에는 문서의 예시값 `1`을 보냅니다. `Begin_de`, `End_de`는 한국 시간 기준 최근 30일의 공고 등록일 범위입니다. 페이지당 10건, 공고 유형과 기관 구분 조합별 최대 50건을 수집합니다.

사이트는 수집 시각과 기간을 표시합니다. 검색 조건은 게시된 공고 목록에 적용됩니다.
공고를 갱신하려면 Actions에서 **Run workflow**를 다시 실행합니다.

API 요청이나 XML 검증에 실패하면 기존 배포를 교체하지 않습니다.
**Actions → 실행 기록 → Fetch and verify public job postings**에서 HTTP 상태와 처리 단계 오류를 확인할 수 있습니다.
사이트를 먼저 열어 KOSIS 분석을 이용하려면 **Run workflow**에서 **Fetch public job postings before deploying**을 해제하고 실행할 수 있습니다. 이 옵션은 이전에 게시한 채용 데이터도 빈 상태로 교체하므로 기존 공고를 유지하려면 켜 둡니다.

## 로컬 실행

Node.js 24와 Corepack을 사용합니다.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm test
corepack pnpm dev
corepack pnpm build
```

로컬 실행에서는 KOSIS 엑셀 업로드, 통계 분석, 그래프, 전년 동월 비교 및 CSV 다운로드를 사용할 수 있습니다.
