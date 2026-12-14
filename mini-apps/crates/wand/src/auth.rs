use anyhow::{Result, anyhow, ensure};
use axum::http::{HeaderMap, header};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use subtle::ConstantTimeEq;

#[derive(Clone, Serialize)]
pub struct Actor {
    pub id: String,
    pub permissions: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Credential {
    id: String,
    permissions: Vec<String>,
    token: String,
}

pub struct Accounts(Vec<([u8; 32], Actor)>);

fn valid_token(s: &str) -> bool {
    s.len() == 43
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn valid_name(s: &str) -> bool {
    !s.trim().is_empty() && s.encode_utf16().count() <= 120
}

impl Accounts {
    pub fn parse(json: &str) -> Result<Self> {
        // Never echo a rejected credential or the input that failed deserialization.
        let credentials: Vec<Credential> = serde_json::from_str(json)
            .map_err(|_| anyhow!("expected a JSON array of id, token and permissions"))?;
        ensure!(!credentials.is_empty(), "configure at least one account");
        let mut keys = HashSet::new();
        let mut accounts = Vec::new();
        for Credential {
            id,
            token,
            permissions,
        } in credentials
        {
            ensure!(
                valid_name(&id) && permissions.iter().all(|s| valid_name(s)),
                "invalid account or permission"
            );
            ensure!(
                valid_token(&token),
                "expected a 43-character base64url token"
            );
            let hash: [u8; 32] = Sha256::digest(token).into();
            ensure!(keys.insert(hash), "duplicate bearer credential");
            accounts.push((hash, Actor { id, permissions }));
        }
        Ok(Self(accounts))
    }

    pub fn authenticate(&self, headers: &HeaderMap) -> Option<Actor> {
        let mut values = headers.get_all(header::AUTHORIZATION).iter();
        let (kind, token) = values.next()?.to_str().ok()?.split_once(' ')?;
        if values.next().is_some() || !kind.eq_ignore_ascii_case("bearer") || !valid_token(token) {
            return None;
        }
        let hash: [u8; 32] = Sha256::digest(token).into();
        let mut actor = None;
        for (key, candidate) in &self.0 {
            if bool::from(hash.ct_eq(key)) {
                actor = Some(candidate);
            }
        }
        actor.cloned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reject_duplicate_or_ambiguous_credentials() {
        let token = "x".repeat(43);
        let a = json!({"id":"user","token":token,"permissions":["read"]});
        assert!(Accounts::parse(&json!([a, a]).to_string()).is_err());
        assert!(Accounts::parse("[]").is_err());
        assert!(
            Accounts::parse(&json!([{"id":"","token":token,"permissions":[]}]).to_string())
                .is_err()
        );
        let accounts = Accounts::parse(&json!([a]).to_string()).unwrap();
        let mut headers = HeaderMap::new();
        assert!(accounts.authenticate(&headers).is_none());
        headers.insert(
            header::AUTHORIZATION,
            format!("bEaReR {token}").parse().unwrap(),
        );
        let actor = accounts.authenticate(&headers).unwrap();
        assert_eq!(
            serde_json::to_value(&actor).unwrap(),
            json!({"id":"user","permissions":["read"]})
        );
        headers.append(header::AUTHORIZATION, "Bearer other".parse().unwrap());
        assert!(accounts.authenticate(&headers).is_none());
    }
}
