use serde_json::Value;
use std::collections::HashSet;
use std::sync::LazyLock;

static SCHEMA: LazyLock<jsonschema::Validator> = LazyLock::new(|| {
    let schema: Value =
        serde_json::from_str(include_str!("../../../packages/wand/profile.schema.json"))
            .expect("bundled Wand schema is JSON");
    jsonschema::validator_for(&schema).expect("bundled Wand schema is valid")
});

pub fn validate(profile: &Value) -> Result<(), String> {
    SCHEMA.validate(profile).map_err(|error| {
        format!(
            "invalid structure at /{} (schema {})",
            error.instance_path().to_string().trim_start_matches('/'),
            error.schema_path()
        )
    })?;
    let mut launches = HashSet::new();
    let actions = &profile["actions"];
    for (name, entry) in profile["entries"].as_object().expect("validated entries") {
        let view = entry["view"].as_str().expect("validated view");
        if profile["views"].get(view).is_none() {
            return Err(format!("{name}: unknown view"));
        }
        let launch = entry["launch"].as_str().expect("validated launch");
        if !launches.insert(launch) {
            return Err(format!("{name}: duplicate launch action"));
        }
        let allowed = entry["actions"].as_array().expect("validated action names");
        if !allowed.contains(&entry["launch"])
            || allowed
                .iter()
                .any(|key| actions.get(key.as_str().expect("validated key")).is_none())
        {
            return Err(format!("{name}: missing launch or unknown action"));
        }
        let resume = entry["state"]["resume"].as_str().expect("validated resume");
        if !allowed.contains(&entry["state"]["resume"])
            || actions[resume]["effect"] != "read"
            || actions[resume]["approval"] != "none"
        {
            return Err(format!(
                "{name}: expected a declared read action without approval for resume"
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn example() -> Value {
        serde_json::from_str(include_str!("../../../packages/wand/fixtures/valid.json")).unwrap()
    }

    #[test]
    fn published_fixtures_fail_at_the_expected_stage() {
        validate(&example()).unwrap();
        let empty = serde_json::from_str(include_str!(
            "../../../packages/wand/fixtures/invalid-empty-entries.json"
        ))
        .unwrap();
        assert!(
            validate(&empty)
                .unwrap_err()
                .starts_with("invalid structure")
        );
        let unknown = serde_json::from_str(include_str!(
            "../../../packages/wand/fixtures/invalid-view-reference.json"
        ))
        .unwrap();
        assert!(validate(&unknown).unwrap_err().contains("unknown view"));
        let write = serde_json::from_str(include_str!(
            "../../../packages/wand/fixtures/invalid-write-resume.json"
        ))
        .unwrap();
        assert!(SCHEMA.is_valid(&write));
        assert!(validate(&write).unwrap_err().contains("for resume"));
    }

    #[test]
    fn launch_is_unique_and_every_action_must_belong_to_the_entry() {
        let mut app = example();
        app["entries"]["other"] = app["entries"]["pickup"].clone();
        assert!(validate(&app).unwrap_err().contains("duplicate launch"));
        for names in [json!(["other"]), json!(["open", "unknown"])] {
            let mut app = example();
            app["actions"]["other"] = app["actions"]["open"].clone();
            app["entries"]["pickup"]["actions"] = names;
            assert!(validate(&app).unwrap_err().contains("launch or unknown"));
        }
    }

    #[test]
    fn resume_requires_an_allowed_read_without_approval() {
        let mut app = example();
        app["actions"]["resume"] = app["actions"]["open"].clone();
        app["entries"]["pickup"]["state"]["resume"] = json!("resume");
        assert!(validate(&app).is_err());
        app["entries"]["pickup"]["actions"] = json!(["open", "resume"]);
        validate(&app).unwrap();
        for (key, value) in [("effect", "write"), ("approval", "required")] {
            let mut invalid = app.clone();
            invalid["actions"]["resume"][key] = json!(value);
            assert!(validate(&invalid).unwrap_err().contains("resume"));
        }
    }
}
