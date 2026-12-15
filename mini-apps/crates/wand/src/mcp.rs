use crate::{
    auth::Accounts,
    contract::{Access, Actor, Effect, Invocation, Outcome, Rejection, Visibility},
    engine::{Description, Runner},
};
use anyhow::{Context, Result};
use axum::{
    Json, Router,
    extract::{Request, State},
    http::{StatusCode, header, request::Parts},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
};
use rmcp::{
    ErrorData, ServerHandler,
    model::*,
    service::{RequestContext, RoleServer},
    transport::streamable_http_server::{
        StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager,
    },
};
use serde::Serialize;
use serde_json::{Map, Value, json};
use std::{collections::BTreeMap, sync::Arc};

const MIME: &str = "text/html;profile=mcp-app";

#[derive(Serialize)]
pub struct Catalog {
    pub profile: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    instructions: Option<String>,
    tools: Vec<Tool>,
    resources: Vec<Resource>,
    #[serde(skip)]
    views: BTreeMap<String, String>,
    #[serde(skip)]
    access: BTreeMap<String, Access>,
    #[serde(skip)]
    identity: Implementation,
}

impl Catalog {
    pub fn build(mut app: Description) -> Result<Self> {
        let profile = app.profile;
        let uri = |key: &str| format!("ui://{}/{}.html", profile.id, key);
        let mut views = BTreeMap::new();
        let mut resources = Vec::new();
        for (key, view) in profile.views {
            let html = app.html.remove(&key).context("unresolved view")?;
            let url = uri(&key);
            resources.push(
                Resource::new(url.clone(), key)
                    .with_title(view.title)
                    .with_mime_type(MIME),
            );
            views.insert(url, html);
        }
        let launches: BTreeMap<_, _> = profile
            .entries
            .into_values()
            .map(|entry| (entry.launch, uri(&entry.view)))
            .collect();
        let mut tools = Vec::new();
        let mut access = BTreeMap::new();
        for (name, action) in profile.actions {
            let mut tool = Tool::new(name.clone(), action.description, action.input_schema)
                .with_raw_output_schema(Arc::new(action.output_schema))
                .with_annotations(
                    ToolAnnotations::new().read_only(matches!(action.effect, Effect::Read)),
                );
            let mut ui = Map::new();
            if let Some(url) = launches.get(&name) {
                ui.insert("resourceUri".into(), json!(url));
            }
            match app.descriptor.visibility[&name] {
                Visibility::Both => {}
                Visibility::Model => {
                    ui.insert("visibility".into(), json!(["model"]));
                }
                Visibility::App => {
                    ui.insert("visibility".into(), json!(["app"]));
                }
            }
            if !ui.is_empty() {
                let mut meta = MetaObject::new();
                meta.insert("ui".into(), Value::Object(ui));
                tool = tool.with_meta(meta);
            }
            access.insert(name, action.access);
            tools.push(tool);
        }
        Ok(Self {
            instructions: app.descriptor.instructions,
            identity: Implementation::new(profile.id, profile.version).with_title(profile.title),
            access,
            profile: app.descriptor.profile,
            tools,
            resources,
            views,
        })
    }
}

#[derive(Clone)]
struct Adapter {
    catalog: Arc<Catalog>,
    runner: Runner,
}

fn rejected(reason: impl Into<String>) -> CallToolResponse {
    CallToolResult::error(vec![ContentBlock::text(reason)]).into()
}

impl ServerHandler for Adapter {
    fn get_info(&self) -> ServerConfig {
        let info = ServerConfig::new(
            ServerCapabilities::builder()
                .enable_tools()
                .enable_resources()
                .build(),
        )
        .with_server_info(self.catalog.identity.clone());
        match &self.catalog.instructions {
            Some(text) => info.with_instructions(text),
            None => info,
        }
    }

    async fn list_tools(
        &self,
        _: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(self.catalog.tools.clone()))
    }

    async fn list_resources(
        &self,
        _: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> Result<ListResourcesResult, ErrorData> {
        Ok(ListResourcesResult::with_all_items(
            self.catalog.resources.clone(),
        ))
    }

    async fn read_resource(
        &self,
        request: ReadResourceRequestParams,
        _: RequestContext<RoleServer>,
    ) -> Result<ReadResourceResponse, ErrorData> {
        let html = self
            .catalog
            .views
            .get(&request.uri)
            .ok_or_else(|| ErrorData::invalid_params("Unknown view", None))?;
        Ok(ReadResourceResult::new(vec![
            ResourceContents::text(html, request.uri).with_mime_type(MIME),
        ])
        .into())
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        ctx: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let actor = ctx
            .extensions
            .get::<Parts>()
            .and_then(|r| r.extensions.get::<Actor>())
            .ok_or_else(|| ErrorData::internal_error("Missing authenticated actor", None))?;
        let call = match Invocation::authorize(
            &self.catalog.access,
            &request.name,
            actor,
            request.arguments.unwrap_or_default(),
        ) {
            Ok(call) => call,
            Err(Rejection::UnknownTool) => {
                return Err(ErrorData::invalid_params("Unknown tool", None));
            }
            Err(Rejection::Denied(reason)) => return Ok(rejected(reason)),
        };
        match self.runner.invoke(call).await {
            Ok(Outcome::Success { data, text }) => {
                let mut result = CallToolResult::success(vec![ContentBlock::text(text)]);
                result.structured_content = Some(Value::Object(data));
                Ok(result.into())
            }
            Ok(Outcome::Rejected { error }) => Ok(rejected(error)),
            // Unexpected app errors can contain private data. A write may already have committed.
            Err(_) => Ok(rejected(
                "Unable to confirm the result. Reopen the task before retrying.",
            )),
        }
    }
}

async fn authenticate(
    State(accounts): State<Arc<Accounts>>,
    mut request: Request,
    next: Next,
) -> Response {
    let mut response = if request.headers().contains_key(header::ORIGIN) {
        StatusCode::FORBIDDEN.into_response()
    } else if let Some(actor) = accounts.authenticate(request.headers()) {
        request.extensions_mut().insert(actor);
        next.run(request).await
    } else {
        (
            StatusCode::UNAUTHORIZED,
            [(header::WWW_AUTHENTICATE, "Bearer")],
        )
            .into_response()
    };
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        "no-store".parse().expect("static header"),
    );
    response
}

pub fn router(catalog: Catalog, runner: Runner, accounts: Accounts, hosts: Vec<String>) -> Router {
    let catalog = Arc::new(catalog);
    let adapter = Adapter {
        catalog: catalog.clone(),
        runner,
    };
    let mut config = StreamableHttpServerConfig::default()
        .with_legacy_session_mode(false)
        .with_json_response(true)
        .with_max_request_body_bytes(256 * 1024)
        .enforce_origin_validation();
    if !hosts.is_empty() {
        config = config.with_allowed_hosts(hosts);
    }
    let service = StreamableHttpService::new(
        move || Ok(adapter.clone()),
        Arc::new(LocalSessionManager::default()),
        config,
    );
    Router::new()
        .route_service("/api/mcp", service)
        .route_layer(middleware::from_fn_with_state(
            Arc::new(accounts),
            authenticate,
        ))
        .route(
            "/api/profile",
            get(move || async move { Json(catalog.profile.clone()) }),
        )
}
