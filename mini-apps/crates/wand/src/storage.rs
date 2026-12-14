use anyhow::{Result, bail, ensure};
use rusqlite::{
    Connection, OpenFlags,
    hooks::{AuthAction, AuthContext, Authorization},
    limits::Limit,
    params_from_iter,
    types::{Value as Param, ValueRef},
};
use serde_json::{Map, Value, json};
use std::{
    path::Path,
    time::{Duration, Instant},
};

const MAX_BYTES: usize = 1024 * 1024;
const MAX_INTEGER: i64 = (1 << 53) - 1;

/// A single deployment owns this path. SQL, even from an app's migrations,
/// must not open other database files or load native extensions.
pub fn open(path: &Path) -> Result<Connection> {
    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_WRITE
            | OpenFlags::SQLITE_OPEN_CREATE
            | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.busy_timeout(Duration::from_millis(500))?;
    db.execute_batch(
        "PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;",
    )?;
    db.set_limit(Limit::SQLITE_LIMIT_ATTACHED, 0)?;
    db.set_limit(Limit::SQLITE_LIMIT_LENGTH, MAX_BYTES as i32)?;
    db.set_limit(Limit::SQLITE_LIMIT_SQL_LENGTH, 64 * 1024)?;
    db.authorizer(Some(|ctx: AuthContext<'_>| match ctx.action {
        AuthAction::Attach { .. } | AuthAction::Detach { .. } => Authorization::Deny,
        AuthAction::Function { function_name }
            if function_name.eq_ignore_ascii_case("load_extension") =>
        {
            Authorization::Deny
        }
        AuthAction::Pragma {
            pragma_name,
            pragma_value: Some(_),
        } if !matches!(
            pragma_name.to_ascii_lowercase().as_str(),
            "table_info"
                | "table_xinfo"
                | "index_info"
                | "index_list"
                | "foreign_key_list"
                | "user_version"
        ) =>
        {
            Authorization::Deny
        }
        _ => Authorization::Allow,
    }));
    Ok(db)
}

/// Roll back any transaction left open when an action exits or times out.
pub fn scoped<T>(db: &Connection, deadline: Instant, f: impl FnOnce() -> Result<T>) -> Result<T> {
    ensure!(db.is_autocommit(), "connection unavailable");
    db.progress_handler(1000, Some(move || Instant::now() >= deadline));
    let result = f();
    db.progress_handler(0, None::<fn() -> bool>);
    if !db.is_autocommit() {
        db.execute_batch("ROLLBACK")?;
        bail!("app left an open transaction");
    }
    result
}

fn parameter(value: Value) -> Result<Param> {
    Ok(match value {
        Value::Null => Param::Null,
        Value::String(s) => Param::Text(s),
        Value::Number(n) => match n.as_i64() {
            Some(i) if (-MAX_INTEGER..=MAX_INTEGER).contains(&i) => Param::Integer(i),
            None if n.is_f64() => Param::Real(n.as_f64().expect("a float")),
            _ => bail!("outside JavaScript's safe integer range"),
        },
        _ => bail!("invalid SQL parameter"),
    })
}

pub fn query(db: &Connection, op: &str, sql: &str, args: &str) -> Result<String> {
    match op {
        "transaction" => return Ok((!db.is_autocommit()).to_string()),
        "exec" => {
            db.execute_batch(sql)?;
            return Ok("null".into());
        }
        "run" | "get" | "all" => {}
        _ => bail!("unknown database operation"),
    }
    let params = serde_json::from_str::<Vec<Value>>(args)?
        .into_iter()
        .map(parameter)
        .collect::<Result<Vec<_>>>()?;
    let mut stmt = db.prepare(sql)?;
    if op == "run" {
        stmt.execute(params_from_iter(params))?;
        return Ok("null".into());
    }
    let names: Vec<_> = stmt.column_names().into_iter().map(String::from).collect();
    let mut rows = stmt.query(params_from_iter(params))?;
    let mut out = String::from("[");
    while let Some(row) = rows.next()? {
        let mut obj = Map::new();
        for (i, name) in names.iter().enumerate() {
            let value = match row.get_ref(i)? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(n) if (-MAX_INTEGER..=MAX_INTEGER).contains(&n) => json!(n),
                ValueRef::Real(n) if n.is_finite() => json!(n),
                ValueRef::Text(t) => json!(std::str::from_utf8(t)?),
                _ => bail!("unsupported SQLite value"),
            };
            ensure!(
                obj.insert(name.clone(), value).is_none(),
                "duplicate column"
            );
        }
        let encoded = serde_json::to_string(&obj)?;
        ensure!(
            out.len() + encoded.len() + 2 <= MAX_BYTES,
            "SQL result too large"
        );
        if op == "get" {
            return Ok(encoded);
        }
        if out.len() > 1 {
            out.push(',');
        }
        out.push_str(&encoded);
    }
    if op == "get" {
        return Ok("null".into());
    }
    out.push(']');
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parameters_round_trip_and_do_not_change_the_query() {
        let db = open(Path::new(":memory:")).unwrap();
        let row = query(
            &db,
            "get",
            "SELECT ? AS a, ? AS b, ? AS c, ? AS d",
            r#"["Alice's",42,null,1.5]"#,
        )
        .unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&row).unwrap(),
            json!({"a":"Alice's","b":42,"c":null,"d":1.5})
        );
        assert!(query(&db, "all", "SELECT 9007199254740992", "[]").is_err());
        assert!(query(&db, "run", "ATTACH DATABASE ':memory:' AS other", "[]").is_err());
        assert!(query(&db, "exec", "PRAGMA trusted_schema=ON", "[]").is_err());
    }

    #[test]
    fn an_abandoned_write_cannot_be_committed_by_the_next_call() {
        let db = open(Path::new(":memory:")).unwrap();
        db.execute_batch("CREATE TABLE test(id)").unwrap();
        let result = scoped(&db, Instant::now() + Duration::from_secs(1), || {
            db.execute_batch("BEGIN; INSERT INTO test VALUES (1)")?;
            Ok(())
        });
        assert!(result.is_err());
        assert!(db.is_autocommit());
        assert_eq!(query(&db, "all", "SELECT * FROM test", "[]").unwrap(), "[]");
    }
}
