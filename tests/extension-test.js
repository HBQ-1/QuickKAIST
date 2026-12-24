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
            // 실제 마우스처럼 조금씩 움직인다. 첫 신호는 이전 위치를 몰라 움직인 거리가 0으로 나온다
            await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 2, y: y + 2 }, sessionId);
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
        async function capture() {
            await settle();
            return (await send("Page.captureScreenshot", { format: "png" }, sessionId)).data;
        }
        async function screenshot(name) {
            fs.writeFileSync(path.join(outputFolder, name), Buffer.from(await capture(), "base64"));
        }
        // 다 쓴 탭을 닫아 메모리를 아낀다
        const close = () => send("Target.closeTarget", { targetId });
        return { run, waitUntil, settle, moveMouse, pressKey, resize, capture, screenshot, close };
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

        // 메일 앱이 없는 사람도 보낼 수 있도록 주소를 보여 주고 복사할 수 있어야 한다
        const feedback = await settings.run(async () => {
            let copied;
            navigator.clipboard.writeText = async text => { copied = text; };
            const address = document.getElementById("feedback-address").textContent;
            const link = new URL(document.getElementById("send-mail-link").href);
            document.getElementById("copy-address-button").click();
            await new Promise(resolve => setTimeout(resolve, 50));
            return {
                address, copied, protocol: link.protocol, to: decodeURIComponent(link.pathname), subject: link.searchParams.get("subject"),
                body: link.searchParams.get("body"), message: document.getElementById("feedback-message").textContent,
                hasPlus: link.search.includes("+")
            };
        });
        check(`${language} 설정: 오류·건의 메일의 받는 사람, 제목, 버전이 채워짐`,
            /^[^@\s]+@[^@\s]+$/.test(feedback.address) && feedback.protocol === "mailto:" && feedback.to === feedback.address && !feedback.hasPlus &&
            feedback.subject === texts[language].feedbackSubject && feedback.body?.includes(readJson("manifest.json").version), feedback);
        check(`${language} 설정: 메일 주소를 복사하고 알려 줌`,
            feedback.copied === feedback.address && feedback.message === texts[language].addressCopied, feedback);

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
    // 표시는 마지막에 고른 버튼에 남으므로, 6번 버튼으로 옮겨 다른 버튼을 원래 크기로 되돌린다
    const moveAway = async () => {
        const { button } = await popup.run(measure, 6);
        await popup.moveMouse(button.left + button.width / 2, button.top + button.height / 2);
    };
    for (const slot of [1, 4, 13, 16]) {
        await moveAway();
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
        await moveAway();
        const restored = await popup.run(measure, slot);
        check(`확대: ${slot}번에서 다른 버튼으로 옮기면 원래 크기로 돌아옴`, JSON.stringify(restored) === JSON.stringify(before), { before, restored });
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
            // 가운데 버튼은 처음부터 커져 있으므로 원래 크기로 되돌리고 잰다
            await popup.run(() => document.activeElement.blur());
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
    // 지금 고른 버튼과 커진 버튼의 번호를 읽는다. 둘은 언제나 같은 버튼 하나여야 한다
    const readMark = () => {
        const buttons = [...document.querySelectorAll(".menu-button")];
        return {
            focused: buttons.indexOf(document.activeElement) + 1,
            enlarged: buttons.flatMap((button, i) => getComputedStyle(button.querySelector("img")).transform === "none" ? [] : [i + 1]),
            outlined: buttons.flatMap((button, i) => getComputedStyle(button).outlineStyle === "solid" ? [i + 1] : [])
        };
    };
    const isMarked = (mark, slot) => mark.focused === slot && mark.enlarged.join() === String(slot) && mark.outlined.join() === String(slot);
    const arrowCodes = { Left: 37, Up: 38, Right: 39, Down: 40 };

    let popup;
    const startSlots = { 3: 5, 5: 13, 4: 6 };
    for (const size of [3, 5, 4]) {
        const page = await browser.openPage(baseUrl + "settings.html");
        await page.waitUntil(() => document.title !== "");
        await page.run(gridSize => chrome.storage.sync.set({ gridSize }), size);
        await page.close();
        popup = await browser.openPage(baseUrl + "index.html");
        await popup.waitUntil(popupReady, size * size);
        await popup.settle();
        const mark = await popup.run(readMark);
        check(`키보드 ${size}x${size}: 열자마자 가운데(${startSlots[size]}번)에 표시가 있음`, isMarked(mark, startSlots[size]), mark);

        const press = async (...arrows) => {
            for (const arrow of arrows) {
                await popup.pressKey("Arrow" + arrow, arrowCodes[arrow]);
            }
            return popup.run(() => Number(document.activeElement.id.replace("menu-button-", "")));
        };
        const moved = [await press("Right"), await press("Down"), await press("Left"), await press("Up")];
        const from = startSlots[size];
        check(`키보드 ${size}x${size}: 방향키로 옆 버튼으로 이동`, moved.join() === [from + 1, from + 1 + size, from + size, from].join(), moved);
        const all = arrow => Array(size + 1).fill(arrow);
        const corners = [await press(...all("Left"), ...all("Up")), await press(...all("Right")), await press(...all("Down")), await press(...all("Left"))];
        check(`키보드 ${size}x${size}: 끝에서는 멈춤`, corners.join() === [1, size, size * size, size * size - size + 1].join(), corners);
        if (size !== 4) {
            await popup.close();
        }
    }

    // 4x4 팝업에서 마우스, Tab, Enter를 함께 쓴다
    const [x, y] = await popup.run(() => {
        const { left, top, width, height } = document.getElementById("menu-button-1").getBoundingClientRect();
        return [left + width / 2, top + height / 2];
    });
    await popup.moveMouse(x, y);
    let mark = await popup.run(readMark);
    check("키보드: 마우스를 움직이면 표시도 그 버튼으로 옮겨 감", isMarked(mark, 1), mark);
    await popup.pressKey("ArrowRight", 39);
    await popup.settle();
    mark = await popup.run(readMark);
    check("키보드: 마우스가 올라가 있어도 방향키로 고른 버튼만 커짐", isMarked(mark, 2), mark);
    await popup.run(() => document.getElementById("menu-button-9").dispatchEvent(new MouseEvent("mousemove", { bubbles: true })));
    mark = await popup.run(readMark);
    check("키보드: 마우스를 움직이지 않으면 표시가 그대로임", mark.focused === 2, mark);
    await popup.pressKey("Tab", 9);
    check("키보드: Tab을 누르면 다음 버튼으로 이동", await popup.run(() => document.activeElement.id) === "menu-button-3");
    await popup.run(() => document.querySelector(".settingButton").focus());
    await popup.pressKey("ArrowDown", 40);
    await popup.settle();
    mark = await popup.run(readMark);
    check("키보드: 버튼 밖에서 방향키를 누르면 가운데로 돌아옴", isMarked(mark, 6), mark);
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

// 8. 팝업을 3x3, 4x4, 5x5로 바꿀 수 있는지 확인한다
async function testGridSizes(browser) {
    const texts = readJson("data/languages.json");
    const pageCount = Object.keys(readJson("data/pages.json")).length;
    const baseUrl = await browser.installExtension();
    const settings = await browser.openPage(baseUrl + "settings.html");
    await settings.waitUntil(settingsReady, "ko", pageCount);
    const readStorage = () => settings.run(() => chrome.storage.sync.get(null));
    const readSize = () => settings.run(() => [
        [...document.querySelectorAll("#grid-size-button .selected")].map(button => button.textContent).join(),
        document.querySelectorAll("[id^=button-link-]").length
    ].join());
    const chooseSize = async size => {
        await settings.run(size => document.querySelector(`#grid-size-button [data-key="${size}"]`).click(), size);
        await settings.waitUntil(count => document.querySelectorAll("[id^=button-link-]").length === count, size * size);
        await settings.settle();
    };
    const choosePage = async (slot, key) => {
        await settings.run((slot, key) => document.querySelector(`#button-link-${slot} [data-key="${key}"]`).click(), slot, key);
        await settings.waitUntil((slot, key) => document.querySelector(`#button-link-${slot} .selected`)?.dataset.key === key, slot, key);
    };
    const reopen = async values => {
        await settings.run(async values => {
            await chrome.storage.sync.clear();
            await chrome.storage.sync.set(values);
            document.title = "";
            location.reload();
        }, values);
        await settings.waitUntil(settingsReady, values.language || "ko", pageCount);
    };

    check("배열: 고르지 않으면 4x4", await readSize() === "4x4,16", await readSize());
    await settings.run(() => { window.notReloaded = true; });
    for (const size of [5, 3]) {
        await chooseSize(size);
        check(`배열 ${size}x${size}: 설정 화면의 칸 수가 바로 바뀜`, await readSize() === `${size}x${size},${size * size}`, await readSize());
        const lines = await settings.run(() => {
            const tops = [...document.querySelectorAll("[id^=button-link-]")].map(slot => slot.getBoundingClientRect().top);
            return tops.map(top => tops.filter(other => Math.abs(other - top) < 5).length);
        });
        check(`배열 ${size}x${size}: 설정 화면의 칸도 팝업처럼 ${size}개씩 놓임`, lines.every(count => count === size), lines);
        const slots = await settings.run(readSlots);
        check(`배열 ${size}x${size}: 처음에는 겹치는 칸이 없음`, slots.every(slot => slot.note === ""), slots.map(slot => slot.note));
    }

    // 25번 칸은 3x3에서는 보이지 않지만 저장값은 남아 있어야 한다
    await chooseSize(5);
    await choosePage(25, "KLMS");
    const readNote = () => settings.run(() => document.getElementById("overlap-note-2").textContent);
    check("배열: 5x5에서는 25번 칸과의 겹침을 알려 줌", await readNote() === "25번이랑 겹칩니다", await readNote());
    await chooseSize(3);
    check("배열: 보이지 않는 칸과는 겹친다고 하지 않음", await readNote() === "", await readNote());
    await chooseSize(5);
    check("배열: 다시 늘리면 골라 둔 메뉴가 그대로 있음",
        await settings.run(() => document.querySelector("#button-link-25 .selected")?.dataset.key) === "KLMS");
    check("배열: 새로고침 없이 바뀜", await settings.run(() => window.notReloaded === true));

    // 보이지 않는 칸에 넣은 내 링크를 지워도 저장값이 남지 않아야 한다
    await reopen({ gridSize: 3, "link-1": { name: "연구실", url: "https://example.com/", icon: "Q" }, Page25: "link-1", Page1: "link-1" });
    check("배열: 저장한 배열로 열림", await readSize() === "3x3,9", await readSize());
    await settings.run(async () => {
        window.confirm = () => true;
        document.querySelector(".link-row .delete-link").click();
        await new Promise(resolve => setTimeout(resolve, 300));
    });
    const left = Object.keys(await readStorage());
    check("배열: 링크를 지우면 보이지 않는 칸의 저장값도 지움", left.join() === "gridSize", left);

    // 가장 긴 이름 두 개를 넣어 언어마다 팝업을 확인한다
    const longNames = {
        "link-1": { name: "가".repeat(16), url: "https://example.com/", icon: "Q" }, "link-2": { name: "W".repeat(16), url: "https://example.com/", icon: "Q" }
    };
    for (const language of languages) {
        for (const size of [3, 5]) {
            const theme = size === 3 ? "Light" : "Dark";
            await reopen({ language, theme, gridSize: size, ...longNames, Page1: "link-1", Page2: "link-2" });
            const screen = await settings.run(readSettingsPage);
            check(`${language} 배열 ${size}x${size}: 설정 화면에 빈 글자와 넘침 없음`, !screen.broken && !screen.overflowing.length && !screen.tooWide, screen);
            await settings.screenshot(`grid-settings-${language}-${size}.png`);

            const popup = await browser.openPage(baseUrl + "index.html");
            await popup.waitUntil(popupReady, size * size);
            await popup.screenshot(`grid-popup-${language}-${size}.png`);
            const popupScreen = await popup.run(readPopup);
            check(`${language} 배열 ${size}x${size}: 팝업에 넘침 없음, 높이 ${popupScreen.height}px`,
                !popupScreen.overflowing.length && popupScreen.height <= maxPopupHeight, popupScreen);
            const width = await popup.run(() => document.body.offsetWidth);
            check(`${language} 배열 ${size}x${size}: 팝업 폭이 칸 수에 맞음`, width === size * 100, width);

            // 타이머에 나올 수 있는 가장 긴 문구를 넣어 본다
            const text = texts[language];
            const longTime = text.days.replace("{days}", "188") + text.time.replace("{hours}", "23").replace("{minutes}", "59").replace("{seconds}", "59");
            const timers = await popup.run(messages => messages.map(message => {
                const timer = document.getElementById("semester-timer");
                timer.innerText = message;
                const range = document.createRange();
                range.selectNodeContents(timer);
                return [message, range.getClientRects().length, Math.round(range.getBoundingClientRect().width), timer.clientWidth];
            }), [text.untilStart.replace("{time}", longTime), text.untilEnd.replace("{time}", longTime), text.noSemester]);
            check(`${language} 배열 ${size}x${size}: 긴 타이머 문구도 한 줄에 들어감`,
                timers.every(([, lines, width, room]) => lines === 1 && width < room), timers);

            if (size === 5) {
                const empty = await popup.run(() => [23, 24, 25].map(slot => {
                    const button = document.getElementById(`menu-button-${slot}`);
                    return [button.innerText, new URL(button.href).pathname].join();
                }));
                check(`${language} 배열 5x5: 빈 칸은 설정 화면을 여는 추가 버튼임`, empty.every(item => item === `${text.addPage},/html/settings.html`), empty);
            }
            // 두 줄 이름(1, 2번)과 마지막 버튼이 커져도 버튼 안에 있어야 한다
            for (const slot of [1, 2, size * size]) {
                await popup.run(slot => document.getElementById(`menu-button-${slot}`).focus(), slot);
                await popup.settle();
                const box = await popup.run(slot => {
                    const button = document.getElementById(`menu-button-${slot}`);
                    return [button, button.querySelector("img"), button.querySelector("p")].map(element => {
                        const { left, top, right, bottom } = element.getBoundingClientRect();
                        return { left, top, right, bottom };
                    });
                }, slot);
                const [button, image, name] = box;
                check(`${language} 배열 ${size}x${size}: ${slot}번 버튼이 커져도 글씨와 그림이 버튼 안에 있음`,
                    image.top >= button.top && image.bottom <= name.top && name.bottom <= button.bottom, box);
            }
            await popup.close();
        }
    }
}

// 글씨와 그림을 숨기고 찍은 화면에서, 글씨가 놓이는 자리의 배경색을 재어 명암비를 구한다
// 사진이 복잡하면 자리마다 색이 다르므로 가장 읽기 어려운 점의 값을 돌려준다
async function measureContrast(popup) {
    await popup.run(() => {
        const style = document.createElement("style");
        style.id = "hide-text";
        style.textContent = "* { color: transparent !important; } img { visibility: hidden; }";
        document.head.appendChild(style);
    });
    const screen = await popup.capture();
    return popup.run(async screen => {
        document.getElementById("hide-text").remove();
        const image = new Image();
        image.src = "data:image/png;base64," + screen;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.drawImage(image, 0, 0);

        const brightness = ([red, green, blue]) => [red, green, blue].map(value => value / 255)
            .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
            .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
        const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        // 테두리와 여백을 빼고 글씨나 그림이 실제로 놓이는 자리만 잰다
        const getContentBox = element => {
            const content = document.createRange();
            content.selectNodeContents(element);
            const { left, top, right, bottom } = (element.tagName === "IMG" ? element : content).getBoundingClientRect();
            const style = element.tagName === "IMG" && getComputedStyle(element);
            const padding = side => style ? parseFloat(style["padding" + side]) : 0;
            return [left + padding("Left"), top + padding("Top"), right - padding("Right"), bottom - padding("Bottom")].map(Math.round);
        };
        const worst = (element, color) => {
            const [left, top, right, bottom] = getContentBox(element);
            const { data } = context.getImageData(left, top, right - left, bottom - top);
            let result = 21;
            for (let i = 0; i < data.length; i += 4) {
                result = Math.min(result, contrast(brightness(data.subarray(i, i + 3)), brightness(color)));
            }
            return Math.round(result * 10) / 10;
        };
        // 가장 밝은 점과 가장 어두운 점의 차이. 작을수록 사진의 무늬가 글씨를 방해하지 않는다
        const pattern = element => {
            const [left, top, right, bottom] = getContentBox(element);
            const { data } = context.getImageData(left, top, right - left, bottom - top);
            const values = data.filter((_, i) => i % 4 === 1);
            return Math.max(...values) - Math.min(...values);
        };
        const all = selector => [...document.querySelectorAll(selector)];
        const dark = getComputedStyle(document.body).backgroundColor === "rgb(30, 30, 30)";
        const textColor = dark ? [255, 255, 255] : [0, 0, 0];
        // 아이콘은 진한 파란 선과 연한 파란 면으로 되어 있어, 밝은 배경에서는 선이, 어두운 배경에서는 면이 보인다
        const iconColor = dark ? [220, 236, 249] : [31, 111, 178];
        const pixel = (x, y) => [...context.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3);
        const buttons = all(".menu-button").map(button => button.getBoundingClientRect());
        const selected = document.activeElement.getBoundingClientRect();
        return {
            text: Math.min(...all(".menu-button p, .semester-timer, .footer > div, #settingsButtonImage, #repositoryButtonImage").map(element => worst(element, textColor))),
            icon: Math.min(...all(".menu-button img, .wordmark").map(element => worst(element, iconColor))),
            pattern: Math.max(...all(".menu-button:not(:focus) p, .semester-timer, .footer > div").map(pattern)),
            footerColors: all(".footer > div, .footer a").map(element => getComputedStyle(element).color),
            gap: pixel((buttons[0].right + buttons[1].left) / 2, buttons[0].top + 40),
            selected: pixel(selected.left + 6, selected.top + selected.height / 2)
        };
    }, screen);
}

async function testBackground(browser) {
    const texts = readJson("data/languages.json");
    const pageCount = Object.keys(readJson("data/pages.json")).length;
    const baseUrl = await browser.installExtension();
    const settings = await browser.openPage(baseUrl + "settings.html");
    await settings.waitUntil(settingsReady, "ko", pageCount);

    // 그림 파일을 만들어 고르고, 안내 문구가 나오면 그 문구를 돌려준다
    const choose = (kind, width = 800, height = 600) => settings.run(async (kind, width, height) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (kind === "noise") {
            const noise = context.createImageData(width, height);
            for (let i = 0; i < noise.data.length; i++) noise.data[i] = i % 4 === 3 ? 255 : Math.random() * 256;
            context.putImageData(noise, 0, 0);
        } else if (kind === "busy") {
            for (let x = 0; x < width; x += 12) {
                for (let y = 0; y < height; y += 12) {
                    context.fillStyle = ["black", "white", "red", "blue"][(x + y * 3) / 12 % 4];
                    context.fillRect(x, y, 12, 12);
                }
            }
        } else {
            context.fillStyle = kind === "rotated" ? "blue" : kind;
            context.fillRect(0, 0, width, height);
            if (kind === "rotated") {
                context.fillStyle = "red";
                context.fillRect(0, 0, width / 2, height);
            }
        }
        const type = kind === "text" ? "text/plain" : kind === "rotated" ? "image/jpeg" : "image/png";
        let blob = kind === "text" ? new Blob(["그림이 아님"], { type }) : await new Promise(resolve => canvas.toBlob(resolve, type));
        if (kind === "rotated") {
            // 휴대전화 사진처럼 "오른쪽으로 90도 돌려서 보여 주기"를 적어 넣는다 (EXIF Orientation 6)
            const direction = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
            blob = new Blob([blob.slice(0, 2), new Uint8Array(direction), blob.slice(2)], { type });
        }
        const files = new DataTransfer();
        files.items.add(new File([blob], "test", { type }));
        const message = document.getElementById("background-message");
        message.textContent = "";
        const input = document.getElementById("background-file");
        input.files = files.files;
        input.dispatchEvent(new Event("change"));
        for (let i = 0; i < 400 && !message.textContent; i++) await new Promise(resolve => setTimeout(resolve, 20));
        return message.textContent;
    }, kind, width, height);
    const readSaved = () => settings.run(async () => {
        const { background } = await chrome.storage.local.get("background");
        const synced = Object.keys(await chrome.storage.sync.get(null));
        const canReset = !document.getElementById("reset-background-button").disabled;
        if (!background) {
            return { synced, canReset };
        }
        const image = new Image();
        image.src = background;
        await image.decode();
        const { naturalWidth: width, naturalHeight: height } = image;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        const [top, bottom] = [2, height - 3].map(y => [...context.getImageData(width / 2, y, 1, 1).data].slice(0, 3));
        return { synced, canReset, type: background.slice(0, 15), length: background.length, size: [width, height].join(), top, bottom };
    });
    // 실제 팝업과 같은 크기로 줄여야 사진이 잘리는 모습도 실제와 같다
    const openPopup = async (theme, gridSize) => {
        await settings.run(values => chrome.storage.sync.set(values), { theme, gridSize });
        const popup = await browser.openPage(baseUrl + "index.html");
        await popup.waitUntil(popupReady, gridSize ** 2);
        await popup.settle();
        const { height, overflowing } = await popup.run(readPopup);
        await popup.resize(gridSize * 100 + 16, height);
        const image = await popup.run(async () => {
            const { backgroundImage } = getComputedStyle(document.body);
            const [, url] = backgroundImage.match(/url\("(.+)"\)/) || [];
            if (url) {
                const image = new Image();
                image.src = url;
                await image.decode();
            }
            return url || backgroundImage;
        });
        return { popup, height, overflowing, image };
    };

    let saved = await readSaved();
    check("배경: 처음에는 사진이 없고 되돌리기를 누를 수 없음", !saved.type && !saved.canReset, saved);
    const heights = {};
    for (const [theme, size] of [["Light", 3], ["Light", 4], ["Dark", 5]]) {
        const { popup, height, image } = await openPopup(theme, size);
        heights[size] = height;
        const { gap } = await measureContrast(popup);
        // 라이트 모드의 버튼 사이에는 옅은 그림자가 조금 걸친다
        check(`배경: 사진이 없으면 ${theme} 배경은 지금 그대로임`, image === "none" && (theme === "Dark" ? gap.join() === "30,30,30" : Math.min(...gap) >= 250), [image, gap]);
        await popup.close();
    }

    // 사진 고르기
    let message = await choose("text");
    saved = await readSaved();
    check("배경: 그림이 아닌 파일은 거절함", message === texts.ko.imageInvalid && !saved.type && !saved.canReset, [message, saved]);
    message = await choose("noise", 2400, 1200);
    saved = await readSaved();
    check("배경: 큰 사진은 비율을 지키며 줄여서 저장함",
        message === texts.ko.backgroundSaved && saved.type === "data:image/webp" && saved.size === "1600,800" && saved.length <= 1000000 && saved.canReset, [message, saved]);
    check("배경: 사진은 동기화 저장소에 넣지 않음", !saved.synced.some(key => !["theme", "gridSize"].includes(key)), saved.synced);
    await choose("rotated", 400, 200);
    saved = await readSaved();
    check("배경: 휴대전화 사진의 방향을 지키고, 작은 사진은 늘리지 않음",
        saved.size === "200,400" && saved.top[0] > 200 && saved.top[2] < 60 && saved.bottom[2] > 200 && saved.bottom[0] < 60, saved);
    message = await choose("text");
    check("배경: 잘못된 파일을 골라도 전에 고른 사진은 남음", message === texts.ko.imageInvalid && (await readSaved()).size === "200,400", message);
    await settings.run(() => {
        window.realSet = chrome.storage.local.set;
        chrome.storage.local.set = () => Promise.reject(new Error("저장 공간이 없음"));
    });
    message = await choose("black");
    await settings.run(() => { chrome.storage.local.set = window.realSet; });
    check("배경: 저장하지 못하면 알려 주고 전의 사진은 남음", message === texts.ko.backgroundFailed && (await readSaved()).size === "200,400", message);
    await settings.run(() => { document.title = ""; location.reload(); });
    await settings.waitUntil(settingsReady, "ko", pageCount);
    await settings.waitUntil(() => !document.getElementById("reset-background-button").disabled);
    check("배경: 설정 화면을 다시 열어도 사진이 남아 있음", (await readSaved()).canReset);

    // 메뉴를 보기 가장 어려운 사진들. 글씨는 4.5, 아이콘은 3이 웹 접근성 지침(WCAG)의 최소 명암비다
    for (const [theme, photo, size] of [["Light", "black", 4], ["Light", "busy", 3], ["Light", "blue", 5], ["Dark", "white", 4], ["Dark", "busy", 5], ["Dark", "#4a90d9", 3]]) {
        await choose(photo);
        const { popup, height, overflowing, image } = await openPopup(theme, size);
        const name = `배경 ${theme} ${photo} ${size}x${size}`;
        await popup.screenshot(`background-${theme}-${photo.replace("#", "")}-${size}.png`);
        const result = await measureContrast(popup);
        const plain = theme === "Dark" ? 30 : 255;
        check(`${name}: 팝업에 사진이 보임`, image.startsWith("data:image/webp") && result.gap.some(value => Math.abs(value - plain) > 50), result);
        check(`${name}: 글씨 명암비 ${result.text}, 아이콘 ${result.icon}`, result.text >= 4.5 && result.icon >= 3, result);
        check(`${name}: 글씨 뒤에 사진의 무늬가 비치지 않음 (차이 ${result.pattern})`, result.pattern <= 16, result);
        check(`${name}: 아래쪽 글씨도 진한 색임`,
            result.footerColors.every(color => color === (theme === "Dark" ? "rgb(255, 255, 255)" : "rgb(0, 0, 0)")), result.footerColors);
        check(`${name}: 고른 버튼은 사진이 비치지 않아 눈에 띔`, result.selected.every(value => Math.abs(value - plain) <= 12), result.selected);
        check(`${name}: 팝업의 크기는 그대로이고 넘침 없음`, height === heights[size] && !overflowing.length, [height, heights, overflowing]);
        await popup.close();
    }

    // 되돌리기
    await settings.settle();
    await settings.run(async () => {
        document.getElementById("reset-background-button").click();
        await new Promise(resolve => setTimeout(resolve, 300));
    });
    saved = await readSaved();
    check("배경: 되돌리면 저장한 사진을 지움", !saved.type && !saved.canReset, saved);
    const { popup, height, image } = await openPopup("Light", 4);
    const { gap } = await measureContrast(popup);
    check("배경: 되돌리면 팝업도 처음 모습으로 돌아감", image === "none" && Math.min(...gap) >= 250 && height === heights[4], [image, gap, height]);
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

    // 오래 걸리는 것부터 세 개까지 동시에 실행한다. 컴퓨터가 느려지지 않도록 남은 메모리 1GB마다 하나씩만 늘린다
    const parallel = Math.min(3, Math.max(1, Math.floor(os.freemem() / 1024 ** 3)));
    const tests = [testScreens, testMyLinks, testGridSizes, testBackground, testOverlaps, testKeyboard, testPopupHover, testMenuNames];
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
