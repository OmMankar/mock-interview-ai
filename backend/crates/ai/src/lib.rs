pub mod anthropic;
pub mod prompts;

use std::time::Duration;

use async_trait::async_trait;
use serde::de::DeserializeOwned;

#[derive(Debug, thiserror::Error)]
pub enum AiError {
    #[error("provider returned no text")]
    EmptyResponse,
    #[error("provider returned invalid JSON: {0}")]
    InvalidJson(String),
    #[error("provider returned an error: {status} {body}")]
    ProviderStatus { status: u16, body: String },
    #[error(transparent)]
    Http(#[from] reqwest::Error),
    #[error("provider timed out after {0:?}")]
    Timeout(Duration),
    #[error("provider misconfigured: {0}")]
    Misconfigured(String),
}

#[derive(Debug, Clone, Copy)]
pub struct Budget {
    pub max_tokens: u32,
    pub timeout: Duration,
    pub temperature: f32,
}

impl Budget {
    pub fn balanced() -> Self {
        Self {
            max_tokens: 2048,
            timeout: Duration::from_secs(60),
            temperature: 0.4,
        }
    }

    pub fn rubric() -> Self {
        Self {
            max_tokens: 800,
            timeout: Duration::from_secs(30),
            temperature: 0.3,
        }
    }

    pub fn scoring() -> Self {
        Self {
            max_tokens: 4096,
            timeout: Duration::from_secs(90),
            temperature: 0.2,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct TokenUsage {
    pub input_tokens: u32,
    pub output_tokens: u32,
    pub cache_creation_input_tokens: u32,
    pub cache_read_input_tokens: u32,
}

#[derive(Debug, Clone)]
pub struct Completion {
    pub text: String,
    pub usage: TokenUsage,
    pub model: String,
    pub latency_ms: u32,
}

#[derive(Debug, serde::Serialize)]
pub struct Tool {
    pub name: &'static str,
    pub description: &'static str,
    pub input_schema: serde_json::Value,
}

#[derive(Debug, serde::Deserialize)]
pub struct ToolCall {
    pub name: String,
    pub input: serde_json::Value,
}

/// `AiProvider` is a `dyn`-compatible trait so the API can hold it behind
/// `Arc<dyn AiProvider>`. Callers parse JSON via [`parse_json`] separately.
#[async_trait]
pub trait AiProvider: Send + Sync {
    fn id(&self) -> &'static str;

    /// Select one terminal action. The caller validates arguments and executes it.
    async fn choose_tool(
        &self,
        system: &str,
        user: &str,
        tools: &[Tool],
        budget: Budget,
        model: &str,
    ) -> Result<ToolCall, AiError>;

    /// Generate a completion. `text` is the raw model output with any JSON
    /// fences already stripped by the provider impl, so it can be passed
    /// straight into `serde_json::from_str` when the caller expects JSON.
    async fn complete(
        &self,
        system_prompt: &str,
        user_message: &str,
        budget: Budget,
        model: &str,
    ) -> Result<Completion, AiError>;

    /// Like [`AiProvider::complete`], but `shared_context` is sent ahead of the
    /// system prompt as a cacheable prefix. Calls that pass the same context
    /// back to back pay full price for it only once.
    async fn complete_with_context(
        &self,
        shared_context: &str,
        system_prompt: &str,
        user_message: &str,
        budget: Budget,
        model: &str,
    ) -> Result<Completion, AiError>;
}

/// The first `max_chars` characters of `s`. Never splits a UTF-8 character,
/// unlike byte slicing (`&s[..n]`), which panics mid-character.
pub fn prefix_chars(s: &str, max_chars: usize) -> &str {
    s.char_indices().nth(max_chars).map_or(s, |(i, _)| &s[..i])
}

/// Convenience helper for JSON-typed callers.
pub fn parse_json<T: DeserializeOwned>(text: &str) -> Result<T, AiError> {
    serde_json::from_str::<T>(text).map_err(|e| {
        let preview = prefix_chars(text, 400);
        AiError::InvalidJson(format!("{e}; payload={preview}"))
    })
}

#[cfg(test)]
mod tests {
    use super::prefix_chars;

    #[test]
    fn prefix_chars_never_splits_a_character() {
        assert_eq!(prefix_chars("héllo", 2), "hé");
        assert_eq!(prefix_chars("🚀🚀", 1), "🚀");
        assert_eq!(prefix_chars("abc", 10), "abc");
    }
}
