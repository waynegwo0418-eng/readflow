#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
use serde::Deserialize;
use std::sync::{Arc, Mutex};
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
use std::time::{Duration, Instant};
use tauri::State;

const DISCORD_APP_ID: &str = "1462683110612144348";
const MAX_TITLE_LENGTH: usize = 128;
const MAX_AUTHOR_LENGTH: usize = 128;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
const RECONNECT_BACKOFF: Duration = Duration::from_secs(45);

#[derive(Debug)]
pub struct DiscordRpcClient {
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    client: Option<DiscordIpcClient>,
    current_book_hash: Option<String>,
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    last_connect_attempt: Option<Instant>,
}

impl DiscordRpcClient {
    pub fn new() -> Self {
        DiscordRpcClient {
            #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
            client: None,
            current_book_hash: None,
            #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
            last_connect_attempt: None,
        }
    }

    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    fn ensure_connected_with_backoff(&mut self, bypass_backoff: bool) -> Result<(), String> {
        if self.client.is_some() {
            return Ok(());
        }

        if !bypass_backoff {
            if let Some(last) = self.last_connect_attempt {
                if last.elapsed() < RECONNECT_BACKOFF {
                    return Err("Discord reconnect backoff active".to_string());
                }
            }
        }
        self.last_connect_attempt = Some(Instant::now());

        let mut client = DiscordIpcClient::new(DISCORD_APP_ID);
        match client.connect() {
            Ok(_) => {
                log::info!("Successfully connected to Discord");
                self.client = Some(client);
                Ok(())
            }
            Err(e) => {
                log::warn!("Failed to connect to Discord: {}", e);
                Err(format!("Failed to connect to Discord: {}", e))
            }
        }
    }

    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    fn disconnect(&mut self) {
        if let Some(mut client) = self.client.take() {
            let _ = client.close();
            log::debug!("Disconnected from Discord");
        }
        self.current_book_hash = None;
    }

    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    fn truncate_string(s: &str, max_len: usize) -> String {
        if s.len() <= max_len {
            return s.to_string();
        }
        let target_bytes = max_len.saturating_sub(3);
        let cut = s
            .char_indices()
            .take_while(|(idx, ch)| idx + ch.len_utf8() <= target_bytes)
            .last()
            .map(|(idx, ch)| idx + ch.len_utf8())
            .unwrap_or(0);
        format!("{}...", &s[..cut])
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookPresenceData {
    book_hash: String,
    title: String,
    author: Option<String>,
    cover_url: Option<String>,
    session_start: i64,
}

#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
#[tauri::command]
pub async fn update_book_presence(
    state: State<'_, Arc<Mutex<DiscordRpcClient>>>,
    presence: BookPresenceData,
) -> Result<(), String> {
    let client_arc = Arc::clone(&*state);
    tauri::async_runtime::spawn_blocking(move || {
        let mut client = client_arc
            .lock()
            .map_err(|e| format!("Mutex lock error: {}", e))?;

        if let Err(e) = client.ensure_connected_with_backoff(false) {
            log::debug!("Discord not available: {}", e);
            return Ok(());
        }

        let BookPresenceData {
            book_hash,
            title,
            author,
            cover_url,
            session_start,
        } = presence;

        // Truncate title and full "by <author>" string to stay within Discord IPC's 128-byte limit.
        let truncated_title = DiscordRpcClient::truncate_string(&title, MAX_TITLE_LENGTH);
        let state_text = if let Some(ref author_name) = author {
            let trimmed = author_name.trim();
            if trimmed.is_empty() {
                String::new()
            } else {
                DiscordRpcClient::truncate_string(&format!("by {}", trimmed), MAX_AUTHOR_LENGTH)
            }
        } else {
            String::new()
        };
        let large_image = cover_url
            .as_deref()
            .filter(|url| url.starts_with("https://"))
            .unwrap_or("book_icon")
            .to_string();

        let build_activity = || {
            let mut activity_builder = activity::Activity::new().details(&truncated_title);
            if !state_text.is_empty() {
                activity_builder = activity_builder.state(&state_text);
            }
            activity_builder =
                activity_builder.timestamps(activity::Timestamps::new().start(session_start / 1000));
            let assets_builder = activity::Assets::new()
                .large_image(&large_image)
                .large_text(&truncated_title);
            activity_builder = activity_builder.assets(assets_builder);
            let button =
                activity::Button::new("Read on ReadFlow", "https://github.com/waynegwo0418-eng/readflow");
            activity_builder.buttons(vec![button])
        };

        let send_once = |client: &mut DiscordRpcClient| {
            let act = build_activity();
            if let Some(ref mut discord_client) = client.client {
                discord_client.set_activity(act).map_err(|e| e.to_string())
            } else {
                Err("Discord client not initialized".to_string())
            }
        };

        match send_once(&mut client) {
            Ok(_) => {
                log::info!("Successfully updated Discord presence");
                client.current_book_hash = Some(book_hash);
                Ok(())
            }
            Err(first_err) => {
                client.disconnect();
                if client.ensure_connected_with_backoff(true).is_ok()
                    && send_once(&mut client).is_ok()
                {
                    log::info!("Recovered Discord presence after reconnect");
                    client.current_book_hash = Some(book_hash);
                    return Ok(());
                }
                log::warn!("Failed to update Discord activity: {}", first_err);
                Err(format!("Failed to update Discord activity: {}", first_err))
            }
        }
    })
    .await
    .map_err(|e| format!("Discord RPC task failed: {}", e))?
}

#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
#[tauri::command]
pub async fn clear_book_presence(
    state: State<'_, Arc<Mutex<DiscordRpcClient>>>,
) -> Result<(), String> {
    let client_arc = Arc::clone(&*state);
    tauri::async_runtime::spawn_blocking(move || {
        let mut client = client_arc
            .lock()
            .map_err(|e| format!("Mutex lock error: {}", e))?;

        if let Some(ref mut discord_client) = client.client {
            match discord_client.clear_activity() {
                Ok(_) => {
                    log::info!("Successfully cleared Discord presence");
                    client.current_book_hash = None;
                    Ok(())
                }
                Err(e) => {
                    log::error!("Failed to clear Discord activity: {}", e);
                    client.disconnect();
                    Ok(())
                }
            }
        } else {
            log::debug!("No Discord client to clear");
            client.current_book_hash = None;
            Ok(())
        }
    })
    .await
    .map_err(|e| format!("Discord RPC task failed: {}", e))?
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
#[tauri::command]
pub async fn update_book_presence(_presence: BookPresenceData) -> Result<(), String> {
    Ok(()) // No-op on non-desktop platforms
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
#[tauri::command]
pub async fn clear_book_presence() -> Result<(), String> {
    Ok(()) // No-op on non-desktop platforms
}
