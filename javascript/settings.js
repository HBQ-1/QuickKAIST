window.addEventListener('DOMContentLoaded', async function() {
    // 메뉴, 학과, 화면 문구는 JSON 파일에서 불러오므로, 추가하거나 고칠 때 JSON만 바꾸면 된다
    const [pages, majors, languages, settings] = await Promise.all([
        fetch("../data/pages.json").then(response => response.json()),
        fetch("../data/major.json").then(response => response.json()),
        fetch("../data/languages.json").then(response => response.json()),
        chrome.storage.sync.get(null)
    ]);
    const language = getLanguage(settings);
    const texts = languages[language];

    showTexts(texts, language);
    createLanguageButtons(language);
    createThemeButtons(texts);
    applyTheme(settings.theme);
    createMajorOptions(majors, settings.major, texts, language);
    for (let i = 1; i <= defaultPages.length; i++) {
        createPageOptions(i, pages, getPageName(i, pages, settings), texts, language);
    }
    createDescriptions(pages, language);
});

function showTexts(texts, language) {
    document.documentElement.lang = language;
    document.title = texts.settingsTitle;
    document.querySelectorAll('[data-text]').forEach(function(element) {
        element.textContent = texts[element.dataset.text];
    });
}

// 버튼에 보이는 글자는 언어에 따라 바뀌므로, 저장하고 비교할 때는 바뀌지 않는 key를 사용한다
function createButton(key, label, onClick) {
    let button = document.createElement('button');
    button.dataset.key = key;
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
}

// 버튼 묶음에서 지금 고른 버튼만 색으로 표시한다
function markSelected(element, key) {
    element.querySelectorAll('button').forEach(function(button) {
        button.classList.toggle('selected', button.dataset.key === key);
    });
}

function createLanguageButtons(selectedLanguage) {
    let element = document.getElementById('language-button');
    Object.entries(languageNames).forEach(function([key, label]) {
        element.appendChild(createButton(key, label, function() {
            chrome.storage.sync.set({language: key}, function() {
                window.location.reload();
            });
        }));
    });
    markSelected(element, selectedLanguage);
}

function createThemeButtons(texts) {
    let element = document.getElementById('theme-color-button');
    [["Light", texts.light], ["Dark", texts.dark]].forEach(function([theme, label]) {
        element.appendChild(createButton(theme, label, function() {
            chrome.storage.sync.set({theme: theme}, function() {
                applyTheme(theme);
            });
        }));
    });
}

// 설정 화면에 테마를 바로 적용한다
function applyTheme(theme = "Light") {
    document.body.classList.toggle('dark', theme === 'Dark');
    markSelected(document.getElementById('theme-color-button'), theme);
}

function createMajorOptions(majors, savedMajor, texts, language) {
    let selectMajorElement = document.getElementById('select-major-button');
    Object.entries(majors).forEach(function([key, major]) {
        let option = document.createElement('option');
        option.textContent = getName(major, language);
        option.value = key;
        option.selected = key === savedMajor;
        selectMajorElement.appendChild(option);
    });

    let button = createButton('save', texts.save, function() {
        let major = selectMajorElement.value;
        if (!major) {
            window.alert(texts.chooseDepartment);
            return;
        }
        chrome.storage.sync.set({major: major}, function() {
            window.alert(fillText(texts.departmentSaved, {major: getName(majors[major], language)}));
            window.location.reload();
        });
    });
    button.id = "save-major-button";
    selectMajorElement.parentNode.appendChild(button);
}

function createPageOptions(itemPosition, pages, selectedPage, texts, language) {
    let title = document.createElement('h3');
    title.textContent = fillText(texts.changeButton, {number: itemPosition});

    let buttons = document.createElement('div');
    buttons.id = `button-link-${itemPosition}`;
    Object.entries(pages).forEach(function([key, page]) {
        let pageButton = createButton(key, getName(page, language), function() {
            chrome.storage.sync.set({[`Page${itemPosition}`]: key}, function() {
                markSelected(buttons, key);
            });
        });
        pageButton.className = "page-button";
        buttons.appendChild(pageButton);
    });
    markSelected(buttons, selectedPage);

    let element = document.createElement('div');
    element.className = "button-link";
    element.append(title, buttons);
    document.getElementById('container').appendChild(element);
}

function createDescriptions(pages, language) {
    let element = document.getElementById('page-descriptions');
    Object.values(pages).forEach(function(page) {
        let name = document.createElement('dt');
        name.textContent = getName(page, language);
        let description = document.createElement('dd');
        description.textContent = page.description[language];

        let item = document.createElement('div');
        item.append(name, description);
        element.appendChild(item);
    });
}
