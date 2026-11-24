# Manual upgrades use the registered installation, including its scope and path (§2.7).
# Keep electron-builder's uninstall/install transaction and profile preservation (§12.1).
!include LogicLib.nsh
!include nsDialogs.nsh

!ifndef BUILD_UNINSTALLER
  Var studioInstallDir
  Var studioInstalledVersion
  Var studioExistingInstall
  Var studioUpgradeTempActive
  Var studioSavedTemp
  Var studioSavedTmp
!endif

!macro customHeader
  !include "${BUILD_RESOURCES_DIR}\installer-messages.nsh"
  BrandingText "${PRODUCT_NAME} $(studio_buildVersion)"
!macroend

!macro customInstall
  Call StudioRestoreUpgradeTemp
  # Keep the actual build label for Windows and the next upgrade page (§2.7).
  # Electron's VERSION remains numeric for packaging and the updater.
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "$(studio_buildVersion)"
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayName" "${PRODUCT_NAME} $(studio_buildVersion)"
!macroend

!macro customInit
  Call StudioDetectInstallation
  Call StudioShortenUpgradeTemp
  ${If} ${UAC_IsInnerInstance}
  ${AndIf} ${Silent}
    Call StudioCheckAppRunning
  ${EndIf}
!macroend

!macro customWelcomePage
  # Supply our directory page below: the stock instFilesPre appends the product name
  # even to an existing installation's path, which can silently move an upgrade.
  !undef allowToChangeInstallationDirectory
  Page custom StudioUpdatePage

  Function StudioCheckAppRunning
    !insertmacro StudioCheckInstallationProcesses
  FunctionEnd

  Function StudioDetectInstallation
    StrCpy $studioExistingInstall "0"
    ReadRegStr $studioInstallDir SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $studioInstallDir != ""
    ${AndIf} ${FileExists} "$studioInstallDir\*.*"
      StrCpy $studioExistingInstall "1"
      StrCpy $INSTDIR $studioInstallDir
      ReadRegStr $studioInstalledVersion SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
      ${If} $studioInstalledVersion == ""
        StrCpy $studioInstalledVersion "$(studio_unknownVersion)"
      ${EndIf}
    ${EndIf}
  FunctionEnd

  Function StudioShortenUpgradeTemp
    ${If} $studioExistingInstall != "1"
    ${OrIf} $studioUpgradeTempActive == "1"
    ${OrIfNot} ${FileExists} "$PROFILE\*.*"
      Return
    ${EndIf}

    Push $0
    Push $1
    ${GetRoot} "$TEMP" $0
    ${GetRoot} "$PROFILE" $1
    ${If} $0 != ""
    ${AndIf} $0 == $1
      StrLen $0 $TEMP
      StrLen $1 $PROFILE
      # The legacy uninstaller stages every file under $PLUGINSDIR\old-install.
      # Give it room for deeply nested plugin environments within its Win32 path limit.
      ${If} $1 < $0
        StrCpy $studioUpgradeTempActive "1"
        ReadEnvStr $studioSavedTemp "TEMP"
        ReadEnvStr $studioSavedTmp "TMP"
        System::Call 'kernel32::SetEnvironmentVariableW(w "TEMP", w "$PROFILE") i.r0'
        System::Call 'kernel32::SetEnvironmentVariableW(w "TMP", w "$PROFILE") i.r1'
        ${If} $0 == 0
        ${OrIf} $1 == 0
          Call StudioRestoreUpgradeTemp
        ${EndIf}
      ${EndIf}
    ${EndIf}
    Pop $1
    Pop $0
    ClearErrors
  FunctionEnd

  Function StudioRestoreUpgradeTemp
    ${If} $studioUpgradeTempActive != "1"
      Return
    ${EndIf}
    ${If} $studioSavedTemp == ""
      System::Call 'kernel32::SetEnvironmentVariableW(w "TEMP", p 0)'
    ${Else}
      System::Call 'kernel32::SetEnvironmentVariableW(w "TEMP", w "$studioSavedTemp")'
    ${EndIf}
    ${If} $studioSavedTmp == ""
      System::Call 'kernel32::SetEnvironmentVariableW(w "TMP", p 0)'
    ${Else}
      System::Call 'kernel32::SetEnvironmentVariableW(w "TMP", w "$studioSavedTmp")'
    ${EndIf}
    StrCpy $studioUpgradeTempActive "0"
  FunctionEnd

  Function StudioUpdatePage
    ${If} $studioExistingInstall != "1"
    ${OrIf} ${isUpdated}
    ${OrIf} ${UAC_IsInnerInstance}
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "$(studio_updateTitle)" "$(studio_updateSubtitle)"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 30u "$(studio_updateVersions)"
    Pop $0
    ${NSD_CreateLabel} 0 36u 100% 30u "$(studio_updateDirectory)"
    Pop $0
    ${NSD_CreateLabel} 0 76u 100% 56u "$(studio_updateData)"
    Pop $0
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(studio_updateButton)"
    nsDialogs::Show
  FunctionEnd
