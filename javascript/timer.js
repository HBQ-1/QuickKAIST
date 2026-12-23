// 학기 날짜는 data/semesters.json에 있다. 새 학사일정이 나오면 그 파일에 학기를 추가한다.
// 출처: https://www.kaist.ac.kr/kr/html/edu/03110101.html
window.addEventListener('DOMContentLoaded', async function() {
    const [semesters, languages, settings] = await Promise.all([
        fetch("../data/semesters.json").then(response => response.json()),
        fetch("../data/languages.json").then(response => response.json()),
        chrome.storage.sync.get(null)
    ]);
    const texts = languages[getLanguage(settings)];
    const timer = document.getElementById("semester-timer");

    function updateTimer() {
        timer.innerText = getTimerText(semesters, new Date(), texts);
    }
    updateTimer();
    setInterval(updateTimer, 1000);
});

function getTimerText(semesters, now, texts) {
    // 앞으로 남은 개강과 종강 중 가장 가까운 것을 찾는다
    const nextEvent = getSemesterEvents(semesters).find(event => event.time > now);
    if (!nextEvent) {
        return texts.noSemester;
    }
    return fillText(texts[nextEvent.text], {time: formatRemainingTime(nextEvent.time - now, texts)});
}

function getSemesterEvents(semesters) {
    // +09:00은 한국 시간이라는 뜻. 개강은 그날이 시작될 때, 종강은 그날이 끝날 때를 기준으로 한다
    return semesters.flatMap(semester => [
        { text: "untilStart", time: new Date(`${semester.start}T00:00:00+09:00`) },
        { text: "untilEnd", time: new Date(`${semester.end}T24:00:00+09:00`) }
    ]);
}

function formatRemainingTime(milliseconds, texts) {
    // 올림하면 실제보다 길게 나오므로 버림(Math.floor)으로 계산한다
    const totalSeconds = Math.floor(milliseconds / 1000);
    const days = Math.floor(totalSeconds / (60 * 60 * 24));
    const hours = Math.floor(totalSeconds / (60 * 60)) % 24;
    const minutes = Math.floor(totalSeconds / 60) % 60;
    const seconds = totalSeconds % 60;

    const time = fillText(texts.time, {hours, minutes, seconds});
    return days > 0 ? fillText(texts.days, {days}) + time : time;
}
