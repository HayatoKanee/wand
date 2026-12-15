use crate::{
    contract::{Descriptor, Invocation, Outcome, Profile},
    storage,
};
use anyhow::{Context as _, Result, anyhow, ensure};
use rquickjs::{CatchResultExt, Context, Ctx, Exception, Function, Object, Promise, Runtime};
use rusqlite::Connection;
use serde::Deserialize;
use std::{
    collections::BTreeMap,
    fs::File,
    io::Read,
    path::Path,
    rc::Rc,
    sync::Arc,
    thread,
    time::{Duration, Instant},
};
use tokio::sync::{mpsc, oneshot};

const BUNDLE_LIMIT: u64 = 16 * 1024 * 1024;
const RESULT_LIMIT: usize = 1024 * 1024;
// A view-only read can return a 4 MiB base64 asset plus its JSON envelope.
const VIEW_READ_LIMIT: usize = 4 * 1024 * 1024 + 1024;
const CALL_BUDGET: Duration = Duration::from_secs(3);
const QUEUE_SIZE: usize = 16;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Bundle {
    format: String,
    server: String,
    views: BTreeMap<String, String>,
}

impl Bundle {
    pub fn load(path: &Path) -> Result<Arc<Self>> {
        let mut bytes = Vec::new();
        File::open(path)
            .with_context(|| format!("open {} (run wand build first)", path.display()))?
            .take(BUNDLE_LIMIT + 1)
            .read_to_end(&mut bytes)?;
        ensure!(bytes.len() as u64 <= BUNDLE_LIMIT, "app exceeds 16 MiB");
        let bundle: Self = serde_json::from_slice(&bytes).context("invalid Wand bundle")?;
        ensure!(bundle.format == "wand/1", "unsupported Wand bundle format");
        Ok(Arc::new(bundle))
    }

    // A fresh realm per invocation keeps globals and unfinished jobs out of
    // the next user's call. Never install a module loader or a Node global.
    fn evaluate<T>(
        self: &Arc<Self>,
        deadline: Instant,
        run: impl for<'js> FnOnce(Ctx<'js>, Object<'js>, Object<'js>) -> rquickjs::Result<T>,
    ) -> Result<T> {
        let rt = Runtime::new()?;
        rt.set_memory_limit(64 * 1024 * 1024);
        rt.set_max_stack_size(1024 * 1024);
        rt.set_interrupt_handler(Some(Box::new(move || Instant::now() >= deadline)));
        let context = Context::full(&rt)?;
        context.with(|ctx| {
            let start =
                || {
                    ctx.eval::<(), _>(self.server.as_bytes())?;
                    let bind: Function = ctx.globals().get("__wand")?;
                    let host = Object::new(ctx.clone())?;
                    let bundle = self.clone();
                    host.set(
                        "asset",
                        Function::new(ctx.clone(), move |ctx: Ctx<'_>, name: String| {
                            bundle.views.get(&name).cloned().ok_or_else(|| {
                                Exception::throw_message(&ctx, "Missing bundled view")
                            })
                        })?,
                    )?;
                    let app: Object = bind.call((host.clone(),))?;
                    run(ctx.clone(), host, app)
                };
            start().catch(&ctx).map_err(|e| anyhow!("{e}"))
        })
    }

    pub fn inspect(self: &Arc<Self>) -> Result<Description> {
        self.evaluate(Instant::now() + CALL_BUDGET, |ctx, _, app| {
            let raw: String = app.get("descriptor")?;
            let descriptor: Descriptor = serde_json::from_str(&raw)
                .map_err(|_| Exception::throw_message(&ctx, "Invalid app description"))?;
            let profile = descriptor
                .validate()
                .map_err(|error| Exception::throw_message(&ctx, &error.to_string()))?;
            let view: Function = app.get("view")?;
            let mut html = BTreeMap::new();
            let mut bytes = 0;
            for key in profile.views.keys() {
                let text = view
                    .call::<_, Promise>((key.as_str(),))?
                    .finish::<String>()?;
                bytes += text.len() as u64;
                if text.trim().is_empty() || bytes > BUNDLE_LIMIT {
                    return Err(Exception::throw_message(&ctx, "Missing or oversized view"));
                }
                html.insert(key.clone(), text);
            }
            Ok(Description {
                descriptor,
                profile,
                html,
                raw,
            })
        })
        .context("load app and resolve views")
    }

    fn invoke(
        self: &Arc<Self>,
        raw: &str,
        db: Rc<Connection>,
        input: String,
        deadline: Instant,
        result_limit: usize,
    ) -> Result<Outcome> {
        let response = self.evaluate(deadline, |ctx, host, app| {
            if app.get::<_, String>("descriptor")? != raw {
                return Err(Exception::throw_message(
                    &ctx,
                    "App definition changed between calls",
                ));
            }
            // No storage or identifier allocation during inspection or app construction.
            host.set(
                "uuid",
                Function::new(ctx.clone(), || uuid::Uuid::new_v4().to_string())?,
            )?;
            host.set(
                "sql",
                Function::new(
                    ctx.clone(),
                    move |ctx: Ctx<'_>, op: String, sql: String, args: String| {
                        if Instant::now() >= deadline {
                            return Err(Exception::throw_message(&ctx, "Call deadline exceeded"));
                        }
                        storage::query(&db, &op, &sql, &args).map_err(|_| {
                            Exception::throw_message(&ctx, "Database operation failed")
                        })
                    },
                )?,
            )?;
            let invoke: Function = app.get("invoke")?;
            invoke.call::<_, Promise>((input,))?.finish::<String>()
        })?;
        ensure!(response.len() <= result_limit, "action result too large");
        Ok(serde_json::from_str(&response)?)
    }
}

