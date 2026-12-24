// 설정 화면의 "내 링크" 부분. 저장한 링크를 메뉴로 바꾸는 코드는 팝업도 쓰므로 pages.js에 있다

// 동기화 저장소는 전체 100KB, 항목 하나에 8KB까지만 저장할 수 있다
const maxLinkCount = 10;
const maxImageLength = 7500;
const imageSize = 96;

// 링크나 아이콘을 저장하고 지울 때마다 onChange를 불러 바로가기 칸을 다시 그린다
function createLinkEditor(pages, settings, texts, language, onChange) {
    const list = document.getElementById('link-list');
    const addButton = document.getElementById('add-link-button');
    document.getElementById('my-links-title').textContent = fillText(texts.myLinks, {count: maxLinkCount});

    function addRow(key) {
        list.appendChild(createLinkRow(key, pages, settings, texts, language, function() {
            updateAddButton();
            onChange();
        }));
        updateAddButton();
    }
    function updateAddButton() {
        addButton.disabled = list.children.length >= maxLinkCount;
    }

    getLinkKeys(settings).forEach(addRow);
    addButton.addEventListener('click', function() {
        // 만든 시각을 이름으로 쓰면, 지운 링크의 이름을 새 링크가 다시 쓰는 일이 없다
        addRow(`link-${Date.now()}`);
        list.lastChild.querySelector('.link-name').focus();
    });
    updateAddButton();
}

function createLinkRow(key, pages, settings, texts, language, onChange) {
    const imageKey = getLinkImageKey(key);
    let {name, url, icon} = settings[key] || {name: "", url: "", icon: "Q"};
    let uploadedImage = settings[imageKey];

    let row = document.createElement('div');
    row.className = "link-row";
    let iconImage = document.createElement('img');
    iconImage.className = "link-icon";
    iconImage.alt = "";
    let nameInput = createLinkInput("link-name", texts.linkName, name);
    nameInput.maxLength = 16; // 한글은 12자쯤부터 팝업에서 줄임표(…)로 잘린다
    let urlInput = createLinkInput("link-url", texts.linkUrl, url);

    let picker = createIconPicker(pages, texts, language, function(newIcon, newImage) {
        icon = newIcon;
        uploadedImage = newImage;
        showIcon();
    });
    function showIcon() {
        iconImage.src = getLinkImage(icon, uploadedImage, pages);
        markSelected(picker, icon);
    }
    showIcon();

    let changeIconButton = createButton('change-icon', texts.changeIcon, function() {
        picker.hidden = !picker.hidden;
    });
    changeIconButton.className = "change-icon";

    let saveButton = createButton('save-link', texts.save, async function() {
        name = nameInput.value.trim();
        url = normalizeUrl(urlInput.value);
        if (!name || !url) {
            showLinkMessage(texts.linkInvalid, true);
            return;
        }
        const values = {[key]: {name, url, icon}};
        if (icon === "upload") {
            values[imageKey] = uploadedImage;
        }
        try {
            await chrome.storage.sync.set(values);
            if (icon !== "upload") {
                await chrome.storage.sync.remove(imageKey);
                delete settings[imageKey];
            }
        } catch {
            showLinkMessage(texts.saveFailed, true);
            return;
        }
        Object.assign(settings, values);
        nameInput.value = name;
        urlInput.value = url;
        picker.hidden = true;
        onChange();
        showLinkMessage(fillText(texts.linkSaved, {name}));
    });
    saveButton.className = "save-link";

    let deleteButton = createButton('delete-link', texts.delete, async function() {
        const saved = settings[key];
        if (saved) {
            if (!window.confirm(fillText(texts.confirmDelete, {name: saved.name}))) {
                return;
            }
            // 이 링크를 넣은 칸은 저장값을 지워 기본 메뉴로 되돌린다. 지금 배열에서 보이지 않는 칸도 포함한다
            const usedSlots = Object.keys(settings).filter(slot => slot.startsWith("Page") && settings[slot] === key);
            const removedKeys = [key, imageKey, ...usedSlots];
            try {
                await chrome.storage.sync.remove(removedKeys);
            } catch {
                showLinkMessage(texts.saveFailed, true);
                return;
            }
            removedKeys.forEach(removedKey => delete settings[removedKey]);
            showLinkMessage(fillText(texts.linkDeleted, {name: saved.name}));
        }
        row.remove();
        onChange();
    });
    deleteButton.className = "delete-link";

    row.append(iconImage, nameInput, urlInput, saveButton, changeIconButton, deleteButton, picker);
    return row;
}

