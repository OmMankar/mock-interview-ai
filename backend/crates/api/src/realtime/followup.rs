//! Generate a follow-up question from the candidate's answer to a technical
//! primary. Failure falls back to a generic probe so the interview never stalls.

use std::sync::Arc;
use std::time::Duration;

use ai::prompts::{self, FOLLOWUP_PROMPT_VERSION};
use ai::{AiProvider, Budget, Tool, ToolCall};
use persistence::repo_realtime::{self, FollowupInputs, QuestionRow};
use persistence::PgPool;
use serde_json::json;
use uuid::Uuid;

const FALLBACK: &str = "Can you walk me through the trade-offs of that approach in more detail?";

const EXAMPLE: &str =
    "Can you give a concrete example from your own work and explain what you personally did?";

fn tools() -> [Tool; 2] {
    [
        Tool {
            name: "ask_probe",
            description:
                "Ask one specific follow-up about the candidate's answer, under 200 characters.",
            input_schema: json!({"type":"object","properties":{"question":{"type":"string","maxLength":199}},"required":["question"],"additionalProperties":false}),
        },
        Tool {
            name: "request_example",
            description:
                "Ask the standard hands-on experience question when the answer lacks specifics.",
            input_schema: json!({"type":"object","properties":{},"additionalProperties":false}),
        },
    ]
}

fn dispatch(call: &ToolCall) -> Option<&str> {
    let args = call.input.as_object()?;
    match call.name.as_str() {
        "request_example" if args.is_empty() => Some(EXAMPLE),
        "ask_probe" if args.len() == 1 => {
            let question = args.get("question")?.as_str()?.trim();
            (!question.is_empty()
                && question.chars().count() < 200
                && !question.chars().any(char::is_control))
            .then_some(question)
        }
        _ => None,
    }
}

/// Generate a follow-up for `parent_question_id` and insert it into the
/// session. Returns the inserted question row so the actor can stream it
/// straight to the client.
pub async fn generate_and_insert(
    pool: &PgPool,
    provider: Arc<dyn AiProvider>,
    model: &str,
    parent_question_id: Uuid,
) -> anyhow::Result<QuestionRow> {
    let inputs: FollowupInputs =
        repo_realtime::find_followup_inputs(pool, parent_question_id).await?;

    let sys = prompts::followup_system();
    let user = prompts::followup_user(
        &inputs.role_title,
        &inputs.scoring_context,
        &inputs.primary_question_text,
        &inputs.answer_transcript,
    );

    // Tight budget: follow-ups are user-facing and need to be quick.
    let budget = Budget {
        max_tokens: 256,
        timeout: Duration::from_secs(15),
        temperature: 0.6,
    };

    let result = provider
        .choose_tool(&sys, &user, &tools(), budget, model)
        .await;
    let prompt_text = match &result {
        Ok(call) => dispatch(call).unwrap_or_else(|| {
            tracing::warn!(%parent_question_id, "invalid follow-up tool arguments; using fallback");
            FALLBACK
        }),
        Err(_) => {
            tracing::warn!(%parent_question_id, "follow-up tool call failed; using fallback");
            FALLBACK
        }
    };

    let generated_by = format!("ai:{}@{}", model, FOLLOWUP_PROMPT_VERSION);
    let row = repo_realtime::insert_followup(
        pool,
        inputs.session_id,
        parent_question_id,
        prompt_text,
        &generated_by,
    )
    .await?;

    Ok(row)
}

#[test]
fn dispatch_validates_action_and_arguments() {
    let run = |name: &str, input| {
        dispatch(&ToolCall {
            name: name.into(),
            input,
        })
        .map(str::to_owned)
    };
    assert_eq!(run("request_example", json!({})).as_deref(), Some(EXAMPLE));
    assert_eq!(
        run("ask_probe", json!({"question":" Why? "})).as_deref(),
        Some("Why?")
    );
    assert!(run("unknown", json!({})).is_none());
    assert!(run("request_example", json!({"session":123})).is_none());
    for args in [
        json!({}),
        json!({"question":" "}),
        json!({"question":"x".repeat(200)}),
        json!({"question":42}),
    ] {
        assert!(run("ask_probe", args).is_none());
    }
}
