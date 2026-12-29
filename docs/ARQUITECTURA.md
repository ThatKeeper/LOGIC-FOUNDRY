# Arquitectura

## Regla principal

`src/core` no conoce React, el DOM ni Tauri. Se puede ejecutar entero en Node, y así lo hacen las pruebas. La interfaz lee el estado del simulador y le envía órdenes; nunca calcula electrónica.

```
src/core        motores y datos (sin interfaz)
  logic           motor de 4 estados dirigido por eventos
  electrical      análisis nodal, matriz dispersa, modelo de chip
  thermal         temperatura de cada pieza y cable
  damage          integridad, etapas, accidentes y reparación
  netlist         circuito editable -> redes; aplana componentes propios
  sim             coordina los cuatro motores
  components      catálogo: forma, propiedades, comportamiento y límites
  instruments     lecturas de los instrumentos
  cpu             juego de instrucciones, ensamblador y planos
  editor          operaciones puras sobre circuitos y trazado de cables
  project         modelo de datos y formato de archivo
  academy         retos y su comprobación
src/render      sprites, escena del circuito y taller (Canvas 2D)
src/ui          React, estado de la aplicación y salas
src/platform    almacenamiento y sonido
src-tauri       ventana, diálogos y archivos (Rust)
```

`src/ui/runtime.ts` es el único puente entre el simulador y la interfaz: convierte tiempo real en tiempo simulado, publica daños y guarda el historial.

## Un paso de simulación

1. El motor lógico procesa sucesos hasta el siguiente paso eléctrico. El tiempo es un entero en nanosegundos.
2. Si hay parte analógica, se resuelve la red cada `dt` (1 ms por defecto) y cada vez que cambia una salida digital conectada a ella.
3. Cada 10 ms simulados se integra la temperatura y se actualiza el daño.
4. Una avería cambia el modelo de la pieza (abierta, en corto, sin respuesta) y el circuito se recalcula con ella.

Los pasos están alineados con el tiempo simulado. El mismo circuito con las mismas entradas da el mismo resultado sin importar la velocidad ni los fotogramas por segundo.

## Decisiones

**Los motores están en TypeScript, no en Rust.** El encargo permitía usar Rust donde aportara. Medido en el contenedor de desarrollo, la CPU de 8 bits a 1 MHz tarda unos 17 ms en simular 1 ms; una cadena de 5000 compuertas a 1 kHz, 3 ms por cada 1 ms; y 40 LED no lineales, 3 ms por cada 16 ms. Cruzar el puente de Tauri en cada fotograma costaría parte de lo ganado y obligaría a mantener dos implementaciones para el navegador y el escritorio. Rust se encarga de los archivos, donde importan la escritura atómica y los permisos. Si hiciera falta más velocidad, `src/core/sim` es la frontera por la que sustituirlo.

**Sólo la parte analógica entra en la matriz.** Un circuito puramente digital no paga el coste eléctrico. Las redes con alguna pieza eléctrica se resuelven, y los chips que las tocan aportan ahí su modelo de salida y entrada.

**Los cables son resistencias de 10 mΩ.** Así cada cable tiene su propia corriente, se puede medir con la pinza y se puede quemar.

**La CPU es un circuito.** El plano Foundry-8 usa las mismas piezas que cualquiera puede colocar, incluido un secuenciador microprogramado y editable. Los paneles de Computer Foundry leen el estado de esas piezas.

**Un proyecto se edita con operaciones puras.** Cada operación devuelve un circuito nuevo que comparte lo no modificado. Deshacer es guardar la referencia anterior. Los daños no se deshacen, porque forman parte de la historia del proyecto.

**Píxeles enteros.** El lienzo se dibuja a la resolución del píxel del juego y se amplía sin suavizado. Los niveles de zoom por encima de 1 son enteros.

**Límite conocido de dibujo.** Con una CPU completa en pantalla la interfaz va a 60 fotogramas por segundo. Con unas 2000 piezas visibles a la vez baja a unos 16 en un equipo sin aceleración gráfica (el contenedor de pruebas). Sólo se dibuja lo que cabe en la vista, así que acercarse o usar el modo de rendimiento reducido lo alivia.

## Almacenamiento

En escritorio, cada proyecto es un archivo en la carpeta de datos de la aplicación, escrito en un temporal y renombrado al terminar. En navegador se usa IndexedDB. Se guarda 1,5 s después del último cambio y al cerrar la ventana.

Rust sólo acepta identificadores alfanuméricos con guiones, y sólo importa o exporta archivos `.foundry` y `.json`. La ventana tiene los permisos de abrir y guardar mediante diálogo, sin acceso general al disco.

## Añadir una pieza

Añade una entrada en `components/digital.ts` o `components/electrical.ts` con su forma, propiedades, modelo y límites, y un sprite en `render/sprites.ts`. La biblioteca, el inspector, el buscador, el formato y el simulador la toman del registro.
