; Raccourcis des rôles (#36), à côté de celui qu'electron-builder pose, qui ouvre le lanceur (#50).
; --local : tout sur ce PC, sans passer par le lanceur.
; --distant : l'écran d'un autre PC, branché au pont du PC du jeu.
; --pont-reseau : le PC du jeu, le pont réseau sans fenêtre.

!macro customInstall
  CreateShortCut "$SMPROGRAMS\sc-xeneon (this PC).lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--local" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  CreateShortCut "$SMPROGRAMS\sc-xeneon (remote game).lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--distant" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  CreateShortCut "$SMPROGRAMS\sc-xeneon (game PC bridge).lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--pont-reseau" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  CreateShortCut "$DESKTOP\sc-xeneon (this PC).lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--local" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  CreateShortCut "$DESKTOP\sc-xeneon (remote game).lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--distant" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  CreateShortCut "$DESKTOP\sc-xeneon (game PC bridge).lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--pont-reseau" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\sc-xeneon (this PC).lnk"
  Delete "$SMPROGRAMS\sc-xeneon (remote game).lnk"
  Delete "$SMPROGRAMS\sc-xeneon (game PC bridge).lnk"
  Delete "$DESKTOP\sc-xeneon (this PC).lnk"
  Delete "$DESKTOP\sc-xeneon (remote game).lnk"
  Delete "$DESKTOP\sc-xeneon (game PC bridge).lnk"
!macroend