pub struct Description {
    pub descriptor: Descriptor,
    pub profile: Profile,
    pub html: BTreeMap<String, String>,
    pub raw: String,
}

struct Call {
    input: String,
    result_limit: usize,
    deadline: Instant,
    reply: oneshot::Sender<Result<Outcome>>,
}

#[derive(Clone)]
pub struct Runner(mpsc::Sender<Call>);

impl Runner {
    pub fn start(bundle: Arc<Bundle>, raw: String, database: &Path) -> Result<Self> {
        let db = storage::open(database).context("open app database")?;
        let (tx, mut rx) = mpsc::channel::<Call>(QUEUE_SIZE);
        thread::Builder::new()
            .name("wand-app".into())
            .stack_size(8 * 1024 * 1024)
            .spawn(move || {
                let db = Rc::new(db);
                while let Some(call) = rx.blocking_recv() {
                    if call.reply.is_closed() || Instant::now() >= call.deadline {
                        continue;
                    }
                    let result = storage::scoped(&db, call.deadline, || {
                        bundle.invoke(
                            &raw,
                            db.clone(),
                            call.input,
                            call.deadline,
                            call.result_limit,
                        )
                    });
                    let _ = call.reply.send(result);
                }
            })?;
        Ok(Self(tx))
    }

    pub async fn invoke(&self, input: Invocation<'_>) -> Result<Outcome> {
        let (reply, result) = oneshot::channel();
        let deadline = Instant::now() + CALL_BUDGET;
        self.0
            .try_send(Call {
                input: serde_json::to_string(&input)?,
                result_limit: if input.view_read {
                    VIEW_READ_LIMIT
                } else {
                    RESULT_LIMIT
                },
                deadline,
                reply,
            })
            .map_err(|_| anyhow!("app worker busy or unavailable"))?;
        tokio::time::timeout_at(deadline.into(), result).await??
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contract::Actor;

    fn fixture(body: &str) -> Arc<Bundle> {
        let profile = include_str!("../../../packages/wand/fixtures/valid.json");
        let server = format!(
            r#"globalThis.__wand = (host) => {{
                if (host.sql || host.uuid) throw Error("unexpected capability at construction");
                return {{
                    descriptor: JSON.stringify({{ profile: {profile}, visibility: {{ open: "both" }} }}),
                    async view(key) {{ return host.asset(key); }},
                    async invoke(input) {{ {body} }}
                }};
            }}"#
        );
        Arc::new(Bundle {
            format: "wand/1".into(),
            server,
            views: BTreeMap::from([("pickup".into(), "<main>Choose</main>".into())]),
        })
    }

    #[tokio::test]
    async fn the_worker_keeps_storage_but_resets_globals_between_actions() {
        let bundle = fixture(
            r#"
            if (globalThis.previous || typeof process !== "undefined" ||
                typeof require !== "undefined" || typeof fetch !== "undefined") throw Error();
            globalThis.previous = input;
            host.sql("exec", "CREATE TABLE IF NOT EXISTS visits(id TEXT)", "[]");
            host.sql("run", "INSERT INTO visits VALUES (?)", JSON.stringify([host.uuid()]));
            const data = JSON.parse(host.sql("get", "SELECT COUNT(*) AS count FROM visits", "[]"));
            return JSON.stringify({data, text: "saved"});
            "#,
        );
        let descriptor = bundle.inspect().unwrap();
        assert_eq!(descriptor.html["pickup"], "<main>Choose</main>");
        let rules = descriptor
            .profile
            .actions
            .into_iter()
            .map(|(name, action)| (name, action.access))
            .collect();
        let actor = Actor {
            id: "alex".into(),
            permissions: vec!["pickup:read".into()],
        };
        let runner = Runner::start(bundle, descriptor.raw, Path::new(":memory:")).unwrap();
        for count in 1..=2 {
            let call = Invocation::authorize(&rules, "open", &actor, Default::default()).unwrap();
            let outcome = runner.invoke(call).await.unwrap();
            let Outcome::Success { data, text } = outcome else {
                panic!("expected an accepted action");
            };
            assert_eq!(data["count"], count);
            assert_eq!(text, "saved");
        }
    }

    #[test]
    fn serialized_results_are_bounded_even_for_view_reads() {
        let bundle = fixture(
            r#"return JSON.stringify({data: {asset: "A".repeat(Number(input))}, text: "Loaded"});"#,
        );
        let raw = bundle.inspect().unwrap().raw;
        let db = Rc::new(storage::open(Path::new(":memory:")).unwrap());
        let load = |bytes: usize, limit| {
            bundle.invoke(
                &raw,
                db.clone(),
                bytes.to_string(),
                Instant::now() + CALL_BUDGET,
                limit,
            )
        };
        assert!(load(4 * 1024 * 1024, VIEW_READ_LIMIT).is_ok());
        for limit in [RESULT_LIMIT, VIEW_READ_LIMIT] {
            // The JSON envelope is included in the budget.
            assert!(
                matches!(load(limit, limit), Err(error) if error.to_string() == "action result too large")
            );
        }
    }

    #[test]
    fn a_timed_out_action_cannot_leak_an_incomplete_write() {
        let bundle = fixture(
            r#"
            if (input === "timeout") {
                host.sql("exec", "BEGIN; INSERT INTO edits VALUES(1)", "[]");
                while (true) {}
            }
            const data = JSON.parse(host.sql("get", "SELECT COUNT(*) AS count FROM edits", "[]"));
            return JSON.stringify({data, text: "ok"});
            "#,
        );
        let raw = bundle.inspect().unwrap().raw;
        let db = Rc::new(storage::open(Path::new(":memory:")).unwrap());
        db.execute_batch("CREATE TABLE edits(value)").unwrap();
        let call = |input: &str, budget: Duration| {
            let deadline = Instant::now() + budget;
            storage::scoped(&db, deadline, || {
                bundle.invoke(&raw, db.clone(), input.into(), deadline, RESULT_LIMIT)
            })
        };
        assert!(call("timeout", Duration::from_millis(50)).is_err());
        let Outcome::Success { data, .. } = call("read", CALL_BUDGET).unwrap() else {
            panic!("expected a successful read after interruption");
        };
        assert_eq!(data["count"], 0);
    }

    #[test]
    fn missing_views_unstable_declarations_and_invalid_results_fail_closed() {
        let mut missing = fixture("");
        Arc::get_mut(&mut missing).unwrap().views.clear();
        assert!(missing.inspect().is_err());
        let bundle = fixture(r#"return '{"data":{},"text":"done","error":"failed"}'"#);
        let db = Rc::new(storage::open(Path::new(":memory:")).unwrap());
        let invoke = |raw| {
            bundle.invoke(
                raw,
                db.clone(),
                String::new(),
                Instant::now() + CALL_BUDGET,
                RESULT_LIMIT,
            )
        };
        let error = invoke("{}").unwrap_err();
        assert!(error.to_string().contains("App definition changed"));
        assert!(invoke(&bundle.inspect().unwrap().raw).is_err());
    }
}
