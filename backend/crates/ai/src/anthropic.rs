use std::time::Instant;

use async_trait::async_trait;
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use tokio::time::timeout;

use crate::{AiError, AiProvider, Budget, Completion, TokenUsage, Tool, ToolCall};

const DEFAULT_BASE_URL: &str = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION: &str = "2023-06-01";

pub struct AnthropicProvider {
    api_key: String,
    base_url: String,
    http: Client,
}

impl AnthropicProvider {
    pub fn new(api_key: impl Into<String>) -> Result<Self, AiError> {
        let api_key = api_key.into();
        if api_key.trim().is_empty() {
            return Err(AiError::Misconfigured(
                "ANTHROPIC_API_KEY is empty".to_string(),
            ));
        }
        let http = Client::builder().pool_max_idle_per_host(8).build()?;
        Ok(Self {
            api_key,
            base_url: DEFAULT_BASE_URL.to_string(),
            http,
        })
    }

    pub fn with_base_url(mut self, base_url: impl Into<String>) -> Self {
        self.base_url = base_url.into();
        self
    }
}

#[async_trait]
impl AiProvider for AnthropicProvider {
    fn id(&self) -> &'static str {
        "anthropic"
    }

    async fn choose_tool(
        &self,
        system: &str,
        user: &str,
        tools: &[Tool],
        budget: Budget,
        model: &str,
    ) -> Result<ToolCall, AiError> {
        let request = serde_json::json!({
            "model": model, "max_tokens": budget.max_tokens, "temperature": budget.temperature,
            "system": system, "messages": [{"role":"user","content":user}],
            "tools": tools, "tool_choice":{"type":"any","disable_parallel_tool_use":true}
        });
        let response = self.post(&request, budget).await?;
        response.single_tool(tools)
    }

    async fn complete(
        &self,
        system_prompt: &str,
        user_message: &str,
        budget: Budget,
        model: &str,
    ) -> Result<Completion, AiError> {
        let system = vec![SystemBlock::text(system_prompt)];
        self.send(system, user_message, budget, model).await
    }

    async fn complete_with_context(
        &self,
        shared_context: &str,
        system_prompt: &str,
        user_message: &str,
        budget: Budget,
        model: &str,
    ) -> Result<Completion, AiError> {
        // The shared context goes first and is marked cacheable, so a second
        // call with the same context reads it at the cache price.
        let system = vec![
            SystemBlock {
                cache_control: Some(CacheControl { kind: "ephemeral" }),
                ..SystemBlock::text(shared_context)
            },
            SystemBlock::text(system_prompt),
        ];
        self.send(system, user_message, budget, model).await
    }
}

impl AnthropicProvider {
    async fn post(
        &self,
        req: &impl Serialize,
        budget: Budget,
    ) -> Result<MessagesResponse, AiError> {
        let pending = self
            .http
            .post(&self.base_url)
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", ANTHROPIC_VERSION)
            .header("content-type", "application/json")
            .timeout(budget.timeout)
            .json(req)
            .send();

        let resp = timeout(budget.timeout, pending)
            .await
            .map_err(|_| AiError::Timeout(budget.timeout))??;
        let status = resp.status();
        let body_text = resp.text().await?;

        if !status.is_success() {
            return Err(AiError::ProviderStatus {
                status: status.as_u16(),
                body: truncate(&body_text, 800),
            });
        }
        if status == StatusCode::NO_CONTENT {
            return Err(AiError::EmptyResponse);
        }

        serde_json::from_str(&body_text).map_err(|e| {
            AiError::InvalidJson(format!("envelope: {e}; body={}", truncate(&body_text, 400)))
        })
    }

    async fn send(
        &self,
        system: Vec<SystemBlock<'_>>,
        user_message: &str,
        budget: Budget,
        model: &str,
    ) -> Result<Completion, AiError> {
        let req = MessagesRequest {
            model,
            max_tokens: budget.max_tokens,
            temperature: Some(budget.temperature),
            system,
            messages: vec![Message {
                role: "user",
                content: user_message,
            }],
        };

        let started = Instant::now();
        let parsed = self.post(&req, budget).await?;
        let elapsed = started.elapsed();
        let text_full = parsed
            .content
            .into_iter()
            .filter_map(|b| if b.kind == "text" { Some(b.text) } else { None })
            .collect::<Vec<_>>()
            .join("");

        if text_full.trim().is_empty() {
            return Err(AiError::EmptyResponse);
        }

        let text = strip_json_envelope(&text_full).to_string();

        let usage = TokenUsage {
            input_tokens: parsed.usage.as_ref().map(|u| u.input_tokens).unwrap_or(0),
            output_tokens: parsed.usage.as_ref().map(|u| u.output_tokens).unwrap_or(0),
            cache_creation_input_tokens: parsed
                .usage
                .as_ref()
                .map(|u| u.cache_creation_input_tokens)
                .unwrap_or(0),
            cache_read_input_tokens: parsed
                .usage
                .as_ref()
                .map(|u| u.cache_read_input_tokens)
                .unwrap_or(0),
        };

        Ok(Completion {
            text,
            usage,
            model: parsed.model.unwrap_or_else(|| model.to_string()),
            latency_ms: elapsed.as_millis().min(u32::MAX as u128) as u32,
        })
    }
}

