// QuickKAIST 자동 시험
// 사용법: node tests/extension-test.js [확장 프로그램 폴더]
//   폴더를 적지 않으면 이 저장소를 시험한다. 배포용 ZIP을 푼 폴더를 적으면 그 폴더를 시험한다.
// 평소 쓰는 크롬 프로필은 건드리지 않고, 임시 프로필을 만들어 화면 없이 실행한 뒤 지운다.
// 크롬을 찾지 못하면 환경 변수 CHROME_PATH에 실행 파일 경로를 적는다.
// 화면 사진은 tests/output/에 저장된다.
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const extensionFolder = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const outputFolder = path.join(__dirname, "output");
const languages = ["ko", "en", "zh"];
const slotCount = 16;
const maxPopupHeight = 600; // 크롬이 허용하는 팝업의 최대 높이
const testMajor = "생명화학공학과";

const readText = file => fs.readFileSync(path.join(extensionFolder, file), "utf8");
const readJson = file => JSON.parse(readText(file));
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

let failures = 0;
function check(name, passed, details) {
    if (!passed) {
        failures++;
    }
    console.log(`${passed ? "통과" : "실패"} ${name}`);
    if (!passed && details !== undefined) {
        console.log("     ", JSON.stringify(details));
    }
}

// 1. 브라우저 없이 파일 내용만 확인한다
function testFiles() {
    const manifest = readJson("manifest.json");
    const pages = readJson("data/pages.json");
    const majors = readJson("data/major.json");
    const texts = readJson("data/languages.json");
    const semesters = readJson("data/semesters.json");
    const readme = readText("README.md");

    // 크롬 웹 스토어는 "./images/..."처럼 적힌 아이콘을 찾지 못한다
    const manifestPaths = [
        ...Object.values(manifest.icons),
        ...Object.values(manifest.action.default_icon),
        manifest.action.default_popup
    ];
    const wrongPaths = manifestPaths.filter(file => /^[./]/.test(file) || !fs.existsSync(path.join(extensionFolder, file)));
    check("manifest.json의 경로가 ./ 없이 적혀 있고 파일이 있음", wrongPaths.length === 0, wrongPaths);

    const newPages = ["캠퍼스맵", "대학원 총학", "상담센터", "채용정보", "VPN"];
    check("기본 화면에 없는 메뉴를 설정에서 고를 수 있음", newPages.every(key => pages[key]), newPages.filter(key => !pages[key]));

    const wrongPages = Object.entries(pages).filter(([, page]) =>
        !page.url || !fs.existsSync(path.join(extensionFolder, "html", page.image)) ||
        languages.some(language => !page.name[language] || !page.description[language]));
    check("모든 메뉴에 주소, 아이콘, 세 언어의 이름과 설명이 있음", wrongPages.length === 0, wrongPages.map(([key]) => key));

    // "나의 학과"는 설정 화면에서만 "이 설정 화면"이라고 적으므로 README와 문구가 다르다
    const missingInReadme = Object.entries(pages).filter(([key, page]) => key !== "나의 학과" &&
        languages.some(language => !readme.includes(page.description[language])));
    check("README의 메뉴 설명이 pages.json과 같음", missingInReadme.length === 0, missingInReadme.map(([key]) => key));

    const wrongMajors = Object.entries(majors).filter(([, major]) => !major.url || !major.name.ko || !major.name.en);
    check("모든 학과에 주소와 한국어·영어 이름이 있음", wrongMajors.length === 0, wrongMajors.map(([key]) => key));

    const textKeys = language => Object.keys(texts[language]).sort().join();
    check("세 언어의 화면 문구 항목이 같음", languages.every(language => textKeys(language) === textKeys("ko")));

    const dates = semesters.flatMap(semester => [semester.start, semester.end]);
    check("학기 날짜가 YYYY-MM-DD 형식이고 순서대로임",
        dates.every((date, i) => /^\d{4}-\d{2}-\d{2}$/.test(date) && (i === 0 || dates[i - 1] < date)), dates);
}

