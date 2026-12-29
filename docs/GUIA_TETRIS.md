# Tetris en Logic Foundry, paso a paso

Vas a ampliar la computadora Foundry-8 con una pantalla de 8 × 16 puntos, cuatro botones y cuatro instrucciones nuevas, y después cargarás en ella un Tetris escrito en ensamblador. No hace falta tocar el código de Logic Foundry: todo se hace con las piezas y salas que ya tiene.

![El juego en marcha: dos matrices LED y cuatro pulsadores](img/tetris-jugando.png)

El juego tiene las siete piezas, giro, choques, líneas completas, puntuación, caída cada vez más rápida y fin de partida.

## Contenido

- [Si sólo quieres jugar](#si-sólo-quieres-jugar)
- [Cómo funciona](#cómo-funciona)
- [Antes de empezar](#antes-de-empezar)
- [Paso 1. Abre la computadora](#paso-1-abre-la-computadora)
- [Paso 2. Añade las instrucciones](#paso-2-añade-las-instrucciones)
- [Paso 3. Sube la velocidad del reloj](#paso-3-sube-la-velocidad-del-reloj)
- [Paso 4. Saca las señales nuevas](#paso-4-saca-las-señales-nuevas)
- [Paso 5. Monta la memoria de datos](#paso-5-monta-la-memoria-de-datos)
- [Paso 6. Monta la memoria de vídeo](#paso-6-monta-la-memoria-de-vídeo)
- [Paso 7. Monta la pantalla](#paso-7-monta-la-pantalla)
- [Paso 8. Monta los botones](#paso-8-monta-los-botones)
- [Paso 9. Comprueba el montaje](#paso-9-comprueba-el-montaje)
- [Paso 10. Carga las tablas y el juego](#paso-10-carga-las-tablas-y-el-juego)
- [Paso 11. Juega](#paso-11-juega)
- [Cómo está hecho el programa](#cómo-está-hecho-el-programa)
- [Cambios fáciles](#cambios-fáciles)
- [Si algo falla](#si-algo-falla)
- [Límites](#límites)

## Si sólo quieres jugar

El montaje terminado está en [`docs/tetris/tetris.foundry`](tetris/tetris.foundry).

1. Descarga ese archivo.
2. En **Project Library**, pulsa **Importar archivo** y elígelo.
3. Haz doble clic en el proyecto **Tetris**.
4. Ve a **Simulation Lab** y sigue desde el [paso 11](#paso-11-juega).

También sirve como referencia: si te atascas, ábrelo y compara.

## Cómo funciona

La Foundry-8 tiene 256 bytes de memoria para programa y datos. El juego ocupa 254, así que el tablero y las figuras no caben. Por eso se añade una segunda memoria, **DATOS**, con instrucciones propias para usarla.

```text
             etiqueta DIR (dirección, sale de MAR)
  MAR ──┬──────────────► RAM    programa y variables
        ├──────────────► DATOS  tablero, figuras y copia de la pantalla
        └► separador ──► PAGINA ─► VIDEO  16 filas de 8 puntos
                                     │
  BARRIDO ─► FILA ─► SELECTOR ─► fila│ columnas
                                 ▼   ▼
                              ARRIBA / ABAJO

  pulsadores ─► unificador ─► ENTRADA ─► E/S de la computadora
```

La memoria DATOS se reparte así:

| Direcciones | Contenido |
|---|---|
| `10` a `1F` | Tablero: las 16 filas de piezas ya colocadas |
| `20` a `23` | Suelo: cuatro filas macizas para que las piezas choquen |
| `30` a `3F` | Pantalla: tablero más la pieza que cae |
| `50` a `53` | La pieza actual, ya desplazada a su columna |
| `80` a `FF` | Figuras: 8 entradas × 4 giros × 4 filas |

Cada fila es un byte y cada bit es un punto. El bit 0 es la columna de la derecha.

Al escribir en `30` a `3F`, el decodificador **PAGINA** reconoce el primer dígito, 3, y el byte se guarda también en **VIDEO**. Desde ahí, un reloj aparte recorre las 16 filas y las enciende de una en una. Las matrices conservan cada punto 40 ms y la vuelta completa dura 20 ms, por lo que la imagen se ve fija.

## Antes de empezar

| Quiero | Hago |
|---|---|
| Colocar una pieza | En **Circuit Designer**, escribo su nombre en **Buscar pieza** y la arrastro a la mesa |
| Unir dos terminales | Arrastro de un terminal al otro |
| Mover la vista | Arrastro con el botón derecho |
| Acercar o alejar | Giro la rueda del ratón |
| Ver todo | Pulso `F` |
| Seleccionar sin accionar la pieza | Clic en un hueco vacío, para no arrastrar otra selección, y después `Mayús` + clic en la pieza |
| Cambiar propiedades | Selecciono la pieza y uso el panel de la derecha |
| Deshacer | `Ctrl` + `Z` |
| Guardar | `Ctrl` + `S` |

Dos cosas que conviene distinguir:

- El campo **Etiqueta** de cualquier pieza es sólo su nombre visible, por ejemplo `DATOS`.
- La pieza **Etiqueta de red** sí conecta. Todas las que llevan el mismo **Nombre** quedan unidas como si hubiera un cable. Su **Ancho de bus** debe coincidir con el del terminal.

Para poner una etiqueta de red: colócala junto al terminal, escribe su **Nombre**, ajusta su **Ancho de bus** y une su terminal con el de la pieza. Para repetirla, selecciónala y pulsa `Ctrl` + `D`.

Cambia siempre las propiedades **antes** de cablear una pieza, porque el número y el ancho de sus terminales dependen de ellas.

## Paso 1. Abre la computadora

1. Entra en **Computer Foundry**.
2. Abre la pestaña **Planos** y baja hasta **Sistema**.
3. En **Computadora Foundry-8**, pulsa el botón de la carpeta. Se crea un proyecto nuevo con la máquina completa.
4. Pulsa el botón de pausa, arriba, para detener la simulación mientras construyes.

## Paso 2. Añade las instrucciones

Sigue en **Computer Foundry** y abre la pestaña **Microcódigo**.

**Las líneas de control.** Al final del campo **Líneas de control, separadas por espacios**, añade `DR DW`. Debe quedar así:

```text
HLT MI RI RO II AI AO BI BO EO OI IE CE CO J FI DR DW
```

Haz clic fuera del campo para aplicarlo. `DR` leerá la memoria DATOS y `DW` escribirá en ella.

**Las instrucciones.** Pulsa **Añadir** en el panel **Instrucciones** y rellena la ficha. Repítelo cuatro veces. El código se escribe en decimal.

| Nombre | Código | Operando | Condición |
|---|---|---|---|
| `LDX` | `80` | Ninguno | Siempre |
| `STX` | `81` | Dirección | Siempre |
| `ICM` | `82` | Dirección | Siempre |
| `DCM` | `83` | Dirección | Siempre |

Copia sus **Pasos** tal cual:

`LDX` carga en A el byte de DATOS cuya dirección está en A.

```text
AO MI | DR AI
```

`STX dir` guarda en DATOS, en la dirección que hay en A, el contenido de una variable. Usa B.

```text
CO MI | RO MI CE | RO BI | AO MI | BO DW
```

`ICM dir` suma 1 a una variable y deja el resultado en A.

```text
CO MI | RO MI CE | RO AI | EO AI FI ALU:9 | AO RI
```

`DCM dir` resta 1 a una variable y deja el resultado en A.

```text
CO MI | RO MI CE | RO AI | EO AI FI ALU:10 | AO RI
```

Si aparece el aviso **Microcódigo no válido**, el cambio no se ha aplicado. Casi siempre es una línea mal escrita o que falta `DR DW` en la lista.

## Paso 3. Sube la velocidad del reloj

1. Pasa a **Circuit Designer**.
2. Haz clic en un hueco vacío y después `Mayús` + clic en la pieza **Reloj**, abajo a la izquierda.
3. En el panel, cambia **Frecuencia** de `20` a `20000` Hz.
4. Comprueba que **En marcha** está activado. Un clic normal sobre el reloj lo detiene.

## Paso 4. Saca las señales nuevas

La unidad **Control** tiene ahora dos terminales más, `DR` y `DW`, en el borde inferior. Al añadirlos, los demás se han corrido un puesto. Las conexiones siguen bien aunque algún cable quede torcido; puedes mover las etiquetas si quieres verlo limpio.

Pon estas etiquetas de red:

| Pieza | Terminal | Nombre | Ancho de bus |
|---|---|---|---|
| Control | `DR` | `DR` | 1 |
| Control | `DW` | `DW` | 1 |
| MAR | `Q` | `DIR` | 8 |

`MAR.Q` ya tiene un cable hacia la RAM. No lo quites: el terminal admite los dos.

![Unidad de control con DR y DW, y la etiqueta DIR en MAR](img/tetris-control.png)

## Paso 5. Monta la memoria de datos

Trabaja en el espacio libre a la derecha de la computadora. Esta es la disposición completa de lo que vas a montar en los pasos 5 a 8:

![Ampliación completa: memoria de datos, vídeo, pantalla y botones](img/tetris-ampliacion.png)

Coloca una **Memoria direccionable** con la etiqueta `DATOS`. Sus valores de fábrica ya sirven: 8 bits de dirección y 8 de ancho. Ponle cinco etiquetas de red:

| Terminal de DATOS | Nombre | Ancho de bus |
|---|---|---|
| `A` | `DIR` | 8 |
| `WE` | `DW` | 1 |
| `OE` | `DR` | 1 |
| `CLK` | `CLK` | 1 |
| `DATA` | `BUS` | 8 |

`CLK` y `BUS` ya existen en la computadora, así que la memoria queda conectada a ella sin más cables.

## Paso 6. Monta la memoria de vídeo

Coloca tres piezas y ajusta sus propiedades:

| Pieza | Etiqueta | Propiedades |
|---|---|---|
| Separador de bus | | Ancho de bus `8`, Bits por ramal `4` |
| Decodificador | `PAGINA` | Bits de entrada `4` |
| Banco de registros | `VIDEO` | Bits de selección `4`, Ancho de bus `8` |

Etiquetas de red:

| Pieza | Terminal | Nombre | Ancho de bus |
|---|---|---|---|
| Separador | `BUS` | `DIR` | 8 |
| PAGINA | `EN` | `DW` | 1 |
| VIDEO | `D` | `BUS` | 8 |
| VIDEO | `CLK` | `CLK` | 1 |

Cables:

| Desde | Hasta | Para qué |
|---|---|---|
| Separador `7:4` | PAGINA `A` | Primer dígito de la dirección |
| Separador `3:0` | VIDEO `WA` | Segundo dígito: número de fila |
| PAGINA `Y3` | VIDEO `WE` | Escribe sólo en las direcciones `30` a `3F` |

## Paso 7. Monta la pantalla

| Pieza | Etiqueta | Propiedades |
|---|---|---|
| Generador de reloj | `BARRIDO` | Frecuencia `800` Hz |
| NOT | | |
| Contador | `FILA` | Ancho de bus `4` |
| Memoria ROM | `SELECTOR` | Bits de dirección `4`, Ancho de bus `16` |
| Separador de bus | | Ancho de bus `16`, Bits por ramal `8` |
| Matriz LED 8×8 | `ARRIBA` | |
| Matriz LED 8×8 | `ABAJO` | |

Pon **ABAJO** justo debajo de **ARRIBA**, tocándose, para que formen una sola pantalla.

**Contenido de SELECTOR.** Despliega **Contenido inicial** en su panel y escribe estos 16 valores, en orden, a partir de la dirección `00`. Pulsa `Intro` después de cada uno.

| 00 | 01 | 02 | 03 | 04 | 05 | 06 | 07 |
|---|---|---|---|---|---|---|---|
| `0001` | `0002` | `0004` | `0008` | `0010` | `0020` | `0040` | `0080` |

| 08 | 09 | 0A | 0B | 0C | 0D | 0E | 0F |
|---|---|---|---|---|---|---|---|
| `0100` | `0200` | `0400` | `0800` | `1000` | `2000` | `4000` | `8000` |

Cada valor tiene un único bit a 1: el de la fila que hay que encender.

Cables:

| Desde | Hasta |
|---|---|
| BARRIDO `CLK` | NOT `A` |
| NOT `Y` | FILA `CLK` |
| FILA `Q` | SELECTOR `A` |
| BARRIDO `CLK` | SELECTOR `OE` |
| FILA `Q` | VIDEO `RA` |
| VIDEO `RA` | VIDEO `RB` |
| SELECTOR `DO` | Separador de 16 bits `BUS` |
| Separador `7:0` | ARRIBA `ROW` |
| Separador `15:8` | ABAJO `ROW` |
| VIDEO `QA` | ARRIBA `COL` |
| VIDEO `QA` | ABAJO `COL` |

El inversor hace que la fila cambie mientras la pantalla está apagada. Sin él se verían restos de una fila en la siguiente. `RB` no se usa; se une a `RA` para no dejarlo al aire.

## Paso 8. Monta los botones

1. Haz clic en un hueco vacío, después `Mayús` + clic en la pieza **Entrada**, la hexadecimal de abajo a la izquierda, y pulsa `Supr`. La etiqueta `ENTRADA` que tenía al lado queda suelta; puedes dejarla o borrarla.
2. Coloca cuatro **Pulsador** con las etiquetas `IZQUIERDA`, `DERECHA`, `GIRAR` y `BAJAR`.
3. Coloca un **Unificador de bus** con Ancho de bus `8` y Bits por ramal `1`.
4. Coloca una **Constante** con Valor `0`.

| Desde | Hasta |
|---|---|
| IZQUIERDA `Y` | Unificador `0` |
| DERECHA `Y` | Unificador `1` |
| GIRAR `Y` | Unificador `2` |
| BAJAR `Y` | Unificador `3` |
| Constante `Q` | Unificador `4`, `5`, `6` y `7` (cuatro cables) |

Pon en la salida `OUT` del unificador una etiqueta de red `ENTRADA` de 8 bits.

Ahora haz clic en un hueco vacío de la mesa y mira el panel **Revisión**. Debe decir **No hay conexiones dudosas**. Si enumera algo, pulsa la línea: la vista te lleva a la pieza. Guarda con `Ctrl` + `S`.

## Paso 9. Comprueba el montaje

Antes de cargar el juego, prueba el circuito con un programa corto. Así, si algo falla, sabrás que es un cable.

1. En **Computer Foundry**, abre la pestaña **Programa**.
2. Borra lo que haya en el editor y pega este programa ([`prueba.asm`](tetris/prueba.asm)).
3. En **Memoria**, elige **RAM (256 bytes)**.
4. Pulsa **Cargar y reiniciar**.

```asm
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
```

Pon la simulación en marcha y ve a **Simulation Lab**. Tienes que ver:

- Una diagonal en cada matriz, que empieza arriba a la derecha y termina abajo a la izquierda.
- En el display **Salida**, un número mientras mantienes pulsado cada botón: `1` izquierda, `2` derecha, `4` girar y `8` bajar.

Si no es así, ve a [Si algo falla](#si-algo-falla) antes de seguir.

## Paso 10. Carga las tablas y el juego

Son dos cargas en memorias distintas. Fíjate en el selector **Memoria** cada vez.

**Primera carga: las tablas, en DATOS.**

1. En la pestaña **Programa**, sustituye todo el texto por este ([`tablas.asm`](tetris/tablas.asm)).
2. En **Memoria**, elige **DATOS (256 bytes)**.
3. Pulsa **Cargar y reiniciar** y espera a que aparezca **Cargado**.

```asm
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
```

**Segunda carga: el juego, en RAM.**

1. Sustituye todo el texto por este ([`tetris.asm`](tetris/tetris.asm)).
2. En **Memoria**, elige **RAM (256 bytes)**.
3. Comprueba que bajo el editor pone **254 de 256 bytes**.
4. Pulsa **Cargar y reiniciar** y guarda con `Ctrl` + `S`.

```asm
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
```

## Paso 11. Juega

1. Ve a **Simulation Lab**. Es la mejor sala para jugar, porque ahí el ratón acciona las piezas en vez de moverlas.
2. Acerca la vista hasta ver bien las matrices y los pulsadores.
3. Comprueba que la velocidad es **×1** y pulsa el botón de reproducir si está en pausa.

| Botón | Efecto |
|---|---|
| IZQUIERDA, DERECHA | Mueve la pieza una columna por pulsación |
| GIRAR | La gira un cuarto de vuelta por pulsación |
| BAJAR | Mientras lo mantienes, la pieza cae unas 17 filas por segundo |

- El display **Salida** cuenta las líneas completadas. El **Terminal** las va anotando.
- La caída empieza en 0,6 segundos por fila y se acelera con cada línea.
- La partida acaba cuando una pieza nueva no cabe. Se enciende **Detenida**.
- Para empezar otra, pulsa `Mayús` + `R`. El botón **Reinicio** del circuito no sirve para esto, porque borra los registros pero no la memoria.

## Cómo está hecho el programa

| Etiqueta | Qué hace |
|---|---|
| `nueva` | Elige una figura con `azar` y la pone arriba |
| `espera` | Cuenta el tiempo y mira los botones |
| `izq`, `der`, `cae` | Preparan el valor nuevo de la columna o la fila |
| `mueve` | Guarda el valor anterior y aplica el nuevo |
| `prueba` | Desplaza la pieza a su columna y mira si choca |
| `dib` | Dibuja la pieza y limpia la fila que deja arriba |
| `falla` | Deshace el movimiento |
| `fija` | Convierte la pieza en tablero y quita las líneas llenas |

Tres ideas explican casi todo:

**Primero se mueve y después se pregunta.** Todos los movimientos pasan por `mueve`, que anota qué variable cambia y cuánto valía. Si la pieza choca, `falla` devuelve el valor anterior. Así izquierda, derecha, giro y caída comparten la misma comprobación.

**El salto final se escribe sobre la marcha.** La Foundry-8 no tiene instrucción de subrutina. Antes de cada movimiento, el programa escribe en `salto+1` adónde ir si no cabe: a `espera` si era un movimiento lateral o un giro, a `fija` si estaba cayendo y a `fin` si la pieza acababa de aparecer.

**Las líneas se quitan copiando.** Al posarse la pieza, la pantalla ya contiene el tablero nuevo. `fija` la recorre de abajo arriba y copia cada fila al tablero, saltándose las que valen `FF`. Las de encima bajan solas.

La variable `azar` aumenta en cada vuelta de la espera. Como depende de cuándo pulsas y de cuánto tarda en caer cada pieza, la siguiente resulta imprevisible.

## Cambios fáciles

Haz el cambio en el editor con **Memoria** en la memoria que corresponda y pulsa **Cargar y reiniciar**.

| Quiero | Cambio | Memoria |
|---|---|---|
| Que caiga más despacio o más rápido al principio | `vel: .byte 220`, de 1 a 255; más alto es más lento | RAM |
| Que acelere más con cada línea | El `5` de `SBI 5` | RAM |
| Que las piezas salgan en otra columna | El `2` que se guarda en `x` | RAM |
| Otra forma para una pieza | Sus filas en los cuatro giros | DATOS |
| Otro color | Propiedad **Color** de las dos matrices | |

Quedan 2 bytes libres en la RAM. Para añadir algo grande tendrás que ahorrar antes en otra parte.

Al diseñar una figura, pega siempre el dibujo arriba y a la derecha de su cuadro de 4 × 4. El programa cuenta con ello para saber dónde está el borde.

## Si algo falla

| Síntoma | Qué mirar |
|---|---|
| «Instrucción desconocida: LDX» | Falta el paso 2, o estás en otro proyecto |
| Pantalla apagada | BARRIDO en marcha y a 800 Hz; contenido de SELECTOR; cable de `DO` al separador |
| Todas las filas muestran lo mismo | Falta el cable de FILA `Q` a VIDEO `RA` |
| Las dos mitades están intercambiadas | `7:0` va a ARRIBA y `15:8` a ABAJO |
| Hay sombras de una fila en otra | Falta el NOT entre BARRIDO y FILA, o SELECTOR `OE` no va a BARRIDO |
| Parpadea | BARRIDO por debajo de 400 Hz |
| La prueba no dibuja nada, pero SELECTOR funciona | PAGINA debe usar `Y3`, y su `EN` llevar la etiqueta `DW` |
| Los botones no dan 1, 2, 4 y 8 | Orden de los cables en el unificador; etiqueta `ENTRADA` de 8 bits |
| La prueba funciona, pero en el juego las piezas son invisibles o atraviesan el suelo | No cargaste las tablas en DATOS, o las cargaste en RAM |
| No ocurre nada al darle a reproducir | Reloj parado: activa **En marcha** en su panel |
| Todo va muy lento | Reloj a 20 Hz en lugar de 20000, o velocidad distinta de ×1 |
| Junto al tiempo aparece un porcentaje | Tu equipo no llega a tiempo real; baja el reloj a 10000 Hz y `vel` a 110 |
| Al pulsar un botón se crea un cable o se mueve la pieza | Estás en Circuit Designer; juega en Simulation Lab |
| Un botón no responde al hacer un clic muy rápido | Mantenlo pulsado un instante |

Para mirar por dentro, pausa y usa **Computer Foundry**: el panel **Interior** enseña registros y memorias en vivo, y el botón **Instrucción** avanza de una en una.

## Límites

- El tablero es de 8 × 16, no de 10 × 20, porque cada fila es un byte.
- Se juega con el ratón. Logic Foundry no asigna teclas a los pulsadores, así que no puedes apretar dos a la vez.
- No hay vista de la pieza siguiente, y el giro no empuja la pieza si está pegada a una pared: simplemente no gira.
- La pieza I sale el doble que las demás, porque hay ocho entradas en la tabla y siete piezas.
- La primera pieza tras reiniciar es siempre la I.
- Se puntúan líneas, una por una, sin premio por hacer varias a la vez. El contador vuelve a 0 después de 255.
- La velocidad máxima llega con 43 líneas. En la 44 el temporizador da la vuelta y la caída vuelve a ser lenta.

## Cómo se ha comprobado

- `tests/integration/tetris.test.ts` hace jugar a un robot con los cuatro botones. Tras cada pieza compara el tablero y los puntos con una versión de referencia, y al final también la pantalla. Además comprueba los bordes, el fin de partida, el programa de prueba y que los listados de esta guía son los de los archivos.
- `tests/e2e/smoke.mjs` monta el circuito desde cero en la aplicación, con ratón y teclado, y mueve la primera pieza.
