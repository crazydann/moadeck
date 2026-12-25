# 모아덱 Firebase 연결

현재 GitHub Pages는 `gh-pages` 브랜치 루트를 배포합니다. [사이트](https://crazydann.github.io/moadeck/)에 ‘체험판’이 표시되면 브라우저 단독 저장 모드입니다. [설정 화면](https://crazydann.github.io/moadeck/setup.html)에서 연결 상태와 복사할 규칙을 확인할 수 있습니다.

운영용 빌드는 페이지를 열 때 Firebase 인증에 `crazydann.github.io`가 등록되어 있는지 확인합니다. 등록된 경우 공개 글 한 건의 작성 시각만 요청해 조회 가능 여부를 확인합니다. 확인이 실패하면 체험판 안내를 표시합니다. 콘솔 설정이나 연결 오류를 해결한 뒤 페이지를 새로고침하면 공동 피드를 엽니다. 실제 Google 및 이메일 로그인 허용 여부와 게시한 보안 규칙의 내용은 관리자가 콘솔에서 별도로 확인해야 합니다.

기존 글은 [체험판 전용 주소](https://crazydann.github.io/moadeck/?trial=1)에서 같은 브라우저로 다시 볼 수 있습니다. 이 경로와 공개 설정을 생략한 정적 빌드는 Firebase에 요청을 보내지 않습니다.

## 1. 모아덱 전용 프로젝트 만들기

1. [Firebase 콘솔](https://console.firebase.google.com/)에서 프로젝트를 새로 만듭니다. 무료 Spark 요금제를 유지하고 결제 계정 연결과 Analytics는 건너뜁니다.
2. 프로젝트 설정에서 웹 앱을 등록합니다. GitHub Pages를 사용하므로 Firebase Hosting은 필요 없습니다.
3. Authentication → 로그인 방법에서 Google과 이메일/비밀번호를 활성화합니다. 이메일 링크 로그인은 필요 없습니다. 지원 이메일을 선택하고 설정 → 승인된 도메인에 `crazydann.github.io` 를 추가합니다. 주소 뒤에 `/moadeck/`은 붙이지 않습니다.
4. Firestore Database에서 Standard, 기본 데이터베이스 `(default)`, 프로덕션 모드를 선택합니다. 한국 중심이라면 서울(`asia-northeast3`)이 적합합니다. 위치는 나중에 바꾸기 어렵습니다.

다른 서비스의 Firebase 프로젝트나 규칙을 재사용하지 마세요. 이 저장소의 규칙은 모아덱 외 경로를 차단합니다.

## 2. 규칙과 색인 설정

**콘솔에서 설정하기**

- Firestore Database → 규칙에서 [firestore.rules](firestore.rules)의 전체 내용을 새 프로젝트에 게시합니다. 누구나 쓰기를 허용하는 테스트 모드는 사용하지 마세요.
- 색인 → 복합 색인에서 컬렉션 ID를 `posts`, 쿼리 범위를 컬렉션으로 설정하고 아래 두 색인을 만듭니다. 색인 누락 오류가 발생하면 공개 글 50개까지는 브라우저에서 정렬합니다. 공개 글이 51개 이상이면 색인 없이 최신순과 최근 댓글순을 보장할 수 없어 설정 안내를 표시합니다. 초기에 두 색인을 미리 만들어 두면 읽기 횟수도 줄일 수 있습니다.

| 색인 | 필드 순서와 방향 |
|---|---|
| 최신순 | deleted 오름차순 → createdAt 내림차순 |
| 최근 댓글순 | deleted 오름차순 → lastCommentAt 내림차순 → createdAt 내림차순 |

**CLI로 설정하기**

위의 규칙과 색인 설정을 CLI로 대신할 수도 있습니다. 모아덱 전용 프로젝트 ID인지 확인하세요. 아래 명령은 해당 프로젝트의 규칙을 교체합니다.

```sh
cd community/firebase
npx firebase-tools@16.0.1 login
npx firebase-tools@16.0.1 deploy --only firestore:rules,firestore:indexes --project moadeck-82064
```

## 3. 웹 앱 연결

프로젝트 설정 → 일반 → 내 앱 → 웹 앱의 SDK 설정에서 공개 항목 네 개만 복사해 저장소 밖의 `firebase-config.json` 파일에 저장합니다. 이 파일은 웹 앱을 식별하는 용도입니다. 서비스 계정 JSON, 비공개 키, 액세스 토큰은 사용하지 않습니다.

```json
{
  "projectId": "프로젝트 ID",
  "apiKey": "웹 API 키",
  "authDomain": "프로젝트ID.firebaseapp.com",
  "appId": "웹 앱 ID"
}
```

저장소 루트에서 다음 명령을 실행합니다. Node.js 24가 필요합니다.

기본 빌드는 분석을 끕니다. 운영용은 빌드 환경 변수 `MOA_BROWSER_KEY`에 moadeck_MK의 공개 수집 키를 지정합니다. 키는 브라우저에 공개되므로 Secret Key는 사용하지 마세요. [측정 범위](../analytics/README.md)

```sh
npm ci --prefix community/firebase
node community/pages/build.js ../moadeck-web ../firebase-config.json
```

결과물인 `../moadeck-web`의 내용만 `gh-pages` 브랜치 루트에 배포합니다. 운영 배포 직후에는 별도 브라우저 두 개에서 Google 계정별 닉네임 설정, 공개 글과 댓글 조회, 본인만 수정 가능한지 확인합니다. 이메일 회원가입 → 인증 메일 확인 → 원래 탭에서 인증 완료 확인 → 닉네임 등록도 테스트합니다. 인증 전에는 쓰기가 차단되어야 합니다. 변경한 firestore.rules를 함께 게시하세요. 기존 체험판의 글은 운영 DB에 자동으로 복사되지 않습니다.

## 4. 로컬 자동 검사

Node.js 24, Java 25 이상, Python Playwright와 Chromium이 필요합니다. 저장소 루트에서 아래 명령을 실행합니다. 인증과 DB는 루프백 주소의 Firebase 에뮬레이터만 사용합니다. GitHub Actions에서도 실행합니다.

```sh
cd community/firebase
npm ci
python ../checks/pages_setup.py
node --test test/feed.mjs
npx firebase-tools@16.0.1 emulators:exec --only auth,firestore --project demo-moadeck 'npm test && python ../checks/firestore_ui.py'
```

## 운영 범위

- Google 로그인 또는 이메일 인증 후 정한 공개 닉네임, Firebase 사용자 식별자, 게시글과 댓글은 공개됩니다. Google 프로필의 이름이나 이메일을 공개 문서에 기록하지 않습니다. 로그인 상태는 현재 탭의 세션에서만 유지합니다. 저장함은 해당 사용자에게만 보입니다.
- 비공개 정보와 인증 키를 글에 입력하지 마세요. 같은 GitHub Pages 호스트의 다른 프로젝트는 브라우저 저장소를 공유합니다. 같은 호스트에는 신뢰하는 코드만 배포하세요.
- 삭제된 글은 DB에 보존하며 일반 사용자에게는 숨깁니다. 개인정보 처리방침, 탈퇴와 데이터 삭제 절차 및 신고 대응은 별도로 마련해야 합니다.
- 초기 소규모 피드에 맞춘 구조입니다. 부분 문자열 검색 시 공개 글을 읽어 브라우저에서 필터링합니다. 데이터가 늘면 Firestore 읽기 사용량을 확인하고 검색 방식과 스팸 방지 정책을 검토하세요. 무료 한도가 소진되면 이용이 제한될 수 있습니다.

### 조회수와 인기순

공개 글 상세 화면을 열면 로그인한 작성자를 제외하고 조회수를 1 올립니다. 목록, 편집 화면, 동일 브라우저의 30분 이내 재방문은 제외합니다. 비회원도 집계하며 Amplitude에는 전송하지 않습니다. 글마다 마지막 조회 시각을 브라우저에 저장합니다. 저장소가 차단되면 현재 페이지의 메모리에서만 중복을 거릅니다. Firestore 규칙은 활성 글의 조회수만 요청당 1 증가하도록 제한합니다. 별도 클라이언트의 반복 요청이나 로그아웃한 작성자를 구별하지 못하므로 고유 방문자 지표로 사용하지 마세요.

기존 글은 0부터 시작합니다. 인기순은 조회수 필드가 없는 글까지 포함하기 위해 전체 공개 글을 읽어 누적 조회수 내림차순, 동점은 최신순으로 정렬합니다. 글이 많아지면 조회수 필드가 없는 글에만 0을 채우고 복합 색인을 추가해 서버 정렬로 전환하세요. 조회수 기록이 거부되더라도 읽기는 유지됩니다. 배포 시 Firestore 규칙을 함께 게시하세요.
