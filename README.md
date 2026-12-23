# QuickKAIST

<img src="images/logo/logo.svg" alt="QuickKAIST 로고" width="96">

KAIST 학생들이 자주 쓰는 웹사이트를 한곳에 모은 크롬 확장 프로그램입니다.

> 개인이 만든 비공식 프로그램이며, KAIST가 제작하거나 보증하지 않습니다.

## 주요 기능

- **바로가기 버튼 16개(4x4)**: 포탈, KLMS, 메일, 도서관, OTL, 나의 학과, 식단, 셔틀버스, 아라, 학사일정, 학사공지, ERP, 생활관, 클리닉, 체육시설, Taxi
- **버튼 바꾸기**: 설정에서 칸마다 원하는 메뉴를 고를 수 있습니다. 기본 화면에 없는 KAIST 홈페이지도 넣을 수 있습니다.
- **나의 학과**: 학과를 선택하면 해당 학과 홈페이지로 바로 연결됩니다.
- **개강·종강 타이머**: KAIST 학사일정에 맞춰 봄학기와 가을학기의 개강·종강까지 남은 시간을 보여 줍니다.
- **라이트·다크 테마**

## 설치 방법

1. 이 페이지에서 **Code → Download ZIP**을 눌러 내려받고 압축을 풉니다.
2. 크롬 주소창에 `chrome://extensions`를 입력합니다.
3. 오른쪽 위의 **개발자 모드**를 켭니다.
4. **압축해제된 확장 프로그램을 로드합니다**를 누르고, `manifest.json`이 들어 있는 폴더를 선택합니다.

## 내용을 고치려면

| 파일 | 내용 |
|---|---|
| `data/pages.json` | 메뉴 이름, 주소, 아이콘 |
| `data/major.json` | 학과 이름과 홈페이지 주소 |
| `data/semesters.json` | 개강일과 종강일 ([KAIST 학사일정](https://www.kaist.ac.kr/kr/html/edu/03110101.html) 기준, 매년 추가 필요) |

## 원작자와 라이선스

이 프로젝트는 Jeongin Lee([@jil8885](https://github.com/jil8885))의 [QuickHanyang](https://github.com/jil8885/QuickHanyang)을 fork하여 수정한 것입니다. 원작은 [Creative Commons Attribution 3.0 Unported(CC BY 3.0)](https://creativecommons.org/licenses/by/3.0/) 라이선스로 공개되었습니다.

팝업에 표시되는 KAIST 로고(`images/logo/kaist_wordmark.png`)의 권리는 KAIST에 있으며, 위 라이선스에 포함되지 않습니다.

원작에서 바꾼 내용은 다음과 같습니다.

- 이름, 로고, 메뉴 아이콘 교체
- 메뉴와 학과 목록을 KAIST용으로 변경하고, JSON 파일에서 불러오도록 수정
- 타이머를 KAIST 학사일정에 맞추고 계산 오류 수정
- 설정 화면, 개인정보 처리방침, README 문구 수정
