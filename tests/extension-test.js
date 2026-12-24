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

    check("권한은 storage만 사용", manifest.permissions.join() === "storage" && !manifest.host_permissions && !manifest.optional_permissions);
    check("팝업 단축키를 정할 수 있고, 처음에는 키가 없음",
        JSON.stringify(manifest.commands) === JSON.stringify({ _execute_action: {} }), manifest.commands);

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
        async function pressKey(key, code, text) {
            await send("Page.bringToFront", {}, sessionId);
            await send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: code, text }, sessionId);
            await send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: code }, sessionId);
        }
        async function resize(width, height) {
            await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
        }
        async function screenshot(name) {
            await settle();
            const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
            fs.writeFileSync(path.join(outputFolder, name), Buffer.from(data, "base64"));
        }
        // 다 쓴 탭을 닫아 메모리를 아낀다
        const close = () => send("Target.closeTarget", { targetId });
        return { run, waitUntil, settle, moveMouse, pressKey, resize, screenshot, close };
    }

    // 확장 프로그램을 설치하고 화면 주소의 앞부분을 돌려준다
    async function installExtension() {
        const { id } = await send("Extensions.loadUnpacked", { path: extensionFolder });
        return `chrome-extension://${id}/html/`;
    }

    // 해당 주소로 시작하는 탭이 몇 개 열려 있는지 센다
    async function countTabs(url) {
        const { targetInfos } = await send("Target.getTargets");
        return targetInfos.filter(target => target.type === "page" && target.url.startsWith(url)).length;
    }

    return { process: browser, installExtension, openPage, countTabs, send, pageErrors };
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
    const labels = all("[data-text], dt, dd, h3, button, option, input").map(element => ({
        dataset: element.dataset, textContent: element.textContent.trim() || element.placeholder || element.getAttribute("aria-label") || ""
    }));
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
    const buttons = [...document.querySelectorAll(".menu-button")];
    const openedUrls = buttons.map(button => button.target === "_blank" && button.getAttribute("href"));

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
            await popup.close();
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
            await popup.close();
            // 마우스를 올리면 1.15배로 커진다
            const wrong = names.filter((item, i) => item.name !== pages[shown[i]].name[language] || item.lines !== 1 || item.width * 1.15 > item.room);
            check(`${language} 메뉴 이름 ${start + 1}번째부터: 커져도 버튼 안에 한 줄로 들어감`, !wrong.length, wrong);
        }
    }
}

// 6. 키보드로 팝업을 쓰고, 설정 화면에서 단축키 상태를 볼 수 있는지 확인한다
async function testKeyboard(browser) {
    const baseUrl = await browser.installExtension();
    const popup = await browser.openPage(baseUrl + "index.html");
    await popup.waitUntil(popupReady, slotCount);
    const pressTabUntil = async id => {
        for (let count = 1; count <= 20; count++) {
            await popup.pressKey("Tab", 9);
            if (await popup.run(() => document.activeElement.id) === id) {
                return count;
            }
        }
    };
    await pressTabUntil("menu-button-1");
    check("키보드: Tab을 누르면 다음 버튼으로 이동", await pressTabUntil("menu-button-6") === 5);
    await popup.settle();
    const focused = await popup.run(() => {
        const button = document.getElementById("menu-button-6");
        return { outline: getComputedStyle(button).outlineStyle, scale: getComputedStyle(button.querySelector("img")).transform };
    });
    check("키보드: 고른 버튼에 테두리가 생기고 커짐", focused.outline === "solid" && focused.scale.includes("1.15"), focused);
    await popup.screenshot("popup-keyboard.png");

    // 학과를 고르지 않은 "나의 학과"는 설정 화면을 열므로 외부 사이트에 접속하지 않고 시험할 수 있다
    await popup.pressKey("Enter", 13, "\r");
    await sleep(500);
    check("키보드: Enter를 누르면 새 탭에서 열림", await browser.countTabs(baseUrl + "settings.html") === 1);

    const settings = await browser.openPage(baseUrl + "settings.html");
    await settings.waitUntil(() => document.getElementById("shortcut-key")?.textContent);
    const readShortcut = () => document.getElementById("shortcut-key").textContent;
    check("단축키: 키를 정하지 않으면 꺼짐으로 표시", await settings.run(readShortcut) === "꺼짐", await settings.run(readShortcut));
    await settings.run(() => document.getElementById("change-shortcut-button").click());
    await sleep(500);
    check("단축키: 버튼을 누르면 크롬의 단축키 페이지가 열림", await browser.countTabs("chrome://extensions/shortcuts") === 1);

    // 키는 크롬의 단축키 페이지에서만 정할 수 있으므로, 키를 정하고 돌아온 상황을 흉내 낸다
    await settings.run(() => {
        chrome.commands.getAll = async () => [{ name: "_execute_action", shortcut: "Alt+K" }];
        window.dispatchEvent(new Event("focus"));
    });
    await sleep(100);
    check("단축키: 설정 화면으로 돌아오면 정한 키를 표시", await settings.run(readShortcut) === "Alt+K", await settings.run(readShortcut));
}

