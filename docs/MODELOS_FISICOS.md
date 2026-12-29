# Modelos físicos y sus límites

Logic Foundry busca que las causas y las consecuencias sean verosímiles. No sustituye a un simulador de ingeniería ni sirve para validar un montaje real.

## Lógica

- Cada bit vale 0, 1, Z (sin conectar) o X (indefinido).
- Cada pieza tiene un retardo configurable. No se modelan tiempos de subida ni la metaestabilidad.
- Dos salidas opuestas en la misma red producen X y calientan los chips.

## Eléctrico

- Análisis nodal cuasiestático: cada paso resuelve la red en equilibrio con los condensadores y bobinas integrados por Euler implícito. Con el paso de 1 ms no se ven transitorios más rápidos.
- Diodos y transistores se resuelven con Newton. El bipolar usa Ebers-Moll simplificado; el MOSFET, un modelo cuadrático de nivel 1.
- Un circuito digital se comporta en sus terminales como una resistencia hacia su alimentación o masa, con diodos de protección en las entradas. Sin terminales de alimentación conectados se supone un raíl ideal de 5 V.
- Los cables tienen resistencia, pero no capacidad ni inductancia. No hay ruido, diafonía ni reflexiones.
- Un circuito sin masa toma un nodo como referencia.

## Térmico

Cada pieza es un nodo con capacidad y resistencia térmica hacia el ambiente:

`C · dT/dt = P − (T − Tamb) / Rth`

Se integra con la solución exacta para potencia constante. Los ventiladores mejoran la refrigeración de lo que tienen cerca. Las piezas no se calientan entre sí y la temperatura es uniforme dentro de cada una. Las constantes están elegidas para que un exceso se note en segundos, no para reproducir un encapsulado concreto.

## Daño

La integridad baja sólo por encima de la temperatura de daño de la pieza, más deprisa cuanto más caliente está. El fusible actúa en cuanto llega a la suya.

| Etapa | Condición |
| --- | --- |
| Normal | Dentro de límites |
| Advertencia | Supera un límite o la temperatura de aviso |
| Sobrecalentamiento | Supera la temperatura de daño |
| Deterioro | Integridad por debajo del 90 % |
| Fallo parcial | Integridad por debajo del 50 % |
| Fallo permanente | La pieza queda abierta, en corto o sin respuesta |
| Destrucción | Falla estando ya por encima de su temperatura de destrucción |

No hay fallos al azar. La causa que se muestra es el límite más rebasado en ese momento, con su valor y su máximo.

Una sola línea enfrentada únicamente templa los chips; un bus de ocho líneas enfrentado los quema.
