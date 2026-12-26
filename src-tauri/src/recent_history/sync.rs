//! Exact cuts for a computer in Device sync. The webview supplies its session
//! and installation identity, never cut geometry, a receipt, or a checkpoint.
use std::{io::Read, sync::Mutex, time::Duration};

use chrono::{DateTime, Utc};
use reqwest::{blocking::Client, Url};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use super::{Outcome, Received, Selection, UNAVAILABLE};
use crate::{
    commands::{validate_sync_url, ScreenContextAccount},
    tracker::{mutation::BoundedDeliveryScope, TrackerController},
};

type Result<T> = std::result::Result<T, Failure>;
static SYNC: Mutex<()> = Mutex::new(());
const MAX_REPLY_BYTES: u64 = 2 * 1024 * 1024;
/// One cut per request keeps each cursor step tied to one applied cut. A
/// longer backlog continues on the next cycle from the saved cursor.
const MAX_CUTS_PER_RUN: usize = 200;

#[derive(Debug, PartialEq, Eq)]
enum Failure {
    /// The server has no exact deletion, or has it switched off.
    Unsupported,
    /// Another computer in Device sync runs an app without exact deletion.
    DeviceUnsupported,
    /// Anything else. The cut may already be accepted by the server.
    Unconfirmed,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Request {
    scope: BoundedDeliveryScope,
    url: String,
    bearer_token: String,
    apikey: String,
    cloud_device: Value,
}

fn endpoint(url: &str) -> Result<Url> {
    validate_sync_url(url).map_err(|_| Failure::Unconfirmed)?;
    let url = Url::parse(url).map_err(|_| Failure::Unconfirmed)?;
    if url.path() != "/functions/v1/sync-activity"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(Failure::Unconfirmed);
    }
    Ok(url)
}

/// A server from before exact deletion lists the actions it knows.
fn refusal(status: u16, body: &Value) -> Failure {
    match (status, body["code"].as_str(), body["error"].as_str()) {
        (404, Some("bounded_history_unavailable"), _) => Failure::Unsupported,
        (400, None, Some(error)) if error.starts_with("action must be one of ") => {
            Failure::Unsupported
        }
        (409, Some("bounded_history_device_unsupported"), _) => Failure::DeviceUnsupported,
        _ => Failure::Unconfirmed,
    }
}

struct Transport<'a> {
    app: &'a AppHandle,
    request: Request,
    url: Url,
    client: Client,
}

