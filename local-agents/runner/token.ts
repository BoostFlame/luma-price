import { KEYCHAIN_SERVICE } from "./config.ts";
import { exec, ToolError } from "./exec.ts";

export const HOW_TO_SAVE = [
  "The Claude sign-in token isn't saved on this Mac. To fix it, in a terminal:",
  "  1. Run: claude setup-token",
  "     Sign in with the Claude subscription and copy the token it shows.",
  `  2. Run: security add-generic-password -U -s ${KEYCHAIN_SERVICE} -a "$USER" -w`,
  "     Paste the token when it asks. Nothing appears while you paste.",
].join("\n");

/** Reads the token from the macOS Keychain. It is never written anywhere else. */
export async function readToken(security = "security"): Promise<string> {
  const found = await exec(security, [
    "find-generic-password",
    "-s",
    KEYCHAIN_SERVICE,
    "-w",
  ]);
  const token = found.stdout.trim();
  if (found.code !== 0 || !token) throw new ToolError(HOW_TO_SAVE);
  // The Keychain prompt cuts long text, and an API key would cost money per use.
  if (!/^sk-ant-oat[\w-]{40,}$/.test(token))
    throw new ToolError(
      `The saved token doesn't look like one from \`claude setup-token\`.\n${HOW_TO_SAVE}`,
    );
  return token;
}
