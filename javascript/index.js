window.addEventListener('DOMContentLoaded', async function() {
    // 메뉴 주소, 학과 주소, 사용자가 저장한 설정을 한꺼번에 불러온다
    const [pages, majors, settings] = await Promise.all([
        fetch("../data/pages.json").then(response => response.json()),
        fetch("../data/major.json").then(response => response.json()),
        chrome.storage.sync.get(null)
    ]);

    document.documentElement.lang = getLanguage(settings);
    for (let i = 1; i <= defaultPages.length; i++) {
        createPageButton(document.getElementById(`menu-button-${i}`), i, pages, majors, settings);
    }
    if (settings.theme === 'Dark') {
        applyDarkTheme();
    }
});

function createPageButton(element, buttonIndex, pages, majors, settings) {
    let pageName = getPageName(buttonIndex, pages, settings);
    let page = pages[pageName];
    let language = getLanguage(settings);
    let url = getUrl(page, language);
    // 학과를 선택하지 않았다면 pages.json에 적힌 설정 페이지가 열린다
    if (pageName === "나의 학과" && majors[settings.major]) {
        url = getUrl(majors[settings.major], language);
    }
    setPageButtonElement(element, getName(page, language), url, page.image, settings.theme);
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
    document.getElementById("wordmarkImage").src = "../images/logo/wordmark_dark.svg";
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
