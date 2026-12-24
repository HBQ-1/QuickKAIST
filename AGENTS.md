# QuickKAIST 작업 안내 (AI agent용)

이 저장소에서 처음 작업하는 AI agent를 위한 인수인계 문서입니다. 사용자를 위한 소개는 [README.md](README.md)에 있습니다.

## 1. 프로젝트 한눈에 보기

- **무엇:** KAIST 학생들이 자주 쓰는 웹사이트를 4x4 버튼으로 모은 **비공식** 크롬 확장 프로그램
- **유래:** 한양대 ERICA용 [QuickHanyang](https://github.com/jil8885/QuickHanyang)(Jeongin Lee, CC BY 3.0)을 fork해 KAIST용으로 바꿈
- **목적:** 소유자가 GitHub의 fork, commit, push, 배포를 처음 익히는 연습이자, KAIST 학생에게 실제로 쓸모 있는 도구 만들기
- **기술:** Manifest V3, 순수 HTML·CSS·JavaScript. 빌드 과정과 외부 패키지가 없음
- **저장소:** https://github.com/HBQ-1/QuickKAIST (기본 브랜치 `master`)

## 2. 현재 상태

2026-12-24 기준입니다. 버전은 `manifest.json`, 최근 변경은 `git log`로 다시 확인하세요.

| 항목 | 상태 |
|---|---|
| 버전 | 1.1.1 |
| GitHub Releases | 1.1.1 공개 |
| 크롬 웹 스토어 | 1.1.1 제출, **검토 대기 중** |
| 아직 배포하지 않은 변경 | 설정 화면의 겹치는 메뉴 표시, 팝업 버튼의 확대 효과 (`master`에만 있음) |

**다음 할 일**

- 심사를 통과하면 소유자에게 스토어 링크를 받아 README의 설치 방법에 넣기
- 거절되면 메일에 적힌 사유부터 확인하기. 이름에 들어간 `KAIST`가 문제될 가능성이 있음
- 2028년 학사일정이 나오면 `data/semesters.json`에 추가하기 (지금은 2027년 가을학기까지 있음)

**확인되지 않은 것**

- 중국어와 영어 번역은 원어민이 검토하지 않음
- 메일, ERP처럼 로그인이 필요한 사이트는 로그인한 뒤의 화면을 확인하지 않음

상태가 바뀌면 이 표와 목록도 함께 고쳐 주세요.

## 3. 폴더 구조

| 위치 | 내용 |
|---|---|
| `manifest.json` | 확장 프로그램 이름, 버전, 아이콘, 권한(`storage`만 사용) |
| `html/index.html` | 툴바 아이콘을 누르면 나오는 팝업 |
| `html/settings.html` | 설정 화면. 버튼과 설명은 `settings.js`가 채움 |
| `javascript/language.js` | 언어 선택, 이름·주소 고르기 (팝업과 설정이 함께 사용) |
| `javascript/pages.js` | 기본 메뉴 16개의 순서 (팝업과 설정이 함께 사용) |
| `javascript/index.js` | 팝업 버튼과 다크 모드 |
| `javascript/settings.js` | 설정 화면 전체 |
| `javascript/timer.js` | 개강·종강 타이머 |
| `data/pages.json` | 메뉴 17개의 주소, 아이콘, 이름, 설명 |
| `data/major.json` | 학과 45곳의 이름과 주소 |
| `data/languages.json` | 화면 문구의 한국어(`ko`)·영어(`en`)·중국어(`zh`) 번역 |
| `data/semesters.json` | 개강일과 종강일 |
| `images/` | 직접 그린 로고와 메뉴 아이콘 |
| `tests/extension-test.js` | 자동 시험 |
| `release/` | 배포용 ZIP과 스토어 등록 자료. **git에 올리지 않으므로** 새로 clone하면 없음 |

사용자가 고른 값은 `chrome.storage.sync`에 저장합니다.

| 키 | 값 |
|---|---|
| `language` | `ko`(기본), `en`, `zh` |
| `theme` | `Light`(기본), `Dark` |
| `major` | `major.json`의 키 (한국어 학과 이름) |
| `Page1` ~ `Page16` | `pages.json`의 키 (한국어 메뉴 이름) |

## 4. 깨지기 쉬운 규칙

1. **`pages.json`과 `major.json`의 키(한국어 이름)를 바꾸지 마세요.** 사용자의 저장값이 이 이름을 가리킵니다. 화면에 보이는 이름만 바꾸려면 `name.ko`를 고칩니다.
2. **`"나의 학과"`는 특별한 메뉴입니다.** `index.js`에서 이 이름을 직접 비교해 학과 주소로 바꿉니다.
3. **`manifest.json`의 경로 앞에 `./`를 붙이지 마세요.** 크롬에서는 작동하지만 스토어 업로드가 "아이콘 파일이 없습니다"라며 거부됩니다.
4. **팝업 높이는 600px 이하여야 합니다.** 크롬의 한계이며, 지금은 554~558px입니다.
5. **화면 문구를 코드에 직접 쓰지 마세요.** `languages.json`에 세 언어를 모두 넣고 불러옵니다.
6. **권한을 함부로 늘리지 마세요.** 지금은 `storage`만 씁니다. 늘리면 스토어 심사 설명과 개인정보 처리방침도 바뀌어야 합니다.
7. **개인정보 처리방침은 두 곳에 있습니다.** `PRIVACY.md`와 `html/privacy.html`을 함께 고치세요.

## 5. 이미 내린 결정

이유 없이 되돌리지 마세요. 바꾸는 편이 낫다고 판단되면 소유자에게 먼저 물어보세요.

| 결정 | 이유 |
|---|---|
| KAIST 공식 로고를 쓰지 않고 직접 그린 로고 사용 | 등록 상표이고 사용 허락이 확인되지 않음 |
| README와 팝업에 원작자 표시, "비공식" 안내 유지 | CC BY 3.0의 조건이며, KAIST 공식 프로그램으로 오해받지 않기 위함 |
| 한국어가 아니면 영문 사이트(`urlEn`)로 연결 | KAIST 대표 홈페이지에 중국어판이 없음. 확인된 영문 주소가 없으면 `url`을 사용 |
| 중국어 화면에서 학과 이름은 영어로 표시 | 공식 중국어 이름을 확인하지 못함 |

자동 로그인이나 2단계 인증 자동 처리는 추가하지 않기를 권합니다. 계정 정보를 다루게 되고, 이미 그런 확장 프로그램이 따로 있습니다. (소유자가 정한 것은 아닌 권장 사항)

## 6. 자주 하는 작업

### 메뉴 추가

1. 주소가 실제로 열리는지 확인합니다. 영문 주소는 확인된 것만 `urlEn`에 넣습니다.
2. `images/menu/`에 다른 아이콘과 같은 모양의 SVG를 추가합니다.
3. `data/pages.json`에 `url`, `image`, `name`, `description`을 세 언어로 넣습니다. 설정 화면에는 자동으로 나타납니다.
4. README의 메뉴 설명 표에도 같은 문구로 한 줄 추가합니다.

기본 화면에 넣으려면 `pages.js`의 `defaultPages`에서 다른 메뉴와 바꿉니다. 칸 수 자체를 바꾸려면 `index.html`의 버튼 수, 시험의 `slotCount`, 팝업 높이도 함께 맞춰야 합니다.

### 학과 추가

`data/major.json`에 `url`, `name.ko`, `name.en`을 넣고, 확인된 영문 주소가 있으면 `urlEn`도 넣습니다.

### 학사일정 추가

[KAIST 학사일정](https://www.kaist.ac.kr/kr/html/edu/03110101.html)에서 날짜를 확인해 `data/semesters.json`에 날짜순으로 추가합니다. 추측한 날짜는 넣지 않습니다.

## 7. 시험

Node.js와 크롬이 필요하고, 설치할 패키지는 없습니다. 약 10초 걸립니다.

```
node tests/extension-test.js
```

임시 크롬 프로필에 확장 프로그램을 실제로 설치해 세 언어, 라이트·다크, 글자 넘침, 버튼 주소, 저장값, 겹치는 메뉴 표시, 버튼 확대 효과를 확인합니다. 크롬 세 개를 동시에 실행하므로 결과가 섞여서 나옵니다. 마지막에 `모두 통과`가 나와야 합니다. 화면을 바꿨다면 `tests/output/`의 사진도 직접 보세요.

외부 사이트가 실제로 열리는지는 시험하지 않으므로, 주소를 바꿨다면 따로 확인해야 합니다.

소유자의 크롬에서 보려면 `chrome://extensions`에서 QuickKAIST의 새로고침(↻)을 누르고, 열려 있던 설정 탭을 다시 열어야 합니다.

## 8. 새 버전 배포

소유자가 배포를 요청했을 때만 합니다. 심사가 진행 중이면 새 버전을 스토어에 올려도 되는지 먼저 물어보세요.

1. `manifest.json`의 `version`을 올립니다.
2. 시험을 통과한 뒤 commit하고 push합니다.
3. ZIP을 만듭니다(`1.1.2`는 예시). 시험과 AI용 문서는 넣지 않습니다.

   ```
   mkdir -p release
   git archive --format=zip -o release/QuickKAIST-1.1.2.zip HEAD manifest.json css data html images javascript README.md PRIVACY.md
   ```

4. ZIP을 빈 폴더에 풀고 `node tests/extension-test.js <푼 폴더>`로 다시 시험합니다.
5. GitHub Release를 `v1.1.2` 형식의 태그로 만들고 ZIP을 첨부합니다. 설명은 이전 Release의 형식을 따릅니다.
6. 스토어 업로드와 제출은 소유자가 직접 합니다. 올릴 파일의 위치와 붙여넣을 문구를 준비해 주세요.

## 9. 소유자와 일하는 방식

- **한국어로, 초보자도 이해할 수 있게** 한 단계씩 설명합니다. Git과 GitHub을 배우는 중이므로 무엇을 왜 했는지도 짧게 알려 주세요.
- **시험을 통과한 변경은 agent가 직접 commit하고 `master`에 push**한 뒤, 무엇을 올렸는지 알립니다. 소유자가 올리지 말라고 하면 commit하지 않고 둡니다.
- 강제 push, 기록 수정, 원본 저장소(`jil8885/QuickHanyang`)로 보내는 PR은 **먼저 허락을 받습니다.**
- commit 메시지는 한국어로 쓰고 `feat:`, `fix:`, `docs:`, `chore:` 중 하나로 시작합니다.
- 로그인, 결제, 약관 동의, 스토어 제출은 소유자가 직접 합니다.
- 이 저장소는 **공개**되어 있습니다. 실명, 이메일, 개인 PC 경로, 비밀번호나 토큰을 파일과 commit에 넣지 마세요. commit 작성자는 GitHub의 `noreply` 주소를 씁니다.
- 확인하지 못한 내용은 확인하지 못했다고 말합니다.

## 10. 작업을 시작할 때

1. `git status`와 `git log --oneline -5`로 현재 상태를 봅니다.
2. `git pull`로 최신 내용을 받습니다. 저장하지 않은 변경이 있으면 먼저 소유자에게 묻습니다.
3. 시험을 한 번 돌려 시작 전 상태가 정상인지 확인합니다.
4. 고치고, 시험하고, 결과를 알립니다.
