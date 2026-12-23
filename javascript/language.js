// 팝업(index.html)과 설정 화면(settings.html)이 함께 쓰는 언어 관련 코드
// 화면 문구는 data/languages.json, 메뉴 이름과 설명은 data/pages.json에 있다

const languageNames = {ko: "한국어", en: "English", zh: "中文"};

function getLanguage(settings) {
    return languageNames[settings.language] ? settings.language : "ko";
}

// 해당 언어로 된 이름이 없으면 영어 이름을 사용한다 (예: 학과의 중국어 이름)
function getName(item, language) {
    return item.name[language] || item.name.en;
}

// 한국어가 아니면 영문 페이지를 연다. 확인된 영문 주소(urlEn)가 없으면 기본 주소를 사용한다
function getUrl(item, language) {
    return language !== "ko" && item.urlEn ? item.urlEn : item.url;
}

// 문구 안의 {이름} 자리에 값을 넣는다. 예: fillText("개강까지 {time}", {time: "3일"})
function fillText(text, values) {
    return text.replace(/\{(\w+)\}/g, (match, key) => values[key]);
}
