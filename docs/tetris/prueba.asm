; PRUEBA DEL MONTAJE. Se carga en la memoria RAM.
; Dibuja una diagonal en cada matriz y enseña en SALIDA el botón pulsado.
        LDI 0x30        ; primera fila de la pantalla
        STA d
bucle:  LDA d
        STX punto       ; escribe la fila
        LDA punto
        SHL             ; el punto se corre una columna
        JNZ sigue
        LDI 1           ; se salió: vuelve a la derecha
sigue:  STA punto
        ICM d
        CPI 0x40        ; 16 filas
        JNZ bucle
mira:   IN
        OUT             ; 1 izquierda, 2 derecha, 4 girar, 8 bajar
        JMP mira
d:      .byte 0
punto:  .byte 1
