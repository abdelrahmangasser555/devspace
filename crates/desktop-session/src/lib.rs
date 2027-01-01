use std::sync::{Arc, Mutex};

use serde::Serialize;

pub mod release;

const COOKIE_USER: &str = "session-cookie";
const COOKIE_ORIGIN_USER: &str = "session-origin";
const API_USER: &str = "api-base";

trait CredentialStore: Send + Sync {
    fn get(&self, service: &str, user: &str) -> Option<String>;
    fn set(&self, service: &str, user: &str, value: &str) -> Result<(), String>;
    fn delete(&self, service: &str, user: &str) -> Result<(), String>;
}

struct OsKeychain;

impl CredentialStore for OsKeychain {
    fn get(&self, service: &str, user: &str) -> Option<String> {
        keyring::Entry::new(service, user)
            .ok()
            .and_then(|entry| entry.get_password().ok())
    }

    fn set(&self, service: &str, user: &str, value: &str) -> Result<(), String> {
        keyring::Entry::new(service, user)
            .map_err(|err| err.to_string())?
            .set_password(value)
            .map_err(|err| err.to_string())
    }

    fn delete(&self, service: &str, user: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(service, user).map_err(|err| err.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(err.to_string()),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct ApiResult {
    pub status: u16,
    pub body: String,
}

pub struct SessionStore {
    service: String,
    memory_only: bool,
    credentials: Arc<dyn CredentialStore>,
    memory_cookie: Mutex<Option<String>>,
    memory_cookie_origin: Mutex<Option<String>>,
    memory_api: Mutex<String>,
    session_cleared: Mutex<bool>,
}

impl SessionStore {
    pub fn new(service: impl Into<String>, default_api: impl Into<String>) -> Self {
        Self::with_credentials(service, default_api, Arc::new(OsKeychain), false)
    }

    pub fn in_memory(service: impl Into<String>, default_api: impl Into<String>) -> Self {
        Self::with_credentials(service, default_api, Arc::new(OsKeychain), true)
    }

    fn with_credentials(
        service: impl Into<String>,
        default_api: impl Into<String>,
        credentials: Arc<dyn CredentialStore>,
        memory_only: bool,
    ) -> Self {
        Self {
            service: service.into(),
            memory_only,
            credentials,
            memory_cookie: Mutex::new(None),
            memory_cookie_origin: Mutex::new(None),
            memory_api: Mutex::new(default_api.into()),
            session_cleared: Mutex::new(false),
        }
    }

    pub fn service(&self) -> &str {
        &self.service
    }

    pub fn api_base(&self) -> String {
        if !self.memory_only {
            if let Some(value) = self.credentials.get(&self.service, API_USER) {
                if !value.is_empty() {
                    return value;
                }
            }
        }
        self.memory_api.lock().expect("api lock").clone()
    }

    pub fn set_api_base(&self, url: &str) -> Result<String, String> {
        let trimmed = normalize_api_base(url)?;
        let previous = self.api_base();
        *self.memory_api.lock().expect("api lock") = trimmed.clone();
        if !self.memory_only {
            self.credentials
                .set(&self.service, API_USER, &trimmed)
                .map_err(|err| format!("could not store the API address: {err}"))?;
        }
        if previous != trimmed {
            self.set_cookie(None)?;
        }
        Ok(trimmed)
    }

    pub fn cookie_for_current_api(&self) -> Option<String> {
        let cookie = self.cookie()?;
        let origin = self.cookie_origin()?;
        if origin == self.api_base() {
            Some(cookie)
        } else {
            None
        }
    }

    pub fn set_cookie(&self, value: Option<String>) -> Result<(), String> {
        self.store_cookie(value, self.api_base())
    }

    fn store_cookie(&self, value: Option<String>, issued_base: String) -> Result<(), String> {
        let origin = value.as_ref().map(|_| issued_base);
        *self.memory_cookie.lock().expect("cookie lock") = value.clone();
        *self.memory_cookie_origin.lock().expect("origin lock") = origin.clone();
        *self.session_cleared.lock().expect("cleared lock") = value.is_none();
        if self.memory_only {
            return Ok(());
        }
        match value.as_deref() {
            Some(secret) => {
                self.credentials.set(&self.service, COOKIE_USER, secret)?;
                if let Some(origin) = origin.as_deref() {
                    self.credentials
                        .set(&self.service, COOKIE_ORIGIN_USER, origin)?;
                }
                Ok(())
            }
            None => {
                let cookie_result = self.credentials.delete(&self.service, COOKIE_USER);
                let origin_result = self.credentials.delete(&self.service, COOKIE_ORIGIN_USER);
                cookie_result
                    .and(origin_result)
                    .map_err(|err| format!("could not clear the stored session: {err}"))
            }
        }
    }

    fn remember_cookie_from(&self, issued_base: &str, cookie: String) -> Result<(), String> {
        if self.api_base() != issued_base {
            return Ok(());
        }
        if cookie.is_empty() {
            self.store_cookie(None, issued_base.to_string())?;
        } else {
            self.store_cookie(Some(cookie), issued_base.to_string())?;
        }
        if self.api_base() != issued_base {
            self.set_cookie(None)?;
        }
        Ok(())
    }

    fn cookie(&self) -> Option<String> {
        if *self.session_cleared.lock().expect("cleared lock") {
            return None;
        }
        if !self.memory_only {
            if let Some(value) = self.credentials.get(&self.service, COOKIE_USER) {
                if !value.is_empty() {
                    return Some(value);
                }
            }
        }
        self.memory_cookie.lock().expect("cookie lock").clone()
    }

    fn cookie_origin(&self) -> Option<String> {
        if *self.session_cleared.lock().expect("cleared lock") {
            return None;
        }
        if !self.memory_only {
            if let Some(value) = self.credentials.get(&self.service, COOKIE_ORIGIN_USER) {
                if !value.is_empty() {
                    return Some(value);
                }
            }
        }
        self.memory_cookie_origin
            .lock()
            .expect("origin lock")
            .clone()
    }
}

pub fn normalize_api_base(url: &str) -> Result<String, String> {
    let trimmed = url.trim().trim_end_matches('/').to_string();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("API address must start with http:// or https://".into());
    }
    Ok(trimmed)
}

pub async fn api_request(
    store: &SessionStore,
    path: &str,
    method: &str,
    body: Option<String>,
) -> Result<ApiResult, String> {
    if !path.starts_with('/') {
        return Err("API path must start with /".into());
    }
    let issued_base = store.api_base();
    let url = format!("{issued_base}{path}");
    let client = reqwest::Client::new();
    let mut request = match method.to_uppercase().as_str() {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        "PUT" => client.put(&url),
        "PATCH" => client.patch(&url),
        "DELETE" => client.delete(&url),
        other => return Err(format!("Unsupported method {other}")),
    };
    request = request.header("content-type", "application/json");
    if let Some(cookie) = store.cookie_for_current_api() {
        request = request.header("cookie", format!("better-auth.session_token={cookie}"));
    }
    if let Some(payload) = body {
        request = request.body(payload);
    }
    let response = request.send().await.map_err(|err| err.to_string())?;
    let status = response.status().as_u16();
    let set_cookies: Vec<String> = response
        .headers()
        .get_all(reqwest::header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok().map(str::to_string))
        .collect();
    if let Some(cookie) = cookie_from_set_cookie(&set_cookies) {
        store.remember_cookie_from(&issued_base, cookie)?;
    }
    let body = response.text().await.map_err(|err| err.to_string())?;
    Ok(ApiResult { status, body })
}

fn decode_cookie_value(value: &str) -> String {
    urlencoding_decode(value).unwrap_or_else(|| value.to_string())
}

fn urlencoding_decode(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok()?;
                out.push(u8::from_str_radix(hex, 16).ok()?);
                i += 3;
            }
            b'+' => {
                out.push(b'+');
                i += 1;
            }
            other => {
                out.push(other);
                i += 1;
            }
        }
    }
    String::from_utf8(out).ok()
}

