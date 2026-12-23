; Un seul raccourci (#56) : celui qu'electron-builder pose, « sc-xeneon », qui ouvre le
; lanceur (#50). Les trois raccourcis de rôle de #36 ne sont plus créés : le lanceur
; choisit le rôle et le retient. Une mise à jour retire ceux qu'une version d'avant a posés.

!macro retirerRaccourcisDeRole
  Delete "$SMPROGRAMS\sc-xeneon (this PC).lnk"
  Delete "$SMPROGRAMS\sc-xeneon (remote game).lnk"
  Delete "$SMPROGRAMS\sc-xeneon (game PC bridge).lnk"
  Delete "$DESKTOP\sc-xeneon (this PC).lnk"
  Delete "$DESKTOP\sc-xeneon (remote game).lnk"
  Delete "$DESKTOP\sc-xeneon (game PC bridge).lnk"
!macroend

!macro customInstall
  !insertmacro retirerRaccourcisDeRole
!macroend

!macro customUnInstall
  !insertmacro retirerRaccourcisDeRole
!macroend