#[derive(Debug, Serialize)]
struct MessagesRequest<'a> {
    model: &'a str,
    max_tokens: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f32>,
    system: Vec<SystemBlock<'a>>,
    messages: Vec<Message<'a>>,
}

#[derive(Debug, Serialize)]
struct SystemBlock<'a> {
    #[serde(rename = "type")]
    kind: &'static str,
    text: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    cache_control: Option<CacheControl>,
}

impl<'a> SystemBlock<'a> {
    fn text(text: &'a str) -> Self {
        Self {
            kind: "text",
            text,
            cache_control: None,
        }
    }
}

#[derive(Debug, Serialize)]
struct CacheControl {
    #[serde(rename = "type")]
    kind: &'static str,
}

#[derive(Debug, Serialize)]
struct Message<'a> {
    role: &'a str,
    content: &'a str,
}

#[derive(Debug, Deserialize)]
struct MessagesResponse {
    stop_reason: Option<String>,
    #[serde(default)]
    model: Option<String>,
    content: Vec<ContentBlock>,
    #[serde(default)]
    usage: Option<UsageBlock>,
}

#[derive(Debug, Deserialize)]
struct ContentBlock {
    name: Option<String>,
    input: Option<serde_json::Value>,
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    text: String,
}

#[derive(Debug, Deserialize)]
struct UsageBlock {
    #[serde(default)]
    input_tokens: u32,
    #[serde(default)]
    output_tokens: u32,
    #[serde(default)]
    cache_creation_input_tokens: u32,
    #[serde(default)]
    cache_read_input_tokens: u32,
}

fn truncate(s: &str, n: usize) -> String {
    let head = crate::prefix_chars(s, n);
    if head.len() == s.len() {
        s.to_string()
    } else {
        format!("{head}…")
    }
}

/// Some models wrap JSON in ```json … ``` fences or include a preamble.
/// Strip the wrapper so serde_json sees pure JSON.
pub(crate) fn strip_json_envelope(raw: &str) -> &str {
    let trimmed = raw.trim();

    if let Some(fenced) = trimmed.strip_prefix("```json") {
        let after = fenced.trim_start_matches('\n').trim_start_matches('\r');
        if let Some(end) = after.rfind("```") {
            return after[..end].trim();
        }
        return after.trim();
    }
    if let Some(fenced) = trimmed.strip_prefix("```") {
        let after = fenced.trim_start_matches('\n').trim_start_matches('\r');
        if let Some(end) = after.rfind("```") {
            return after[..end].trim();
        }
        return after.trim();
    }
    trimmed
}

impl MessagesResponse {
    fn single_tool(self, tools: &[Tool]) -> Result<ToolCall, AiError> {
        let mut calls = self.content.into_iter().filter(|b| b.kind == "tool_use");
        if let (
            Some("tool_use"),
            Some(ContentBlock {
                name: Some(name),
                input: Some(input),
                ..
            }),
            None,
        ) = (self.stop_reason.as_deref(), calls.next(), calls.next())
        {
            if tools.iter().any(|t| t.name == name) && input.is_object() {
                return Ok(ToolCall { name, input });
            }
        }
        Err(AiError::InvalidJson(
            "expected one allowed tool call".into(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::strip_json_envelope;

    #[test]
    fn strips_json_fences() {
        let raw = "```json\n{\"a\":1}\n```";
        assert_eq!(strip_json_envelope(raw), "{\"a\":1}");
    }

    #[test]
    fn passes_through_bare_json() {
        let raw = "  {\"a\":1}  ";
        assert_eq!(strip_json_envelope(raw), "{\"a\":1}");
    }
}

#[cfg(test)]
mod cache_tests {
    use super::*;

    #[test]
    fn only_the_shared_context_block_is_cacheable() {
        let req = MessagesRequest {
            model: "m",
            max_tokens: 1,
            temperature: None,
            system: vec![
                SystemBlock {
                    cache_control: Some(CacheControl { kind: "ephemeral" }),
                    ..SystemBlock::text("ctx")
                },
                SystemBlock::text("sys"),
            ],
            messages: vec![],
        };
        let v = serde_json::to_value(&req).unwrap();
        assert_eq!(
            v["system"],
            serde_json::json!([
                {"type": "text", "text": "ctx", "cache_control": {"type": "ephemeral"}},
                {"type": "text", "text": "sys"}
            ])
        );
    }
}

#[test]
fn requires_one_complete_allowed_action() {
    use serde_json::json;
    let tools = [Tool {
        name: "probe",
        description: "Ask",
        input_schema: json!({}),
    }];
    let parse = |reason: &str, content| {
        serde_json::from_value::<MessagesResponse>(json!({"stop_reason":reason,"content":content}))
            .unwrap()
            .single_tool(&tools)
    };
    let call = json!({"type":"tool_use","id":"a","name":"probe","input":{"question":"Why?"}});
    assert_eq!(
        parse("tool_use", json!([{"type":"text","text":"ok"},call]))
            .unwrap()
            .input["question"],
        "Why?"
    );
    assert!(parse("max_tokens", json!([call])).is_err());
    assert!(parse("tool_use", json!([call, call])).is_err());
    assert!(parse("tool_use", json!([])).is_err());
    assert!(parse(
        "tool_use",
        json!([{"type":"tool_use","name":"other","input":{}}])
    )
    .is_err());
}
