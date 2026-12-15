//! The runtime reads a subset of the open profile after independent validation.
//! Keep the original JSON intact for hosts that read the full manifest.
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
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
    // Derived from the validated descriptor. This affects result size only.
    #[serde(skip)]
    view_read: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Approval {
    None,
    Required,
}

#[derive(Clone, Serialize)]
pub struct Actor {
    pub id: String,
    pub permissions: Vec<String>,
}

#[derive(Debug)]
pub enum Rejection {
    UnknownTool,
    Denied(&'static str),
}

/// The worker only accepts a call checked against the named action's policy.
/// The app still validates the arguments and enforces resource ownership.
#[derive(Serialize)]
pub struct Invocation<'a> {
    name: &'a str,
    actor: &'a Actor,
    args: Map<String, Value>,
    #[serde(skip)]
    pub view_read: bool,
}

impl<'a> Invocation<'a> {
    pub fn authorize(
        access: &BTreeMap<String, Access>,
        name: &'a str,
        actor: &'a Actor,
        args: Map<String, Value>,
    ) -> Result<Self, Rejection> {
        let rule = access.get(name).ok_or(Rejection::UnknownTool)?;
        if !actor.permissions.contains(&rule.permission) {
            return Err(Rejection::Denied(
                "You are not authorized to perform this action.",
            ));
        }
        if !matches!(rule.approval, Approval::None) {
            return Err(Rejection::Denied("This action requires verified approval."));
        }
        Ok(Self {
            name,
            actor,
            args,
            view_read: rule.view_read,
        })
    }
}

#[derive(Deserialize, Debug)]
#[serde(untagged, deny_unknown_fields)]
pub enum Outcome {
    Success {
        data: Map<String, Value>,
        text: String,
    },
    Rejected {
        error: String,
    },
}

impl Descriptor {
    pub fn validate(&self) -> Result<Profile> {
        wand_check::validate(&self.profile).map_err(anyhow::Error::msg)?;
        let mut profile: Profile = serde_json::from_value(self.profile.clone())?;
        ensure!(
            profile.actions.keys().eq(self.visibility.keys()),
            "Tool visibility must match the action names"
        );
        for (name, action) in &mut profile.actions {
            action.access.view_read = matches!(action.effect, Effect::Read)
                && matches!(self.visibility[name], Visibility::App);
        }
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
        let rules = BTreeMap::from([("submit".into(), access)]);
        assert!(matches!(
            Invocation::authorize(&rules, "submit", &actor, Map::new()),
            Err(Rejection::Denied(message)) if message.contains("approval")
        ));
    }

    #[test]
    fn a_call_uses_the_named_permission_and_keeps_tool_arguments_separate_from_identity() {
        let actor = Actor {
            id: "reader".into(),
            permissions: vec!["read".into()],
        };
        let rules = serde_json::from_value(json!({
            "open": {"permission":"read","approval":"none"},
            "edit": {"permission":"write","approval":"none"}
        }))
        .unwrap();
        let args = Map::from_iter([("actor".into(), json!("other"))]);
        let call = |name| Invocation::authorize(&rules, name, &actor, args.clone());
        assert!(matches!(call("missing"), Err(Rejection::UnknownTool)));
        assert!(matches!(call("edit"), Err(Rejection::Denied(_))));
        assert_eq!(
            serde_json::to_value(call("open").unwrap()).unwrap(),
            json!({"name":"open", "actor":{"id":"reader","permissions":["read"]}, "args":args})
        );
    }

    #[test]
    fn only_view_reads_get_the_larger_result_budget() {
        let mut profile: Value =
            serde_json::from_str(include_str!("../../../packages/wand/fixtures/valid.json"))
                .unwrap();
        let read = profile["actions"]["open"].clone();
        profile["actions"]["load"] = read.clone();
        profile["actions"]["save"] = read;
        profile["actions"]["save"]["effect"] = json!("write");
        profile["entries"]["pickup"]["actions"] = json!(["open", "load", "save"]);
        let app = Descriptor {
            profile,
            instructions: None,
            visibility: BTreeMap::from([
                ("open".into(), Visibility::Both),
                ("load".into(), Visibility::App),
                ("save".into(), Visibility::App),
            ]),
        };
        let rules = app
            .validate()
            .unwrap()
            .actions
            .into_iter()
            .map(|(name, action)| (name, action.access))
            .collect();
        let actor = Actor {
            id: "reader".into(),
            permissions: vec!["pickup:read".into()],
        };
        for name in ["open", "load", "save"] {
            let args = Map::from_iter([("view_read".into(), json!(true))]);
            let call = Invocation::authorize(&rules, name, &actor, args).unwrap();
            assert_eq!(call.view_read, name == "load");
        }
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
