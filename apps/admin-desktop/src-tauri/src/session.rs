use std::sync::Mutex;

const SERVICE: &str = "devspace-admin";
const COOKIE_USER: &str = "session-cookie";
const API_USER: &str = "api-base";

pub struct SessionStore {
    memory_cookie: Mutex<Option<String>>,
    memory_api: Mutex<String>,
}

impl SessionStore {
    pub fn new() -> Self {
        Self {
            memory_cookie: Mutex::new(None),
            memory_api: Mutex::new("http://127.0.0.1:3001".into()),
        }
    }

    pub fn api_base(&self) -> String {
        if let Ok(entry) = keyring::Entry::new(SERVICE, API_USER) {
            if let Ok(value) = entry.get_password() {
                if !value.is_empty() {
                    return value;
                }
            }
        }
        self.memory_api.lock().expect("api lock").clone()
    }

    pub fn set_api_base(&self, url: &str) -> Result<String, String> {
        let trimmed = url.trim().trim_end_matches('/').to_string();
        if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
            return Err("API address must start with http:// or https://".into());
        }
        *self.memory_api.lock().expect("api lock") = trimmed.clone();
        if let Ok(entry) = keyring::Entry::new(SERVICE, API_USER) {
            let _ = entry.set_password(&trimmed);
        }
        Ok(trimmed)
    }

    pub fn cookie(&self) -> Option<String> {
        if let Ok(entry) = keyring::Entry::new(SERVICE, COOKIE_USER) {
            if let Ok(value) = entry.get_password() {
                if !value.is_empty() {
                    return Some(value);
                }
            }
        }
        self.memory_cookie.lock().expect("cookie lock").clone()
    }

    pub fn set_cookie(&self, value: Option<String>) {
        *self.memory_cookie.lock().expect("cookie lock") = value.clone();
        if let Ok(entry) = keyring::Entry::new(SERVICE, COOKIE_USER) {
            match value {
                Some(cookie) => {
                    let _ = entry.set_password(&cookie);
                }
                None => {
                    let _ = entry.delete_credential();
                }
            }
        }
    }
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
}
