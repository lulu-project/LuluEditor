#!/usr/bin/env bash
# 웹판 → 윈도우 설치 파일 → 맥 앱까지 한 번에 만들어 out/ 에 모음 (리눅스에서 실행; 깃허브 자동 빌드도 이 파일을 씀)
# 필요한 것: node 22, makensis(nsis), desktop/build/rcodesign 또는 환경 변수 LULU_SIGNTOOL
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# 1) 버전 네 곳이 같은지 확인
V=$(node -p "require('./desktop/package.json').version")
V_BUILD=$(sed -n "s/.*const version = '\([0-9.]*\)'.*/\1/p" web/build.mjs | head -1)
V_UI=$(sed -n "s/.*const VERSION = '\([0-9.]*\)'.*/\1/p" web/src/app/ui.js | head -1)
V_SET=$(sed -n "s/.*const VERSION = '\([0-9.]*\)'.*/\1/p" web/src/app/settings.js | head -1)
if [ "$V" != "$V_BUILD" ] || [ "$V" != "$V_UI" ] || [ "$V" != "$V_SET" ]; then
  echo "버전이 서로 다릅니다: desktop/package.json=$V, web/build.mjs=$V_BUILD, ui.js=$V_UI, settings.js=$V_SET" >&2; exit 1
fi
grep -q "^## $V " CHANGELOG.md || { echo "CHANGELOG.md에 $V 항목이 없습니다" >&2; exit 1; }
echo "== 루루에디터 v$V =="

# 2) 웹판
cd "$ROOT/web"
# 설치 스크립트는 건너뜀: 웹 빌드에 필요 없고, onnxruntime-node가 쓰지도 않는 큰 파일을 내려받으려 함
[ -d node_modules ] || npm ci --no-audit --no-fund --ignore-scripts
node build.mjs
test -s dist/index.html

# 3) 로직 시험
for t in test/*.test.mjs; do
  out=$(node "$t" 2>&1) || { echo "$out"; echo "시험 실패: $t" >&2; exit 1; }
  if echo "$out" | grep -q "^FAIL"; then echo "$out"; echo "시험 실패: $t" >&2; exit 1; fi
  echo "  통과 $t — $(echo "$out" | tail -1)"
done

# 4) 설치 앱
cd "$ROOT/desktop"
[ -d node_modules ] || npm ci --no-audit --no-fund
mkdir -p app && cp ../web/dist/index.html app/index.html
rm -rf release
export USE_HARD_LINKS=false   # 같은 디스크에서 아이콘을 링크로 두 번 걸다 실패하는 것을 막음
npx electron-builder --win dir --x64
test -f release/win-unpacked/LuluEditor.exe
( cd build && makensis -V2 -DVERSION="$V" -DOUTFILE="$ROOT/desktop/release/LuluEditor-Setup-$V-win-x64.exe" installer.nsi )
# 맥: 끝에 channel 오류로 1을 돌려줘도 zip은 정상이라 결과 파일로 판단
npx electron-builder --mac zip --arm64 || true
test -s "release/LuluEditor-$V-mac-arm64.zip" || { echo "맥 앱 zip이 만들어지지 않았습니다" >&2; exit 1; }

# 맥 zip 구조 확인(리눅스에서 볼 수 있는 것): 실행 권한, 프레임워크 링크, 버전, 서명 흔적
python3 - "release/LuluEditor-$V-mac-arm64.zip" "$V" <<'PY'
import sys, zipfile, stat, plistlib
z = zipfile.ZipFile(sys.argv[1]); ver = sys.argv[2]; names = {i.filename: i for i in z.infolist()}
mode = lambda n: names[n].external_attr >> 16
exe = 'LuluEditor.app/Contents/MacOS/LuluEditor'
assert exe in names and mode(exe) & 0o111, '실행 파일에 실행 권한이 없습니다'
link = 'LuluEditor.app/Contents/Frameworks/Electron Framework.framework/Electron Framework'
assert link in names and stat.S_ISLNK(mode(link)), '프레임워크 링크가 보존되지 않았습니다'
pl = plistlib.loads(z.read('LuluEditor.app/Contents/Info.plist'))
assert pl['CFBundleShortVersionString'] == ver, f"맥 앱 버전이 {pl['CFBundleShortVersionString']} 입니다"
assert pl.get('CFBundleDisplayName') == '루루에디터', '보이는 이름이 다릅니다'
assert 'LuluEditor.app/Contents/_CodeSignature/CodeResources' in names, '서명이 없습니다'
print('  맥 zip 구조 확인 통과 (실행 권한·링크·버전', ver, '·서명 있음)')
PY

# 5) out/ 에 모으기 (이름에 한국 시간)
TS=$(TZ=Asia/Seoul date +%Y%m%d_%H%M)
OUT="$ROOT/out"; rm -rf "$OUT"; mkdir -p "$OUT"; W=$(mktemp -d)
cp "release/LuluEditor-Setup-$V-win-x64.exe" "$OUT/LuluEditor_v${V}_windows-setup_$TS.exe"
( cd "$OUT" && zip -q -0 "LuluEditor_v${V}_windows-setup_$TS.zip" "LuluEditor_v${V}_windows-setup_$TS.exe" )
cp "release/LuluEditor-$V-mac-arm64.zip" "$OUT/LuluEditor_v${V}_mac-apple-silicon_$TS.zip"
cp ../web/dist/index.html "$W/LuluEditor_v${V}_web_$TS.html"
( cd "$W" && zip -q -9 "$OUT/LuluEditor_v${V}_web_$TS.zip" "LuluEditor_v${V}_web_$TS.html" )
rm -rf "$W"
echo "$V" > "$OUT/VERSION"
ls -la "$OUT"
