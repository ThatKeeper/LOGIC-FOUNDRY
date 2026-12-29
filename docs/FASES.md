# Fases y estado

| Fase | Contenido | Estado | Comprobación |
| --- | --- | --- | --- |
| 1 | Motor lógico, eléctrico, térmico y de daños; formato de proyecto | Hecha | `tests/unit`, `tests/integration` |
| 2 | Instrumentos, ensamblador, CPU por bloques, retos | Hecha | `cpu.test.ts`, `academy.test.ts` |
| 3 | Sprites, escena, editor, taller | Hecha | `npm run e2e` |
| 4 | Laboratorio, diagnóstico, biblioteca y proyectos | Hecha | `npm run e2e` |
| 5 | Computer Foundry, Academy y ajustes | Hecha | `npm run e2e` |
| 6 | Escritorio con Tauri | Hecha en Linux | `cargo test` y arranque del binario |

## Pendiente o sin comprobar

- Los instaladores de Windows y macOS no se han compilado ni probado. La configuración está lista, pero hay que generarlos en cada sistema.
- Los instaladores no están firmados.
- No hay actualización automática.
- La interfaz está sólo en español, con los nombres de salas y categorías en inglés.
- No hay manejo táctil específico.