impl<'a> Transport<'a> {
    fn new(app: &'a AppHandle, request: Value) -> Result<Self> {
        let request: Request =
            serde_json::from_value(request).map_err(|_| Failure::Unconfirmed)?;
        let url = endpoint(&request.url)?;
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(60))
            .build()
            .map_err(|_| Failure::Unconfirmed)?;
        if request.scope.generation == 0
            || request.bearer_token.is_empty()
            || request.apikey.is_empty()
        {
            return Err(Failure::Unconfirmed);
        }
        Ok(Self {
            app,
            request,
            url,
            client,
        })
    }

    fn checkpoint(&self, mut payload: Value) -> Result<Value> {
        payload["scope"] = json!(self.request.scope);
        self.app
            .state::<TrackerController>()
            .bounded_sync_checkpoint(self.app, payload)
            .map_err(|_| Failure::Unconfirmed)
    }

    fn post(&self, action: &str, mut payload: Value) -> Result<Value> {
        // Reject stale local account/installation/generation before even submitting.
        self.checkpoint(json!({"operation":"load"}))?;
        let scope = &self.request.scope;
        payload["action"] = json!(action);
        payload["accountId"] = json!(scope.account);
        payload["expectedDeviceId"] = json!(scope.device);
        payload["syncGeneration"] = json!(scope.generation);
        payload["cloudDevice"] = self.request.cloud_device.clone();
        payload["trialActivation"] = json!("explicit-v1");
        let response = self
            .client
            .post(self.url.clone())
            .bearer_auth(&self.request.bearer_token)
            .header("apikey", &self.request.apikey)
            .json(&payload)
            .send()
            .map_err(|_| Failure::Unconfirmed)?;
        let status = response.status();
        let mut bytes = Vec::new();
        response
            .take(MAX_REPLY_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| Failure::Unconfirmed)?;
        if bytes.len() as u64 > MAX_REPLY_BYTES {
            return Err(Failure::Unconfirmed);
        }
        let envelope: Value = serde_json::from_slice(&bytes).unwrap_or_default();
        if !status.is_success() {
            return Err(refusal(status.as_u16(), &envelope));
        }
        if envelope["accountId"] != json!(scope.account)
            || envelope["deviceId"] != json!(scope.device)
            || envelope["syncGeneration"] != scope.generation
            || !envelope["result"].is_object()
        {
            return Err(Failure::Unconfirmed);
        }
        Ok(envelope["result"].clone())
    }

    /// Asking for cuts also tells the server that this computer applies them.
    fn receive(&self, expected_cut: Option<Uuid>) -> Result<bool> {
        let initial = self.checkpoint(json!({"operation":"load"}))?;
        let mut after = cursor(initial.get("cutCursor"))?;
        let mut found_expected = expected_cut.is_none();
        let mut changed = false;
        for _ in 0..MAX_CUTS_PER_RUN {
            let page = self.post("bounded-cut-pull", json!({"cursor":after,"limit":1}))?;
            if page["syncGeneration"] != self.request.scope.generation {
                return Err(Failure::Unconfirmed);
            }
            let rows = page["rows"].as_array().ok_or(Failure::Unconfirmed)?;
            let more = page["hasMore"].as_bool().ok_or(Failure::Unconfirmed)?;
            let next = cursor(page.get("nextCursor"))?;
            let row = match rows.as_slice() {
                [] if !more && next.is_none() => break,
                [row] if next.is_some() && next != after => row,
                _ => return Err(Failure::Unconfirmed),
            };
            let uid = uuid(&row["deletion_uid"])?;
            let start = time(&row["start_at"])?;
            let end = time(&row["end_at"])?;
            let staged = self.checkpoint(json!({"operation":"stage-cut", "expected":after,
                "delivery":{"uid":uid,"start":row["start_at"],"end":row["end_at"],"cursor":next}}))?;
            let scope = &self.request.scope;
            self.app
                .state::<ScreenContextAccount>()
                .runtime
                .apply_bounded_sync_cut(
                    self.app,
                    BoundedDeliveryScope {
                        account: scope.account,
                        device: scope.device,
                        generation: scope.generation,
                    },
                    uuid(&staged["receiptUid"])?,
                    start.timestamp_millis(),
                    end.timestamp_millis(),
                )
                .map_err(|_| Failure::Unconfirmed)?;
            let finished = self.checkpoint(json!({"operation":"finish-cut","uid":uid}))?;
            if cursor(finished.get("cursor"))? != next {
                return Err(Failure::Unconfirmed);
            }
            found_expected |= expected_cut == Some(uid);
            changed = true;
            after = next;
            if !more {
                break;
            }
        }
        if !found_expected {
            return Err(Failure::Unconfirmed);
        }
        Ok(changed)
    }
}

fn cursor(value: Option<&Value>) -> Result<Option<String>> {
    match value {
        Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if !s.is_empty() && s.len() <= 128 => Ok(Some(s.clone())),
        _ => Err(Failure::Unconfirmed),
    }
}
fn uuid(value: &Value) -> Result<Uuid> {
    value
        .as_str()
        .and_then(|s| Uuid::parse_str(s).ok())
        .ok_or(Failure::Unconfirmed)
}
fn time(value: &Value) -> Result<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value.as_str().ok_or(Failure::Unconfirmed)?)
        .map(|t| t.with_timezone(&Utc))
        .map_err(|_| Failure::Unconfirmed)
}

