; Custom Modern UI copy for Replacer setup
!define MUI_WELCOMEPAGE_TITLE "Welcome to Replacer"
!define MUI_WELCOMEPAGE_TITLE_3LINES
!define MUI_WELCOMEPAGE_TEXT "Offline SymSpell autocorrect, case-adaptive text macros, and a zero-focus caret suggestion pill — built in Rust by nips.$\r$\n$\r$\n100% air-gapped SQLite vault with zero telemetry. Your macros, Word Guard, and RPL1 licenses are always preserved during upgrades."

!define MUI_FINISHPAGE_TITLE "Replacer is installed"
!define MUI_FINISHPAGE_TEXT "Replacer is ready to accelerate your typing across every app.$\r$\n$\r$\nGlobal pause shortcut: Ctrl + Alt + A.$\r$\nLaunch Replacer now to view your dashboard or manage macros."
!define MUI_FINISHPAGE_LINK "Built by nips · Offline Edition v0.1.0"
!define MUI_FINISHPAGE_LINK_LOCATION "https://github.com/coderzero135-dev/replacer"

!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_FINISHPAGE_RUN_TEXT "Launch Replacer now"
!macroend