// 2. 임시 크롬에 확장 프로그램을 설치하고 조종한다
function findBrowser() {
    const candidates = [
        process.env.CHROME_PATH,
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium"
    ];
    const browser = candidates.find(file => file && fs.existsSync(file));
    if (!browser) {
        throw new Error("크롬을 찾지 못했습니다. CHROME_PATH를 설정해 주세요.");
    }
    return browser;
}

function startBrowser(profileFolder) {
    const browser = spawn(findBrowser(), [
        "--headless=new", "--remote-debugging-pipe", "--enable-unsafe-extension-debugging",
        "--no-first-run", "--no-default-browser-check", "--window-size=1100,800",
        `--user-data-dir=${profileFolder}`, "about:blank"
    ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });

    const waiting = new Map();
    const pageErrors = [];
    let lastId = 0;
    let buffer = Buffer.alloc(0);
    browser.stdio[4].on("data", data => {
        buffer = Buffer.concat([buffer, data]);
        let end;
        while ((end = buffer.indexOf(0)) >= 0) {
            const message = JSON.parse(buffer.subarray(0, end).toString("utf8"));
            buffer = buffer.subarray(end + 1);
            if (waiting.has(message.id)) {
                const { resolve, reject } = waiting.get(message.id);
                waiting.delete(message.id);
                message.error ? reject(new Error(message.error.message)) : resolve(message.result);
            } else if (message.method === "Runtime.exceptionThrown") {
                const error = message.params.exceptionDetails;
                pageErrors.push(error.exception?.description || error.text);
            }
        }
    });

    function send(method, params = {}, sessionId) {
        return new Promise((resolve, reject) => {
            waiting.set(++lastId, { resolve, reject });
            browser.stdio[3].write(JSON.stringify({ id: lastId, method, params, sessionId }) + "\0");
        });
    }

    async function openPage(url) {
        const { targetId } = await send("Target.createTarget", { url: "about:blank" });
        const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
        await send("Runtime.enable", {}, sessionId);
        await send("Page.enable", {}, sessionId);
        await send("Page.navigate", { url }, sessionId);

        // 페이지 안에서 함수를 실행하고 결과를 받는다
        async function run(pageFunction, ...values) {
            const expression = `(${pageFunction})(...${JSON.stringify(values)})`;
            const response = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
            if (response.exceptionDetails) {
                throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
            }
            return response.result.value;
        }
        async function waitUntil(pageFunction, ...values) {
            const deadline = Date.now() + 15000;
            while (Date.now() < deadline) {
                // 새로 고침하는 중에는 실행이 실패할 수 있으므로 다시 시도한다
                if (await run(pageFunction, ...values).catch(() => false)) {
                    return;
                }
                await sleep(50);
            }
            throw new Error(`기다리던 화면이 나오지 않음: ${pageFunction}`);
        }
        // 뒤에 있는 탭에서는 색이나 크기가 바뀌는 효과가 멈추므로, 앞으로 가져와 효과가 끝나기를 기다린다
        // 글꼴이 늦게 도착하면 글씨 폭이 바뀌므로 글꼴도 기다린다
        async function settle() {
            await send("Page.bringToFront", {}, sessionId);
            await run(async () => {
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                await document.fonts.ready;
                await Promise.allSettled(document.getAnimations().map(animation => animation.finished));
            });
        }
        async function moveMouse(x, y) {
            await send("Page.bringToFront", {}, sessionId);
            await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, sessionId);
            await settle();
        }
        async function resize(width, height) {
            await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
        }
        async function screenshot(name) {
            await settle();
            const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
            fs.writeFileSync(path.join(outputFolder, name), Buffer.from(data, "base64"));
        }
        return { run, waitUntil, settle, moveMouse, resize, screenshot };
    }

    // 확장 프로그램을 설치하고 화면 주소의 앞부분을 돌려준다
    async function installExtension() {
        const { id } = await send("Extensions.loadUnpacked", { path: extensionFolder });
        return `chrome-extension://${id}/html/`;
    }

    return { process: browser, installExtension, openPage, send, pageErrors };
}

