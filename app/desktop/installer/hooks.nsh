; What makes the installer Superpencil's own. Tauri includes this file near the top of its installer.nsi (see
; bundle > windows > nsis > installerHooks in tauri.conf.json), so settings of NSIS's "Modern UI" can be made here and
; no copy of Tauri's template is needed. The sentences of Tauri's own pages are in English.nsh.

; ---------- look ----------
; The page's colour is the one the pictures run into: PAGE in make-art.mjs.
!define MUI_BGCOLOR "0C0C0F"
!define MUI_TEXTCOLOR "F2F2F4"
; Without it Windows draws the check boxes' text black, whatever the colour above.
!define MUI_FORCECLASSICCONTROLS
!define MUI_HEADERIMAGE_RIGHT

; ---------- texts ----------
!define MUI_WELCOMEPAGE_TITLE "Superpencil"
!define MUI_WELCOMEPAGE_TEXT "Design screens, with your AI chat working beside you.$\r$\n$\r$\nThis installs Superpencil for you only and needs no administrator."
!define MUI_DIRECTORYPAGE_TEXT_TOP "Superpencil goes into this folder. Your designs stay wherever you save them."
!define MUI_UNCONFIRMPAGE_TEXT_TOP "This removes Superpencil from this PC. Your designs and their version history stay."

!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_FINISHPAGE_TITLE "Superpencil is installed"
  !define MUI_FINISHPAGE_TEXT "Double-click a .spen or .pen file to open it, or start with a new design."
  !define MUI_FINISHPAGE_RUN_TEXT "Open Superpencil"
  !define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!macroend

; ---------- pictures for the display's scale ----------
; NSIS stretches a picture by leaving out or repeating pixels. There is one for each usual scale, drawn at its size.
!define MUI_CUSTOMFUNCTION_GUIINIT SuperpencilPictures
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.SuperpencilPictures

!macro SUPERPENCIL_PICTURE dpi sidebar
  File "/oname=$PLUGINSDIR\modern-header.bmp" "${TAURIDIR}\installer\header-${dpi}.bmp"
  !if "${sidebar}" == "yes"
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${TAURIDIR}\installer\sidebar-${dpi}.bmp"
  !endif
!macroend

!macro SUPERPENCIL_PICTURES sidebar
  Push $0
  System::Call "user32::GetDpiForWindow(p $HWNDPARENT) i .r0"
  ; The ones for 100% are there already. An old Windows without this call gives no number and keeps them.
  ${If} $0 >= 108
    ${If} $0 >= 216
      !insertmacro SUPERPENCIL_PICTURE 240 ${sidebar}
    ${ElseIf} $0 >= 180
      !insertmacro SUPERPENCIL_PICTURE 192 ${sidebar}
    ${ElseIf} $0 >= 156
      !insertmacro SUPERPENCIL_PICTURE 168 ${sidebar}
    ${ElseIf} $0 >= 132
      !insertmacro SUPERPENCIL_PICTURE 144 ${sidebar}
    ${Else}
      !insertmacro SUPERPENCIL_PICTURE 120 ${sidebar}
    ${EndIf}
    SetBrandingImage /IMGID=1046 /RESIZETOFIT "$PLUGINSDIR\modern-header.bmp"
  ${EndIf}
  Pop $0
!macroend

Function SuperpencilPictures
  !insertmacro SUPERPENCIL_PICTURES yes
FunctionEnd
Function un.SuperpencilPictures
  !insertmacro SUPERPENCIL_PICTURES no
FunctionEnd

; ---------- file types ----------
; Tauri connects .spen and .pen and remembers the program they had in "<class>_backup". Installing again would remember
; Superpencil itself, and removing it would leave the files with a program that is gone: these keep the real one.
; The classes are the names under fileAssociations in tauri.conf.json.
!macro SUPERPENCIL_BEFORE_TYPE ext class
  ReadRegStr $R0 SHCTX "Software\Classes\.${ext}" ""
  ${If} $R0 == "${class}"
    ReadRegStr $R0 SHCTX "Software\Classes\.${ext}" "${class}_backup"
    ${If} $R0 == "${class}"
      StrCpy $R0 ""
    ${EndIf}
    WriteRegStr SHCTX "Software\Classes\.${ext}" "" "$R0"
  ${EndIf}
!macroend

!macro SUPERPENCIL_AFTER_TYPE ext class
  WriteRegStr SHCTX "Software\Classes\${class}\DefaultIcon" "" "$INSTDIR\design.ico"
  WriteRegStr SHCTX "Software\Classes\.${ext}\OpenWithProgids" "${class}" ""
!macroend

!macro SUPERPENCIL_FORGET_TYPE ext class
  ReadRegStr $R0 SHCTX "Software\Classes\.${ext}" ""
  ${If} $R0 == ""
  ${OrIf} $R0 == "${class}"
    DeleteRegValue SHCTX "Software\Classes\.${ext}" ""
  ${EndIf}
  DeleteRegValue SHCTX "Software\Classes\.${ext}" "${class}_backup"
  DeleteRegValue SHCTX "Software\Classes\.${ext}\OpenWithProgids" "${class}"
  DeleteRegKey /ifnosubkeys /ifnovalues SHCTX "Software\Classes\.${ext}\OpenWithProgids"
  DeleteRegKey /ifnosubkeys /ifnovalues SHCTX "Software\Classes\.${ext}"
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro SUPERPENCIL_BEFORE_TYPE "spen" "Superpencil.Design"
  !insertmacro SUPERPENCIL_BEFORE_TYPE "pen" "Superpencil.Pen"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  SetOutPath $INSTDIR
  File "${TAURIDIR}\icons\design.ico"
  !insertmacro SUPERPENCIL_AFTER_TYPE "spen" "Superpencil.Design"
  !insertmacro SUPERPENCIL_AFTER_TYPE "pen" "Superpencil.Pen"
  !insertmacro UPDATEFILEASSOC
  ; On to the last page by itself; a failed install stops before this line and stays readable.
  SetAutoClose true
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  Delete "$INSTDIR\design.ico"
!macroend

; Designs, their version history and ~/.pen-editor (which the VS Code extension and AI chats use too) are not touched.
!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro SUPERPENCIL_FORGET_TYPE "spen" "Superpencil.Design"
  !insertmacro SUPERPENCIL_FORGET_TYPE "pen" "Superpencil.Pen"
  !insertmacro UPDATEFILEASSOC
!macroend
