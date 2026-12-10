; Hi0 Computer — Native Windows x64 Installer (Admin Setup + Silent Sandbox Prep, Zero Plugin DLLs)
Unicode True
!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef PRODUCT_VERSION
  !define PRODUCT_VERSION "0.2.0"
!endif
!ifndef PRODUCT_ARCH
  !define PRODUCT_ARCH "x64"
!endif

Name "Hi0 Computer ${PRODUCT_VERSION}"
OutFile "${OUT_FILE}"
InstallDir "$PROGRAMFILES64\Hi0"
InstallDirRegKey HKLM "Software\Hi0Computer" "InstallDir"
RequestExecutionLevel admin
SetCompressor /SOLID lzma

!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION "LaunchHi0NonElevated"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Hi0 Computer"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "SimpChinese"

Function .onInit
  SetRegView 64
FunctionEnd

Function un.onInit
  SetRegView 64
FunctionEnd

Function LaunchHi0NonElevated
  ; Delegate launch through explorer.exe so Hi0.exe starts at normal (non-elevated) user privilege
  Exec 'explorer.exe "$INSTDIR\Hi0.exe"'
FunctionEnd

Section "Hi0 Computer" SecMain
  ; 1. Stop any running Hi0.exe / bundled node.exe silently using our own GUI-subsystem binary
  ;    (no nsExec.dll / no third-party NSIS plugin DLLs -> zero Windows Smart App Control blocks)
  SetOutPath "$TEMP"
  File "/oname=hi0-setup-helper.exe" "${STAGE_DIR}\Hi0.exe"
  ExecWait '"$TEMP\hi0-setup-helper.exe" --stop-running'
  Delete "$TEMP\hi0-setup-helper.exe"

  ; 2. Clean up any legacy per-user install (v0.1.0-alpha.1 / early alpha.2) to prevent duplicates
  SetShellVarContext current
  Delete "$DESKTOP\Hi0 Computer.lnk"
  RMDir /r "$SMPROGRAMS\Hi0 Computer"
  RMDir /r "$LOCALAPPDATA\Programs\Hi0"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Computer"
  DeleteRegKey HKCU "Software\Hi0Computer"

  ; 3. Install cleanly into Program Files (all users, read-only runtime dir)
  SetShellVarContext all
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\runtime"
  File /r "${STAGE_DIR}\*.*"

  ; 4. Silently prepare Windows isolated sandbox (WSL2 + VirtualMachinePlatform + kernel)
  ;    Skipped under silent /S installs (CI / enterprise scripted deployments)
  IfSilent skip_sandbox
    DetailPrint "Configuring Windows isolated sandbox..."
    ExecWait '"$INSTDIR\Hi0.exe" --setup-sandbox' $0
    IntCmp $0 3010 0 skip_sandbox skip_sandbox
      SetRebootFlag true
  skip_sandbox:

  ; 5. Write native 64-bit HKLM installation & Add/Remove Programs metadata
  WriteRegStr HKLM "Software\Hi0Computer" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Computer" "DisplayName" "Hi0 Computer"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Computer" "DisplayVersion" "${PRODUCT_VERSION}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Computer" "Publisher" "Hi0"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Computer" "DisplayIcon" "$INSTDIR\Hi0.exe"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Computer" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Computer" "NoModify" 1
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Computer" "NoRepair" 1

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Computer" "EstimatedSize" "$0"

  ; 6. Start Menu & Desktop shortcuts
  CreateDirectory "$SMPROGRAMS\Hi0 Computer"
  CreateShortcut "$SMPROGRAMS\Hi0 Computer\Hi0 Computer.lnk" "$INSTDIR\Hi0.exe" "" "$INSTDIR\Hi0.exe" 0
  CreateShortcut "$SMPROGRAMS\Hi0 Computer\Uninstall Hi0 Computer.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\Uninstall.exe" 0
  CreateShortcut "$DESKTOP\Hi0 Computer.lnk" "$INSTDIR\Hi0.exe" "" "$INSTDIR\Hi0.exe" 0

  WriteUninstaller "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Uninstall"
  ; Stop running Hi0 processes silently without any NSIS plugin DLLs
  IfFileExists "$INSTDIR\Hi0.exe" 0 after_stop
    CopyFiles /SILENT "$INSTDIR\Hi0.exe" "$TEMP\hi0-uninstall-helper.exe"
    ExecWait '"$TEMP\hi0-uninstall-helper.exe" --stop-running'
    Delete "$TEMP\hi0-uninstall-helper.exe"
  after_stop:

  SetShellVarContext all
  Delete "$DESKTOP\Hi0 Computer.lnk"
  Delete "$SMPROGRAMS\Hi0 Computer\Hi0 Computer.lnk"
  Delete "$SMPROGRAMS\Hi0 Computer\Uninstall Hi0 Computer.lnk"
  RMDir "$SMPROGRAMS\Hi0 Computer"

  RMDir /r "$INSTDIR\runtime"
  Delete "$INSTDIR\Hi0.exe"
  Delete "$INSTDIR\THIRD_PARTY_NOTICES.md"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\Hi0Computer"
  DeleteRegKey HKLM "Software\Hi0Computer"
SectionEnd
