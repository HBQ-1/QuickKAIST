window.addEventListener('DOMContentLoaded', async function() {
    // 메뉴 주소, 학과 주소, 화면 문구, 사용자가 저장한 설정과 배경 사진을 한꺼번에 불러온다
    const [menus, majors, languages, settings, background] = await Promise.all([
        fetch("../data/pages.json").then(response => response.json()),
        fetch("../data/major.json").then(response => response.json()),
        fetch("../data/languages.json").then(response => response.json()),
        chrome.storage.sync.get(null),
        getBackground()
    ]);
    const pages = addMyLinks(menus, settings);
    const language = getLanguage(settings);
    const gridSize = getGridSize(settings);

    document.documentElement.lang = language;
    const buttons = createButtons(gridSize);
    getShownPages(pages, settings).forEach(function(pageName, index) {
        if (pageName) {
            createPageButton(buttons[index], pageName, pages, majors, settings);
        } else {
            // 빈 칸을 누르면 메뉴를 고를 수 있게 설정 화면을 연다
            setPageButtonElement(buttons[index], languages[language].addPage, "./settings.html", "../images/menu/add.svg", settings.theme);
        }
    });
    if (settings.theme === 'Dark') {
        applyDarkTheme();
    }
    if (background) {
        showBackground(background);
    }
    enableSelection(buttons, gridSize);
});

// index.html에는 4x4만큼의 버튼이 미리 있어서, 4x4는 팝업이 열릴 때 크기가 바뀌지 않는다. 다른 배열은 버튼 수를 맞춘다
function createButtons(gridSize) {
    document.body.className = `grid-${gridSize}`;
    const container = document.querySelector(".grid-container");
    while (container.children.length > gridSize ** 2) {
        container.lastElementChild.remove();
    }
    while (container.children.length < gridSize ** 2) {
        let button = document.createElement("a");
        button.className = "menu-button";
        button.id = `menu-button-${container.children.length + 1}`;
        button.target = "_blank";
        container.appendChild(button);
    }
    return [...container.children];
}

// 버튼 하나를 골라 표시해 두고, 방향키나 마우스로 옮긴다
// 버튼은 링크이므로 Enter를 누르면 따로 처리하지 않아도 그 사이트가 열린다
function enableSelection(buttons, gridSize) {
    // 가운데 버튼에서 시작한다. 한가운데가 없는 4x4는 왼쪽에서 두 번째, 위에서 두 번째 버튼이다
    const center = Math.ceil(gridSize / 2) - 1;
    const startButton = buttons[center * gridSize + center];
    startButton.focus();

    const directions = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
    document.addEventListener("keydown", function(event) {
        const direction = directions[event.key];
        if (!direction || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) {
            return;
        }
        event.preventDefault();
        const index = buttons.indexOf(document.activeElement);
        if (index < 0) {
            startButton.focus();
            return;
        }
        // 끝에 있는 버튼에서는 더 움직이지 않는다
        const column = index % gridSize + direction[0];
        const row = Math.floor(index / gridSize) + direction[1];
        if (column >= 0 && column < gridSize && row >= 0 && row < gridSize) {
            buttons[row * gridSize + column].focus();
        }
    });

    // 팝업이 가만히 있는 마우스 밑에서 열리면 움직인 거리가 0이다. 이때는 표시를 옮기지 않는다
    document.addEventListener("mousemove", function(event) {
        const button = event.target.closest(".menu-button");
        if (button && (event.movementX || event.movementY)) {
            button.focus();
        }
    });
}

function createPageButton(element, pageName, pages, majors, settings) {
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
    element.href = url;
}

// 어떤 사진이어도 메뉴가 잘 보이도록 사진 위에 반투명한 막(--veil)을 덮는다. 막의 색은 index.css가 테마에 맞게 정한다
function showBackground(background) {
    document.body.classList.add("photo");
    document.body.style.backgroundImage = `linear-gradient(var(--veil), var(--veil)), url("${background}")`;
}

function applyDarkTheme() {
    document.body.classList.add("dark");
    document.body.style.backgroundColor = '#1e1e1e';
    document.getElementById("wordmarkImage").src = "../images/logo/wordmark_dark.svg";
    document.getElementById("settingsButtonImage").style.filter = "invert(100%)";
    document.getElementById("repositoryButtonImage").style.filter = "invert(100%)";
    document.getElementById("semester-timer").style.color = "#ffffff";
    document.getElementById("semester-timer").style.borderColor = "#ffffff";

    let buttons = document.getElementsByClassName("menu-button");
    for (let i = 0; i < buttons.length; i++) {
        buttons[i].style.borderColor = "#7f7f7f";
        buttons[i].style.boxShadow = "none";
    }

    let footer = document.getElementsByClassName("footer")[0];
    footer.style.color = "#ffffff";
    footer.querySelectorAll("a").forEach(link => link.style.color = "#ffffff");
}
