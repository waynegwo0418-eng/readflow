; ReadFlow NSIS Installer Hooks
; Registers/unregisters the thumbnail and preview handler DLL for Windows Explorer,
; and ReadFlow under Open with for common formats

!include "LogicLib.nsh"

; CLSID for ReadFlow Thumbnail Provider
!define CLSID_READEST_THUMBNAIL "{F4A7C2E1-8B3D-4E91-9A2C-6D8E4F1B3A70}"

; IThumbnailProvider Shell Extension Handler GUID
!define SHELL_THUMBNAIL_HANDLER "{e357fccd-a995-4576-b01f-234630154e96}"

; IPreviewHandler Shell Extension Handler GUID
!define SHELL_PREVIEW_HANDLER "{8895b1c6-b41f-4c1c-a562-0d564250836f}"

; prevhost.exe, the surrogate process Explorer hosts preview handlers in
!define APPID_PREVHOST "{6d2b5079-2f0b-48dd-ab7f-97cec514d30b}"

!define PREVIEW_HANDLERS_KEY "Software\Microsoft\Windows\CurrentVersion\PreviewHandlers"

; Each extension has one slot per handler type. Claim it only when it is free or
; already ours, so we never replace another app's handler (e.g. Edge's PDF previewer).
!macro REGISTER_SHELLEX EXT HANDLER
    Push $0
    ReadRegStr $0 HKCR "${EXT}\ShellEx\${HANDLER}" ""
    ${If} $0 == ""
    ${OrIf} $0 == "${CLSID_READEST_THUMBNAIL}"
        WriteRegStr SHCTX "Software\Classes\${EXT}\ShellEx\${HANDLER}" "" "${CLSID_READEST_THUMBNAIL}"
    ${EndIf}
    Pop $0
!macroend

!macro UNREGISTER_SHELLEX EXT HANDLER
    Push $0
    ReadRegStr $0 SHCTX "Software\Classes\${EXT}\ShellEx\${HANDLER}" ""
    ${If} $0 == "${CLSID_READEST_THUMBNAIL}"
        DeleteRegValue SHCTX "Software\Classes\${EXT}\ShellEx\${HANDLER}" ""
    ${EndIf}
    ReadRegStr $0 HKCU "Software\Classes\${EXT}\ShellEx\${HANDLER}" ""
    ${If} $0 == "${CLSID_READEST_THUMBNAIL}"
        DeleteRegValue HKCU "Software\Classes\${EXT}\ShellEx\${HANDLER}" ""
    ${EndIf}
    Pop $0
!macroend

; Remove only our thumbnail slot, including a legacy installation-scope entry
; that may be hidden underneath a per-user registration.
!macro REMOVE_THUMBNAIL ROOT EXT
    Push $0
    ReadRegStr $0 ${ROOT} "Software\Classes\${EXT}\ShellEx\${SHELL_THUMBNAIL_HANDLER}" ""
    ${If} $0 == "${CLSID_READEST_THUMBNAIL}"
        DeleteRegValue ${ROOT} "Software\Classes\${EXT}\ShellEx\${SHELL_THUMBNAIL_HANDLER}" ""
    ${EndIf}
    Pop $0
!macroend

!macro REGISTER_EXT EXT
    !insertmacro UNREGISTER_SHELLEX "${EXT}" "${SHELL_THUMBNAIL_HANDLER}"
    !insertmacro REMOVE_THUMBNAIL SHCTX "${EXT}"
    !insertmacro REMOVE_THUMBNAIL HKCU "${EXT}"
    Push $0
    ReadRegDWORD $0 HKCU "Software\ReadFlow" "ExplorerThumbnails"
    ${If} $0 == 1
        ReadRegStr $0 HKCR "${EXT}\ShellEx\${SHELL_THUMBNAIL_HANDLER}" ""
        ${If} $0 == ""
        ${OrIf} $0 == "${CLSID_READEST_THUMBNAIL}"
            WriteRegStr HKCU "Software\Classes\${EXT}\ShellEx\${SHELL_THUMBNAIL_HANDLER}" "" "${CLSID_READEST_THUMBNAIL}"
        ${EndIf}
    ${EndIf}
    Pop $0
    !insertmacro REGISTER_SHELLEX "${EXT}" "${SHELL_PREVIEW_HANDLER}"