const settingsReady = (language, pageCount) =>
    document.documentElement.lang === language && document.title !== "" &&
    document.querySelectorAll("#page-descriptions dd").length === pageCount;

const popupReady = slotCount =>
    document.querySelectorAll(".menu-button p").length === slotCount &&
    [...document.images].every(image => image.complete && image.naturalWidth > 0) &&
    document.getElementById("semester-timer").innerText !== "";

function readSettingsPage() {
    const all = selector => [...document.querySelectorAll(selector)];
    const labels = all("[data-text], dt, dd, h3, button, option");
    return {
        slots: all("[id^=button-link-]").map(slot => [...slot.querySelectorAll(".selected")].map(button => button.dataset.key).join("+")),
        major: document.getElementById("select-major-button").value,
        language: all("#language-button .selected").map(button => button.dataset.key).join("+"),
        broken: labels.filter(label => !label.textContent.trim() || /undefined|\{\w+\}/.test(label.textContent)).length,
        overflowing: all("button").filter(button => button.scrollWidth > button.clientWidth + 1 || button.scrollHeight > button.clientHeight + 1)
            .map(button => button.textContent),
        tooWide: document.documentElement.scrollWidth > innerWidth,
        korean: labels.filter(label => label.dataset.key !== "ko" && /[가-힣]/.test(label.textContent)).map(label => label.textContent)
    };
}

function readPopup() {
    const openedUrls = [];
    window.open = url => openedUrls.push(url);
    const buttons = [...document.querySelectorAll(".menu-button")];
    buttons.forEach(button => button.click());

    const timer = document.getElementById("semester-timer");
    const timerText = document.createRange();
    timerText.selectNodeContents(timer);
    return {
        openedUrls,
        timer: timer.innerText,
        timerOnOneLine: timerText.getClientRects().length === 1 && timerText.getBoundingClientRect().width < timer.clientWidth,
        overflowing: buttons.filter(button => button.scrollHeight > button.clientHeight || button.scrollWidth > button.clientWidth)
            .map(button => button.innerText),
        height: Math.ceil(document.querySelector(".footer").getBoundingClientRect().bottom + 8),
        background: getComputedStyle(document.body).backgroundColor,
        hasKorean: /[가-힣]/.test(document.body.innerText)
    };
}

