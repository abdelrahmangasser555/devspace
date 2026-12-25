use serde_json::Value;

#[derive(Debug, thiserror::Error)]
pub enum CoreError {
    #[error("{0}")]
    Message(String),
    #[error("{message}")]
    Api {
        status: u16,
        message: String,
        code: Option<String>,
    },
}

impl CoreError {
    pub fn status(&self) -> Option<u16> {
        match self {
            Self::Api { status, .. } => Some(*status),
            Self::Message(_) => None,
        }
    }

    pub fn message(&self) -> &str {
        match self {
            Self::Message(message) => message,
            Self::Api { message, .. } => message,
        }
    }
}

impl From<String> for CoreError {
    fn from(value: String) -> Self {
        Self::Message(value)
    }
}

pub fn api_error(status: u16, body: &str) -> CoreError {
    let (message, code) = parse_error_body(body, status);
    CoreError::Api {
        status,
        message,
        code,
    }
}

pub fn parse_error_body(body: &str, status: u16) -> (String, Option<String>) {
    let Ok(value) = serde_json::from_str::<Value>(body) else {
        return (format!("Request failed ({status})"), None);
    };
    if let Some(error) = value.get("error") {
        if let Some(message) = error.as_str() {
            let code = value
                .get("code")
                .and_then(Value::as_str)
                .map(str::to_string);
            return (message.to_string(), code);
        }
        if let Some(message) = error.get("message").and_then(Value::as_str) {
            let code = error
                .get("type")
                .and_then(Value::as_str)
                .or_else(|| value.get("code").and_then(Value::as_str))
                .map(str::to_string);
            return (message.to_string(), code);
        }
    }
    (format!("Request failed ({status})"), None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_api_error_string() {
        let (message, code) = parse_error_body(r#"{"error":"Sign-in failed."}"#, 401);
        assert_eq!(message, "Sign-in failed.");
        assert_eq!(code, None);
    }

    #[test]
    fn reads_proxy_nested_error() {
        let (message, code) = parse_error_body(
            r#"{"type":"error","error":{"type":"token_revoked","message":"This DevSpace token has been revoked."}}"#,
            401,
        );
        assert_eq!(message, "This DevSpace token has been revoked.");
        assert_eq!(code.as_deref(), Some("token_revoked"));
    }
}
