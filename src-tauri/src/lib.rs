mod attachments;
mod backup;
mod deck;
mod desktop;
mod files;
mod footer_info;
mod gemini;
mod gemini_models;
#[cfg(test)]
mod gemini_tools;
mod ip_info;
mod launch_targets;
mod phone;
mod phone_media;
mod prayer_geo;
mod projects;
mod privacy;
mod portable_backup;
mod reminders;
mod system_check;
mod updates;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::UpdateState::default())
        .manage(portable_backup::PortableState::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !args.iter().any(|arg| arg == "--autostart") {
                desktop::show_window_on_relaunch(app)
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_notification::init())
        .manage(attachments::AttachmentState(std::sync::Mutex::new(
            std::collections::HashMap::new(),
        )))
        .manage(launch_targets::TargetState(std::sync::Mutex::new(())))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(desktop::setup)
        .on_window_event(desktop::window_event)
        .invoke_handler(tauri::generate_handler![
            gemini::gemini_key_status,
            gemini::save_gemini_key,
            gemini::delete_gemini_key,
            gemini::test_gemini_connection,
            gemini::test_gemini_model,
            gemini_models::get_gemini_models,
            gemini_models::save_gemini_models,
            gemini::gemini_chat,
            attachments::choose_ai_attachment,
            attachments::paste_ai_image,
            attachments::preview_ai_image,
            attachments::release_ai_attachment,
            projects::open_project_folder,
            projects::open_project_in_vscode,
            ip_info::local_ip_info,
            ip_info::public_ip_info,
            ip_info::list_listening_ports,
            ip_info::kill_port_process,
            footer_info::footer_weather,
            prayer_geo::geocode_city,
            files::read_file_entry,
            files::check_file_entries,
            files::access_file_entry,
            launch_targets::choose_launch_target,
            launch_targets::save_url_target,
            launch_targets::open_saved_target,
            launch_targets::reveal_saved_target,
            desktop::desktop_status,
            desktop::show_main_window,
            desktop::notify_desktop,
            desktop::clear_notifications,
            desktop::desktop_ready,
            desktop::save_desktop_preferences,
            desktop::window_minimize,
            desktop::window_toggle_maximize,
            desktop::window_close,
            desktop::window_start_dragging,
            desktop::fetch_dorm_menu,
            reminders::sync_task_reminders,
            backup::save_backup,
            backup::save_media_export,
            backup::choose_backup,
            backup::save_auto_backup,
            backup::auto_backup_exists,
            backup::open_auto_backup_dir,
            backup::load_unlimited_store,
            backup::save_unlimited_store,
            portable_backup::save_portable_backup,
            portable_backup::choose_portable_backup,
            portable_backup::prepare_portable_restore,
            portable_backup::finish_portable_restore,
            updates::check_update,
            updates::install_update,
            system_check::system_health,
            phone::phone_status,
            phone::phone_save_owner_secret,
            phone::phone_configure,
            phone::phone_request,
            phone::phone_download,
            phone::phone_provision_mobile_ai,
            phone_media::phone_cache_attachment,
            phone_media::phone_ai_attachment,
            phone_media::phone_read_attachment,
            deck::deck_get_state,
            deck::deck_execute
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
