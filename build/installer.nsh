; Adds one page to the installer: whether to create a desktop shortcut.
; Updates skip the page and keep whatever the player chose the first time.

!macro customHeader
  LangString desktopTitle 1033 "Shortcuts"
  LangString desktopTitle 1046 "Atalhos"
  LangString desktopIntro 1033 "${PRODUCT_NAME} is always added to the Start menu."
  LangString desktopIntro 1046 "${PRODUCT_NAME} sempre entra no menu Iniciar."
  LangString desktopCheck 1033 "Create a shortcut on the desktop"
  LangString desktopCheck 1046 "Criar um atalho na área de trabalho"
!macroend

!ifndef BUILD_UNINSTALLER
  Var desktopBox
  Var desktopWanted

  !macro customInit
    StrCpy $desktopWanted "1"
  !macroend

  !macro customPageAfterChangeDir
    Page custom desktopPage desktopPageLeave

    Function desktopPage
      ${if} ${isUpdated}
        Abort
      ${endif}
      !insertmacro MUI_HEADER_TEXT "$(desktopTitle)" ""
      nsDialogs::Create 1018
      Pop $0
      ${NSD_CreateLabel} 0 0 100% 14u "$(desktopIntro)"
      Pop $0
      ${NSD_CreateCheckbox} 0 22u 100% 12u "$(desktopCheck)"
      Pop $desktopBox
      ${if} $desktopWanted == "1"
        ${NSD_Check} $desktopBox
      ${endif}
      nsDialogs::Show
    FunctionEnd

    Function desktopPageLeave
      ${NSD_GetState} $desktopBox $desktopWanted
    FunctionEnd
  !macroend

  ; Runs after the standard step, which already created the shortcut on a first install.
  !macro customInstall
    ${ifNot} ${isUpdated}
    ${andIfNot} ${Silent}
      ${if} $desktopWanted == "1"
        ${ifNot} ${FileExists} "$newDesktopLink"
          CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
          ClearErrors
          WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
        ${endif}
      ${else}
        WinShell::UninstShortcut "$newDesktopLink"
        Delete "$newDesktopLink"
      ${endif}
    ${endif}
  !macroend
!endif
