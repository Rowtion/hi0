; Hi0 Space — Per-User NSIS Windows Installer (no UAC elevation required)
Unicode True
!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef PRODUCT_VERSION
  !define PRODUCT_VERSION "0.1.0-alpha.2"
!endif
!ifndef PRODUCT_ARCH
  !define PRODUCT_ARCH "x64"
!endif

Name "Hi0 Space ${PRODUCT_VERSION}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\Hi0"
InstallDirRegKey HKCU "Software\Hi0Space" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\Hi0.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Hi0 Space"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"

Section "Hi0 Space" SecMain
  SetOutPath "$INSTDIR"

  ; Gracefully stop any running Hi0 instance before upgrading files
  nsExec::ExecToLog 'taskkill /IM Hi0.exe /F'

  File /r "${STAGE_DIR}\*.*"

  ; Write installation & Add/Remove Programs metadata (HKCU per-user)
  WriteRegStr HKCU "Software\Hi0Space" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Space" "DisplayName" "Hi0 Space"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Space" "DisplayVersion" "${PRODUCT_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Space" "Publisher" "Hi0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Space" "DisplayIcon" "$INSTDIR\Hi0.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Space" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Space" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Space" "NoRepair" 1

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Space" "EstimatedSize" "$0"

  ; Start Menu & Desktop shortcuts
  CreateDirectory "$SMPROGRAMS\Hi0 Space"
  CreateShortcut "$SMPROGRAMS\Hi0 Space\Hi0 Space.lnk" "$INSTDIR\Hi0.exe" "" "$INSTDIR\Hi0.exe" 0
  CreateShortcut "$SMPROGRAMS\Hi0 Space\Uninstall Hi0 Space.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\Hi0 Space.lnk" "$INSTDIR\Hi0.exe" "" "$INSTDIR\Hi0.exe" 0

  WriteUninstaller "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Uninstall"
  nsExec::ExecToLog 'taskkill /IM Hi0.exe /F'

  Delete "$DESKTOP\Hi0 Space.lnk"
  Delete "$SMPROGRAMS\Hi0 Space\Hi0 Space.lnk"
  Delete "$SMPROGRAMS\Hi0 Space\Uninstall Hi0 Space.lnk"
  RMDir "$SMPROGRAMS\Hi0 Space"

  RMDir /r "$INSTDIR\runtime"
  Delete "$INSTDIR\Hi0.exe"
  Delete "$INSTDIR\THIRD_PARTY_NOTICES.md"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Space"
  DeleteRegKey HKCU "Software\Hi0Space"
SectionEnd