async function testScreens(browser) {
    const pages = readJson("data/pages.json");
    const majors = readJson("data/major.json");
    const texts = readJson("data/languages.json");
    const pageCount = Object.keys(pages).length;
    const baseUrl = await browser.installExtension();

    const settings = await browser.openPage(baseUrl + "settings.html");
    await settings.waitUntil(settingsReady, "ko", pageCount);
    check("처음에는 한국어로 열림", true);

    // 마지막 칸을 홈페이지로 바꾸고 학과를 저장해, 언어를 바꿔도 남아 있는지 본다
    await settings.run((slot, major) => {
        document.querySelector(`#button-link-${slot} [data-key="홈페이지"]`).click();
        return chrome.storage.sync.set({ major });
    }, slotCount, testMajor);
    await sleep(300);

    let firstSlots;
    for (const language of languages) {
        await settings.run(key => document.querySelector(`#language-button [data-key="${key}"]`).click(), language);
        await sleep(400);
        await settings.waitUntil(settingsReady, language, pageCount);

        const screen = await settings.run(readSettingsPage);
        firstSlots = firstSlots || screen.slots;
        check(`${language} 설정: 바로가기, 학과, 언어 선택 유지`,
            screen.slots.length === slotCount && screen.slots.every(key => pages[key]) && screen.slots[slotCount - 1] === "홈페이지" &&
            screen.slots.join() === firstSlots.join() && screen.major === testMajor && screen.language === language, screen);
        check(`${language} 설정: 빈 글자와 넘침 없음`, !screen.broken && !screen.overflowing.length && !screen.tooWide, screen);
        if (language !== "ko") {
            check(`${language} 설정: 한국어가 남지 않음`, !screen.korean.length, screen.korean);
        }

        const expectedUrls = screen.slots.map(key => {
            const target = key === "나의 학과" ? majors[testMajor] : pages[key];
            return language !== "ko" && target.urlEn ? target.urlEn : target.url;
        });
        for (const theme of ["Dark", "Light"]) {
            await settings.run(key => document.querySelector(`#theme-color-button [data-key="${key}"]`).click(), theme);
            await settings.waitUntil(dark => document.body.classList.contains("dark") === dark, theme === "Dark");
            await settings.screenshot(`settings-${language}-${theme}.png`);

            const popup = await browser.openPage(baseUrl + "index.html");
            await popup.waitUntil(popupReady, slotCount);
            await popup.screenshot(`popup-${language}-${theme}.png`);
            const popupScreen = await popup.run(readPopup);
            const name = `${language} ${theme} 팝업`;
            check(`${name}: 넘침 없음, 타이머 한 줄, 높이 ${popupScreen.height}px`,
                !popupScreen.overflowing.length && popupScreen.timerOnOneLine && !/undefined|\{/.test(popupScreen.timer) &&
                popupScreen.height <= maxPopupHeight, popupScreen);
            check(`${name}: 버튼마다 알맞은 주소가 열림`, popupScreen.openedUrls.join() === expectedUrls.join(), popupScreen.openedUrls);
            check(`${name}: 테마 색 적용`, (popupScreen.background === "rgb(30, 30, 30)") === (theme === "Dark"), popupScreen.background);
            if (language !== "ko") {
                check(`${name}: 한국어가 남지 않음`, !popupScreen.hasKorean);
            }
        }
    }

    // 지금은 중국어 화면이다. 저장하면 새로 고침되므로 알림 문구를 sessionStorage에 남긴다
    const newMajor = "물리학과";
    await settings.run(major => {
        window.alert = message => sessionStorage.alerts = (sessionStorage.alerts || "") + message + "|";
        const select = document.getElementById("select-major-button");
        const button = document.getElementById("save-major-button");
        select.value = "";
        button.click();
        select.value = major;
        button.click();
    }, newMajor);
    await sleep(600);
    await settings.waitUntil(settingsReady, "zh", pageCount);
    const alerts = await settings.run(() => sessionStorage.alerts);
    const expectedAlerts = `${texts.zh.chooseDepartment}|${texts.zh.departmentSaved.replace("{major}", majors[newMajor].name.en)}|`;
    check("학과 저장 알림", alerts === expectedAlerts, alerts);
    const savedMajor = await settings.run(() => chrome.storage.sync.get("major").then(saved => saved.major));
    check("학과는 언어와 상관없이 한국어 이름으로 저장", savedMajor === newMajor, savedMajor);
}

// 3. 여러 칸에 같은 메뉴를 넣었을 때 설정 화면의 표시를 확인한다
function readSlots() {
    return [...document.querySelectorAll("[id^=button-link-]")].map(slot => ({
        note: document.querySelector(`#overlap-note-${slot.id.split("-").pop()}`)?.textContent,
        titleHeight: slot.parentNode.querySelector("h3").getBoundingClientRect().height,
        used: Object.fromEntries([...slot.querySelectorAll(".used")].map(button =>
            [button.dataset.key, button.querySelector(".used-slots")?.textContent]))
    }));
}

async function testOverlaps(browser) {
    const pageCount = Object.keys(readJson("data/pages.json")).length;
    const settings = await browser.openPage(await browser.installExtension() + "settings.html");
    await settings.waitUntil(settingsReady, "ko", pageCount);
    // 이전 저장값을 지우고, 주어진 값만 저장한 상태로 설정 화면을 다시 연다
    async function reopen(values) {
        await settings.run(async values => {
            await chrome.storage.sync.clear();
            await chrome.storage.sync.set(values);
            document.title = "";
            location.reload();
        }, values);
        await settings.waitUntil(settingsReady, values.language || "ko", pageCount);
    }
    const readNotes = slots => Object.fromEntries(slots.map((slot, i) => [i + 1, slot.note]).filter(([, note]) => note !== ""));
    const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);

    let slots = await settings.run(readSlots);
    check("겹침: 기본 화면에는 안내 문구가 없음", same(readNotes(slots), {}), readNotes(slots));

    // KLMS는 2·11번, 생활관은 3·16번, 도서관은 4·10·15번에 있다. 2번과 4번은 저장하지 않은 기본값이다
    const saved = {
        Page1: "홈페이지", Page3: "생활관", Page5: "포탈", Page6: "학사일정", Page7: "학사공지", Page8: "식단", Page9: "메일",
        Page10: "도서관", Page11: "KLMS", Page12: "체육시설", Page13: "ERP", Page14: "OTL", Page15: "도서관", Page16: "생활관"
    };
    const expected = {
        ko: { note: numbers => `${numbers.map(number => number + "번").join(", ")}이랑 겹칩니다`, badge: "4번, 10번, 15번" },
        en: { note: numbers => `Also in ${numbers.map(number => "#" + number).join(", ")}`, badge: "#4, #10, #15" },
        zh: { note: numbers => `与 ${numbers.map(number => "#" + number).join(", ")} 重复`, badge: "#4, #10, #15" }
    };
    for (const language of languages) {
        await reopen({ ...saved, language });
        slots = await settings.run(readSlots);
        const { note, badge } = expected[language];
        check(`${language} 겹침: 겹치는 칸마다 상대 칸 번호를 알려 줌`, same(readNotes(slots), {
            2: note([11]), 3: note([16]), 4: note([10, 15]), 10: note([4, 15]), 11: note([2]), 15: note([4, 10]), 16: note([3])
        }), readNotes(slots));
        check(`${language} 겹침: 안내 문구가 있어도 제목이 한 줄임`,
            new Set(slots.map(slot => slot.titleHeight)).size === 1, slots.map(slot => slot.titleHeight));
        check(`${language} 겹침: 다른 칸에서 쓰는 메뉴에 칸 번호가 있음`,
            slots[0].used["도서관"] === badge && !("나의 학과" in slots[0].used), slots[0].used);
        check(`${language} 겹침: 이 칸에서 고른 메뉴에는 칸 번호가 없음`,
            !("홈페이지" in slots[0].used) && !("KLMS" in slots[1].used), [slots[0].used, slots[1].used]);

        // 15칸이 같은 메뉴여도 글자가 버튼 밖으로 나가면 안 된다
        const sameMenu = Object.fromEntries(Array.from({ length: slotCount - 1 }, (_, i) => [`Page${i + 2}`, "KLMS"]));
        await reopen({ ...sameMenu, language });
        const screen = await settings.run(readSettingsPage);
        check(`${language} 겹침: 15칸이 같아도 넘침 없음`, !screen.overflowing.length && !screen.tooWide, screen.overflowing);
        await settings.screenshot(`overlap-most-${language}.png`);
    }

    await reopen(saved);
    const choose = async (slot, key) => {
        await settings.run((slot, key) => document.querySelector(`#button-link-${slot} [data-key="${key}"]`).click(), slot, key);
        await settings.waitUntil((slot, key) => document.querySelector(`#button-link-${slot} .selected`).dataset.key === key, slot, key);
        return settings.run(readSlots);
    };
    await settings.run(() => { window.notReloaded = true; });
    slots = await choose(11, "셔틀버스");
    check("겹침: 메뉴를 바꾸면 다른 칸의 표시도 바로 바뀜",
        slots[1].note === "" && slots[10].note === "" && slots[0].used["KLMS"] === "2번" && slots[0].used["셔틀버스"] === "11번",
        [slots[1].note, slots[10].note, slots[0].used]);
    slots = await choose(11, "KLMS");
    check("겹침: 겹치는 메뉴도 고를 수 있고 안내가 다시 나옴",
        slots[1].note === "11번이랑 겹칩니다" && slots[10].note === "2번이랑 겹칩니다" && !("셔틀버스" in slots[0].used),
        [slots[1].note, slots[10].note, slots[0].used]);
    check("겹침: 새로고침 없이 바뀜", await settings.run(() => window.notReloaded === true));

    // 1번 칸에서 홈페이지는 고른 메뉴, KLMS는 다른 칸에서 쓰는 메뉴, 나의 학과는 아무 데서도 쓰지 않는 메뉴다
    const readColors = () => ["홈페이지", "KLMS", "나의 학과"].map(key =>
        getComputedStyle(document.querySelector(`#button-link-1 [data-key="${key}"]`)).backgroundColor);
    for (const theme of ["Light", "Dark"]) {
        await reopen({ ...saved, theme });
        await settings.moveMouse(0, 0);
        const colors = await settings.run(readColors);
        check(`${theme} 겹침: 고른 메뉴, 다른 칸의 메뉴, 안 쓰는 메뉴의 색이 다름`, new Set(colors).size === 3, colors);
        await settings.screenshot(`overlap-${theme}.png`);

        const [x, y] = await settings.run(() => {
            const { x, y, width, height } = document.querySelector('#button-link-1 [data-key="KLMS"]').getBoundingClientRect();
            return [x + width / 2, y + height / 2];
        });
        await settings.moveMouse(x, y);
        const [selected, hovered] = await settings.run(readColors);
        check(`${theme} 겹침: 마우스를 올리면 다른 버튼처럼 진한 색이 됨`, hovered === selected, [hovered, selected]);
    }
}

