; TETRIS PARA FOUNDRY-8 AMPLIADA. Se carga en la memoria RAM.
; Botones: bit 0 izquierda, bit 1 derecha, bit 2 girar, bit 3 bajar.

; --- Pieza nueva ---
nueva:  LDA azar
        ANI 7           ; una de las ocho entradas de la tabla
        SHL
        SHL             ; cuatro bytes por figura
        ORI 0x80
        STA p
        LDI 2
        STA x
        LDI 0x10        ; primera fila del tablero
        STA y
        LDI fin         ; si no cabe, se acabó la partida
        STA salto+1
        JMP prueba

; --- Espera: tiempo y botones ---
espera: LDI espera      ; si un movimiento no cabe, se vuelve aquí
        STA salto+1
        ICM azar        ; cambia sin parar: da una pieza imprevisible
        DCM t
        JZ  cae
        IN
        ANI 8           ; BAJAR mantenido: cae sin esperar
        JNZ cae
        IN
        CMP antes       ; sólo cuenta el momento de pulsar
        JZ  espera
        STA antes
        SHR
        JC  izq
        SHR
        JC  der
        SHR
        JNC espera

; --- Movimientos: A = valor nuevo, B = variable que cambia ---
        LDA p           ; girar: siguiente bloque de 32 bytes
        ADI 32
        ORI 0x80
        LBI p
        JMP mueve
izq:    LDA x
        INC
        JMP ponx
der:    LDA x
        SBI 1
        JNC espera      ; ya está en el borde derecho
ponx:   LBI x
        JMP mueve
cae:    LDA vel
        STA t
        LDI fija        ; si no puede bajar, se queda
        STA salto+1
        LDA y
        INC
        LBI y
mueve:  STB cual        ; recuerda qué cambia y su valor anterior
        STA fila
        LAX
        STA viejo
        LDA fila
        SAX

; --- ¿Cabe la pieza en (x, y)? ---
prueba: LDI 0
        STA i
pr1:    LDA i
        ADD p
        LDX             ; fila i de la figura
        STA fila
        LDA x
        STA n
pr2:    DCM n           ; la desplaza x columnas
        JN  pr3
        LDA fila
        SHL
        JC  falla       ; se sale por la izquierda
        STA fila
        JMP pr2
pr3:    LDA i
        ADD y
        LDX             ; fila del tablero
        AND fila
        JNZ falla       ; choca
        LDA i
        ADI 0x50
        STX fila
        ICM i
        CPI 4
        JNZ pr1

; --- Dibuja la pieza y la fila que deja libre ---
        LDI 0
        STA i
dib:    LDA i
        ADI 0x4F
        LDX
        STA fila
        LDA y
        ADD i
        DEC
        STA n
        LDX
        OR  fila
        STA fila
        LDA n
        ADI 0x20        ; del tablero a la pantalla
        STX fila
        ICM i
        CPI 5
        JNZ dib
        JMP espera

; --- No cabe: deshace el cambio ---
falla:  LDA viejo
        LDB cual
        SAX
salto:  JMP 0           ; el destino lo escribe quien mueve

; --- La pieza se queda: compacta la pantalla en el tablero ---
fija:   LDI 0x3F        ; última fila de la pantalla
        STA n           ; n = fila que se lee
        STA i           ; i = fila donde se escribe
fi1:    LDA n
        LDX
        STA fila
        CPI 0xFF
        JZ  linea       ; fila llena: no se copia
        LDA i
        STX fila        ; a la pantalla
        SBI 0x20
        STX fila        ; y al tablero
        DCM i
        CPI 0x2F
        JZ  nueva       ; ya están las 16 filas
fi2:    DCM n
        JMP fi1
linea:  ICM puntos
        OUT
        LDA vel         ; cada línea acelera la caída
        SBI 5
        STA vel
        JMP fi2
fin:    HLT

; --- Variables ---
azar:   .byte 0
t:      .byte 1
antes:  .byte 0
x:      .byte 0
y:      .byte 0
p:      .byte 0
i:      .byte 0
n:      .byte 0
fila:   .byte 0
cual:   .byte 0
viejo:  .byte 0
puntos: .byte 0
vel:    .byte 220
