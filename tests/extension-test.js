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
        async function screenshot(name) {
            const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
            fs.writeFileSync(path.join(outputFolder, name), Buffer.from(data, "base64"));
        }
        return { run, waitUntil, screenshot };
    }

    return { process: browser, send, openPage, pageErrors };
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
    const { id } = await browser.send("Extensions.loadUnpacked", { path: extensionFolder });
    const baseUrl = `chrome-extension://${id}/html/`;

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
            await sleep(700); // 버튼 색이 바뀌는 효과가 끝날 때까지 기다린다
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
    check("페이지 오류 없음", !browser.pageErrors.length, browser.pageErrors);
}

async function main() {
    console.log("시험할 폴더:", extensionFolder);
    testFiles();

    fs.mkdirSync(outputFolder, { recursive: true });
    const profileFolder = fs.mkdtempSync(path.join(os.tmpdir(), "quickkaist-test-"));
    const browser = startBrowser(profileFolder);
    const closed = new Promise(resolve => browser.process.once("exit", resolve));
    const timeout = sleep(90000).then(() => { throw new Error("90초 안에 끝나지 않음"); });
    try {
        await Promise.race([testScreens(browser), timeout]);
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

main().catch(error => {
    failures++;
    console.log("오류", error.message);
}).finally(() => {
    console.log(failures ? `\n실패 ${failures}개` : "\n모두 통과");
    process.exit(failures ? 1 : 0);
});