pub fn cookie_from_set_cookie(headers: &[String]) -> Option<String> {
    for header in headers {
        for part in header.split(';') {
            let piece = part.trim();
            if let Some(value) = piece.strip_prefix("better-auth.session_token=") {
                if value.is_empty() {
                    return Some(String::new());
                }
                return Some(decode_cookie_value(value));
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_session_cookie_and_ignores_attributes() {
        let headers = vec![
            "better-auth.session_token=abc.def; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800"
                .to_string(),
        ];
        assert_eq!(cookie_from_set_cookie(&headers).as_deref(), Some("abc.def"));
    }

    #[test]
    fn empty_cookie_means_signed_out() {
        let headers = vec!["better-auth.session_token=; Path=/; HttpOnly; Max-Age=0".to_string()];
        assert_eq!(cookie_from_set_cookie(&headers).as_deref(), Some(""));
    }

    #[test]
    fn decodes_percent_encoded_cookie_values() {
        let headers =
            vec!["better-auth.session_token=abc%2Edef; Path=/; HttpOnly; SameSite=Lax".to_string()];
        assert_eq!(cookie_from_set_cookie(&headers).as_deref(), Some("abc.def"));
    }

    #[test]
    fn changing_api_address_drops_the_session_cookie() {
        let store = SessionStore::in_memory("devspace-admin", "http://127.0.0.1:3001");
        store
            .set_cookie(Some("cookie-a".into()))
            .expect("store cookie");
        assert_eq!(store.cookie_for_current_api().as_deref(), Some("cookie-a"));
        store
            .set_api_base("http://127.0.0.1:3999")
            .expect("valid api address");
        assert_eq!(store.cookie_for_current_api(), None);
    }

    #[test]
    fn cookie_is_not_sent_when_origin_does_not_match() {
        let store = SessionStore::in_memory("devspace-dev-box", "http://127.0.0.1:3001");
        store
            .set_cookie(Some("cookie-b".into()))
            .expect("store cookie");
        *store.memory_api.lock().expect("api lock") = "http://127.0.0.1:3999".into();
        assert_eq!(store.cookie_for_current_api(), None);
    }

    #[test]
    fn admin_and_dev_box_use_different_keychain_services() {
        let admin = SessionStore::in_memory("devspace-admin", "http://127.0.0.1:3001");
        let dev_box = SessionStore::in_memory("devspace-dev-box", "http://127.0.0.1:3001");
        assert_ne!(admin.service(), dev_box.service());
    }

    struct FakeCredentials {
        values: Mutex<std::collections::HashMap<(String, String), String>>,
        fail_delete: Mutex<bool>,
    }

    impl FakeCredentials {
        fn new() -> Self {
            Self {
                values: Mutex::new(std::collections::HashMap::new()),
                fail_delete: Mutex::new(false),
            }
        }
    }

    impl CredentialStore for FakeCredentials {
        fn get(&self, service: &str, user: &str) -> Option<String> {
            self.values
                .lock()
                .expect("values lock")
                .get(&(service.to_string(), user.to_string()))
                .cloned()
        }

        fn set(&self, service: &str, user: &str, value: &str) -> Result<(), String> {
            self.values
                .lock()
                .expect("values lock")
                .insert((service.to_string(), user.to_string()), value.to_string());
            Ok(())
        }

        fn delete(&self, service: &str, user: &str) -> Result<(), String> {
            if *self.fail_delete.lock().expect("fail lock") {
                return Err("keychain delete failed".into());
            }
            self.values
                .lock()
                .expect("values lock")
                .remove(&(service.to_string(), user.to_string()));
            Ok(())
        }
    }

    #[test]
    fn sign_out_clears_the_running_session_and_reports_a_keychain_delete_failure() {
        let credentials = Arc::new(FakeCredentials::new());
        let store = SessionStore::with_credentials(
            "devspace-admin",
            "http://127.0.0.1:3001",
            credentials.clone(),
            false,
        );
        store
            .set_cookie(Some("live-cookie".into()))
            .expect("store cookie");
        assert_eq!(
            store.cookie_for_current_api().as_deref(),
            Some("live-cookie")
        );
        *credentials.fail_delete.lock().expect("fail lock") = true;
        let error = store.set_cookie(None).expect_err("delete should fail");
        assert!(error.contains("could not clear the stored session"));
        assert_eq!(store.cookie_for_current_api(), None);
        assert_eq!(
            credentials.get("devspace-admin", COOKIE_USER).as_deref(),
            Some("live-cookie")
        );
    }

    fn read_http_headers(stream: &mut std::net::TcpStream) {
        use std::io::Read;
        let mut buf = Vec::new();
        let mut chunk = [0_u8; 512];
        loop {
            let read = stream.read(&mut chunk).expect("read request");
            if read == 0 {
                break;
            }
            buf.extend_from_slice(&chunk[..read]);
            if buf.windows(4).any(|window| window == b"\r\n\r\n") {
                break;
            }
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cookie_from_an_old_server_is_dropped_after_the_address_changes() {
        use std::io::Write;
        use std::sync::mpsc;
        use std::sync::Arc;

        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind test server");
        let address = listener.local_addr().expect("test server address");
        let (seen_tx, seen_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept request");
            read_http_headers(&mut stream);
            seen_tx.send(()).expect("signal request");
            release_rx.recv().expect("wait to reply");
            let response = concat!(
                "HTTP/1.1 200 OK\r\n",
                "Set-Cookie: better-auth.session_token=old-cookie; Path=/; HttpOnly\r\n",
                "Content-Length: 2\r\n",
                "Connection: close\r\n",
                "\r\n",
                "ok"
            );
            stream.write_all(response.as_bytes()).expect("write reply");
        });

        let store = Arc::new(SessionStore::in_memory(
            "devspace-admin",
            format!("http://{address}"),
        ));
        let request = {
            let store = Arc::clone(&store);
            tokio::spawn(async move { api_request(&store, "/v1/me", "GET", None).await })
        };
        tokio::task::spawn_blocking(move || seen_rx.recv())
            .await
            .expect("wait task")
            .expect("request reached the old server");
        store
            .set_api_base("http://127.0.0.1:3999")
            .expect("change api address");
        release_tx.send(()).expect("release old reply");
        request
            .await
            .expect("request task")
            .expect("request finished");
        assert_eq!(store.cookie_for_current_api(), None);
        assert_eq!(store.api_base(), "http://127.0.0.1:3999");
    }
}
