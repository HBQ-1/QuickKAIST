// 팝업(index.html)과 설정 화면(settings.html)이 함께 쓰는 코드

// 설정에서 바꾸지 않았을 때 보여 줄 기본 버튼 16개 (왼쪽 위부터 순서대로)
const defaultPages = [
    "포탈", "KLMS", "메일", "도서관",
    "OTL", "나의 학과", "식단", "셔틀버스",
    "아라", "학사일정", "학사공지", "ERP",
    "생활관", "클리닉", "체육시설", "Taxi"
];

// 해당 칸에 보여 줄 메뉴 이름을 찾는다
// 저장한 메뉴가 없거나 더 이상 없는 메뉴라면 기본 메뉴를 사용한다
function getPageName(buttonIndex, pages, settings) {
    let savedPage = settings[`Page${buttonIndex}`];
    return pages[savedPage] ? savedPage : defaultPages[buttonIndex - 1];
}
