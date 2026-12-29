// Sin consola adicional en Windows cuando se compila para distribuir.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    logic_foundry_lib::run()
}
