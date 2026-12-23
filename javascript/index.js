// 설정에서 바꾸지 않았을 때 보여 줄 기본 버튼 9개 (왼쪽 위부터 순서대로)
const defaultPages = ["포탈", "KLMS", "메일", "도서관", "OTL", "나의 학과", "식단", "셔틀버스", "아라"];

window.addEventListener('DOMContentLoaded', async function() {
    // 메뉴 주소, 학과 주소, 사용자가 저장한 설정을 한꺼번에 불러온다
    const [pages, majors, settings] = await Promise.all([
        fetch("../data/pages.json").then(response => response.json()),
        fetch("../data/major.json").then(response => response.json()),
        chrome.storage.sync.get(null)
    ]);

    for (let i = 1; i <= 9; i++) {
        createPageButton(document.getElementById(`menu-button-${i}`), i, pages, majors, settings);
    }
    if (settings.theme === 'Dark') {
        applyDarkTheme();
    }
});

function createPageButton(element, buttonIndex, pages, majors, settings) {
    // 저장한 메뉴가 없거나 더 이상 없는 메뉴라면 기본 메뉴를 사용한다
    let pageName = settings[`Page${buttonIndex}`];
    if (!pages[pageName]) {
        pageName = defaultPages[buttonIndex - 1];
    }

    let page = pages[pageName];
    let url = page.url;
    // 학과를 선택하지 않았다면 pages.json에 적힌 설정 페이지가 열린다
    if (pageName === "나의 학과" && majors[settings.major]) {
        url = majors[settings.major];
    }
    setPageButtonElement(element, pageName, url, page.image, settings.theme);
}

function setPageButtonElement(element, linkName, url, image, theme) {
    let buttonImage = document.createElement("img");
    let buttonLabel = document.createElement("p");
    buttonImage.src = image;
    buttonLabel.textContent = linkName;
    if (theme === 'Dark') {
        buttonLabel.style.color = "#ffffff";
    }
    element.appendChild(buttonImage);
    element.appendChild(buttonLabel);
    element.addEventListener('click', function() {
        window.open(url);
    });
}

function applyDarkTheme() {
    document.body.style.backgroundColor = '#1e1e1e';
    document.getElementById("settingsButtonImage").style.filter = "invert(100%)";
    document.getElementById("repositoryButtonImage").style.filter = "invert(100%)";
    document.getElementById("semester-timer").style.filter = "invert(100%)";
    document.getElementsByClassName("grid-container")[0].style.backgroundColor = "#1e1e1e";

    let buttons = document.getElementsByClassName("menu-button");
    for (let i = 0; i < buttons.length; i++) {
        buttons[i].style.borderColor = "#7f7f7f";
        buttons[i].style.boxShadow = "none";
        // 마우스를 올리면 버튼 테두리를 밝게 바꾼다
        buttons[i].onmouseover = function() {
            buttons[i].style.borderColor = "#ffffff";
        }
        buttons[i].onmouseout = function() {
            buttons[i].style.borderColor = "#7f7f7f";
        }
    }

    let footer = document.getElementsByClassName("footer")[0];
    footer.style.color = "#ffffff";
    footer.querySelectorAll("a").forEach(link => link.style.color = "#ffffff");
}
