//! Built-in runtime module lifecycle registry (setup in order, shutdown in LIFO order).
//!
//! Inspired by reversible-effect lifecycle composition: every stateful subsystem
//! registers once in `lib.rs` so startup recovery and graceful teardown stay centralized
//! and predictable as new subsystems are added.

use std::sync::Mutex;

use tauri::{AppHandle, Manager};

use crate::{footprint_hub, lcsc, resource_update};

pub trait RuntimeModule: Send + Sync {
    fn name(&self) -> &'static str;

    fn on_setup(&self, _app: &AppHandle) -> Result<(), String> {
        Ok(())
    }

    fn on_shutdown(&self, _app: &AppHandle) {}
}

#[derive(Default)]
pub struct RuntimeRegistry {
    modules: Mutex<Vec<Box<dyn RuntimeModule>>>,
}

impl RuntimeRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&self, module: impl RuntimeModule + 'static) {
        if let Ok(mut guard) = self.modules.lock() {
            guard.push(Box::new(module));
        }
    }

    pub fn setup_all(&self, app: &AppHandle) {
        if let Ok(guard) = self.modules.lock() {
            for module in guard.iter() {
                if let Err(err) = module.on_setup(app) {
                    log::error!(
                        "[runtime] module '{}' setup failed: {}",
                        module.name(),
                        err
                    );
                }
            }
        }
    }

    pub fn shutdown_all(&self, app: &AppHandle) {
        if let Ok(guard) = self.modules.lock() {
            for module in guard.iter().rev() {
                log::info!("[runtime] shutting down module '{}'", module.name());
                module.on_shutdown(app);
            }
        }
    }
}

pub struct AllegroUiGuardModule;

impl RuntimeModule for AllegroUiGuardModule {
    fn name(&self) -> &'static str {
        "allegro-ui-guard"
    }

    fn on_setup(&self, _app: &AppHandle) -> Result<(), String> {
        lcsc::allegro_builder::recover_pending_allegro_ui_state();
        Ok(())
    }
}

pub struct ResourceUpdateModule;

impl RuntimeModule for ResourceUpdateModule {
    fn name(&self) -> &'static str {
        "resource-update"
    }

    fn on_setup(&self, app: &AppHandle) -> Result<(), String> {
        let manager = app.state::<resource_update::ResourceUpdateManager>();
        manager.initialize(app);
        Ok(())
    }
}

pub struct FootprintHubModule;

impl RuntimeModule for FootprintHubModule {
    fn name(&self) -> &'static str {
        "footprint-hub"
    }

    fn on_shutdown(&self, app: &AppHandle) {
        app.state::<footprint_hub::FootprintHubState>()
            .shutdown_worker_sync();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct RecordingModule {
        label: &'static str,
    }

    impl RuntimeModule for RecordingModule {
        fn name(&self) -> &'static str {
            self.label
        }
    }

    #[test]
    fn registry_records_registration_and_reverse_order() {
        let registry = RuntimeRegistry::new();
        registry.register(RecordingModule { label: "first" });
        registry.register(RecordingModule { label: "second" });
        registry.register(RecordingModule { label: "third" });

        let guard = registry.modules.lock().unwrap();
        let forward: Vec<&str> = guard.iter().map(|m| m.name()).collect();
        let reverse: Vec<&str> = guard.iter().rev().map(|m| m.name()).collect();
        assert_eq!(forward, vec!["first", "second", "third"]);
        assert_eq!(reverse, vec!["third", "second", "first"]);
    }
}
