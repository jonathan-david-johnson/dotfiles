/**
 * bridge-reload — lets the Pi Bridge MCP reload this session, like typing /reload.
 *
 * Pi cannot reload from a tool or from a mesh message: only a command handler gets ctx.reload(),
 * and Remote Pi delivers mesh messages as model input, not as commands. So the bridge drops a
 * request file and this extension picks it up:
 *
 *   ~/.pi-bridge/reload/<sessionId>.req   written by the bridge
 *   ~/.pi-bridge/reload/<sessionId>.ack   written here after the reload finishes
 *
 * The extension polls once a second. When a request arrives and Pi is idle it runs /bridge-reload
 * (no model turn). When Pi is busy it waits for agent_settled, so a running turn is never cut off.
 * Requests older than STALE_MS are ignored and deleted.
 */
import { existsSync, mkdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const DIR = join(process.env.PI_BRIDGE_HOME ?? join(homedir(), ".pi-bridge"), "reload");
const POLL_MS = 1000;
const STALE_MS = 2 * 60_000;

export default function (pi: ExtensionAPI) {
	let ctx: ExtensionContext | undefined;
	let sessionId: string | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;
	let pending = false;
	let fired = false;

	const reqPath = () => join(DIR, `${sessionId}.req`);
	const ackPath = () => join(DIR, `${sessionId}.ack`);

	/** Run /bridge-reload once Pi is idle. Called by the poller and again from agent_settled. */
	const fire = () => {
		if (!pending || fired || !ctx) return;
		try {
			if (!ctx.isIdle()) return; // busy: agent_settled calls fire() again
			fired = true;
			pi.sendUserMessage("/bridge-reload", { expandPromptTemplates: true });
		} catch {
			/* ctx went stale (session replaced): the new runtime's poller takes over */
		}
	};

	const poll = () => {
		if (!sessionId || pending) return;
		try {
			const p = reqPath();
			if (!existsSync(p)) return;
			const fresh = Date.now() - statSync(p).mtimeMs < STALE_MS;
			unlinkSync(p);
			if (!fresh) return;
			pending = true;
			fire();
		} catch {
			/* raced with the bridge or a second poller; try again next tick */
		}
	};

	pi.registerCommand("bridge-reload", {
		description: "Reload extensions, skills, prompts, themes (used by the Pi Bridge MCP)",
		handler: async (_args, c) => {
			await c.reload();
			return;
		},
	});

	pi.on("session_start", (event, c) => {
		ctx = c;
		pending = false;
		fired = false;
		try {
			sessionId = c.sessionManager.getSessionId();
			mkdirSync(DIR, { recursive: true, mode: 0o700 });
			if (event.reason === "reload") {
				writeFileSync(ackPath(), JSON.stringify({ at: new Date().toISOString(), reason: "reload" }));
			}
		} catch {
			/* no session id or unwritable dir: the bridge will report an unconfirmed reload */
		}
		if (timer) clearInterval(timer);
		timer = setInterval(poll, POLL_MS);
		timer.unref?.();
	});

	pi.on("agent_settled", () => fire());

	pi.on("session_shutdown", () => {
		if (timer) clearInterval(timer);
		timer = undefined;
		ctx = undefined;
	});
}
