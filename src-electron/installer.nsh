; Pacote da Software House (ver src-electron/lib/softwareHousePackage.js).
;
; Se o instalador for aberto de uma pasta que tenha um software-house.txt ao
; lado dele, copia esse arquivo e a logo (logo.png/.jpg/.jpeg/.webp/.svg) para
; <pasta de instalação>\software-house\. Na primeira abertura o app usa esses
; dados para a tela Software House, no lugar dos dados padrão da Softbr — e
; só se ela ainda estiver vazia: reinstalar com outro pacote não troca nada.
;
; Atualização automática roda o instalador de outra pasta (cache do
; atualizador), sem o pacote ao lado; por isso ela é ignorada aqui.

!macro copySoftwareHouseFile FILE_NAME
  ${If} ${FileExists} "$EXEDIR\${FILE_NAME}"
    CopyFiles /SILENT "$EXEDIR\${FILE_NAME}" "$INSTDIR\software-house\${FILE_NAME}"
  ${EndIf}
!macroend

!macro customInstall
  ${IfNot} ${isUpdated}
    ; Tira o pacote de uma instalação anterior, pra não misturar arquivos.
    RMDir /r "$INSTDIR\software-house"
    ${If} ${FileExists} "$EXEDIR\software-house.txt"
      CreateDirectory "$INSTDIR\software-house"
      !insertmacro copySoftwareHouseFile "software-house.txt"
      !insertmacro copySoftwareHouseFile "logo.png"
      !insertmacro copySoftwareHouseFile "logo.jpg"
      !insertmacro copySoftwareHouseFile "logo.jpeg"
      !insertmacro copySoftwareHouseFile "logo.webp"
      !insertmacro copySoftwareHouseFile "logo.svg"
    ${EndIf}
  ${EndIf}
!macroend
