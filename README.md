# Logic Foundry

Laboratorio de electrónica digital en pixel art: diseña circuitos, simúlalos, quema piezas, averigua por qué ardieron y construye tu propia computadora de 8 bits.

Aplicación de escritorio para Windows, macOS y Linux (Tauri, React y TypeScript). También funciona en un navegador moderno.

**[Pruébalo en el navegador](https://thatkeeper.github.io/LOGIC-FOUNDRY/)**. Los proyectos se guardan en tu navegador.

## Empezar

Requisitos: Node 22 o posterior. Para la versión de escritorio, Rust estable y las [dependencias de Tauri](https://v2.tauri.app/start/prerequisites/) de tu sistema.

```bash
npm install
```

| Orden | Qué hace |
| --- | --- |
| `npm run tauri dev` | Abre la aplicación de escritorio en desarrollo |
| `npm run tauri build` | Genera el instalador del sistema en `src-tauri/target/release/bundle` |
| `npm run dev` | La abre en el navegador, en `http://localhost:1420` |
| `npm run build:single` | Genera un único HTML autocontenido en `dist-single` |
| `npm test` | Pruebas unitarias, de integración y de rendimiento |
| `npm run e2e` | Recorridos con ratón y teclado reales (necesita Playwright) |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Pruebas del almacenamiento en disco |

## Las salas

- **Workshop**: el taller. Los objetos de la escena llevan a las demás salas y muestran el estado real del proyecto.
- **Component Library**: el almacén, con tabla de verdad, terminales, límites y modos de fallo de cada pieza.
- **Circuit Designer**: la mesa de trabajo.
- **Simulation Lab**: ejecución paso a paso, historial y señales.
- **Diagnostics**: multímetro, osciloscopio, analizador lógico, termómetro, averías y reparación.
- **Computer Foundry**: planos, ensamblador, microcódigo e interior de tu máquina en vivo.
- **Foundry Academy**: tutoriales, ejemplos y 20 retos que se comprueban simulando tu circuito.
- **Project Library**: carpetas, etiquetas, plantillas, versiones, importación y exportación.
- **Settings**: temas, señales, efectos, sonido, atajos y accesibilidad.

## Manejo básico

- Arrastra una pieza desde la cajonera, o púlsala y luego pulsa la mesa.
- Tira de un terminal hasta otro. Un clic en el terminal deja el cable en la mano y cada clic añade un codo.
- Para ramificar, tira desde el medio de un cable con la herramienta de cableado, o con Alt.
- Un clic acciona interruptores, pulsadores y fuentes. La rueda cambia el zoom; el botón derecho desplaza la vista.
- Doble clic en un componente propio abre su interior.

Los atajos se consultan y cambian en Settings.

## Documentación

- [Arquitectura y decisiones](docs/ARQUITECTURA.md)
- [Modelos físicos y sus límites](docs/MODELOS_FISICOS.md)
- [Formato de archivo](docs/FORMATO.md)
- [Guía: un Tetris en la Foundry-8](docs/GUIA_TETRIS.md)
- [Fases y estado](docs/FASES.md)
