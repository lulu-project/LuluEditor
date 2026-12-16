# 실제 윈도우에서: 설치 파일을 조용히 설치 → 등록 상태 확인 → 문서를 넘겨 실행 → 제거
param([string]$Dir = "artifacts")
$ErrorActionPreference = "Stop"
$fail = 0
function Check($name, $ok, $info = "") { if ($ok) { Write-Host "PASS $name" } else { Write-Host "FAIL $name — $info"; $script:fail++ } }
$ver = (Get-Content "$Dir/VERSION").Trim()
$setup = Get-ChildItem $Dir -Filter "*windows-setup*.exe" | Select-Object -First 1
Check "설치 파일이 있음" ($null -ne $setup)
$p = Start-Process $setup.FullName -ArgumentList "/S" -Wait -PassThru
Check "조용히 설치(/S)가 끝남" ($p.ExitCode -eq 0) "종료 코드 $($p.ExitCode)"
$inst = Join-Path $env:LOCALAPPDATA "Programs\LuluEditor"
$exe = Join-Path $inst "LuluEditor.exe"
Check "사용자 폴더에 설치됨(관리자 권한 없이)" (Test-Path $exe) $inst
Check "제거 프로그램이 있음" (Test-Path (Join-Path $inst "uninstall.exe"))
$reg = Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\LuluEditor" -ErrorAction SilentlyContinue
Check "프로그램 추가/제거에 버전 $ver 로 등록" ($reg.DisplayVersion -eq $ver) $reg.DisplayVersion
$pv = (Get-Item $exe).VersionInfo.ProductVersion
Check "실행 파일 버전 정보가 $ver" ($pv -like "$ver*") $pv
Check "시작 메뉴 바로 가기" (Test-Path (Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\루루에디터.lnk"))
Check "바탕화면 바로 가기" (Test-Path (Join-Path ([Environment]::GetFolderPath("Desktop")) "루루에디터.lnk"))
$lulu = (Get-Item "HKCU:\Software\Classes\.lulu" -ErrorAction SilentlyContinue)
Check ".lulu 파일 연결 등록" ($lulu -and $lulu.GetValue("") -eq "LuluEditor.Lulu")
$open = (Get-Item "HKCU:\Software\Classes\LuluEditor.Markdown\shell\open\command" -ErrorAction SilentlyContinue)
Check "연결 프로그램 명령이 설치된 실행 파일을 가리킴" ($open -and $open.GetValue("") -like "*$exe*")

# 문서를 넘겨 실행하고, 화면이 그 문서를 열었는지 확인(창 제목에 파일 이름)
$doc = Join-Path $env:TEMP "ci-check.md"
Set-Content -Path $doc -Value "# 자동 확인`n`n설치 앱이 이 문서를 엽니다." -Encoding utf8
$app = Start-Process $exe -ArgumentList "--remote-debugging-port=9333", "`"$doc`"" -PassThru
$title = ""
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Seconds 1
  try { $pages = Invoke-RestMethod "http://127.0.0.1:9333/json" -TimeoutSec 2; $pg = $pages | Where-Object { $_.type -eq "page" } | Select-Object -First 1; if ($pg) { $title = $pg.title; if ($title -like "*ci-check.md*") { break } } } catch {}
}
$app.Refresh()
Check "앱이 실행되어 살아 있음" (-not $app.HasExited)
Check "넘긴 문서를 열었음(창 제목에 파일 이름)" ($title -like "*ci-check.md*") "제목: $title"
Get-Process LuluEditor -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2

# 제거(사용자 데이터는 남김)
$u = Start-Process (Join-Path $inst "uninstall.exe") -ArgumentList "/S", "_?=$inst" -Wait -PassThru
Check "조용히 제거가 끝남" ($u.ExitCode -eq 0) "종료 코드 $($u.ExitCode)"
Check "제거 뒤 실행 파일이 없음" (-not (Test-Path $exe))
Check "제거 뒤에도 사용자 데이터 폴더는 남음" (Test-Path (Join-Path $env:APPDATA "LuluEditor")) (Join-Path $env:APPDATA "LuluEditor")
if ($fail) { Write-Host "$fail 개 실패"; exit 1 } else { Write-Host "모두 통과" }
