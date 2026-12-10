use std::io::Read;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::json;

mod managed_context;

const DEFAULT_CHAT_TIMEOUT: Duration = Duration::from_secs(60);
/// Reaching a provider takes well under a second even on a slow link. Without
/// this, an address that never answers holds a request, and the onboarding or
/// settings connection test, for the whole chat timeout. Generation time is
/// still bounded only by the chat timeout, so slow local models are unaffected.
const CHAT_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const DEFAULT_MODEL_LIST_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_MODEL_LIST_RESPONSE_BYTES: u64 = 5_000_000;

/// A request to this machine itself never belongs on a proxy: a remote proxy
/// would connect to its own loopback, not this one. reqwest otherwise honors
/// `HTTP_PROXY`/`ALL_PROXY` for every host, so a custom endpoint on
/// `localhost` could fail only on machines with a proxy variable set.
fn is_loopback_base_url(base_url: &str) -> bool {
    let Ok(parsed) = url::Url::parse(base_url.trim()) else {
        return false;
    };
    match parsed.host() {
        Some(url::Host::Domain(domain)) => {
            let domain = domain.trim_end_matches('.').to_ascii_lowercase();
            domain == "localhost" || domain.ends_with(".localhost")
        }
        Some(url::Host::Ipv4(address)) => address.is_loopback(),
        Some(url::Host::Ipv6(address)) => address.is_loopback(),
        None => false,
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiClassificationChatRequest {
    pub base_url: String,
    pub api_key: Option<String>,
    pub model: Option<String>,
    pub models: Option<Vec<String>>,
    pub messages: Vec<serde_json::Value>,
    pub max_tokens: Option<u32>,
    pub timeout_ms: Option<u64>,
    pub temperature: Option<f64>,
    /// Leave `temperature` out of the body. OpenAI reasoning models (GPT-5 and
    /// later, o-series) and Claude 5-generation models reject it on their
    /// direct APIs; without this flag the body falls back to 0.1.
    #[serde(default)]
    pub omit_temperature: bool,
    /// Send the token limit as `max_completion_tokens`. OpenAI reasoning models
    /// reject `max_tokens` on the direct API.
    #[serde(default)]
    pub use_max_completion_tokens: bool,
    pub response_format: Option<serde_json::Value>,
    pub reasoning_format: Option<String>,
    #[serde(default)]
    pub chat_template_kwargs: serde_json::Map<String, serde_json::Value>,
    #[serde(default)]
    pub provider: serde_json::Map<String, serde_json::Value>,
    #[serde(default)]
    pub headers: serde_json::Map<String, serde_json::Value>,
    /// Per-request LoRA scales for a server started with adapters (llama.cpp).
    #[serde(default)]
    pub lora: Option<serde_json::Value>,
    /// Ask for the chosen tokens' log probabilities (llama.cpp, OpenAI).
    #[serde(default)]
    pub logprobs: Option<bool>,
    #[serde(default)]
    pub top_logprobs: Option<u32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiClassificationChatResponse {
    pub status: u16,
    pub body: String,
    pub latency_ms: u128,
    pub retry_after_ms: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiModelListRequest {
    pub base_url: String,
    pub api_key: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiModelListResponse {
    pub status: u16,
    pub body: String,
}

#[tauri::command]
pub async fn ai_list_openai_models(
    request: AiModelListRequest,
) -> Result<AiModelListResponse, String> {
    tauri::async_runtime::spawn_blocking(move || get_openai_models(request))
        .await
        .map_err(|error| error.to_string())?
}

pub fn get_openai_models(request: AiModelListRequest) -> Result<AiModelListResponse, String> {
    let base_url = request.base_url.trim().trim_end_matches('/');
    if base_url.is_empty() {
        return Err("AI provider base URL is required.".to_string());
    }

    let mut client = reqwest::blocking::Client::builder().timeout(DEFAULT_MODEL_LIST_TIMEOUT);
    if is_loopback_base_url(base_url) {
        client = client.no_proxy();
    }
    let client = client.build().map_err(|error| error.to_string())?;
    let mut builder = client.get(format!("{base_url}/models"));
    if let Some(api_key) = request
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        builder = builder.bearer_auth(api_key);
    }

    let mut response = builder.send().map_err(|error| error.to_string())?;
    let status = response.status().as_u16();
    if response
        .content_length()
        .is_some_and(|length| length > MAX_MODEL_LIST_RESPONSE_BYTES)
    {
        return Err("AI provider model list response exceeded the 5 MB limit.".to_string());
    }
    let mut body_bytes = Vec::new();
    response
        .by_ref()
        .take(MAX_MODEL_LIST_RESPONSE_BYTES + 1)
        .read_to_end(&mut body_bytes)
        .map_err(|error| error.to_string())?;
    if body_bytes.len() as u64 > MAX_MODEL_LIST_RESPONSE_BYTES {
        return Err("AI provider model list response exceeded the 5 MB limit.".to_string());
    }
    let body = String::from_utf8(body_bytes)
        .map_err(|_| "AI provider model list response was not valid UTF-8.".to_string())?;
    Ok(AiModelListResponse { status, body })
}

#[tauri::command]
pub async fn ai_classification_openai_chat(
    request: AiClassificationChatRequest,
) -> Result<AiClassificationChatResponse, String> {
    tauri::async_runtime::spawn_blocking(move || post_openai_chat(request))
        .await
        .map_err(|error| error.to_string())?
}

pub fn post_openai_chat(
    request: AiClassificationChatRequest,
) -> Result<AiClassificationChatResponse, String> {
    let context_tokens = managed_context::context_limit_for_base(&request.base_url);
    post_openai_chat_with_context_limit(request, context_tokens)
}

fn post_openai_chat_with_context_limit(
    request: AiClassificationChatRequest,
    context_tokens: Option<u32>,
) -> Result<AiClassificationChatResponse, String> {
    let base_url = request.base_url.trim().trim_end_matches('/');
    if base_url.is_empty() {
        return Err("AI provider base URL is required.".to_string());
    }
    let models = normalize_models(request.model.as_deref(), request.models.as_deref());
    if models.is_empty() {
        return Err("AI provider model is required.".to_string());
    }

    let url = format!("{base_url}/chat/completions");
    let timeout = request
        .timeout_ms
        .filter(|value| *value > 0)
        .map(Duration::from_millis)
        .unwrap_or(DEFAULT_CHAT_TIMEOUT);
    let mut client = reqwest::blocking::Client::builder()
        .connect_timeout(CHAT_CONNECT_TIMEOUT)
        .timeout(timeout);
    if context_tokens.is_some() {
        // The managed server is loopback-only. Neither its token check nor
        // generation may follow a redirect or pass through an HTTP proxy.
        client = client
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy();
    } else if is_loopback_base_url(base_url) {
        client = client.no_proxy();
    }
    let client = client.build().map_err(|error| error.to_string())?;

    let mut builder = client
        .post(url)
        .header(reqwest::header::CONTENT_TYPE, "application/json");

    if let Some(api_key) = request
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        builder = builder.bearer_auth(api_key);
    }

    for (name, value) in request.headers {
        if let Some(header_value) = value
            .as_str()
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            builder = builder.header(name, header_value);
        }
    }

    let started_at = Instant::now();
    let mut body = serde_json::Map::from_iter([
        ("messages".to_string(), json!(request.messages)),
        ("stream".to_string(), json!(false)),
    ]);
    if !request.omit_temperature {
        body.insert(
            "temperature".to_string(),
            json!(request.temperature.unwrap_or(0.1)),
        );
    }
    if models.len() == 1 {
        body.insert("model".to_string(), json!(models[0]));
    } else {
        body.insert("models".to_string(), json!(models));
    }
    if let Some(max_tokens) = request.max_tokens.filter(|value| *value > 0) {
        let field = if request.use_max_completion_tokens {
            "max_completion_tokens"
        } else {
            "max_tokens"
        };
        body.insert(field.to_string(), json!(max_tokens));
    }
    if let Some(response_format) = request.response_format {
        body.insert("response_format".to_string(), response_format);
    }
    if let Some(reasoning_format) = request
        .reasoning_format
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        body.insert("reasoning_format".to_string(), json!(reasoning_format));
    }
    if !request.chat_template_kwargs.is_empty() {
        body.insert(
            "chat_template_kwargs".to_string(),
            serde_json::Value::Object(request.chat_template_kwargs),
        );
    }
    if !request.provider.is_empty() {
        body.insert(
            "provider".to_string(),
            serde_json::Value::Object(request.provider),
        );
    }
    if let Some(lora) = request.lora {
        body.insert("lora".to_string(), lora);
    }
    if let Some(logprobs) = request.logprobs {
        body.insert("logprobs".to_string(), json!(logprobs));
    }
    if let Some(top_logprobs) = request.top_logprobs {
        body.insert("top_logprobs".to_string(), json!(top_logprobs));
    }

    let mut builder = builder.json(&body);
    if let Some(context_tokens) = context_tokens {
        if let Some(response) = managed_context::check_context_budget(
            &client,
            &builder,
            request.max_tokens,
            context_tokens,
            started_at,
            timeout,
        )? {
            return Ok(response);
        }
        let remaining = timeout.saturating_sub(started_at.elapsed());
        if remaining.is_zero() {
            return Err("AI request timed out before generation.".to_string());
        }
        builder = builder.timeout(remaining);
    }
    let response = builder
        .send()
        .map_err(|error| chat_transport_error(&error, timeout))?;
    let status = response.status().as_u16();
    let retry_after_ms = retry_after_ms(response.headers());
    let body = response
        .text()
        .map_err(|error| chat_transport_error(&error, timeout))?;

    Ok(AiClassificationChatResponse {
        status,
        body,
        latency_ms: started_at.elapsed().as_millis(),
        retry_after_ms,
    })
}

/// A provider that never answers within the request deadline is reported as a
/// timeout. reqwest's own wording ("error sending request for url (...)") reads
/// like a connection failure and exposes the endpoint URL in the run notice.
fn chat_transport_error(error: &reqwest::Error, timeout: Duration) -> String {
    if error.is_timeout() {
        let seconds = timeout.as_millis().div_ceil(1000).max(1);
        let unit = if seconds == 1 { "second" } else { "seconds" };
        return format!("AI provider did not respond within {seconds} {unit}.");
    }
    error.to_string()
}

const ANTHROPIC_DEFAULT_BASE_URL: &str = "https://api.anthropic.com/v1";
const ANTHROPIC_DEFAULT_VERSION: &str = "2023-06-01";
const ANTHROPIC_DEFAULT_MAX_TOKENS: u32 = 4096;

/// Anthropic's Messages API is not OpenAI-shaped: it authenticates with an
/// `x-api-key` header + `anthropic-version`, and its body/response differ
/// (`content[0].text`, `usage.input_tokens/output_tokens`). This command mirrors
/// `ai_classification_openai_chat`'s structure/error handling but posts to
/// `/messages`. The raw response `body` is returned as a JSON string (reqwest
/// `text()`); the TS side maps Anthropic's shape onto the internal result.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiClassificationAnthropicChatRequest {
    /// Overridable so tests can target a local server; defaults to Anthropic.
    #[serde(default)]
    pub base_url: Option<String>,
    pub api_key: String,
    pub model: String,
    /// Top-level system prompt. The Messages API rejects `system` turns inside
    /// `messages`, so callers move instruction text here.
    #[serde(default)]
    pub system: Option<String>,
    pub messages: Vec<serde_json::Value>,
    pub max_tokens: Option<u32>,
    pub timeout_ms: Option<u64>,
    pub temperature: Option<f64>,
    pub anthropic_version: Option<String>,
    /// Send `thinking: { type: "disabled" }`. Claude Haiku 5 models think
    /// adaptively by default, which adds latency and spends the output budget.
    /// Left off for models that make thinking mandatory.
    #[serde(default)]
    pub disable_thinking: bool,
}

