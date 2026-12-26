Unicode True
Name "Session Lens"
OutFile "..\dist\session-lens-${VERSION}-windows-${ARCH}-setup.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Session Lens"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

Section
  SetOutPath "$INSTDIR"
  File "/oname=Session Lens.exe" "..\target\${TARGET}\release\session-lens.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\Session Lens.lnk" "$INSTDIR\Session Lens.exe" "--show"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SessionLens" "DisplayName" "Session Lens"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SessionLens" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SessionLens" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "--force-run" $1
  ${IfNot} ${Errors}
    Exec '"$INSTDIR\Session Lens.exe"'
  ${EndIf}
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\Session Lens.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Session Lens"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SessionLens"
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\com.bariskisir.sessionlens"
  Delete "$INSTDIR\Session Lens.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
