const themeList = ["Light", "Dark"];

window.addEventListener('load', async function() {
    // 메뉴와 학과 목록은 JSON 파일에서 불러오므로, 추가하거나 뺄 때 JSON만 고치면 된다
    const [pages, majors, settings] = await Promise.all([
        fetch("../data/pages.json").then(response => response.json()),
        fetch("../data/major.json").then(response => response.json()),
        chrome.storage.sync.get(null)
    ]);

    createThemeButtons();
    createMajorOptions(Object.keys(majors), settings.major);
    for (let i = 1; i <= 9; i++) {
        createPageOptions(i, Object.keys(pages));
    }
});

function createThemeButtons() {
    let themeColor = document.getElementById('theme-color-button');
    themeList.forEach(function(theme) {
        let selectThemeButton = document.createElement('button');
        selectThemeButton.textContent = theme;
        selectThemeButton.addEventListener('click', function() {
            chrome.storage.sync.set({theme: theme}, function() {
                console.log('Theme set to ' + theme);
            });
        });
        themeColor.appendChild(selectThemeButton);
    });
}

function createMajorOptions(majorList, savedMajor) {
    let selectMajorElement = document.getElementById('select-major-button');
    majorList.forEach(function(major) {
        let option = document.createElement('option');
        option.textContent = major;
        option.value = major;
        option.selected = major === savedMajor;
        selectMajorElement.appendChild(option);
    });

    let button = document.createElement('button');
    button.id = "save-major-button";
    button.textContent = "저장";
    button.addEventListener('click', function() {
        if (selectMajorElement.selectedIndex === 0) {
            alert("학과를 선택해주세요.");
            return;
        }
        let major = selectMajorElement.value;
        chrome.storage.sync.set({major: major}, function() {
            window.alert(major + "로 변경 완료!");
            window.location.reload();
        });
    });
    selectMajorElement.parentNode.appendChild(button);
}

function createPageOptions(itemPosition, pageList) {
    let element = document.getElementById(`button-link-${itemPosition}`);
    pageList.forEach(function(page) {
        let pageButton = document.createElement('button');
        pageButton.textContent = page;
        pageButton.className = "page-button";
        pageButton.addEventListener('click', function() {
            chrome.storage.sync.set({[`Page${itemPosition}`]: page}, function() {
                console.log('Page set to ' + page);
            });
        });
        element.appendChild(pageButton);
    });
}
