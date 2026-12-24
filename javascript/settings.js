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
    createGridSizeButtons(settings, function() {
        showPageOptions(pages, settings, texts, language);
    });
    createBackgroundPicker(texts);
    createShortcutDisplay(texts);
    createFeedback(texts);
    showPageOptions(pages, settings, texts, language);
    createLinkEditor(pages, settings, texts, language, function() {
        showPageOptions(pages, settings, texts, language);
    });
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

// 배열을 바꾸면 onChange를 불러 바로가기 칸을 다시 그린다. 보이지 않게 된 칸의 저장값은 지우지 않는다
function createGridSizeButtons(settings, onChange) {
    let element = document.getElementById('grid-size-button');
    gridSizes.forEach(function(size) {
        element.appendChild(createButton(String(size), `${size}x${size}`, function() {
            chrome.storage.sync.set({gridSize: size}, function() {
                settings.gridSize = size;
                markSelected(element, String(size));
                onChange();
            });
        }));
    });
    markSelected(element, String(getGridSize(settings)));
}

// 단축키는 크롬의 단축키 페이지에서만 바꿀 수 있다. 여기서는 지금 정해진 키를 보여 주고 그 페이지를 열어 준다
function createShortcutDisplay(texts) {
    async function showShortcut() {
        const commands = await chrome.commands.getAll();
        const command = commands.find(command => command.name === "_execute_action");
        document.getElementById('shortcut-key').textContent = command && command.shortcut || texts.shortcutOff;
    }
    showShortcut();
    // 단축키 페이지에서 키를 바꾸고 돌아오면 다시 읽는다
    window.addEventListener('focus', showShortcut);
    document.addEventListener('visibilitychange', showShortcut);
    document.getElementById('change-shortcut-button').addEventListener('click', function() {
        chrome.tabs.create({url: "chrome://extensions/shortcuts"});
    });
}

// 메일은 사용자의 메일 앱에서 직접 보낸다. 여기서는 받는 사람, 제목, 버전만 미리 적어 준다
function createFeedback(texts) {
    const address = document.getElementById('feedback-address').textContent;
    const body = fillText(texts.feedbackBody, {version: chrome.runtime.getManifest().version});
    // 메일 앱에 따라 \r\n이어야 줄이 바뀐다
    document.getElementById('send-mail-link').href = `mailto:${address}` +
        `?subject=${encodeURIComponent(texts.feedbackSubject)}&body=${encodeURIComponent(body.replace(/\n/g, "\r\n"))}`;

    document.getElementById('copy-address-button').addEventListener('click', async function() {
        await navigator.clipboard.writeText(address);
        document.getElementById('feedback-message').textContent = texts.addressCopied;
    });
}

// 바로가기 칸을 처음부터 다시 그린다. 배열을 바꾸거나 내 링크를 저장하고 지웠을 때도 사용한다
function showPageOptions(menus, settings, texts, language) {
    const pages = addMyLinks(menus, settings);
    const gridSize = getGridSize(settings);
    const container = document.getElementById('page-options');
    container.replaceChildren();
    // 팝업과 같은 위치에서 찾을 수 있게 한 줄에 같은 수만큼 놓는다
    container.style.gridTemplateColumns = `repeat(${gridSize}, minmax(0, 1fr))`;
    for (let i = 1; i <= gridSize ** 2; i++) {
        createPageOptions(i, pages, settings, texts, language);
    }
    showSelectedPages(pages, settings, texts);
}

function createPageOptions(itemPosition, pages, settings, texts, language) {
    let title = document.createElement('h3');
    title.textContent = fillText(texts.changeButton, {number: itemPosition});
    let overlapNote = document.createElement('span');
    overlapNote.id = `overlap-note-${itemPosition}`;
    overlapNote.className = "overlap-note";
    title.appendChild(overlapNote);

    let buttons = document.createElement('div');
    buttons.id = `button-link-${itemPosition}`;
    Object.entries(pages).forEach(function([key, page]) {
        let pageButton = createButton(key, getName(page, language), function() {
            chrome.storage.sync.set({[`Page${itemPosition}`]: key}, function() {
                settings[`Page${itemPosition}`] = key;
                showSelectedPages(pages, settings, texts);
            });
        });
        pageButton.className = "page-button";
        let usedSlots = document.createElement('span');
        usedSlots.className = "used-slots";
        pageButton.appendChild(usedSlots);
        buttons.appendChild(pageButton);
    });

    let element = document.createElement('div');
    element.className = "button-link";
    element.append(title, buttons);
    document.getElementById('page-options').appendChild(element);
}

// 한 칸을 바꾸면 다른 칸의 표시도 달라지므로 모든 칸을 다시 표시한다
function showSelectedPages(pages, settings, texts) {
    const selectedPages = getShownPages(pages, settings);
    selectedPages.forEach(function(selectedPage, index) {
        let buttons = document.getElementById(`button-link-${index + 1}`);
        markSelected(buttons, selectedPage);

        // 다른 칸에서 쓰는 메뉴는 연하게 칠하고 칸 번호를 적는다. 이 칸에서 고른 메뉴는 제목 옆에 따로 알려 준다
        buttons.querySelectorAll('button').forEach(function(button) {
            let key = button.dataset.key;
            let usedSlots = key === selectedPage ? "" : getOtherSlots(selectedPages, key, index, texts);
            button.classList.toggle('used', usedSlots !== "");
            button.querySelector('.used-slots').textContent = usedSlots;
        });

        // 빈 칸끼리는 겹친다고 하지 않는다
        let overlappingSlots = selectedPage ? getOtherSlots(selectedPages, selectedPage, index, texts) : "";
        document.getElementById(`overlap-note-${index + 1}`).textContent =
            overlappingSlots && fillText(texts.overlaps, {slots: overlappingSlots});
    });
}

// 해당 메뉴가 들어 있는 다른 칸의 번호를 "4번, 10번"처럼 이어 적는다. 없으면 빈 문자열이다
function getOtherSlots(selectedPages, key, currentIndex, texts) {
    return selectedPages
        .map((page, index) => page === key && index !== currentIndex ? fillText(texts.slotNumber, {number: index + 1}) : "")
        .filter(slot => slot !== "")
        .join(", ");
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