!macroend

!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${If} $studioExistingInstall == "1"
      ${If} $installMode == "all"
        StrCpy $isForceMachineInstall "1"
      ${Else}
        StrCpy $isForceCurrentInstall "1"
      ${EndIf}
    ${EndIf}
  !endif
!macroend

!macro customPageAfterChangeDir
  !include StrContains.nsh
  !define MUI_PAGE_CUSTOMFUNCTION_PRE StudioDirectoryPre
  !insertmacro MUI_PAGE_DIRECTORY
  !define MUI_PAGE_CUSTOMFUNCTION_PRE StudioInstallPre

  Function StudioDirectoryPre
    Call StudioDetectInstallation
    Call StudioShortenUpgradeTemp
    ${If} $studioExistingInstall == "1"
    ${OrIf} ${isUpdated}
      Abort
    ${EndIf}
  FunctionEnd

  Function StudioInstallPre
    ${If} $studioExistingInstall == "1"
      StrCpy $INSTDIR $studioInstallDir
    ${Else}
      # Preserve the stock fresh-install directory convention.
      ${StrContains} $0 "${APP_FILENAME}" $INSTDIR
      ${If} $0 == ""
        StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
      ${EndIf}
    ${EndIf}
    # electron-builder skips CHECK_APP_RUNNING in the elevated inner installer.
    ${If} ${UAC_IsInnerInstance}
      Call StudioCheckAppRunning
    ${EndIf}
  FunctionEnd
!macroend

!macro StudioRunProcessCheck OPTIONS
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\studio-check-installation.ps1" -Directory "$INSTDIR" -InstallerProcessId $2 ${OPTIONS}'
  Pop $0
  Pop $1
!macroend

!macro StudioCheckInstallationProcesses
  # Give the installed app time to close, then stop any remaining processes (§2.7).
  InitPluginsDir
  File /oname=$PLUGINSDIR\studio-check-installation.ps1 "${PROJECT_DIR}\scripts\check-installation.ps1"
  System::Call 'kernel32::GetCurrentProcessId() i.r2'
  StrCpy $3 "0"
  !ifndef BUILD_UNINSTALLER
    # A custom folder selected on a fresh install can contain unrelated apps.
    ${If} $studioExistingInstall == "1"
    ${AndIf} $INSTDIR == $studioInstallDir
      StrCpy $3 "1"
    ${EndIf}
  !endif
  ${Do}
    StrCpy $1 "0"
    ${If} $3 == "1"
      StrCpy $1 "5"
    ${EndIf}
    ${If} ${isUpdated}
      StrCpy $1 "15"
    ${EndIf}
    ${If} $3 == "1"
      !insertmacro StudioRunProcessCheck "-WaitSeconds $1 -Close"
    ${Else}
      !insertmacro StudioRunProcessCheck "-WaitSeconds $1"
    ${EndIf}
    ${If} $0 == 1
      ${If} $3 != "1"
        MessageBox MB_YESNOCANCEL|MB_ICONEXCLAMATION|MB_DEFBUTTON3 "$(studio_appBusy)" /SD IDCANCEL IDYES studioTerminate IDNO studioRetry
        SetErrorLevel 2
        Quit
        studioTerminate:
      ${EndIf}
      DetailPrint "$(appClosing)"
      !insertmacro StudioRunProcessCheck "-WaitSeconds 10 -Terminate"
    ${EndIf}
    ${If} $0 == 0
      ${Break}
    ${ElseIf} $0 == 1
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(studio_closeFailed)" /SD IDCANCEL IDRETRY studioRetry
    ${Else}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(studio_checkFailed)" /SD IDCANCEL IDRETRY studioRetry
    ${EndIf}
    SetErrorLevel 2
    Quit
    studioRetry:
  ${Loop}
!macroend

!macro customCheckAppRunning
  !ifdef BUILD_UNINSTALLER
    !insertmacro StudioCheckInstallationProcesses
  !else
    Call StudioCheckAppRunning
  !endif
!macroend
