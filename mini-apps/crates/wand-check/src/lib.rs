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
        use std::{collections::BTreeMap, fs, path::Path};

        let mut cases: BTreeMap<String, String> = serde_json::from_str(include_str!(
            "../../../packages/wand/test/profile-cases.json"
        ))
        .unwrap();
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/wand/fixtures");
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().is_none_or(|ext| ext != "json") {
                continue;
            }
            let file = path.file_name().unwrap().to_str().unwrap();
            let expected = cases
                .remove(file)
                .unwrap_or_else(|| panic!("Unregistered fixture {file}"));
            let fixture: Value = serde_json::from_slice(&fs::read(&path).unwrap())
                .unwrap_or_else(|error| panic!("{file} {error}"));
            let (structural, error) = match expected.as_str() {
                "accept" => (true, None),
                "empty-entries" => (false, Some("invalid structure")),
                "unknown-view" => (true, Some("unknown view")),
                "invalid-resume" => (true, Some("for resume")),
                _ => panic!("Unknown expectation for {file}"),
            };
            assert_eq!(SCHEMA.is_valid(&fixture), structural, "{file}");
            let result = validate(&fixture);
            match error {
                Some(message) => assert!(
                    result.as_ref().is_err_and(|error| error.contains(message)),
                    "{file} expected {expected}, got {result:?}"
                ),
                None => assert!(result.is_ok(), "{file} {result:?}"),
            }
        }
        assert!(cases.is_empty(), "Missing profile fixtures {cases:?}");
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
