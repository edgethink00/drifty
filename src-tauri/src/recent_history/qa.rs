//! Isolated QA transport. The webview supplies session/installation identity,
//! never cut geometry, a receipt, a checkpoint, or material to write locally.
use std::{io::Read, sync::Mutex, time::Duration};

use chrono::{DateTime, Utc};
use reqwest::{blocking::Client, Url};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use super::{Selection, UNAVAILABLE};
use crate::{
    commands::ScreenContextAccount,
    tracker::{mutation::BoundedDeliveryScope, TrackerController},
};

type Result<T> = std::result::Result<T, &'static str>;
static SYNC: Mutex<()> = Mutex::new(());
const MAX_PAGE_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Request {
    scope: BoundedDeliveryScope,
    origin: String,
    bearer: String,
    apikey: String,
    cloud_device: Value,
}

fn endpoint(requested: &str, configured: &str) -> Result<Url> {
    let requested = Url::parse(requested).map_err(|_| UNAVAILABLE)?;
    let configured = Url::parse(configured).map_err(|_| UNAVAILABLE)?;
    if requested != configured
        || !matches!(configured.scheme(), "http" | "https")
        || !matches!(configured.host_str(), Some("127.0.0.1" | "[::1]"))
        || !configured.username().is_empty()
        || configured.password().is_some()
        || configured.path() != "/"
        || configured.query().is_some()
        || configured.fragment().is_some()
    {
        return Err(UNAVAILABLE);
    }
    configured
        .join("functions/v1/sync-activity")
        .map_err(|_| UNAVAILABLE)
}

struct Transport<'a> {
    app: &'a AppHandle,
    request: Request,
    url: Url,
    client: Client,
}

impl<'a> Transport<'a> {
    fn new(app: &'a AppHandle, request: Value) -> Result<Self> {
        let request: Request = serde_json::from_value(request).map_err(|_| UNAVAILABLE)?;
        let configured =
            std::env::var("DRIFTY_BOUNDED_HISTORY_QA_ORIGIN").map_err(|_| UNAVAILABLE)?;
        let url = endpoint(&request.origin, &configured)?;
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|_| UNAVAILABLE)?;
        if request.scope.generation == 0 || request.bearer.is_empty() || request.apikey.is_empty() {
            return Err(UNAVAILABLE);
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
            .map_err(|_| UNAVAILABLE)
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
            .bearer_auth(&self.request.bearer)
            .header("apikey", &self.request.apikey)
            .json(&payload)
            .send()
            .map_err(|_| UNAVAILABLE)?;
        if !response.status().is_success() {
            return Err(UNAVAILABLE);
        }
        let mut bytes = Vec::new();
        response
            .take(MAX_PAGE_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| UNAVAILABLE)?;
        if bytes.len() as u64 > MAX_PAGE_BYTES {
            return Err(UNAVAILABLE);
        }
        let envelope: Value = serde_json::from_slice(&bytes).map_err(|_| UNAVAILABLE)?;
        if envelope["accountId"] != json!(scope.account)
            || envelope["deviceId"] != json!(scope.device)
            || envelope["syncGeneration"] != scope.generation
            || !envelope["result"].is_object()
        {
            return Err(UNAVAILABLE);
        }
        Ok(envelope["result"].clone())
    }

