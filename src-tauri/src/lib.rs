//! Rust side of Colima Desktop.
//!
//! Tauri runs this code natively; the React UI talks to it by calling
//! "commands" (Rust functions marked `#[tauri::command]`) via `invoke()`.
//! There are no commands yet. Step 2 adds Docker access (via the `bollard`
//! crate over Colima's Docker socket) and Colima management (via the
//! `colima` CLI) here.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Lets the UI open URLs/files with the system default app.
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
