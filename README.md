# 유니 카메라 (아이폰용 웹앱)

사진·동영상을 골라 날짜 자막·음악·글자를 넣은 추억 영상을 만드는 웹앱. 빌드 과정 없이 이 폴더를 그대로 올리면 됨.
모든 계산(영상 만들기, 얼굴 찾기·가리기)은 폰 안에서만 하고, 사진·영상을 서버로 보내지 않음.

## GitHub Pages로 올리기
1. GitHub에 새 저장소 만들기 (예: `uni-camera`)
2. 이 폴더의 파일 전부를 저장소 맨 위에 올리기 (`index.html`이 맨 위에 있어야 함)
3. 저장소 Settings → Pages → Branch: `main` / `(root)` → Save
4. 1~2분 뒤 `https://<아이디>.github.io/uni-camera/` 로 열림 (HTTPS라서 카메라·공유·오프라인이 됨)
5. 아이폰 Safari로 열고 공유 버튼 → "홈 화면에 추가"

새 버전을 올릴 때는 `sw.js`의 `VERSION` 값과 `js/app.js`의 `VERSION`을 1 올릴 것 (안 올리면 폰이 옛 파일을 계속 씀).

## 폴더
- `index.html`, `css/app.css`, `manifest.webmanifest`, `sw.js`(오프라인)
- `js/` 화면·기능 (ES 모듈, 빌드 없음)
- `vendor/face-api.esm.js`, `models/` 얼굴 인식 (MIT)
- `music/` 들어 있는 음악, `icons/` 아이콘