// 7. 내 링크를 추가하고, 고치고, 지울 수 있는지 확인한다
async function testMyLinks(browser) {
    const texts = readJson("data/languages.json");
    const pageCount = Object.keys(readJson("data/pages.json")).length;
    const baseUrl = await browser.installExtension();
    const settings = await browser.openPage(baseUrl + "settings.html");
    const reopen = async language => {
        await settings.run(async language => {
            await chrome.storage.sync.set({ language });
            document.title = "";
            location.reload();
        }, language);
        await settings.waitUntil(settingsReady, language, pageCount);
    };
    await settings.waitUntil(settingsReady, "ko", pageCount);

    const add = () => settings.run(() => document.getElementById("add-link-button").click());
    // 해당 줄에 이름과 주소를 적고 저장한 뒤 안내 문구를 돌려준다
    const save = (row, name, url) => settings.run(async (row, name, url) => {
        const element = document.querySelectorAll(".link-row")[row];
        const message = document.getElementById("link-message");
        message.textContent = "";
        if (name !== null) element.querySelector(".link-name").value = name;
        if (url !== null) element.querySelector(".link-url").value = url;
        element.querySelector(".save-link").click();
        for (let i = 0; i < 50 && !message.textContent; i++) await new Promise(resolve => setTimeout(resolve, 20));
        return message.textContent;
    }, row, name, url);
    const pickIcon = (row, key) => settings.run((row, key) => {
        const element = document.querySelectorAll(".link-row")[row];
        element.querySelector(".change-icon").click();
        element.querySelector(`.icon-picker [data-key="${key}"]`).click();
    }, row, key);
    // 그림 파일을 만들어 올린다. type이 text/plain이면 그림이 아닌 파일을 올린다
    const upload = (row, type) => settings.run(async (row, type) => {
        const canvas = document.createElement("canvas");
        canvas.width = 1500;
        canvas.height = 500;
        const context = canvas.getContext("2d");
        const noise = context.createImageData(1500, 500);
        for (let i = 0; i < noise.data.length; i++) noise.data[i] = i % 4 === 3 ? 255 : Math.random() * 256;
        context.putImageData(noise, 0, 0);
        const blob = type === "image/png" ? await new Promise(resolve => canvas.toBlob(resolve, type)) : new Blob(["그림이 아님"], { type });
        const files = new DataTransfer();
        files.items.add(new File([blob], "test", { type }));
        const element = document.querySelectorAll(".link-row")[row];
        const before = element.querySelector(".link-icon").src;
        document.getElementById("link-message").textContent = "";
        const input = element.querySelector("input[type=file]");
        input.files = files.files;
        input.dispatchEvent(new Event("change"));
        for (let i = 0; i < 100 && element.querySelector(".link-icon").src === before && !document.getElementById("link-message").textContent; i++) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        return document.getElementById("link-message").textContent;
    }, row, type);
    const readStorage = () => settings.run(() => chrome.storage.sync.get(null));
    const linkKeys = saved => Object.keys(saved).filter(key => key.startsWith("link-")).sort();
    const choose = async (slot, key) => {
        await settings.run((slot, key) => document.querySelector(`#button-link-${slot} [data-key="${key}"]`).click(), slot, key);
        await sleep(200);
    };
    const readPopupSlot = async slot => {
        const popup = await browser.openPage(baseUrl + "index.html");
        await popup.waitUntil(popupReady, slotCount);
        await popup.settle();
        const result = await popup.run(slot => {
            const button = document.getElementById(`menu-button-${slot}`);
            const image = button.querySelector("img");
            // 두 줄이 넘는 글씨는 줄임표(…)로 잘리므로 글씨가 아니라 글씨 칸의 크기를 잰다
            const text = button.querySelector("p");
            const padding = parseFloat(getComputedStyle(text).paddingLeft) * 2;
            const [width, height] = [text.clientWidth - padding, text.clientHeight];
            return { name: button.innerText, url: button.getAttribute("href"), image: image.getAttribute("src"), size: [image.naturalWidth, image.naturalHeight],
                fits: width * 1.15 <= button.clientWidth && height <= 34, overflowing: button.scrollHeight > button.clientHeight || button.scrollWidth > button.clientWidth };
        }, slot);
        await popup.close();
        // 뒤에 있는 탭은 타이머가 1초에 한 번만 움직이므로, 설정 화면을 다시 앞으로 가져온다
        await settings.settle();
        return result;
    };

    // 추가
    await add();
    let message = await save(0, " 우리 연구실 ", "lab.example.com/a?b=1");
    let saved = await readStorage();
    const [first] = linkKeys(saved);
    check("내 링크: 이름과 주소를 저장하고 https://를 붙임",
        saved[first]?.name === "우리 연구실" && saved[first]?.url === "https://lab.example.com/a?b=1", saved);
    check("내 링크: 저장했다고 알려 줌", message.includes("우리 연구실"), message);
    check("내 링크: 새로고침 없이 16칸 모두에서 고를 수 있음",
        await settings.run(key => document.querySelectorAll(`[id^=button-link-] [data-key="${key}"]`).length, first) === slotCount);
    check("내 링크: 메뉴 설명에는 나오지 않음", await settings.run(() => document.querySelectorAll("#page-descriptions dt").length) === pageCount);
    await choose(3, first);
    let slot = await readPopupSlot(3);
    check("내 링크: 팝업에 이름, 주소, Q 로고가 나옴",
        slot.name === "우리 연구실" && slot.url === "https://lab.example.com/a?b=1" && slot.image.endsWith("logo/logo_q.png"), slot);

    // 잘못된 값
    await add();
    for (const [name, url] of [["", "example.com"], ["이름", ""], ["이름", "javascript:alert(1)"], ["이름", "javascript://example.com/%0aalert(1)"], ["이름", "data:text/html,a"],
        ["이름", "file:///C:/a.txt"], ["이름", "ftp://example.com"], ["이름", "chrome://extensions"], ["이름", "me@example.com"], ["이름", "연구실"], ["이름", "우리 연구실.com"]]) {
        message = await save(1, name, url);
        check(`내 링크: 저장하지 않음 ("${name}", "${url}")`, message === texts.ko.linkInvalid && linkKeys(await readStorage()).length === 1, message);
    }
    message = await save(1, "이름", "example.com/" + "a".repeat(9000));
    check("내 링크: 저장 공간을 넘으면 실패했다고 알려 줌", message === texts.ko.saveFailed && linkKeys(await readStorage()).length === 1, message);
    const goodUrls = { "http://localhost:3000": "http://localhost:3000/", "HTTPS://Example.com": "https://example.com/", " www.kaist.ac.kr ": "https://www.kaist.ac.kr/", "192.168.0.1:8080/a": "https://192.168.0.1:8080/a" };
    const converted = await settings.run(urls => urls.map(url => normalizeUrl(url)), Object.keys(goodUrls));
    check("내 링크: 올바른 주소는 받아들임", converted.join() === Object.values(goodUrls).join(), converted);

    // 수정. 두 번째 줄에 적던 내용은 그대로 남아야 한다
    await settings.run(() => { document.querySelectorAll(".link-name")[1].value = "적는 중"; });
    await pickIcon(0, "도서관");
    await save(0, "연구실", null);
    check("내 링크: 이름을 고치면 고른 칸에 바로 반영됨",
        (await settings.run(() => document.querySelector("#button-link-3 .selected").textContent)) === "연구실");
    check("내 링크: 다른 줄에 적던 내용이 남아 있음", await settings.run(() => document.querySelectorAll(".link-name")[1].value) === "적는 중");
    slot = await readPopupSlot(3);
    check("내 링크: 준비된 아이콘으로 바꿀 수 있음", slot.name === "연구실" && slot.image.endsWith("menu/library.svg"), slot);

    // 이미지 올리기
    message = await upload(0, "text/plain");
    check("내 링크: 그림이 아닌 파일은 거절함", message === texts.ko.imageInvalid, message);
    await upload(0, "image/png");
    message = await save(0, null, null);
    saved = await readStorage();
    const iconKey = Object.keys(saved).find(key => key.startsWith("linkIcon-"));
    check("내 링크: 큰 이미지도 한 항목의 한도(8KB)보다 작게 저장됨",
        iconKey && (iconKey + JSON.stringify(saved[iconKey])).length < 8192, [message, saved[iconKey]?.length]);
    await reopen("ko");
    slot = await readPopupSlot(3);
    check("내 링크: 올린 이미지가 새로고침한 뒤에도 나옴", slot.image.startsWith("data:image/webp") && slot.size.join() === "96,96", slot.size);
    const corner = await settings.run(async source => {
        const image = new Image();
        image.src = source;
        await image.decode();
        const context = document.createElement("canvas").getContext("2d");
        context.drawImage(image, 0, 0);
        return [context.getImageData(48, 4, 1, 1).data[3], context.getImageData(4, 48, 1, 1).data[3]];
    }, slot.image);
    check("내 링크: 가로로 긴 이미지를 자르지 않고 위아래를 비움", corner[0] === 0 && corner[1] > 200, corner);
    await pickIcon(0, "Q");
    await save(0, null, null);
    check("내 링크: 아이콘을 바꾸면 쓰지 않는 이미지를 지움", !Object.keys(await readStorage()).some(key => key.startsWith("linkIcon-")));

    // 긴 이름과 화면
    const longNames = ["가".repeat(16), "W".repeat(16), "Google Scholar"];
    for (const [i, name] of longNames.entries()) {
        await add();
        await save(i + 1, name, "example.com");
    }
    saved = await readStorage();
    check("내 링크: 이름을 16자까지만 적을 수 있음", await settings.run(() => [...document.querySelectorAll(".link-name")].every(input => input.maxLength === 16)));
    for (const [i, name] of longNames.entries()) {
        await choose(i + 4, linkKeys(saved)[i + 1]);
        slot = await readPopupSlot(i + 4);
        check(`내 링크: 긴 이름도 팝업 버튼 안에 들어감 (${name})`, slot.name.replace(/\s/g, "") === name.replace(/\s/g, "") && slot.fits && !slot.overflowing, slot);
    }
    await settings.run(() => document.querySelector(".link-row .change-icon").click());
    let screen = await settings.run(readSettingsPage);
    check("내 링크: 긴 이름이 있어도 설정 화면에 넘침 없음", !screen.overflowing.length && !screen.tooWide && !screen.broken, screen);
    await settings.screenshot("links-Light.png");
    await settings.run(() => document.querySelector('#theme-color-button [data-key="Dark"]').click());
    await settings.screenshot("links-Dark.png");
    const popup = await browser.openPage(baseUrl + "index.html");
    await popup.waitUntil(popupReady, slotCount);
    await popup.screenshot("links-popup.png");
    await settings.settle();

    // 삭제. 5번 칸에도 넣어 겹침 표시가 함께 사라지는지 본다
    await choose(5, first);
    const remove = answer => settings.run(async answer => {
        window.confirm = () => answer;
        document.querySelector(".link-row .delete-link").click();
        await new Promise(resolve => setTimeout(resolve, 300));
    }, answer);
    await remove(false);
    check("내 링크: 삭제를 취소하면 그대로 남음", linkKeys(await readStorage()).includes(first));
    await remove(true);
    saved = await readStorage();
    const slots = await settings.run(readSlots);
    const selected = await settings.run(() => [3, 5].map(slot => document.querySelector(`#button-link-${slot} .selected`).dataset.key));
    check("내 링크: 삭제하면 저장값이 지워지고 그 칸은 기본 메뉴로 돌아감",
        !saved[first] && !saved.Page3 && !saved.Page5 && selected.join() === "메일,OTL" && slots[2].note === "", [saved, selected, slots[2].note]);

    // 다른 언어와 개수 제한
    await settings.run(keys => chrome.storage.sync.remove(keys), linkKeys(saved));
    for (const language of ["en", "zh"]) {
        await reopen(language);
        await add();
        await save(0, "Lab", "example.com");
        await settings.run(() => document.querySelector(".change-icon").click());
        screen = await settings.run(readSettingsPage);
        check(`${language} 내 링크: 한국어가 남지 않고 넘침 없음`, !screen.korean.length && !screen.broken && !screen.overflowing.length, screen);
        await settings.run(keys => chrome.storage.sync.remove(keys), linkKeys(await readStorage()));
    }
    await reopen("ko");
    for (let i = 0; i < 12; i++) {
        await add();
    }
    check("내 링크: 10개까지만 추가할 수 있음", await settings.run(() =>
        document.querySelectorAll(".link-row").length === 10 && document.getElementById("add-link-button").disabled));
    await settings.run(() => document.querySelector(".delete-link").click());
    check("내 링크: 저장하지 않은 줄은 묻지 않고 지우고 다시 추가할 수 있음", await settings.run(() =>
        document.querySelectorAll(".link-row").length === 9 && !document.getElementById("add-link-button").disabled));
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
            // rmSync는 다시 시도하는 동안 함께 돌던 다른 시험까지 멈추게 하므로 쓰지 않는다
            await fs.promises.rm(profileFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        } catch {
            console.log("임시 프로필을 지우지 못했습니다:", profileFolder);
        }
    }
}

async function main() {
    console.log("시험할 폴더:", extensionFolder);
    testFiles();
    fs.mkdirSync(outputFolder, { recursive: true });

    // 오래 걸리는 것부터 세 개씩 동시에 실행한다. 남은 메모리가 3GB보다 적으면 컴퓨터가 느려지므로 하나씩 실행한다
    const parallel = os.freemem() > 3 * 1024 ** 3 ? 3 : 1;
    const tests = [testScreens, testMyLinks, testOverlaps, testKeyboard, testPopupHover, testMenuNames];
    const errors = [];
    async function runNextTests() {
        while (tests.length) {
            const test = tests.shift();
            await runInBrowser(test).catch(error => errors.push(`${test.name}: ${error.message}`));
        }
    }
    await Promise.all(Array.from({ length: parallel }, runNextTests));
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
