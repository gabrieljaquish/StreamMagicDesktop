//! Find StreamMagic streamers on the LAN. There's no StreamMagic-specific mDNS service,
//! so browse AirPlay and HTTP adverts, then confirm each address by asking it for
//! /smoip/system/info. Works across VLANs only where an mDNS reflector is running.

use std::collections::{BTreeMap, BTreeSet};
use std::io::{Read, Write};
use std::net::{IpAddr, SocketAddr, TcpStream};
use std::time::{Duration, Instant};

use mdns_sd::{ServiceDaemon, ServiceEvent};
use serde::Serialize;

#[derive(Serialize, Clone)]
pub struct Found {
    host: String,
    name: String,
    model: String,
}

#[tauri::command]
pub async fn discover_streamers(timeout_ms: Option<u64>) -> Result<Vec<Found>, String> {
    let wait = Duration::from_millis(timeout_ms.unwrap_or(3000).clamp(500, 10000));
    tauri::async_runtime::spawn_blocking(move || discover(wait))
        .await
        .map_err(|e| e.to_string())?
}

fn discover(wait: Duration) -> Result<Vec<Found>, String> {
    let mdns = ServiceDaemon::new().map_err(|e| e.to_string())?;
    let types = ["_airplay._tcp.local.", "_http._tcp.local."];
    let rxs: Vec<_> = types.iter().filter_map(|t| mdns.browse(t).ok()).collect();

    let mut candidates: BTreeSet<IpAddr> = BTreeSet::new();
    let deadline = Instant::now() + wait;
    while Instant::now() < deadline {
        let mut idle = true;
        for rx in &rxs {
            while let Ok(ev) = rx.try_recv() {
                idle = false;
                if let ServiceEvent::ServiceResolved(info) = ev {
                    // AirPlay adverts carry the manufacturer: skip other brands early.
                    if let Some(m) = info.get_property_val_str("manufacturer") {
                        if !m.to_ascii_lowercase().contains("cambridge") {
                            continue;
                        }
                    }
                    for ip in info.get_addresses_v4() {
                        candidates.insert(IpAddr::V4(ip));
                    }
                }
            }
        }
        if idle {
            std::thread::sleep(Duration::from_millis(50));
        }
    }
    let _ = mdns.shutdown();

    let mut found: BTreeMap<String, Found> = BTreeMap::new();
    for ip in candidates {
        if let Some((name, model)) = probe(ip) {
            found.insert(ip.to_string(), Found { host: ip.to_string(), name, model });
        }
    }
    Ok(found.into_values().collect())
}

/// GET /smoip/system/info with a short timeout; returns (name, model) for a StreamMagic device.
fn probe(ip: IpAddr) -> Option<(String, String)> {
    let addr = SocketAddr::new(ip, 80);
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(800)).ok()?;
    s.set_read_timeout(Some(Duration::from_millis(1500))).ok()?;
    let req = format!("GET /smoip/system/info HTTP/1.0\r\nHost: {ip}\r\nConnection: close\r\n\r\n");
    s.write_all(req.as_bytes()).ok()?;
    let mut buf = Vec::new();
    let _ = s.take(256 * 1024).read_to_end(&mut buf);
    let text = String::from_utf8_lossy(&buf);
    let body = text.split_once("\r\n\r\n")?.1;
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    let d = v.get("data")?;
    let model = d.get("model")?.as_str()?.to_string();
    d.get("api")?; // SMOIP devices report an API version
    let name = d.get("name").and_then(|n| n.as_str()).unwrap_or(&model).to_string();
    Some((name, model))
}
