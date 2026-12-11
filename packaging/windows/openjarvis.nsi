; OpenJarvis NSIS Installer Script (Windows x64 / ARM64)
; Compile on Windows or Linux (with mingw-w64 + nsis): makensis packaging/windows/openjarvis.nsi

!include "MUI2.nsh"

Name "OpenJarvis 1.1.0-beta.1"
OutFile "..\..\dist\installers\OpenJarvis-1.1.0-beta.1-x64-setup.exe"
Unicode True
InstallDir "$LOCALAPPDATA\OpenJarvis"
InstallDirRegKey HKCU "Software\OpenJarvis" "InstallDir"
RequestExecutionLevel user

!define MUI_ABORTWARNING
!define MUI_ICON "..\..\frontend\src-tauri\icons\icon.ico"
!define MUI_UNICON "..\..\frontend\src-tauri\icons\icon.ico"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "..\..\LICENSE"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "PortugueseBR"

Section "OpenJarvis Core & Setup" SecCore
  SetOutPath "$INSTDIR"
  File "..\..\deploy\windows\install.ps1"
  File "..\..\deploy\windows\jarvis-service.ps1"
  File "..\..\LICENSE"
  File "..\..\NOTICE"
  File "..\..\SECURITY.md"
  File "..\..\CHANGELOG.md"
  File "..\..\README.md"

  WriteRegStr HKCU "Software\OpenJarvis" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenJarvis" "DisplayName" "OpenJarvis"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenJarvis" "DisplayVersion" "1.1.0-beta.1"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenJarvis" "Publisher" "The OpenJarvis Authors"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenJarvis" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\OpenJarvis"
  CreateShortcut "$SMPROGRAMS\OpenJarvis\Install & Setup OpenJarvis.lnk" "powershell.exe" '-NoExit -ExecutionPolicy Bypass -File "$INSTDIR\install.ps1"' "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\OpenJarvis\Uninstall OpenJarvis.lnk" "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\OpenJarvis\Install & Setup OpenJarvis.lnk"
  Delete "$SMPROGRAMS\OpenJarvis\Uninstall OpenJarvis.lnk"
  RMDir "$SMPROGRAMS\OpenJarvis"
  Delete "$INSTDIR\install.ps1"
  Delete "$INSTDIR\jarvis-service.ps1"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\NOTICE"
  Delete "$INSTDIR\SECURITY.md"
  Delete "$INSTDIR\CHANGELOG.md"
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\OpenJarvis"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenJarvis"
SectionEnd