/// Apply every cut this computer has not applied yet.
pub(super) fn receive(
    app: &AppHandle,
    request: Value,
) -> std::result::Result<Received, &'static str> {
    let _serial = SYNC.lock().map_err(|_| UNAVAILABLE)?;
    match Transport::new(app, request).and_then(|transport| transport.receive(None)) {
        Ok(true) => Ok(Received::Changed),
        Ok(false) => Ok(Received::Unchanged),
        Err(Failure::Unsupported) => Ok(Received::Unsupported),
        Err(_) => Err(UNAVAILABLE),
    }
}

/// Submit the frozen window, then apply it here from the server's own list so
/// that a lost reply still converges on the next sync.
pub(super) fn delete(
    app: &AppHandle,
    request: Value,
    selection: Selection,
) -> std::result::Result<Outcome, &'static str> {
    let _serial = SYNC.lock().map_err(|_| UNAVAILABLE)?;
    match submit(app, request, selection) {
        Ok(()) => Ok(Outcome::Deleted),
        Err(Failure::Unsupported) => Ok(Outcome::Unsupported),
        Err(Failure::DeviceUnsupported) => Ok(Outcome::DeviceUnsupported),
        Err(Failure::Unconfirmed) => Err(UNAVAILABLE),
    }
}

fn submit(app: &AppHandle, request: Value, selection: Selection) -> Result<()> {
    let transport = Transport::new(app, request)?;
    // The server refuses a cut until every computer, this one included, has
    // declared support by asking for cuts with its current app version.
    transport.receive(None)?;
    let start = super::wire(&selection.start);
    let end = super::wire(&selection.end);
    let receipt = transport.post(
        "bounded-cut-apply",
        json!({"requestUid":selection.id,"start":start,"end":end}),
    )?;
    let applied = || -> Result<()> {
        if uuid(&receipt["deletion_uid"])? != selection.id
            || uuid(&receipt["device_id"])? != transport.request.scope.device
            || time(&receipt["start_at"])? != selection.start
            || time(&receipt["end_at"])? != selection.end
        {
            return Err(Failure::Unconfirmed);
        }
        transport.receive(Some(selection.id)).map(|_| ())
    };
    // Accepted by the server: never report this as a refusal.
    applied().map_err(|_| Failure::Unconfirmed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoint_is_the_sync_function_on_an_allowed_origin() {
        for good in [
            "https://abc.supabase.co/functions/v1/sync-activity",
            "http://127.0.0.1:55321/functions/v1/sync-activity",
        ] {
            assert_eq!(endpoint(good).unwrap().as_str(), good);
        }
        for bad in [
            "https://example.com/functions/v1/sync-activity",
            "http://abc.supabase.co/functions/v1/sync-activity",
            "https://abc.supabase.co/functions/v1/another",
            "https://abc.supabase.co/functions/v1/sync-activity?q=x",
            "https://a@abc.supabase.co/functions/v1/sync-activity",
        ] {
            assert!(endpoint(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn only_explicit_replies_count_as_a_refusal_without_changes() {
        let off = json!({"error":"Bounded history sync is unavailable.","code":"bounded_history_unavailable"});
        assert_eq!(refusal(404, &off), Failure::Unsupported);
        let old = json!({"error":"action must be one of push, pull, purge"});
        assert_eq!(refusal(400, &old), Failure::Unsupported);
        let peer = json!({"error":"x","code":"bounded_history_device_unsupported"});
        assert_eq!(refusal(409, &peer), Failure::DeviceUnsupported);
        for (status, body) in [
            (404, json!({"error":"Function not found"})),
            (400, json!({"error":"Invalid bounded history sync request."})),
            (409, json!({"error":"x","code":"sync_generation_mismatch"})),
            (500, off),
            (502, Value::Null),
        ] {
            assert_eq!(refusal(status, &body), Failure::Unconfirmed, "{status}");
        }
    }
}
