; TABLAS DEL TETRIS. Se cargan en la memoria DATOS.
; 10-1F tablero   20-23 suelo   30-3F pantalla   50-53 pieza   80-FF figuras
        .org 0x20
        .byte 0xFF, 0xFF, 0xFF, 0xFF    ; suelo: cuatro filas macizas

; Figuras: cuatro filas por pieza, pegadas arriba y a la derecha.
; Orden: I, O, T, S, Z, J, L y otra vez I (ocho entradas por giro).
        .org 0x80                       ; giro 0
        .byte %1111, 0, 0, 0
        .byte %11, %11, 0, 0
        .byte %010, %111, 0, 0
        .byte %011, %110, 0, 0
        .byte %110, %011, 0, 0
        .byte %100, %111, 0, 0
        .byte %001, %111, 0, 0
        .byte %1111, 0, 0, 0
        .org 0xA0                       ; giro 1
        .byte 1, 1, 1, 1
        .byte %11, %11, 0, 0
        .byte %10, %11, %10, 0
        .byte %10, %11, %01, 0
        .byte %01, %11, %10, 0
        .byte %11, %10, %10, 0
        .byte %10, %10, %11, 0
        .byte 1, 1, 1, 1
        .org 0xC0                       ; giro 2
        .byte %1111, 0, 0, 0
        .byte %11, %11, 0, 0
        .byte %111, %010, 0, 0
        .byte %011, %110, 0, 0
        .byte %110, %011, 0, 0
        .byte %111, %001, 0, 0
        .byte %111, %100, 0, 0
        .byte %1111, 0, 0, 0
        .org 0xE0                       ; giro 3
        .byte 1, 1, 1, 1
        .byte %11, %11, 0, 0
        .byte %01, %11, %01, 0
        .byte %10, %11, %01, 0
        .byte %01, %11, %10, 0
        .byte %01, %01, %11, 0
        .byte %11, %01, %01, 0
        .byte 1, 1, 1, 1
