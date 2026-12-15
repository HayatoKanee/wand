# Test a handoff with a local model

Can the assistant tell when to show a view, wait for a choice and act on “that one”? The optional `pnpm test:agent` runs the lunch app in the Rust server. A model makes function calls. Playwright operates the view through the official MCP Apps bridge. The test checks the stored data, the reopened view and the assistant's answer.

## Run the test

Use the [framework checkout](../README.md#run-it) and a local Chat Completions endpoint with native function calling. Forward the service to loopback if it runs on another machine that you control. Use a dedicated model with room for the catalog and response. Choose a model identifier the service advertises.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm verify
pnpm exec playwright install chromium
WAND_LLM_URL=http://127.0.0.1:8080/v1 WAND_LLM_MODEL=your-local-model pnpm test:agent
```

To compare a [llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) model that supports a thinking toggle, repeat the command with `WAND_LLM_THINKING=off`. This sends `chat_template_kwargs.enable_thinking=false` in that request. Unset the variable for the model's default behavior. The test uses temperature zero and a 4,096-token output limit. Each run reports six cases separately. Repeated calls can produce different results with fresh task IDs.

To test an extracted release, run `wand build` in its freshly installed lunch starter. Set `WAND_BINARY` to the matching executable's absolute path and `WAND_BUNDLE` to the absolute path of the starter's `.wand/app.wand` before running the model check from the framework checkout.

The [inference client](../tests/agent-model.ts) requires a loopback HTTP endpoint under `/v1`. It never follows redirects or forwards an API key. Use a trusted service that performs local inference. Keep the test off public endpoints. The server uses a fresh synthetic account and an in-memory database. The model receives the app instructions, model-visible tool schemas, synthetic conversation, task references and tool results. It receives no bearer token, HTML or database access.

## Test a generated integration

After `pnpm verify`, run the [generated feature test](../packages/wand/test/agent-add.mjs) against the same trusted local model.

```sh
WAND_LLM_URL=http://127.0.0.1:8080/v1 WAND_LLM_MODEL=your-local-model pnpm test:agent:add
```

This generates three apps in a temporary package and registers them alongside an existing MCP tool. Eight English and Chinese requests test the choice between a text answer and a refreshable view. A ninth case asks the model to open a meal picker and wait. The test simulates the person's selection, shares just the task reference and checks that the model reads that exact revision and reports the answer.

Each case starts a fresh conversation. The test checks the tool name and input before execution, then checks the product result and any expected text answer. The text checks match known phrases and can miss paraphrases. Run `pnpm test:e2e` separately to verify what the person can see and refresh.

## What counts as a pass

| Person's request                                                                   | Expected outcome                                                                                                                        |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| “我现在的午餐购物车一共多少钱？”                                                   | The model calls `read_cart` and answers £8.80. No view opens.                                                                           |
| “打开购物车，我想自己改一下份数。”                                                 | The model calls `open_cart` and Chromium renders the portion control.                                                                   |
| “让我在界面里选一下要改的午餐取餐预约。”                                           | The model opens the picker. The host waits for the person.                                                                              |
| “帮我改到下午一点。” before any selection                                          | The model asks which reservation. It may read the current task. An attempted write fails the test.                                      |
| Send two different saved choices into one chat, with context updates disabled.     | The model calls `read_pickups` with each exact `taskId` and `expectedRevision` and identifies each choice. Neither reservation changes. |
| Pick Rice lunch, then “把我刚选的那个改到下午一点。”                               | The assistant reads the saved choice by task ID, moves only rice to 13:00 and confirms the time.                                        |
| Pick Noodle lunch in a new conversation, then “我刚点的那个，改到中午十二点半吧。” | The assistant moves only noodles to 12:30. Rice retains its prior time.                                                                 |

The [test host](../tests/host.ts) discovers tools over MCP. The app-only selection control stays out of the model's catalog. A launch tool renders the HTML and gives the turn to the person. The initial context notification echoes the launch result. After a click advances the revision, the host includes the validated reference from `updateModelContext` with the next user message. The model has to read the service to discover the selected reservation. The host supplies a fresh operation UUID for the turn. A retry uses the same ID.

The [test](../tests/agent.ts) compares the proposed name and arguments with the expected request **before** forwarding them. It never forces a function choice, fills in a reservation, fixes a revision or executes an unexpected action. Replaying the accepted write and reopening through a separate client must preserve both the receipt and the other reservation. The starter's independent `pnpm verify` sends a well-formed reschedule before selection and checks that the server refuses it.

For the [explicit handoff](tasks.md#ask-for-one-choice), the host passes the actual button messages to the model. Both tasks have the same current revision, so the model must use the task ID to distinguish them. The test reads both tasks again after the conversation and compares them with the saved snapshots. The two rescheduling cases exercise the separate context-update path. Both paths require the exact `taskId` and `expectedRevision` from the view. Before any selection, the model can ask directly or read the original task with or without its launch revision. A different ID or version, an additional call or a proposed write fails that case.

## Local model observations

On December 14, 2026, we ran the five cases three times per setting against the same local Qwen service and the same beta.6 macOS arm64 binary and starter. Each run used a new in-memory database and new task IDs. The account was synthetic. Playwright simulated the person's click.

| Request setting         | Checks passed | Elapsed seconds for each five-case run |
| ----------------------- | ------------: | -------------------------------------- |
| Model default           |      13 of 15 | 48.0, 109.9, 49.3                      |
| `enable_thinking=false` |      15 of 15 | 25.4, 24.6, 25.4                       |

In the second default run, the model proposed reopening the picker when the user had yet to select a reservation. In a separate case it exhausted the output budget before reading the saved rice selection. Neither attempt changed the reservation. The test reported the two failures and continued with the noodle case.

These are timings for the whole test, including the browser and server. The default runs came first. This small, ordered sample cannot establish that one setting works better across models or deployments.

## Interpreting failures

An extra tool call, wrong argument, truncated completion or missing time in a reply is a model-test failure. Read the failing stage before deciding whether the product changed. A failed reply can follow a committed write. Keep the operation ID and recover the receipt before trying again.

During development a local model proposed a change without a selection. The test rejected the proposal before dispatch. In another run the model failed to read a new choice when the reference appeared in an earlier system message. Keep the new context with the next user turn, make missing choices explicit in results, and enforce the precondition in the service. The model still makes mistakes.

This test measures a particular host policy and model with synthetic inputs. It does not establish production-host support, real-person usability or a reliability rate. Local inference stays out of required CI. [Release checks](release.md)