!macroend

!macro UNREGISTER_EXT EXT
    !insertmacro UNREGISTER_SHELLEX "${EXT}" "${SHELL_THUMBNAIL_HANDLER}"
    !insertmacro REMOVE_THUMBNAIL SHCTX "${EXT}"
    !insertmacro REMOVE_THUMBNAIL HKCU "${EXT}"
    !insertmacro UNREGISTER_SHELLEX "${EXT}" "${SHELL_PREVIEW_HANDLER}"
!macroend

; .txt, .md, .pdf and .cbz usually belong to other apps, so Readest is only
; offered under Open with. tauri.windows.conf.json leaves them out of Tauri's
; file associations, which replace the extension's class (that renamed
; Explorer's New > Text Document, #8294). Earlier versions did replace it and
; kept the old class in "<CLASS>_backup": put it back, unless another app has
; since taken over the class name. When a reinstall has overwritten that backup
; with Readest's own class, use FALLBACK instead. CLASS itself stays until
; uninstall: choosing Readest under Open with > Always saved it as the user's
; choice for the extension.
!macro REGISTER_OPEN_WITH EXT DESCRIPTION CLASS FALLBACK
    Push $0
    ReadRegStr $0 SHCTX "Software\Classes\.${EXT}" ""
    ${If} $0 == "${CLASS}"
        ; Empty when the old uninstaller ("Uninstall before installing") removed it
        ReadRegStr $0 SHCTX "Software\Classes\${CLASS}\shell\open\command" ""
        ${If} $0 == ""
        ${OrIf} $0 == '$INSTDIR\${MAINBINARYNAME}.exe "%1"'
            ClearErrors
            ReadRegStr $0 SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
            ${IfNot} ${Errors}
                ${If} $0 == "${CLASS}"
                    StrCpy $0 "${FALLBACK}"
                ${EndIf}
                ${If} $0 == ""
                    DeleteRegValue SHCTX "Software\Classes\.${EXT}" ""
                ${Else}
                    WriteRegStr SHCTX "Software\Classes\.${EXT}" "" "$0"
                ${EndIf}
                DeleteRegValue SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
            ${EndIf}
        ${EndIf}
    ${EndIf}
    Pop $0
    WriteRegStr SHCTX "Software\Classes\ReadFlow.${EXT}" "" "${DESCRIPTION}"
    WriteRegStr SHCTX "Software\Classes\ReadFlow.${EXT}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
    WriteRegStr SHCTX "Software\Classes\ReadFlow.${EXT}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
    WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "ReadFlow.${EXT}" ""
!macroend

!macro UNREGISTER_OPEN_WITH EXT CLASS
    DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "ReadFlow.${EXT}"
    DeleteRegKey SHCTX "Software\Classes\ReadFlow.${EXT}"
    Push $0
    ReadRegStr $0 SHCTX "Software\Classes\${CLASS}\shell\open\command" ""
    ${If} $0 == '$INSTDIR\${MAINBINARYNAME}.exe "%1"'
        DeleteRegKey SHCTX "Software\Classes\${CLASS}"
    ${EndIf}
    Pop $0
!macroend

