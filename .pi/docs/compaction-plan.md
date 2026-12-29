# Improve Pi compaction and replay saved sessions

**Status:** Deployed to a new Pi 1.11.0 build slot from core commit `1de70db79`. Blank-summary rejection records usage from the rejected response and any successful split history. The telemetry extension is updated separately. Restart existing Pi sessions to load the changes.

Independent review found pre-existing usage-accounting gaps on other failure, cancellation and provider-retry paths. The telemetry extension also exports some free-form provider errors and usage notes. These issues are not fixed by this deployment.

**Decision:** Drop the head-and-tail excerpt change for now. The replay showed both lost and gained potentially relevant text, but did not establish a summary-quality benefit. Keep the excerpt experiment and private diffs for possible local review; do not include the change in the candidate.

Reject blank summaries before they replace useful context. Measure compaction outcomes. Leave serialization, the cut point, recent-history budget, prompts, queues and retry policy unchanged.

## Who should implement it

`reviewer-opus` recommends a main Pi session using `anthropic/claude-opus-5-5` with high thinking. The existing write-enabled profiles target other projects or research. For delegated implementation, first create a dedicated `pi-core-opus` profile with the same model and a test-first scope limited to this plan. That profile does not exist yet. Use `reviewer-astra` for independent review of the changes and replay results.

Work in an isolated checkout of `~/.cache/pi-mono-tool-groups` for core changes. Paths below are relative to `packages/coding-agent` unless noted. Keep the [telemetry extension](../agent/extensions/otel-usage.ts) change separate in this dotfiles repo. Read both repositories’ `AGENTS.md` files and preserve uncommitted work. Never edit the live build slot.

## 1. Capture the baseline before editing core

An offline check on Pi 1.11.0 reproduced both saved checkpoints in this project. It ran `prepareCompaction` and `compact` with a stub model response, not a provider. Both the first retained entry and the pre-compaction token estimate matched the saved values.

| Checkpoint | Tokens before | Summary requests | Truncation markers in each request |
|---|---:|---:|---|
| Ordinary | 158,524 | 1 | 16 |
| Split turn | 79,303 | 2 | 13 in history, 3 in the turn prefix |

These counts establish feasibility, not summary quality. The check did not save prompts. Capture a fresh baseline and candidate with the same replay runner:

1. Record the source revision, settings, focus instructions and runner version. Use separate baseline and candidate builds. Confirm which build each run loads. The inspected checkout was at `52ef71982`; recheck it before starting.
2. Read the two matching session files under `~/.pi/agent/sessions/--Users-jdj-dotfiles-.pi--/` without modifying them. Record the file digest, checkpoint ID and parent ID in a private scratch directory outside Git. Keep the inputs fixed for both runs. Do not commit session data or send it to a provider.
3. Load each snapshot with `loadEntriesFromFile` and `SessionManager.inMemory`. Select the checkpoint’s **parent** with `getBranch(checkpoint.parentId)`. Verify the parent exists and is the last entry in the branch. Starting at the checkpoint itself would replay an already compacted context. Do not slice the JSONL by line number: it may contain other branches.
4. Run `prepareCompaction` with the same settings on each side. Require the baseline to reproduce the saved `firstKeptEntryId` and split status. Investigate mismatches before comparing results. If historical focus instructions are unknown, use no focus on both sides and note the limitation.
5. Run `compact` with a stub `streamFn` that captures each summarizer request and returns fixed, nonblank text and usage. Never execute recorded tools. Save normalized prompt text, call order, retained entry IDs, file lists and summary acceptance locally. Strip only volatile values such as timestamps. Run the baseline twice; the normalized outputs must match.

## 2. Make the test-first core change

**Deferred experiment — do not implement in this candidate.** Extend `test/compaction-serialization.test.ts` before changing `src/core/compaction/utils.ts`. Keep results of up to 2,000 characters intact. For longer results, keep the first 1,000 and last 1,000, separated by a marker with the actual omitted count. Respect Unicode boundaries. Keep the total source-text budget at 2,000, not 2,000 per side.

Test lengths 1,999, 2,000 and 2,001; emoji at both cuts; and a long log with a unique command header and final failure. Assert both survive, the omitted middle does not, and no text overlaps. Include a counterexample with evidence just after character 1,000: splitting the budget can lose useful details too.

**Blank summaries.** Preserve usage accounting for rejected model responses, including both calls when the second split-turn response is blank. Add failing tests for `src/core/compaction/compaction.ts`. Check each model-generated history or turn-prefix result before adding headings, file lists or a previous summary. Reject empty and whitespace-only text, including a blank second response after a valid first one. Do not reject a legitimately skipped history call. Preserve existing error, cancellation, tool-call and output-limit handling.

Exercise manual and automatic compaction through `test/suite/agent-session-compaction.test.ts`. A rejected result must not append a checkpoint or replace the prior summary. Verify a subsequent valid attempt can succeed. Run the branch-summary tests too: `branch-summarization.ts` shares serialization and validation helpers. Document any intentional change to that path.

## 3. Replay the candidate and inspect the diff

The excerpt comparison below records the deferred experiment. For the current blank-summary-only candidate, the valid replay requests should match the baseline unchanged.

Repeat step 1 against the candidate. Use `diff -u` on each normalized request separately. Review the ordinary history, split history and split prefix. Do not compare raw session files or require generated prose to match byte for byte.

| Check | Pass condition |
|---|---|
| Valid replay | Same branch, cut, retained messages, file lists, call order and prompts. |
| Failure replay | With a blank stub, the baseline accepts the empty output and the candidate rejects it. No partial checkpoint is installed. |
| Deferred excerpt experiment | Keep its private diffs for possible local review; it is not part of the candidate. |
| Repeat compaction | A synthetic second compaction preserves the previous summary and the correct retained history. |

**Optional quality check:** With approval, use redacted copies and the same model, settings and focus for both versions. Define expected facts before running: task, constraints, failed test, changed files and next step. Compare each summary against those facts, including invented claims. Repeat ambiguous cases to distinguish sampling variation from a regression. A prompt diff shows what the model could see, not what it remembered.

## 4. Measure outcomes separately

In `agent/extensions/otel-usage.ts`, time attempts from `session_before_compact`. Keep the existing `session_compact` success event and handle `session_compact_failed` for failures and cancellations. Test with a local event sink. Each started attempt must produce one terminal outcome, even on retries. A rejected blank response must never count as success.

Record duration, trigger, outcome, a bounded failure category and available token estimates. Never export prompts, summaries, paths or raw errors. Pi 1.11.0 does not expose `estimatedTokensAfter` on the extension success event. Estimate the rebuilt context locally if available and label it as estimated. Otherwise omit it. Do not treat an unknown value as zero or use summary output tokens as the full retained context. Calculate the percentage freed only when both counts are available and the starting count is positive.

## 5. Review before rollout

- [x] Run changed tests and relevant compaction, queue, cancellation and branch-summary regressions. Run `npm run check` at the source root per its development rules.
- [x] Give `reviewer-astra` the code diff, test results and a sanitized before/after table. Keep private replay artifacts in the Git-ignored local scratch directory at the user's request.
- [x] Obtain approval, commit the reviewed core changes, build a separate slot and smoke-test a disposable session. `pi_safe_upgrade --execute` would skip a build when the source is current, so this deployment switched the link manually after validation.
- [ ] Restart existing Pi sessions so they load the new slot and telemetry extension.