    fn receive(&self, expected_cut: Option<Uuid>) -> Result<bool> {
        let initial = self.checkpoint(json!({"operation":"load"}))?;
        let mut cut = cursor(initial.get("cutCursor"))?;
        let mut repair = cursor(initial.get("repairCursor"))?;
        let mut found_expected = expected_cut.is_none();
        let mut changed = false;
        for (kind, after) in [("cut", &mut cut), ("repair", &mut repair)] {
            for round in 0..100 {
                let page = self.post(
                    &format!("bounded-{kind}-pull"),
                    json!({"cursor":after,"limit":1}),
                )?;
                if page["syncGeneration"] != self.request.scope.generation {
                    return Err(UNAVAILABLE);
                }
                let rows = page["rows"].as_array().ok_or(UNAVAILABLE)?;
                let more = page["hasMore"].as_bool().ok_or(UNAVAILABLE)?;
                let next = cursor(page.get("nextCursor"))?;
                let row = match rows.as_slice() {
                    [] if !more && next.is_none() => break,
                    [row] if next.is_some() && next != *after => row,
                    _ => return Err(UNAVAILABLE),
                };
                if kind == "cut" {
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
                        .map_err(|_| UNAVAILABLE)?;
                    let finished = self.checkpoint(json!({"operation":"finish-cut","uid":uid}))?;
                    if cursor(finished.get("cursor"))? != next {
                        return Err(UNAVAILABLE);
                    }
                    found_expected |= expected_cut == Some(uid);
                } else {
                    let head = &page["cutHead"];
                    let current = self.checkpoint(json!({"operation":"load"}))?;
                    if !head.is_object()
                        || cursor(head.get("cursor"))? != cursor(current.get("cutCursor"))?
                    {
                        return Err(UNAVAILABLE);
                    }
                    self.checkpoint(json!({"operation":"stage-repair","expected":after,"event":row,"cutHead":head}))?;
                    let done = self.checkpoint(
                        json!({"operation":"commit-repair","event":row,"cutHead":head}),
                    )?;
                    if cursor(done.get("cursor"))? != next {
                        return Err(UNAVAILABLE);
                    }
                }
                changed = true;
                *after = next;
                if !more {
                    break;
                }
                if round == 99 {
                    return Err(UNAVAILABLE);
                }
            }
        }
        if !found_expected {
            return Err(UNAVAILABLE);
        }
        Ok(changed)
    }
}

fn cursor(value: Option<&Value>) -> Result<Option<String>> {
    match value {
        Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if !s.is_empty() && s.len() <= 128 => Ok(Some(s.clone())),
        _ => Err(UNAVAILABLE),
    }
}
fn uuid(value: &Value) -> Result<Uuid> {
    value
        .as_str()
        .and_then(|s| Uuid::parse_str(s).ok())
        .ok_or(UNAVAILABLE)
}
fn time(value: &Value) -> Result<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value.as_str().ok_or(UNAVAILABLE)?)
        .map(|t| t.with_timezone(&Utc))
        .map_err(|_| UNAVAILABLE)
}

pub(super) fn run(app: &AppHandle, request: Value, selection: Option<Selection>) -> Result<bool> {
    let _serial = SYNC.lock().map_err(|_| UNAVAILABLE)?;
    let transport = Transport::new(app, request)?;
    let mut expected_cut = None;
    if let Some(selection) = selection {
        let start = selection
            .start
            .to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        let end = selection
            .end
            .to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        let receipt = transport.post(
            "bounded-cut-apply",
            json!({"requestUid":selection.id,"start":start,"end":end}),
        )?;
        if uuid(&receipt["deletion_uid"])? != selection.id
            || uuid(&receipt["device_id"])? != transport.request.scope.device
            || time(&receipt["start_at"])? != selection.start
            || time(&receipt["end_at"])? != selection.end
        {
            return Err(UNAVAILABLE);
        }
        expected_cut = Some(selection.id);
    }
    transport.receive(expected_cut)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoint_requires_explicit_exact_loopback_origin() {
        let origin = "http://127.0.0.1:55321";
        assert_eq!(
            endpoint(origin, origin).unwrap().path(),
            "/functions/v1/sync-activity"
        );
        assert!(endpoint(origin, "http://127.0.0.1:55322").is_err());
        for bad in [
            "https://test.supabase.co",
            "http://localhost:55321",
            "http://127.0.0.1:55321/another",
            "http://127.0.0.1:55321/?q=x",
            "http://a@127.0.0.1:55321",
        ] {
            assert!(endpoint(bad, bad).is_err());
        }
    }
}
