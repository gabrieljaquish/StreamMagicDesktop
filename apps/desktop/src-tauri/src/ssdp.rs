//! Find UPnP media servers (NAS, music servers) with SSDP.
//!
//! Without a host: multicast M-SEARCH on the local network. With a host: unicast M-SEARCH
//! to that address's port 1900 (UPnP 1.1), which still works across VLANs where multicast
//! doesn't. Returns each server's description URL (the LOCATION header).

use std::collections::BTreeSet;
use std::net::{SocketAddr, ToSocketAddrs, UdpSocket};
use std::time::{Duration, Instant};

const TARGET: &str = "urn:schemas-upnp-org:device:MediaServer:1";

#[tauri::command]
pub async fn discover_media_servers(host: Option<String>, timeout_ms: Option<u64>) -> Result<Vec<String>, String> {
    let wait = Duration::from_millis(timeout_ms.unwrap_or(3000).clamp(500, 10000));
    tauri::async_runtime::spawn_blocking(move || search(host.as_deref(), wait))
        .await
        .map_err(|e| e.to_string())?
}

pub fn search(host: Option<&str>, wait: Duration) -> Result<Vec<String>, String> {
    let sock = UdpSocket::bind("0.0.0.0:0").map_err(|e| e.to_string())?;
    sock.set_read_timeout(Some(Duration::from_millis(200))).map_err(|e| e.to_string())?;
    let _ = sock.set_multicast_ttl_v4(4);

    let dest: SocketAddr = match host.map(str::trim).filter(|h| !h.is_empty()) {
        Some(h) => {
            let h = h.trim_start_matches("http://").split('/').next().unwrap_or(h);
            let h = h.split(':').next().unwrap_or(h); // SSDP is always port 1900
            (h, 1900).to_socket_addrs().map_err(|e| e.to_string())?.find(SocketAddr::is_ipv4)
                .ok_or_else(|| format!("Can't resolve {h}"))?
        }
        None => "239.255.255.250:1900".parse().unwrap(),
    };
    let unicast = host.is_some();
    let msg = format!(
        "M-SEARCH * HTTP/1.1\r\nHOST: {}\r\nMAN: \"ssdp:discover\"\r\n{}ST: {TARGET}\r\nUSER-AGENT: StreamSorcerer/0.1 UPnP/1.1\r\n\r\n",
        if unicast { dest.to_string() } else { "239.255.255.250:1900".into() },
        if unicast { "" } else { "MX: 2\r\n" },
    );
    // Send twice: UDP may drop one.
    for _ in 0..2 {
        sock.send_to(msg.as_bytes(), dest).map_err(|e| e.to_string())?;
    }

    let mut found = BTreeSet::new();
    let deadline = Instant::now() + wait;
    let mut buf = [0u8; 4096];
    while Instant::now() < deadline {
        match sock.recv_from(&mut buf) {
            Ok((n, _)) => {
                if let Some(loc) = location(&String::from_utf8_lossy(&buf[..n])) {
                    found.insert(loc);
                }
            }
            Err(_) => continue, // read timeout: keep waiting until the deadline
        }
    }
    Ok(found.into_iter().collect())
}

/// LOCATION header of an SSDP response, if it's an HTTP 200 reply.
pub fn location(resp: &str) -> Option<String> {
    let mut lines = resp.lines();
    if !lines.next()?.to_ascii_uppercase().starts_with("HTTP/1.1 200") {
        return None;
    }
    lines.find_map(|l| {
        let (k, v) = l.split_once(':')?;
        k.trim().eq_ignore_ascii_case("location").then(|| v.trim().to_string())
    }).filter(|v| v.starts_with("http://") || v.starts_with("https://"))
}

#[cfg(test)]
mod tests {
    use super::location;

    #[test]
    fn parses_location() {
        let r = "HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=1800\r\nLocation: http://10.0.20.5:9790/desc.xml\r\nST: x\r\n\r\n";
        assert_eq!(location(r).as_deref(), Some("http://10.0.20.5:9790/desc.xml"));
        assert_eq!(location("NOTIFY * HTTP/1.1\r\nLOCATION: http://x/\r\n"), None);
    }
}
