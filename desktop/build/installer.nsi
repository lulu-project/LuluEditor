Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "FileFunc.nsh"

!define APPNAME "루루에디터"
!define EXE "LuluEditor.exe"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\LuluEditor"
!ifndef VERSION
  !define VERSION "0.2.0"
!endif

Name "${APPNAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\LuluEditor"
InstallDirRegKey HKCU "${REGKEY}" "InstallLocation"
RequestExecutionLevel user
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1042 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=1042 "FileDescription" "${APPNAME} 설치 프로그램"
VIAddVersionKey /LANG=1042 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1042 "LegalCopyright" "© 2026 김장길"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "${APPNAME} 설치"
!define MUI_WELCOMEPAGE_TEXT "긴 한국어 문서를 TXT·마크다운으로 쓰고 다듬는 텍스트 편집기를 설치합니다.$\r$\n$\r$\n관리자 권한 없이 현재 사용자에게만 설치됩니다. 이미 설치되어 있으면 새 버전으로 바뀌고, 작업 중이던 문서와 설정은 그대로 남습니다.$\r$\n$\r$\n설치하기 전에 ${APPNAME}을 닫아 주세요."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "${APPNAME} 실행"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"

Section "install"
  SetShellVarContext current
  ; 실행 중인 앱이 있으면 파일을 바꿀 수 없으므로 안내
  retry:
  ClearErrors
  IfFileExists "$INSTDIR\${EXE}" 0 +5
    FileOpen $0 "$INSTDIR\${EXE}" a
    IfErrors 0 +3
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${APPNAME}이 실행 중입니다. 프로그램을 닫은 뒤 [다시 시도]를 누르세요." IDRETRY retry
      Abort
    FileClose $0
  RMDir /r "$INSTDIR\resources"
  SetOutPath "$INSTDIR"
  File /r "..\release\win-unpacked\*.*"
  SetOutPath "$INSTDIR\icons"
  File "md.ico"
  File "txt.ico"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\uninstall.exe"

  CreateShortcut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0

  ; 프로그램 추가/제거
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "Publisher" "김장길"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${REGKEY}" "EstimatedSize" $0

  ; ‘연결 프로그램’ 목록에 등록(기본 앱은 바꾸지 않음)
  WriteRegStr HKCU "Software\Classes\LuluEditor.Document" "" "텍스트 문서"
  WriteRegStr HKCU "Software\Classes\LuluEditor.Document\DefaultIcon" "" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "Software\Classes\LuluEditor.Document\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKCU "Software\Classes\LuluEditor.Markdown" "" "마크다운 문서"
  WriteRegStr HKCU "Software\Classes\LuluEditor.Markdown\DefaultIcon" "" "$INSTDIR\icons\md.ico"
  WriteRegStr HKCU "Software\Classes\LuluEditor.Markdown\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKCU "Software\Classes\LuluEditor.Text" "" "텍스트 문서"
  WriteRegStr HKCU "Software\Classes\LuluEditor.Text\DefaultIcon" "" "$INSTDIR\icons\txt.ico"
  WriteRegStr HKCU "Software\Classes\LuluEditor.Text\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}" "FriendlyAppName" "${APPNAME}"
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  !macro ASSOC EXT PROGID
    WriteRegStr HKCU "Software\Classes\.${EXT}\OpenWithProgids" "${PROGID}" ""
    WriteRegStr HKCU "Software\Classes\Applications\${EXE}\SupportedTypes" ".${EXT}" ""
  !macroend
  !insertmacro ASSOC "txt" "LuluEditor.Text"
  !insertmacro ASSOC "text" "LuluEditor.Text"
  !insertmacro ASSOC "md" "LuluEditor.Markdown"
  ; 루루 문서(.lulu)는 이 앱 고유 형식이라 기본 연결까지 등록
  WriteRegStr HKCU "Software\Classes\LuluEditor.Lulu" "" "루루 문서"
  WriteRegStr HKCU "Software\Classes\LuluEditor.Lulu\DefaultIcon" "" "$INSTDIR\icons\md.ico"
  WriteRegStr HKCU "Software\Classes\LuluEditor.Lulu\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKCU "Software\Classes\.lulu" "" "LuluEditor.Lulu"
  !insertmacro ASSOC "lulu" "LuluEditor.Lulu"
  !insertmacro ASSOC "markdown" "LuluEditor.Markdown"
  !insertmacro ASSOC "html" "LuluEditor.Document"
  !insertmacro ASSOC "htm" "LuluEditor.Document"
  !insertmacro ASSOC "gs" "LuluEditor.Document"
  !insertmacro ASSOC "js" "LuluEditor.Document"
  !insertmacro ASSOC "json" "LuluEditor.Document"
  !insertmacro ASSOC "py" "LuluEditor.Document"
  !insertmacro ASSOC "css" "LuluEditor.Document"
  !insertmacro ASSOC "xml" "LuluEditor.Document"
  !insertmacro ASSOC "yml" "LuluEditor.Document"
  !insertmacro ASSOC "yaml" "LuluEditor.Document"
  !insertmacro ASSOC "sql" "LuluEditor.Document"
  !insertmacro ASSOC "sh" "LuluEditor.Document"
  !insertmacro ASSOC "ini" "LuluEditor.Document"
  !insertmacro ASSOC "toml" "LuluEditor.Document"
  !insertmacro ASSOC "ts" "LuluEditor.Document"
  !insertmacro ASSOC "java" "LuluEditor.Document"
  !insertmacro ASSOC "c" "LuluEditor.Document"
  !insertmacro ASSOC "cpp" "LuluEditor.Document"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section "uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${REGKEY}"
  DeleteRegKey HKCU "Software\Classes\LuluEditor.Document"
  DeleteRegKey HKCU "Software\Classes\LuluEditor.Markdown"
  DeleteRegKey HKCU "Software\Classes\LuluEditor.Lulu"
  DeleteRegKey HKCU "Software\Classes\.lulu"
  DeleteRegKey HKCU "Software\Classes\LuluEditor.Text"
  DeleteRegKey HKCU "Software\Classes\Applications\${EXE}"
  DeleteRegValue HKCU "Software\Classes\.txt\OpenWithProgids" "LuluEditor.Text"
  DeleteRegValue HKCU "Software\Classes\.text\OpenWithProgids" "LuluEditor.Text"
  DeleteRegValue HKCU "Software\Classes\.md\OpenWithProgids" "LuluEditor.Markdown"
  DeleteRegValue HKCU "Software\Classes\.markdown\OpenWithProgids" "LuluEditor.Markdown"
  DeleteRegValue HKCU "Software\Classes\.html\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.htm\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.gs\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.js\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.json\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.py\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.css\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.xml\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.yml\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.yaml\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.sql\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.sh\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.ini\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.toml\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.ts\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.java\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.c\OpenWithProgids" "LuluEditor.Document"
  DeleteRegValue HKCU "Software\Classes\.cpp\OpenWithProgids" "LuluEditor.Document"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
