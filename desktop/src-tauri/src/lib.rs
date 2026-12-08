use tauri::webview::NewWindowResponse;
use tauri::window::Color;
use tauri::{Theme, WebviewUrl, WebviewWindowBuilder};

const PREFERRED_LOCAL_PORT: u16 = 17421;

fn is_allowed_main_origin(url: &url::Url) -> bool {
    let scheme = url.scheme();
    if scheme == "about" || scheme == "blob" || scheme == "data" {
        return true;
    }
    if let Some(host) = url.host_str() {
        let h = host.to_ascii_lowercase();
        if h == "tauri.localhost" || h == "localhost" || h == "127.0.0.1" {
            return true;
        }
    }
    false
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let local_port = tauri::async_runtime::block_on(async {
                cinestream_engine::start_embedded_server(PREFERRED_LOCAL_PORT).await
            })
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

            let init_script = format!(
                r##"
                window.__CINESTREAM_DESKTOP__ = true;
                window.__CINESTREAM_LOCAL_BACKEND__ = "http://127.0.0.1:{local_port}";
                document.addEventListener("DOMContentLoaded", function() {{
                  if (document.documentElement) document.documentElement.style.backgroundColor = "#0a0a0f";
                  if (document.body) document.body.style.backgroundColor = "#0a0a0f";
                }});
                window.addEventListener("keydown", function(e) {{
                  if (e.key === "F11") {{
                    e.preventDefault();
                    if (document.fullscreenElement) {{
                      document.exitFullscreen().catch(function() {{}});
                    }} else {{
                      document.documentElement.requestFullscreen().catch(function() {{}});
                    }}
                  }}
                }});
                "##
            );

            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("CineStream")
                .inner_size(1280.0, 820.0)
                .min_inner_size(900.0, 600.0)
                .center()
                .resizable(true)
                .theme(Some(Theme::Dark))
                .background_color(Color(10, 10, 15, 255))
                .initialization_script(&init_script)
                .on_navigation(|url| is_allowed_main_origin(url))
                .on_new_window(|url, _features| {
                    // Block ad popups from third-party video embeds; allow only local downloads/app URLs
                    if is_allowed_main_origin(&url) {
                        NewWindowResponse::Allow
                    } else {
                        NewWindowResponse::Deny
                    }
                })
                .build()?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error al iniciar CineStream Desktop");
}