#[tauri::command]
pub async fn ai_classification_anthropic_chat(
    request: AiClassificationAnthropicChatRequest,
) -> Result<AiClassificationChatResponse, String> {
    tauri::async_runtime::spawn_blocking(move || post_anthropic_chat(request))
        .await
        .map_err(|error| error.to_string())?
}

pub fn post_anthropic_chat(
    request: AiClassificationAnthropicChatRequest,
) -> Result<AiClassificationChatResponse, String> {
    let api_key = request.api_key.trim();
    if api_key.is_empty() {
        return Err("Anthropic API key is required.".to_string());
    }
    let model = request.model.trim();
    if model.is_empty() {
        return Err("Anthropic model is required.".to_string());
    }

    let base_url = request
        .base_url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(ANTHROPIC_DEFAULT_BASE_URL)
        .trim_end_matches('/');
    let url = format!("{base_url}/messages");

    let timeout = request
        .timeout_ms
        .filter(|value| *value > 0)
        .map(Duration::from_millis)
        .unwrap_or(DEFAULT_CHAT_TIMEOUT);
    let client = reqwest::blocking::Client::builder()
        .connect_timeout(CHAT_CONNECT_TIMEOUT)
        .timeout(timeout)
        .build()
        .map_err(|error| error.to_string())?;

    let anthropic_version = request
        .anthropic_version
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(ANTHROPIC_DEFAULT_VERSION);
    let max_tokens = request
        .max_tokens
        .filter(|value| *value > 0)
        .unwrap_or(ANTHROPIC_DEFAULT_MAX_TOKENS);

    let mut body = serde_json::Map::from_iter([
        ("model".to_string(), json!(model)),
        ("max_tokens".to_string(), json!(max_tokens)),
        ("messages".to_string(), json!(request.messages)),
    ]);
    if let Some(system) = request
        .system
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        body.insert("system".to_string(), json!(system));
    }
    if request.disable_thinking {
        body.insert("thinking".to_string(), json!({ "type": "disabled" }));
    }
    if let Some(temperature) = request.temperature {
        body.insert("temperature".to_string(), json!(temperature));
    }

    let started_at = Instant::now();
    let response = client
        .post(url)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .header("x-api-key", api_key)
        .header("anthropic-version", anthropic_version)
        .json(&body)
        .send()
        .map_err(|error| error.to_string())?;
    let status = response.status().as_u16();
    let retry_after_ms = retry_after_ms(response.headers());
    let body = response.text().map_err(|error| error.to_string())?;

    Ok(AiClassificationChatResponse {
        status,
        body,
        latency_ms: started_at.elapsed().as_millis(),
        retry_after_ms,
    })
}

fn retry_after_ms(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    const MAX_RETRY_AFTER_SECONDS: u64 = 24 * 60 * 60;
    let seconds = headers
        .get(reqwest::header::RETRY_AFTER)?
        .to_str()
        .ok()?
        .trim()
        .parse::<u64>()
        .ok()?
        .min(MAX_RETRY_AFTER_SECONDS);
    seconds.checked_mul(1000)
}

fn normalize_models(model: Option<&str>, models: Option<&[String]>) -> Vec<String> {
    let source_models: Vec<&str> = if let Some(models) = models {
        models.iter().map(String::as_str).collect()
    } else {
        model.into_iter().collect()
    };
    let mut seen = std::collections::HashSet::new();
    let mut normalized = Vec::new();

    for value in source_models {
        let trimmed = value.trim();
        if trimmed.is_empty() || !seen.insert(trimmed.to_string()) {
            continue;
        }
        normalized.push(trimmed.to_string());
    }

    normalized
}

#[cfg(test)]
mod tests;