// 4. 팝업 버튼에 마우스를 올리면 이미지와 글씨가 커지는지 확인한다
async function testPopupHover(browser) {
    const baseUrl = await browser.installExtension();
    const settings = await browser.openPage(baseUrl + "settings.html");
    // 영어의 "KAIST Home"이 가장 긴 이름이므로 오른쪽 끝 칸에 넣는다
    await settings.waitUntil(() => document.title !== "");
    await settings.run(() => chrome.storage.sync.set({ language: "en", Page4: "홈페이지" }));

    const popup = await browser.openPage(baseUrl + "index.html");
    await popup.waitUntil(popupReady, slotCount);
    // 실제 팝업처럼 내용에 꼭 맞는 크기로 줄여야 스크롤 막대가 생기는지 알 수 있다
    await popup.resize(...await popup.run(() => [416, Math.ceil(document.documentElement.getBoundingClientRect().height + 16)]));

    const measure = slot => {
        const box = element => {
            const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
            return { left, top, right, bottom, width, height };
        };
        const button = document.getElementById(`menu-button-${slot}`);
        const text = document.createRange();
        text.selectNodeContents(button.querySelector("p"));
        const page = document.documentElement;
        return {
            button: box(button), image: box(button.querySelector("img")), text: box(text),
            page: [page.scrollWidth, page.scrollHeight, page.clientWidth, page.clientHeight]
        };
    };
    const inside = (inner, outer) =>
        inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;
    for (const slot of [1, 4, 13, 16]) {
        await popup.moveMouse(0, 0);
        const before = await popup.run(measure, slot);
        await popup.moveMouse(before.button.left + before.button.width / 2, before.button.top + before.button.height / 2);
        const after = await popup.run(measure, slot);
        check(`확대: ${slot}번 버튼의 이미지와 글씨가 커짐`,
            after.image.width > before.image.width * 1.05 && after.text.width > before.text.width * 1.05, { before, after });
        check(`확대: ${slot}번 버튼과 팝업의 크기는 그대로임`,
            JSON.stringify([before.button, before.page]) === JSON.stringify([after.button, after.page]), { before, after });
        check(`확대: ${slot}번 이미지와 글씨가 버튼 안에 있고 겹치지 않음`,
            inside(after.image, after.button) && inside(after.text, after.button) && after.image.bottom <= after.text.top, after);
        if (slot === 4) {
            await popup.screenshot("popup-hover.png");
        }
        await popup.moveMouse(0, 0);
        const restored = await popup.run(measure, slot);
        check(`확대: ${slot}번에서 마우스를 치우면 원래 크기로 돌아옴`, JSON.stringify(restored) === JSON.stringify(before), { before, restored });
    }
}

