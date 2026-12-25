use devspace_installer::{
    default_images, install_cluster, installer_name, parse_hosts, plan_json, InstallOptions,
    InstallPlan, OpenSsh, PrintingProgress,
};

fn usage() {
    eprintln!(
        "{} install --hosts pc-1=10.0.0.11,pc-2=10.0.0.12 [--user ubuntu] [--port 22] [--identity ~/.ssh/id_ed25519] [--dry-run]",
        installer_name()
    );
}

fn main() {
    let mut args = std::env::args().skip(1);
    let command = args.next().unwrap_or_else(|| "help".into());
    if command == "help" || command == "--help" {
        usage();
        return;
    }
    if command != "install" && command != "plan" {
        usage();
        std::process::exit(2);
    }
    let mut hosts_spec = String::new();
    let mut user = "ubuntu".to_string();
    let mut port = 22_u16;
    let mut identity = None;
    let mut dry_run = command == "plan";
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--hosts" => hosts_spec = args.next().unwrap_or_default(),
            "--user" => user = args.next().unwrap_or(user),
            "--port" => {
                port = args
                    .next()
                    .and_then(|value| value.parse().ok())
                    .unwrap_or(22)
            }
            "--identity" => identity = args.next(),
            "--dry-run" => dry_run = true,
            other => {
                eprintln!("unknown argument {other}");
                std::process::exit(2);
            }
        }
    }
    let hosts = parse_hosts(&hosts_spec, &user, port, identity);
    if hosts.is_empty() {
        eprintln!("at least one host is required");
        std::process::exit(2);
    }
    let plan = InstallPlan::from_hosts(hosts.clone(), default_images());
    if command == "plan" {
        println!("{}", plan_json(&plan).unwrap_or_else(|_| "{}".into()));
        if !dry_run {
            return;
        }
    }
    let mut progress = PrintingProgress;
    let options = InstallOptions { dry_run };
    let mut ssh = OpenSsh;
    if let Err(err) = install_cluster(&plan, &hosts, &mut ssh, &mut progress, &options) {
        eprintln!("{err}");
        std::process::exit(1);
    }
}
