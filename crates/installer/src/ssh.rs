use crate::InstallerError;
use std::collections::HashMap;
use std::process::Command;

#[derive(Debug, Clone)]
pub struct Host {
    pub name: String,
    pub address: String,
    pub user: String,
    pub port: u16,
    pub identity_file: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommandOutput {
    pub status: i32,
    pub stdout: String,
    pub stderr: String,
}

impl CommandOutput {
    pub fn success(stdout: impl Into<String>) -> Self {
        Self {
            status: 0,
            stdout: stdout.into(),
            stderr: String::new(),
        }
    }

    pub fn ok(&self) -> bool {
        self.status == 0
    }
}

pub trait RemoteExec {
    fn run(&mut self, host: &Host, command: &str) -> Result<CommandOutput, InstallerError>;
}

pub struct OpenSsh;

impl RemoteExec for OpenSsh {
    fn run(&mut self, host: &Host, command: &str) -> Result<CommandOutput, InstallerError> {
        let mut cmd = Command::new("ssh");
        cmd.args([
            "-p",
            &host.port.to_string(),
            "-o",
            "BatchMode=yes",
            "-o",
            "StrictHostKeyChecking=accept-new",
        ]);
        if let Some(identity) = &host.identity_file {
            cmd.args(["-i", identity]);
        }
        cmd.arg(format!("{}@{}", host.user, host.address));
        cmd.arg(command);
        let output = cmd
            .output()
            .map_err(|err| InstallerError::Message(format!("ssh failed: {err}")))?;
        Ok(CommandOutput {
            status: output.status.code().unwrap_or(1),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    }
}

#[derive(Default)]
pub struct MockSsh {
    pub commands: Vec<(String, String)>,
    replies: HashMap<String, CommandOutput>,
    default_ok: bool,
}

impl MockSsh {
    pub fn new() -> Self {
        Self {
            commands: Vec::new(),
            replies: HashMap::new(),
            default_ok: true,
        }
    }

    pub fn reply(&mut self, command_contains: impl Into<String>, output: CommandOutput) {
        self.replies.insert(command_contains.into(), output);
    }
}

impl RemoteExec for MockSsh {
    fn run(&mut self, host: &Host, command: &str) -> Result<CommandOutput, InstallerError> {
        self.commands.push((host.name.clone(), command.to_string()));
        for (needle, output) in &self.replies {
            if command.contains(needle) {
                return Ok(output.clone());
            }
        }
        if self.default_ok {
            Ok(CommandOutput::success(""))
        } else {
            Ok(CommandOutput {
                status: 1,
                stdout: String::new(),
                stderr: "mock failure".into(),
            })
        }
    }
}
