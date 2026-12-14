use jni::objects::{JObject, JString};
use jni::sys::jint;
use jni::JNIEnv;
use std::sync::{mpsc, OnceLock};

static RUNNING_PORT: OnceLock<u16> = OnceLock::new();

fn start_or_get_port(preferred_port: u16, cache_dir: Option<String>) -> Result<u16, String> {
    if let Some(&port) = RUNNING_PORT.get() {
        return Ok(port);
    }

    if let Some(dir) = cache_dir {
        if !dir.trim().is_empty() {
            // Safe before Tokio worker threads spawn
            unsafe {
                std::env::set_var("CINESTREAM_CACHE_DIR", dir.trim());
            }
        }
    }

    let (tx, rx) = mpsc::channel::<Result<u16, String>>();

    std::thread::Builder::new()
        .name("cinestream-rust-engine".to_string())
        .spawn(move || {
            let rt = match tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
            {
                Ok(r) => r,
                Err(e) => {
                    let _ = tx.send(Err(format!("Tokio runtime error: {e}")));
                    return;
                }
            };

            rt.block_on(async move {
                match cinestream_engine::start_embedded_server(preferred_port).await {
                    Ok(bound_port) => {
                        let _ = tx.send(Ok(bound_port));
                        // Keep the embedded Tokio runtime alive for the app's entire lifetime
                        std::future::pending::<()>().await;
                    }
                    Err(e) => {
                        let _ = tx.send(Err(e));
                    }
                }
            });
        })
        .map_err(|e| format!("Failed to spawn Rust engine thread: {e}"))?;

    let port = rx
        .recv()
        .map_err(|_| "Rust engine thread terminated prematurely".to_string())??;
    let _ = RUNNING_PORT.set(port);
    Ok(port)
}

#[no_mangle]
pub extern "system" fn Java_com_cinestream_app_RustEngineModule_nativeStartServer(
    mut env: JNIEnv,
    _this: JObject,
    preferred_port: jint,
    cache_dir: JString,
) -> jint {
    let dir_opt = if cache_dir.is_null() {
        None
    } else {
        env.get_string(&cache_dir)
            .ok()
            .map(|s| s.to_string_lossy().into_owned())
    };
    let port_u16 = u16::try_from(preferred_port).unwrap_or(17421);
    match start_or_get_port(port_u16, dir_opt) {
        Ok(port) => port as jint,
        Err(_) => -1,
    }
}

#[no_mangle]
pub extern "system" fn Java_com_cinestream_app_RustEngineModule_nativeGetPort(
    _env: JNIEnv,
    _this: JObject,
) -> jint {
    RUNNING_PORT.get().copied().map(|p| p as jint).unwrap_or(0)
}
