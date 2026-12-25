use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum StepStatus {
    Start,
    Skip,
    Done,
    DryRun,
    Error,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ProgressEvent {
    pub host: String,
    pub host_index: usize,
    pub host_count: usize,
    pub step: String,
    pub status: StepStatus,
    pub detail: String,
}

pub trait ProgressSink {
    fn emit(&mut self, event: ProgressEvent);
}

#[derive(Default)]
pub struct CollectingProgress {
    pub events: Vec<ProgressEvent>,
}

impl ProgressSink for CollectingProgress {
    fn emit(&mut self, event: ProgressEvent) {
        self.events.push(event);
    }
}

pub struct PrintingProgress;

impl ProgressSink for PrintingProgress {
    fn emit(&mut self, event: ProgressEvent) {
        println!(
            "[{}/{} {}] {}: {:?} {}",
            event.host_index, event.host_count, event.host, event.step, event.status, event.detail
        );
    }
}
