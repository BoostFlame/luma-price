# Shell rules for every agent

The workflow runs you in "don't ask" mode: a command that isn't on your allowed list is blocked, not asked about. These rules keep you inside the list.

- **Values come from your prompt.** The ticket number, branch, round, PR, workspace folder and app URL are written in your prompt. Type them as plain text. Don't look them up with commands (`pwd`, `echo`, `env`, `git branch`) and don't write `$VARIABLES` in a command. Where these docs show `<issue>`, `<branch>`, `<pr>`, `<round>` or `<workspace>`, put the value from your prompt.
- **One plain command per call.** No `&&`, `;`, `|`, `cd`, redirects (`>`, `<`), `$(...)` or backticks.
- **Only the commands in your prompt's "Commands you can run" work.** Everything else is blocked.
- **Prefer file tools.** Read instead of `cat`, Glob instead of `find`, Grep instead of `grep`, Write to create a file (it creates missing folders, so you rarely need `mkdir`).
- **A blocked command is not the end.** Use an allowed command or a file tool instead. Return `blocked` only when the task truly can't be done with what you have, and name the exact command that was blocked and why you needed it.

## Progress updates
If your prompt lists `bash /tmp/trusted/progress.sh`, post short progress lines to the ticket's status comment, which the project owner watches instead of the Actions log. Only agents whose job can write to the ticket have it (today, the architect). The dev and design agents run with a read-only token, so their prompts don't list it: they report through their structured output only.

```bash
bash /tmp/trusted/progress.sh "Read the ticket and spec; starting option A."
```

- Post when you start and finish each major step: about 4 to 8 lines a run, not every command.
- One plain sentence in English for the project owner: what you did or are doing, never file contents, secrets or long output.
- The workflow posts the start and the final result itself, so don't announce those.
