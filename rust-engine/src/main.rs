use cinestream_engine::{build_app_router, find_public_dir};
use std::net::SocketAddr;

#[tokio::main]
async fn main() {
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(3001);
    let host = std::env::var("HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
    let access_pin = std::env::var("ACCESS_PIN")
        .unwrap_or_default()
        .trim()
        .to_string();

    let app = build_app_router(port, access_pin, find_public_dir());

    let addr: SocketAddr = format!("{host}:{port}")
        .parse()
        .expect("invalid bind address");

    println!(
        "CineStream Rust Engine v{} escuchando en http://{}",
        env!("CARGO_PKG_VERSION"),
        addr
    );

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind TCP listener");
    axum::serve(listener, app).await.expect("server crashed");
}
