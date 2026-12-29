//! Persistencia en disco. Cada elemento es un archivo dentro de la carpeta de
//! datos de la aplicación: `<datos>/<espacio>/<clave>.json`.
//!
//! Las escrituras son atómicas (archivo temporal, `fsync` y renombrado): un
//! corte de luz durante el guardado deja el archivo anterior intacto.

use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

const SPACES: [&str; 3] = ["project", "meta", "app"];
const MAX_IMPORT: u64 = 64 * 1024 * 1024;
static SEQ: AtomicU64 = AtomicU64::new(0);

/// Los nombres llegan desde la interfaz: sólo se aceptan los que no pueden
/// salir de la carpeta de datos.
fn valid_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 128
        && key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn space(root: &Path, ns: &str) -> Result<PathBuf, String> {
    if SPACES.contains(&ns) {
        Ok(root.join(ns))
    } else {
        Err(format!("Espacio de datos desconocido: {ns}"))
    }
}

fn file(root: &Path, ns: &str, key: &str) -> Result<PathBuf, String> {
    if !valid_key(key) {
        return Err("Identificador no válido".into());
    }
    Ok(space(root, ns)?.join(format!("{key}.json")))
}

fn write_atomic(path: &Path, text: &str) -> Result<(), String> {
    let dir = path.parent().ok_or("Ruta sin carpeta")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let name = path.file_name().ok_or("Ruta sin nombre")?.to_string_lossy();
    let tmp = dir.join(format!(".{name}.{}-{}.tmp", std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed)));
    let result = (|| {
        let mut f = File::create(&tmp)?;
        f.write_all(text.as_bytes())?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result.map_err(|e| format!("No se pudo guardar: {e}"))
}

pub fn get(root: &Path, ns: &str, key: &str) -> Result<Option<String>, String> {
    match fs::read_to_string(file(root, ns, key)?) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("No se pudo leer: {e}")),
    }
}

pub fn put(root: &Path, ns: &str, key: &str, value: &str) -> Result<(), String> {
    write_atomic(&file(root, ns, key)?, value)
}

pub fn delete(root: &Path, ns: &str, key: &str) -> Result<(), String> {
    match fs::remove_file(file(root, ns, key)?) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(format!("No se pudo eliminar: {e}")),
        _ => Ok(()),
    }
}

pub fn keys(root: &Path, ns: &str) -> Result<Vec<String>, String> {
    let entries = match fs::read_dir(space(root, ns)?) {
        Ok(entries) => entries,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e.to_string()),
    };
    let mut out: Vec<String> = entries
        .flatten()
        .filter_map(|e| e.file_name().to_string_lossy().strip_suffix(".json").map(str::to_owned))
        .filter(|k| valid_key(k))
        .collect();
    out.sort();
    Ok(out)
}

/// La ruta la elige la persona en el diálogo del sistema. Aun así, sólo se
/// tocan archivos con las extensiones de Logic Foundry.
fn check_extension(path: &Path) -> Result<(), String> {
    match path.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() {
        Some("foundry" | "json") => Ok(()),
        _ => Err("El archivo debe terminar en .foundry o .json".into()),
    }
}

pub fn export(path: &Path, contents: &str) -> Result<(), String> {
    check_extension(path)?;
    write_atomic(path, contents)
}

pub fn import(path: &Path) -> Result<String, String> {
    check_extension(path)?;
    if fs::metadata(path).map_err(|e| e.to_string())?.len() > MAX_IMPORT {
        return Err("El archivo supera los 64 MB".into());
    }
    fs::read_to_string(path).map_err(|e| format!("No se pudo leer: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Tmp(PathBuf);
    impl Tmp {
        fn new() -> Self {
            let d = std::env::temp_dir().join(format!("foundry-{}-{}", std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed)));
            fs::create_dir_all(&d).unwrap();
            Tmp(d)
        }
    }
    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn guarda_lee_lista_y_elimina() {
        let t = Tmp::new();
        assert_eq!(get(&t.0, "project", "a1").unwrap(), None);
        put(&t.0, "project", "a1", "uno").unwrap();
        put(&t.0, "project", "a1", "dos ñ").unwrap();
        put(&t.0, "project", "b-2", "x").unwrap();
        assert_eq!(get(&t.0, "project", "a1").unwrap().as_deref(), Some("dos ñ"));
        assert_eq!(keys(&t.0, "project").unwrap(), ["a1", "b-2"]);
        assert!(keys(&t.0, "meta").unwrap().is_empty());
        delete(&t.0, "project", "a1").unwrap();
        delete(&t.0, "project", "a1").unwrap();
        assert_eq!(keys(&t.0, "project").unwrap(), ["b-2"]);
    }

    #[test]
    fn rechaza_claves_que_salen_de_la_carpeta() {
        let t = Tmp::new();
        for k in ["../x", "a/b", "a\\b", "", ".", "..", "c:x", "a.json"] {
            assert!(put(&t.0, "project", k, "x").is_err(), "{k}");
        }
        assert!(put(&t.0, "../project", "a", "x").is_err());
    }

    #[test]
    fn no_quedan_temporales() {
        let t = Tmp::new();
        put(&t.0, "app", "settings", "{}").unwrap();
        assert_eq!(fs::read_dir(t.0.join("app")).unwrap().count(), 1);
    }

    #[test]
    fn exporta_e_importa_solo_sus_extensiones() {
        let t = Tmp::new();
        let p = t.0.join("mi circuito.foundry");
        export(&p, "hola").unwrap();
        assert_eq!(import(&p).unwrap(), "hola");
        assert!(export(&t.0.join("x.sh"), "no").is_err());
        assert!(import(&t.0.join("x")).is_err());
    }
}
