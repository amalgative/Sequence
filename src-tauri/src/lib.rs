mod appmenu;
mod webview_gpu;
mod closeguard;
mod commands;
mod licensing;
/// ⚠ VENDORED — see the banner in the file. Fix it in amalgative-support/updater.
mod updater;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Before the builder: the variable is read when the webview is created, and this
    // is the last moment that is certain to be ahead of it. See `webview_gpu.rs`.
    #[cfg(target_os = "linux")]
    webview_gpu::disable_dmabuf_renderer_on_nvidia();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // ⚠ Registered ONLY because `plugins.updater.pubkey` is present in tauri.conf.json:
        // the plugin panics at startup without it, so the two land together and never apart.
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            commands::amsq_write,
            commands::amsq_read,
            commands::settings_load,
            updater::install_source,
            commands::sequence_install_source,
            licensing::license_load,
            licensing::license_save,
            licensing::license_path,
            licensing::license_os_user,
            licensing::license_quit,
            licensing::license_open_external,
            commands::settings_save,
            commands::secrets_load,
            commands::secrets_save,
            commands::profiles_load,
            commands::profiles_save,
            commands::config_load,
            commands::config_save,
            commands::recent_load,
            commands::recent_save,
            commands::read_text_file,
            commands::write_text_file,
            commands::write_file_bytes,
            commands::read_file_bytes,
            // §12.7 — the installed families, and the bytes of one of them.
            commands::fonts::fonts_list,
            commands::fonts::font_read,
            // §19 — automatic backups, whole `.amsq` files in the app's data folder.
            commands::backups::backup_take,
            commands::backups::backup_list,
            commands::backups::backup_delete,
            commands::backups::backup_bytes,
            // The in-app file chooser (§15.1), lifted from Draft with its
            // portable `ui/common/FileChooser`. ⚠ All nine are required: the
            // chooser's `ChooserFs` adapter has no optional members, so a
            // missing registration is a runtime failure in a dialog rather
            // than a compile error here.
            commands::list_dir,
            commands::user_places,
            commands::path_exists,
            commands::parent_dir,
            commands::make_dir,
            commands::is_dir,
            commands::rename_path,
            commands::delete_path,
            commands::create_file,
            closeguard::set_unsaved,
            appmenu::set_app_menu,
            commands::open_new_window,
            commands::take_launch_deep_link,
            commands::lan_discovery::scan_lan_servers,
        ])
        .on_menu_event(|app, event| appmenu::on_menu_event(app, event))
        /*
         * ⛔⛔ THE CLOSE GUARD LIVES HERE, NOT IN THE WEBVIEW — see `closeguard.rs` for the
         * measurement. In short: the JS `onCloseRequested` path could not close the window at all
         * in 0.5.2 B, and on Linux Draft measured the callback never firing. `on_window_event` is
         * delivered by the runtime, so it does not depend on the webview calling anything back.
         *
         * ⚠ Rust decides ONLY whether to prevent. The question — "you have unsaved changes, close
         * anyway?" — belongs to the frontend, which owns the document and the words, so the event
         * is handed straight back to it.
         * ⚠ If the emit fails there is nothing useful to do and nothing to be gained by closing
         * anyway: the window stays open, which is the outcome that cannot lose work.
         */
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if !closeguard::may_close_now() {
                    api.prevent_close();
                    let _ = tauri::Emitter::emit(window, "close-requested", ());
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