function createLinkInput(className, label, value) {
    let input = document.createElement('input');
    input.className = className;
    input.placeholder = label;
    input.setAttribute('aria-label', label);
    input.value = value;
    return input;
}

// 준비된 아이콘과 이미지 올리기 버튼. 고르면 onPick(아이콘 이름, 올린 이미지)을 부른다
function createIconPicker(pages, texts, language, onPick) {
    let picker = document.createElement('div');
    picker.className = "icon-picker";
    picker.hidden = true;

    function addIcon(key, label, image) {
        let button = createButton(key, "", () => onPick(key));
        button.className = "icon-button";
        button.title = label;
        button.setAttribute('aria-label', label);
        let buttonImage = document.createElement('img');
        buttonImage.src = image;
        buttonImage.alt = "";
        button.appendChild(buttonImage);
        picker.appendChild(button);
    }
    addIcon("Q", "QuickKAIST", defaultLinkImage);
    Object.entries(pages).forEach(([key, page]) => addIcon(key, getName(page, language), page.image));

    let fileInput = document.createElement('input');
    fileInput.type = "file";
    fileInput.accept = "image/*";
    fileInput.hidden = true;
    fileInput.setAttribute('aria-label', texts.uploadIcon);
    fileInput.addEventListener('change', async function() {
        if (!fileInput.files.length) {
            return;
        }
        try {
            onPick("upload", await shrinkImage(fileInput.files[0]));
        } catch {
            showLinkMessage(texts.imageInvalid, true);
        }
        fileInput.value = ""; // 같은 파일을 다시 골라도 반응하게 한다
    });
    picker.append(createButton("upload", texts.uploadIcon, () => fileInput.click()), fileInput);
    return picker;
}

// 이미지를 자르지 않고 정사각형 안에 맞춰 줄인 뒤, 저장할 수 있는 크기가 될 때까지 화질을 낮춘다
async function shrinkImage(file) {
    const fileUrl = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = fileUrl;
        await image.decode();
        // 크기가 적혀 있지 않은 SVG는 0으로 나온다
        const width = image.naturalWidth || imageSize;
        const height = image.naturalHeight || imageSize;
        const scale = imageSize / Math.max(width, height);

        const canvas = document.createElement('canvas');
        canvas.width = imageSize;
        canvas.height = imageSize;
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = "high";
        context.drawImage(image, (imageSize - width * scale) / 2, (imageSize - height * scale) / 2, width * scale, height * scale);

        for (let quality = 90; quality >= 0; quality -= 10) {
            const data = canvas.toDataURL("image/webp", quality / 100);
            if (data.length <= maxImageLength) {
                return data;
            }
        }
        throw new Error("이미지를 저장할 수 있는 크기로 줄이지 못함");
    } finally {
        URL.revokeObjectURL(fileUrl);
    }
}

// 웹 주소(http, https)만 받아들이고, 앞부분이 없으면 https://를 붙인다. 올바르지 않으면 빈 문자열이다
function normalizeUrl(text) {
    text = text.trim();
    const hasScheme = /^https?:\/\//i.test(text);
    try {
        const url = new URL(hasScheme ? text : `https://${text}`);
        // "연구실"이나 "me@example.com"처럼 주소가 아닌 글도 https://를 붙이면 주소로 읽히므로 따로 거른다
        if (!hasScheme && (!url.hostname.includes(".") || url.username)) {
            return "";
        }
        // 사이트 이름에 띄어쓰기가 있으면 크롬은 오류 대신 %20으로 바꾼다
        if (url.hostname.includes("%")) {
            return "";
        }
        return url.href;
    } catch {
        return "";
    }
}

function showLinkMessage(message, isError = false) {
    let element = document.getElementById('link-message');
    element.textContent = message;
    element.classList.toggle('error', isError);
}
