// 사용자가 고른 이미지 파일을 열고 저장할 수 있는 크기로 줄인다 (내 링크와 배경 사진이 함께 사용)

// 이미지가 아니거나 열 수 없는 파일이면 오류가 난다
async function openImage(file) {
    const fileUrl = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = fileUrl;
        await image.decode();
        return image;
    } finally {
        URL.revokeObjectURL(fileUrl);
    }
}

// 글자 수가 maxLength를 넘지 않을 때까지 화질을 낮춘다
function toWebp(canvas, maxLength) {
    for (let quality = 90; quality >= 0; quality -= 10) {
        const data = canvas.toDataURL("image/webp", quality / 100);
        if (data.length <= maxLength) {
            return data;
        }
    }
    throw new Error("이미지를 저장할 수 있는 크기로 줄이지 못함");
}
