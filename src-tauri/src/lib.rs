mod ai_client;
mod dict_client;

use ai_client::{
    antigravity_bridge_chat_stream, antigravity_bridge_request, call_deepseek_chat,
    call_deepseek_chat_turn, call_gemini_chat_turn, call_gemini_interaction, export_html_report,
    test_deepseek_connection, test_gemini_connection,
};
use dict_client::{
    fetch_dict_audio_base64, lookup_dictionary_online, suggest_dictionary_online,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            call_gemini_interaction,
            call_gemini_chat_turn,
            test_gemini_connection,
            call_deepseek_chat,
            call_deepseek_chat_turn,
            test_deepseek_connection,
            antigravity_bridge_request,
            antigravity_bridge_chat_stream,
            export_html_report,
            lookup_dictionary_online,
            suggest_dictionary_online,
            fetch_dict_audio_base64
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
