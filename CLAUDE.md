# 루루에디터 작업 안내

## 사용자
- 터미널 명령을 쓰지 않는다. 결과물은 바로 열거나 설치할 수 있는 완성 파일로 주고, 실행 파일·HTML도 zip으로 묶는다.
- 파일 이름에 한국 시간 `YYYYMMDD_HHMM`을 붙인다. 이전 산출물은 덮어쓰지 않는다.
- 화면 문구는 자연스러운 한국어만. 카드·상자의 한쪽 테두리에만 색을 넣는 강조는 쓰지 않는다.
- 보고는 "무엇이 달라졌나 → 어떻게 쓰나 → 확인한 것 → 못 한 것" 순서. 실제 윈도우·맥·한글·워드에서 못 돌려 본 것은 그렇다고 적는다.

## 빌드
- 웹판: `cd web && npm ci && node build.mjs` → `web/dist/index.html` (단일 파일)
- 설치 앱: `web/dist/index.html`을 `desktop/app/index.html`로 복사 → `cd desktop && npm ci`
  - 시험용: `npx electron-builder --linux dir --x64`
  - 윈도우: `npx electron-builder --win dir --x64` 뒤 `cd build && makensis -DVERSION=x.y.z -DOUTFILE=<절대경로>.exe installer.nsi` (몇 분 걸림, 시간 제한 없이)
  - 맥: `npx electron-builder --mac zip --arm64` (끝에 channel 오류로 1을 돌려줘도 zip은 정상, `build/rcodesign`으로 임시 서명 — rcodesign 0.29.0을 따로 받아 둠)
- 버전은 `web/build.mjs`, `web/src/app/ui.js`, `web/src/app/settings.js`, `desktop/package.json` 네 곳을 같이 올리고 `CHANGELOG.md`에 한 줄 적는다.

## 자동 빌드 (깃허브)
- `scripts/build-all.sh` 하나로 웹판 → 윈도우 설치 파일 → 맥 앱을 만들어 `out/`에 모은다. 버전 네 곳과 `CHANGELOG.md` 항목이 안 맞으면 멈춘다.
- `.github/workflows/build.yml`: PR에서는 만들고 확인만, `main`에 올라오면 `v<버전>` 릴리스가 아직 없을 때만 Releases에 올린다. 같은 버전으로는 다시 올리지 않으므로, 내보낼 변경은 버전을 올린다.
- 확인 단계: `scripts/check-windows.ps1`(실제 윈도우에서 조용히 설치 → 등록 확인 → 문서 넘겨 실행 → 제거), `scripts/check-mac.sh`(실제 맥에서 서명·버전 확인 → 실행). 맥 확인은 깃허브 맥 기기가 배정되지 않는 일이 있어 Actions에서 직접 돌릴 때 고른 경우에만 실행하고, 릴리스는 윈도우 확인만 기다린다.
- 릴리스 파일 이름은 영문(`LuluEditor_v버전_종류_날짜_시간`) — 깃허브가 한글 파일 이름을 깨뜨린다.

## 시험
- 로직: `node web/test/*.test.mjs`
- 화면: `python3 web/test/<이름>.py` (Playwright, `web/dist`를 로컬 서버로 띄움). 고친 기능의 시험과 `smoke`, `e2e`는 늘 돌린다.
- 설치 앱: `xvfb-run -a node desktop/build/dt<번호>.mjs` (리눅스판 Electron을 띄워 확인)
- 시험 파일 안의 경로(`/home/claude/lulu`, `/tmp/dt`)는 예전 작업 폴더 기준이라, 옮겨 돌릴 때 맞춰 준다.

## 설치 앱에서 쓰면 안 되는 것
`window.prompt()`, `confirm()`, `alert()` — 앱 안의 대화창(`util.js`의 `dialog`)을 쓴다. 비밀 키는 `secret:*` 통로로만 저장하고 백업·동기화에 넣지 않는다.
