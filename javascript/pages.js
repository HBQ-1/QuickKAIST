// 팝업(index.html)과 설정 화면(settings.html)이 함께 쓰는 코드

// 설정에서 바꾸지 않았을 때 보여 줄 기본 버튼 16개 (왼쪽 위부터 순서대로)
const defaultPages = [
    "포탈", "KLMS", "메일", "도서관",
    "OTL", "나의 학과", "식단", "셔틀버스",
    "아라", "학사일정", "학사공지", "ERP",
    "생활관", "클리닉", "체육시설", "Taxi"
];

// 내 링크에서 아이콘을 고르지 않았을 때 쓰는 Q 로고
const defaultLinkImage = "../images/logo/logo_q.png";

// 내 링크는 "link-만든 시각"이라는 이름으로 하나씩 저장한다. 이름순으로 늘어놓으면 만든 순서가 된다
function getLinkKeys(settings) {
    return Object.keys(settings).filter(key => key.startsWith("link-")).sort();
}

// 직접 올린 이미지는 링크와 따로 "linkIcon-만든 시각"에 저장한다
function getLinkImageKey(linkKey) {
    return linkKey.replace("link-", "linkIcon-");
}

// icon은 "Q", "upload"(직접 올린 이미지), 또는 아이콘을 빌려 쓸 메뉴의 이름이다
function getLinkImage(icon, uploadedImage, pages) {
    if (icon === "upload" && uploadedImage) {
        return uploadedImage;
    }
    return pages[icon] ? pages[icon].image : defaultLinkImage;
}

// 기본 메뉴 뒤에 내 링크를 메뉴와 같은 모양으로 붙인다
function addMyLinks(pages, settings) {
    const allPages = {...pages};
    getLinkKeys(settings).forEach(function(key) {
        const {name, url, icon} = settings[key];
        allPages[key] = {url: url, image: getLinkImage(icon, settings[getLinkImageKey(key)], pages), name: {en: name}};
    });
    return allPages;
}

// 해당 칸에 보여 줄 메뉴 이름을 찾는다
// 저장한 메뉴가 없거나 더 이상 없는 메뉴라면 기본 메뉴를 사용한다
function getPageName(buttonIndex, pages, settings) {
    let savedPage = settings[`Page${buttonIndex}`];
    return pages[savedPage] ? savedPage : defaultPages[buttonIndex - 1];
}
