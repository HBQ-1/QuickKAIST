// 설정 화면의 "배경 사진" 부분. 고른 사진을 보여 주는 코드는 팝업의 index.js에 있다

// 팝업은 가장 클 때 516x588px이므로, 긴 쪽이 1600px이면 선명한 화면에서도 충분하다
const maxBackgroundSize = 1600;
const maxBackgroundLength = 1000000;

async function createBackgroundPicker(texts) {
    const fileInput = document.getElementById('background-file');
    const resetButton = document.getElementById('reset-background-button');
    const message = document.getElementById('background-message');
    function showMessage(text, isError = false) {
        message.textContent = text;
        message.classList.toggle('error', isError);
    }

    fileInput.setAttribute('aria-label', texts.chooseBackground);
    document.getElementById('choose-background-button').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async function() {
        if (!fileInput.files.length) {
            return;
        }
        let background;
        try {
            background = await shrinkBackground(fileInput.files[0]);
        } catch {
            showMessage(texts.imageInvalid, true);
            return;
        } finally {
            fileInput.value = ""; // 같은 파일을 다시 골라도 반응하게 한다
        }
        try {
            await chrome.storage.local.set({background});
        } catch {
            showMessage(texts.backgroundFailed, true);
            return;
        }
        resetButton.disabled = false;
        showMessage(texts.backgroundSaved);
    });
    resetButton.addEventListener('click', async function() {
        await chrome.storage.local.remove("background");
        resetButton.disabled = true;
        showMessage("");
    });
    resetButton.disabled = !await getBackground();
}

// 버튼 배열마다 팝업의 모양이 다르므로 여기서는 자르지 않는다. 팝업이 가운데를 기준으로 잘라서 보여 준다
async function shrinkBackground(file) {
    const image = await openImage(file);
    // 크기가 적혀 있지 않은 SVG는 0으로 나온다
    const width = image.naturalWidth || maxBackgroundSize;
    const height = image.naturalHeight || maxBackgroundSize;
    const scale = Math.min(1, maxBackgroundSize / Math.max(width, height));

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return toWebp(canvas, maxBackgroundLength);
}
