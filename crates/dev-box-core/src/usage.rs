use std::collections::BTreeMap;

use crate::types::{MeterView, ProviderSubscription, ProxyUsageResponse, UsageSummaryResponse};

#[cfg(test)]
use crate::types::UsageMeter;

pub fn display_provider(provider: &str) -> String {
    match provider {
        "claude" => "Claude".into(),
        "codex" => "Codex".into(),
        other => other.to_string(),
    }
}

pub fn remaining_from_used(used_percent: f64) -> f64 {
    let remaining = (100.0 - used_percent).max(0.0);
    (remaining * 10.0).round() / 10.0
}

pub fn group_usage_summary(summary: &UsageSummaryResponse) -> Vec<ProviderSubscription> {
    group_meters(summary.meters.iter().map(|meter| {
        (
            meter.provider.clone(),
            MeterView {
                meter_id: meter.meter_id.clone(),
                kind: meter.kind.clone(),
                label: meter.label.clone(),
                used_percent: meter.used_percent,
                remaining_percent: meter.remaining_percent,
                resets_at: meter.resets_at.clone(),
            },
        )
    }))
}

pub fn subscriptions_from_proxy(usage: &ProxyUsageResponse) -> Vec<ProviderSubscription> {
    usage
        .accounts
        .iter()
        .map(|account| {
            let meters: Vec<MeterView> = account
                .windows
                .iter()
                .map(|window| MeterView {
                    meter_id: window.id.clone(),
                    kind: window.kind.clone(),
                    label: window.label.clone(),
                    used_percent: window.used_percent,
                    remaining_percent: remaining_from_used(window.used_percent),
                    resets_at: window.resets_at.clone(),
                })
                .collect();
            locked_subscription(account.id.clone(), account.label.clone(), meters)
        })
        .collect()
}

fn group_meters(meters: impl Iterator<Item = (String, MeterView)>) -> Vec<ProviderSubscription> {
    let mut grouped: BTreeMap<String, Vec<MeterView>> = BTreeMap::new();
    for (provider, meter) in meters {
        grouped.entry(provider).or_default().push(meter);
    }
    grouped
        .into_iter()
        .map(|(provider, meters)| {
            let label = display_provider(&provider);
            locked_subscription(provider, label, meters)
        })
        .collect()
}

fn locked_subscription(
    provider: String,
    label: String,
    meters: Vec<MeterView>,
) -> ProviderSubscription {
    let remaining_percent = meters
        .iter()
        .map(|meter| meter.remaining_percent)
        .fold(100.0_f64, f64::min);
    ProviderSubscription {
        provider,
        label,
        locked: true,
        default_subscription: true,
        remaining_percent: if meters.is_empty() {
            0.0
        } else {
            remaining_percent
        },
        meters,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_each_provider_as_one_locked_default_subscription() {
        let summary = UsageSummaryResponse {
            meters: vec![
                UsageMeter {
                    provider: "claude".into(),
                    meter_id: "claude-monthly".into(),
                    kind: "monthly".into(),
                    label: "Monthly".into(),
                    used_percent: 25.0,
                    remaining_percent: 75.0,
                    resets_at: None,
                },
                UsageMeter {
                    provider: "claude".into(),
                    meter_id: "claude-weekly".into(),
                    kind: "weekly".into(),
                    label: "Weekly".into(),
                    used_percent: 40.0,
                    remaining_percent: 60.0,
                    resets_at: None,
                },
                UsageMeter {
                    provider: "codex".into(),
                    meter_id: "codex-monthly".into(),
                    kind: "monthly".into(),
                    label: "Monthly".into(),
                    used_percent: 10.0,
                    remaining_percent: 90.0,
                    resets_at: None,
                },
            ],
        };
        let subscriptions = group_usage_summary(&summary);
        assert_eq!(subscriptions.len(), 2);
        assert_eq!(subscriptions[0].provider, "claude");
        assert!(subscriptions[0].locked);
        assert!(subscriptions[0].default_subscription);
        assert_eq!(subscriptions[0].meters.len(), 2);
        assert_eq!(subscriptions[0].remaining_percent, 60.0);
        assert_eq!(subscriptions[1].provider, "codex");
        assert_eq!(subscriptions[1].remaining_percent, 90.0);
    }

    #[test]
    fn proxy_accounts_become_locked_subscriptions_with_remaining_percent() {
        let usage: ProxyUsageResponse = serde_json::from_str(
            r#"{
              "version": 1,
              "accounts": [
                {
                  "id": "claude",
                  "label": "Claude",
                  "providerInstanceId": "devspace-claude",
                  "windows": [
                    {"id":"claude-monthly","kind":"monthly","label":"Monthly","usedPercent":12.5}
                  ]
                }
              ]
            }"#,
        )
        .unwrap();
        let subscriptions = subscriptions_from_proxy(&usage);
        assert_eq!(subscriptions.len(), 1);
        assert!(subscriptions[0].locked);
        assert_eq!(subscriptions[0].remaining_percent, 87.5);
        assert_eq!(subscriptions[0].meters[0].remaining_percent, 87.5);
    }
}