;------------------------------------------------------------------------------
; NSIS_HOOK_POSTINSTALL - Called after files are installed
;------------------------------------------------------------------------------
!macro NSIS_HOOK_POSTINSTALL
    DetailPrint "Registering ReadFlow Thumbnail Provider..."

    ; Always do manual registration for reliability
    ; regsvr32 may fail silently if DLL can't find dependencies

    ; Register CLSID with full DLL path (respects SHCTX for per-user or all-users installs)
    WriteRegStr SHCTX "Software\Classes\CLSID\${CLSID_READEST_THUMBNAIL}" "" "ReadFlow Thumbnail Provider"
    WriteRegStr SHCTX "Software\Classes\CLSID\${CLSID_READEST_THUMBNAIL}\InprocServer32" "" "$INSTDIR\readflow_thumbnail.dll"
    WriteRegStr SHCTX "Software\Classes\CLSID\${CLSID_READEST_THUMBNAIL}\InprocServer32" "ThreadingModel" "Apartment"

    ; CRITICAL: Disable process isolation - required because we use IInitializeWithItem, not IInitializeWithStream
    ; Without this, Windows runs the handler in an isolated process that can't load the DLL properly
    WriteRegDWORD SHCTX "Software\Classes\CLSID\${CLSID_READEST_THUMBNAIL}" "DisableProcessIsolation" 1

    ; The same class is the preview handler, hosted by prevhost.exe
    WriteRegStr SHCTX "Software\Classes\CLSID\${CLSID_READEST_THUMBNAIL}" "AppID" "${APPID_PREVHOST}"
    WriteRegStr SHCTX "Software\Classes\CLSID\${CLSID_READEST_THUMBNAIL}" "DisplayName" "ReadFlow Preview Handler"
    WriteRegStr SHCTX "${PREVIEW_HANDLERS_KEY}" "${CLSID_READEST_THUMBNAIL}" "ReadFlow Preview Handler"

    ; Register the handlers directly on each extension (this is what Windows Shell uses)
    !insertmacro REGISTER_EXT ".epub"
    !insertmacro REGISTER_EXT ".mobi"
    !insertmacro REGISTER_EXT ".azw"
    !insertmacro REGISTER_EXT ".azw3"
    !insertmacro REGISTER_EXT ".kf8"
    !insertmacro REGISTER_EXT ".fb2"
    !insertmacro REGISTER_EXT ".cbz"
    !insertmacro REGISTER_EXT ".cbr"
    !insertmacro REGISTER_EXT ".pdf"

    DetailPrint "Thumbnail provider registered successfully."

    !insertmacro REGISTER_OPEN_WITH "txt" "TXT file" "Text File" "txtfile"
    !insertmacro REGISTER_OPEN_WITH "md" "Markdown file" "Markdown Document" ""
    !insertmacro REGISTER_OPEN_WITH "pdf" "PDF file" "PDF Document" ""
    !insertmacro REGISTER_OPEN_WITH "cbz" "CBZ file" "CBZ Archive" ""

    ; Refresh shell to apply changes - SHCNE_ASSOCCHANGED
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

;------------------------------------------------------------------------------
; NSIS_HOOK_PREUNINSTALL - Called before files are removed
;------------------------------------------------------------------------------
!macro NSIS_HOOK_PREUNINSTALL
    DetailPrint "Unregistering ReadFlow Thumbnail Provider..."

    ; Remove CLSID
    DeleteRegKey SHCTX "Software\Classes\CLSID\${CLSID_READEST_THUMBNAIL}"
    DeleteRegKey HKCU "Software\Classes\CLSID\${CLSID_READEST_THUMBNAIL}"
    DeleteRegValue SHCTX "${PREVIEW_HANDLERS_KEY}" "${CLSID_READEST_THUMBNAIL}"
    DeleteRegValue HKCU "${PREVIEW_HANDLERS_KEY}" "${CLSID_READEST_THUMBNAIL}"

    ; Remove our ShellEx handlers from extensions
    !insertmacro UNREGISTER_EXT ".epub"
    !insertmacro UNREGISTER_EXT ".mobi"
    !insertmacro UNREGISTER_EXT ".azw"
    !insertmacro UNREGISTER_EXT ".azw3"
    !insertmacro UNREGISTER_EXT ".kf8"
    !insertmacro UNREGISTER_EXT ".fb2"
    !insertmacro UNREGISTER_EXT ".cbz"
    !insertmacro UNREGISTER_EXT ".cbr"
    !insertmacro UNREGISTER_EXT ".pdf"

    !insertmacro UNREGISTER_OPEN_WITH "txt" "Text File"
    !insertmacro UNREGISTER_OPEN_WITH "md" "Markdown Document"
    !insertmacro UNREGISTER_OPEN_WITH "pdf" "PDF Document"
    !insertmacro UNREGISTER_OPEN_WITH "cbz" "CBZ Archive"

    ; Delete the DLL file (/REBOOTOK avoids uninstall failure when Explorer/prevhost holds a lock)
    Delete /REBOOTOK "$INSTDIR\readflow_thumbnail.dll"

    ; Refresh shell
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
