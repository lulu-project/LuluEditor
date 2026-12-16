#!/usr/bin/env bash
# 실제 맥(애플 실리콘)에서: zip 풀기 → 서명·버전·구조 확인 → 문서를 넘겨 실행
set -uo pipefail
DIR="${1:-artifacts}"; fail=0
check() { if [ "$2" = ok ]; then echo "PASS $1"; else echo "FAIL $1 — ${3:-}"; fail=$((fail+1)); fi; }
t() { if "$@" >/tmp/out.txt 2>&1; then echo ok; else echo no; fi; }
VER=$(tr -d '[:space:]' < "$DIR/VERSION")
ZIP=$(ls "$DIR"/*mac-apple-silicon*.zip | head -1)
W=$(mktemp -d); ditto -x -k "$ZIP" "$W"
APP=$(find "$W" -maxdepth 1 -name '*.app' | head -1)
check "zip 안에 앱이 있음" "$([ -n "$APP" ] && echo ok || echo no)"
BIN="$APP/Contents/MacOS/LuluEditor"
check "실행 파일에 실행 권한이 보존됨" "$([ -x "$BIN" ] && echo ok || echo no)"
check "애플 실리콘(arm64)용" "$(file "$BIN" | grep -q arm64 && echo ok || echo no)" "$(file "$BIN")"
check "앱 안의 프레임워크 링크가 보존됨" "$([ -L "$APP/Contents/Frameworks/Electron Framework.framework/Electron Framework" ] && echo ok || echo no)"
PV=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")
check "버전이 $VER" "$([ "$PV" = "$VER" ] && echo ok || echo no)" "$PV"
DN=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleDisplayName' "$APP/Contents/Info.plist")
check "보이는 이름이 루루에디터" "$([ "$DN" = "루루에디터" ] && echo ok || echo no)" "$DN"
check "서명이 깨지지 않음(codesign --verify --deep --strict)" "$(t codesign --verify --deep --strict --verbose=2 "$APP")" "$(cat /tmp/out.txt)"
# 내려받은 파일처럼 격리 표시를 붙였을 때 '손상됨'이 아니라 '확인되지 않은 개발자'로 판정되는지(임시 서명이라 통과는 못 함)
xattr -w com.apple.quarantine "0081;00000000;Chrome;" "$APP" 2>/dev/null
spctl --assess --type execute -vv "$APP" >/tmp/spctl.txt 2>&1; echo "  참고(게이트키퍼 판정): $(tr '\n' ' ' < /tmp/spctl.txt)"
xattr -dr com.apple.quarantine "$APP" 2>/dev/null

DOC="$W/ci-check.md"; printf '# 자동 확인\n\n설치 앱이 이 문서를 엽니다.\n' > "$DOC"
"$BIN" --remote-debugging-port=9333 "$DOC" >/tmp/app.log 2>&1 &
PID=$!; TITLE=""
for i in $(seq 1 40); do
  sleep 1
  TITLE=$(curl -s --max-time 2 http://127.0.0.1:9333/json | python3 -c 'import sys,json
try:
  print(next((p["title"] for p in json.load(sys.stdin) if p.get("type")=="page"), ""))
except Exception: print("")' 2>/dev/null)
  case "$TITLE" in *ci-check.md*) break;; esac
done
check "앱이 실행되어 살아 있음" "$(kill -0 $PID 2>/dev/null && echo ok || echo no)" "$(tail -5 /tmp/app.log)"
check "넘긴 문서를 열었음(창 제목에 파일 이름)" "$(case "$TITLE" in *ci-check.md*) echo ok;; *) echo no;; esac)" "제목: $TITLE"
kill $PID 2>/dev/null; sleep 1; pkill -f LuluEditor 2>/dev/null
[ $fail -eq 0 ] && echo "모두 통과" || { echo "$fail 개 실패"; exit 1; }
