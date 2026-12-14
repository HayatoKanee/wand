//! The runtime reads a subset of the open profile after independent validation.
//! Keep the original JSON intact for hosts that read the full manifest.
use crate::auth::Actor;
use anyhow::{Result, ensure};
use serde::Deserialize;
use serde_json::{Map, Value};
use std::collections::BTreeMap;

#[derive(Deserialize)]
pub struct Descriptor {
    pub instructions: Option<String>,
    pub profile: Value,
    pub visibility: BTreeMap<String, Visibility>,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Visibility {
    Model,
    App,
    Both,
}

#[derive(Deserialize)]
pub struct Profile {
    pub id: String,
    pub title: String,
    pub version: String,
    pub actions: BTreeMap<String, Action>,
    pub views: BTreeMap<String, View>,
    pub entries: BTreeMap<String, Entry>,
}

#[derive(Deserialize)]
pub struct View {
    pub title: String,
}

#[derive(Deserialize)]
pub struct Entry {
    pub launch: String,
    pub view: String,
    state: SavedState,
}

#[derive(Deserialize)]
struct SavedState {
    resume: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Action {
    pub description: String,
    pub input_schema: Map<String, Value>,
    pub output_schema: Map<String, Value>,
    pub effect: Effect,
    #[serde(flatten)]
    pub access: Access,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Effect {
    Read,
    Write,
}

#[derive(Deserialize)]
pub struct Access {
    permission: String,
    approval: Approval,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Approval {
    None,
    Required,
}

impl Access {
    pub fn authorize(&self, actor: &Actor) -> Result<(), &'static str> {
        if !actor.permissions.contains(&self.permission) {
            return Err("You are not authorized to perform this action.");
        }
        if !matches!(self.approval, Approval::None) {
            return Err("This action requires verified approval.");
        }
        Ok(())
    }
}

impl Descriptor {
    pub fn validate(&self) -> Result<Profile> {
        wand_check::validate(&self.profile).map_err(anyhow::Error::msg)?;
        let profile: Profile = serde_json::from_value(self.profile.clone())?;
        ensure!(
            profile.actions.keys().eq(self.visibility.keys()),
            "Tool visibility must match the action names"
        );
        if let Some(text) = &self.instructions {
            ensure!(
                !text.trim().is_empty() && text.encode_utf16().count() <= 4096,
                "Invalid app instructions"
            );
        }
        for entry in profile.entries.values() {
            for name in [&entry.launch, &entry.state.resume] {
                ensure!(
                    !matches!(self.visibility[name], Visibility::App),
                    "Launch and resume must be visible to the model"
                );
            }
        }
        Ok(profile)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_permission_and_a_visibility_hint_cannot_satisfy_approval() {
        let actor = Actor {
            id: "user".into(),
            permissions: vec!["submit".into()],
        };
        let access: Access = serde_json::from_value(
            json!({"permission":"submit","approval":"required","visibility":"app"}),
        )
        .unwrap();
        assert!(access.authorize(&actor).unwrap_err().contains("approval"));
    }

    #[test]
    fn every_entry_has_a_model_visible_launch_and_resume() {
        let profile: Value =
            serde_json::from_str(include_str!("../../../packages/wand/fixtures/valid.json"))
                .unwrap();
        let mut app = Descriptor {
            profile,
            instructions: None,
            visibility: BTreeMap::new(),
        };
        assert!(app.validate().is_err());
        app.visibility.insert("open".to_owned(), Visibility::App);
        assert!(app.validate().is_err());
        app.visibility.insert("open".to_owned(), Visibility::Both);
        assert!(app.validate().is_ok());
    }
}
