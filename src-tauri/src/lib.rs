//! Carcasa de escritorio: ventana, diálogos del sistema y archivos.
//! La simulación vive en TypeScript (véase docs/ARQUITECTURA.md).

mod store;

use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn store_get(app: AppHandle, ns: String, key: String) -> Result<Option<String>, String> {
    store::get(&root(&app)?, &ns, &key)
}

#[tauri::command(async)]
fn store_put(app: AppHandle, ns: String, key: String, value: String) -> Result<(), String> {
    store::put(&root(&app)?, &ns, &key, &value)
}

#[tauri::command(async)]
fn store_delete(app: AppHandle, ns: String, key: String) -> Result<(), String> {
    store::delete(&root(&app)?, &ns, &key)
}

#[tauri::command(async)]
fn store_keys(app: AppHandle, ns: String) -> Result<Vec<String>, String> {
    store::keys(&root(&app)?, &ns)
}

#[tauri::command(async)]
fn export_file(path: String, contents: String) -> Result<(), String> {
    store::export(Path::new(&path), &contents)
}

#[tauri::command(async)]
fn import_file(path: String) -> Result<String, String> {
    store::import(Path::new(&path))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![store_get, store_put, store_delete, store_keys, export_file, import_file])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar Logic Foundry");
}
