use devspace_node_agent::logs::LogQuery;
use devspace_node_agent::{agent_name, collect_metrics, run_agent, LogStore};

#[tokio::main]
async fn main() {
    let mut args = std::env::args().skip(1);
    match args.next().as_deref() {
        Some("metrics") => {
            let (_, times) = collect_metrics(None);
            std::thread::sleep(std::time::Duration::from_millis(200));
            let (metrics, _) = collect_metrics(Some(times));
            println!(
                "{}",
                serde_json::to_string_pretty(&metrics).unwrap_or_else(|_| "{}".into())
            );
        }
        Some("logs") => {
            let mut query = String::new();
            let mut limit = 50;
            while let Some(arg) = args.next() {
                match arg.as_str() {
                    "--query" => query = args.next().unwrap_or_default(),
                    "--limit" => {
                        limit = args
                            .next()
                            .and_then(|value| value.parse().ok())
                            .unwrap_or(50);
                    }
                    _ => {}
                }
            }
            let store = LogStore::default();
            for path in devspace_node_agent::logs::default_log_paths() {
                devspace_node_agent::logs::read_existing_tail(&path, &store, 500);
            }
            let lines = store.query(&LogQuery {
                contains: if query.is_empty() { None } else { Some(query) },
                limit,
                ..LogQuery::default()
            });
            println!(
                "{}",
                serde_json::to_string_pretty(&lines).unwrap_or_else(|_| "[]".into())
            );
        }
        Some("help") | Some("--help") => {
            println!("{} — metrics | logs | (default: run agent)", agent_name());
        }
        _ => {
            if let Err(err) = run_agent().await {
                eprintln!("{err}");
                std::process::exit(1);
            }
        }
    }
}
