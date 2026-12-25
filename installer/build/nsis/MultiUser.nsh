; Found before NSIS's own MultiUser.nsh, which asks every admin account for permission, also for a
; "Just me" copy that needs none. Refusing that left people without Nectar and without a taskbar,
; because Nectar has already closed by then. This asks only for "All users" copies.
!include "${NSISDIR}\Include\MultiUser.nsh"
RequestExecutionLevel user

!macroundef MULTIUSER_INIT
!macro MULTIUSER_INIT
  UserInfo::GetAccountType
  Pop $0
  ClearErrors
  ${GetOptions} $CMDLINE "/ALLUSERS" $1
  ${IfNot} ${Errors}
  ${AndIf} $0 != "Admin"
    ${GetParameters} $1
    ClearErrors
    ExecShell "runas" "$EXEPATH" "$1 /D=$INSTDIR"
    ${If} ${Errors}
    ${AndIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
      nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
    ${EndIf}
    Quit
  ${EndIf}
  !insertmacro MULTIUSER_INIT_CHECKS "" ""
!macroend