// 5. 기본 화면에 없는 메뉴까지 모든 메뉴의 이름이 팝업 버튼에 들어가는지 확인한다
async function testMenuNames(browser) {
    const pages = readJson("data/pages.json");
    const keys = Object.keys(pages);
    const baseUrl = await browser.installExtension();
    const settings = await browser.openPage(baseUrl + "settings.html");
    await settings.waitUntil(() => document.title !== "");
    for (const language of languages) {
        for (let start = 0; start < keys.length; start += slotCount) {
            const shown = Array.from({ length: slotCount }, (_, i) => keys[(start + i) % keys.length]);
            await settings.run(values => chrome.storage.sync.set(values),
                { language, ...Object.fromEntries(shown.map((key, i) => [`Page${i + 1}`, key])) });
            const popup = await browser.openPage(baseUrl + "index.html");
            await popup.waitUntil(popupReady, slotCount);
            await popup.settle();
            const names = await popup.run(() => [...document.querySelectorAll(".menu-button")].map(button => {
                const text = document.createRange();
                text.selectNodeContents(button.querySelector("p"));
                return { name: button.innerText, width: text.getBoundingClientRect().width, lines: text.getClientRects().length, room: button.clientWidth };
            }));
            // 마우스를 올리면 1.15배로 커진다
            const wrong = names.filter((item, i) => item.name !== pages[shown[i]].name[language] || item.lines !== 1 || item.width * 1.15 > item.room);
            check(`${language} 메뉴 이름 ${start + 1}번째부터: 커져도 버튼 안에 한 줄로 들어감`, !wrong.length, wrong);
        }
    }
}

