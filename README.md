# 루루에디터 (LuluEditor)

김장길 개인용 TXT·마크다운 편집기. 단일 HTML 웹판을 바탕으로 윈도우·맥 설치 앱(Electron)까지 같은 소스에서 만든다.

## 폴더

| 폴더 | 내용 |
| --- | --- |
| `web/` | 웹판 소스(`src/`), 빌드 스크립트(`build.mjs`), 시험(`test/`) |
| `desktop/` | 설치 앱 본체(`main.js`, `preload.js`), 설치 스크립트·아이콘·시험(`build/`) |
| `아이콘_*`, `NOTICE.txt` | 아이콘 원본, 쓰인 오픈소스 고지 |

## 주요 기능

찾기·바꾸기, 마크다운 미리보기·발표, HWPX·DOCX·PPTX·PDF 내보내기, 표 편집, 수식, 인용, 그림을 함께 담는 `.lulu` 문서, 회의록 모드, 문단 기호, 받아쓰기(로컬 Whisper·외부 API), 구글 드라이브 폴더 백업, 노션 연동(설치판).

## 설치 파일 받기

[Releases](https://github.com/lulu-project/LuluEditor/releases)에서 가장 위(최신) 버전의 파일을 받는다. `main`에 새 버전이 올라오면 자동으로 만들어져 올라온다.

## 버전

버전은 `web/build.mjs`의 `version`, `web/src/app/ui.js`·`settings.js`의 `VERSION`, `desktop/package.json`의 `version`을 함께 올린다. 변경 기록은 [CHANGELOG.md](CHANGELOG.md).
