# Formato `.foundry`

Un proyecto es un documento JSON en UTF-8. Las definiciones están en `src/core/project/model.ts`.

| Campo | Contenido |
| --- | --- |
| `format` | Siempre `"logic-foundry"` |
| `version` | Versión del formato. Actual: `1` |
| `id`, `name`, `description`, `tags`, `folder`, `template` | Ficha del proyecto |
| `created`, `updated` | Fechas ISO 8601 |
| `circuit` | `comps` y `wires`, indexados por identificador |
| `customs` | Componentes propios que usa el proyecto, con su circuito interior |
| `damage` | Salud de cada pieza y cable: integridad, temperatura, etapa, modo de fallo |
| `accidents` | Historial, con causa, parámetro, consecuencias, curva térmica y reparación |
| `settings` | Paso eléctrico `dt` en segundos, temperatura ambiente, simulación eléctrica y velocidad |
| `versions` | Copias con nombre del circuito, sus averías y su programa |
| `log` | Historial de modificaciones |
| `program` | Código ensamblador y memoria de destino |
| `probes` | Sondas del osciloscopio y del analizador |
| `sim` | Estado de la simulación al guardar (opcional) |
| `challenge` | Reto de Academy al que pertenece (opcional) |

## Circuito

```json
{
  "comps": {
    "c1": { "id": "c1", "kind": "switch", "x": 0, "y": 0, "rot": 0, "props": { "on": false }, "label": "A" },
    "c2": { "id": "c2", "kind": "led", "x": 12, "y": 0, "rot": 0, "props": { "color": "green" } }
  },
  "wires": {
    "w1": { "id": "w1", "a": { "c": "c1", "t": "Y" }, "b": { "c": "c2", "t": "A" }, "pts": [{ "x": 8, "y": 3 }] }
  }
}
```

- `x` e `y` son celdas de la mesa; `rot` son cuartos de vuelta en sentido horario.
- `kind` es el identificador de la biblioteca, o `custom:<id>` para un componente de `customs`.
- `t` es el nombre del terminal. `pts` son los codos del cable.
- `group` une piezas que se seleccionan juntas; `imax` es la corriente máxima de un cable en amperios.

## Compatibilidad

- Al abrir un archivo antiguo se aplican en orden las migraciones de `format.ts`.
- Un archivo de una versión posterior se rechaza con un mensaje que pide actualizar.
- Las propiedades ausentes toman su valor por defecto y las numéricas se ajustan a su intervalo. Las piezas desconocidas y los cables sin extremo se omiten con un aviso, y el resto se abre.

Para cambiar el formato: sube `FORMAT_VERSION`, añade la migración desde la versión anterior y una prueba con un archivo de esa versión.