// 시험마다 임시 프로필과 크롬을 따로 쓰므로 동시에 실행해도 서로 영향을 주지 않는다
async function runInBrowser(test) {
    const profileFolder = fs.mkdtempSync(path.join(os.tmpdir(), "quickkaist-test-"));
    const browser = startBrowser(profileFolder);
    const closed = new Promise(resolve => browser.process.once("exit", resolve));
    const timeout = sleep(90000).then(() => { throw new Error("90초 안에 끝나지 않음"); });
    try {
        await Promise.race([test(browser), timeout]);
        check(`${test.name}: 페이지 오류 없음`, !browser.pageErrors.length, browser.pageErrors);
    } finally {
        browser.send("Browser.close").catch(() => {});
        await Promise.race([closed, sleep(3000)]);
        browser.process.kill();
        try {
            fs.rmSync(profileFolder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        } catch {
            console.log("임시 프로필을 지우지 못했습니다:", profileFolder);
        }
    }
}

async function main() {
    console.log("시험할 폴더:", extensionFolder);
    testFiles();
    fs.mkdirSync(outputFolder, { recursive: true });

    const results = await Promise.allSettled([testScreens, testOverlaps, testPopupHover, testMenuNames].map(runInBrowser));
    const errors = results.filter(result => result.status === "rejected").map(result => result.reason.message);
    if (errors.length) {
        throw new Error(errors.join("\n     "));
    }
}

main().catch(error => {
    failures++;
    console.log("오류", error.message);
}).finally(() => {
    console.log(failures ? `\n실패 ${failures}개` : "\n모두 통과");
    process.exit(failures ? 1 : 0);
});
