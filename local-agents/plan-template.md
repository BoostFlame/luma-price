# Plan template

The architect fills in these sections through its structured answer, and the runner posts them on the ticket in this layout. Every plan has all nine sections in this order, at every risk level. A low-risk plan needs only a line or two in each. Sections 1 to 4 are for the project owner and take about a minute to read; 5 to 9 are for the developer.

Every version is a new comment on the ticket: Plan v1, Plan v2 and so on. The runner numbers them. An older version is never edited or deleted.

```markdown
# Plan v<N>

**What changed since v<N-1>**: <what changed>
**Why**: <the reason>
**Asked by**: <role, such as the project owner, or the agent that found the problem>

## 1. In short
<What will change in the app, in three sentences at most, with no code terms.>

## 2. Risk
<Low, medium or high>: <the reason>. <Approval needed: yes or no. The runner fills this in: high risk always needs it.>

## 3. Decisions
| Question | Answer | What the architect recommended |
|---|---|---|

## 4. What could go wrong
| Risk | How the plan avoids it | How to undo it |
|---|---|---|

## 5. Tests
| Criterion | Test | Type | Why it fails today |
|---|---|---|---|

## 6. Files
| File | Add, change or delete | Exact change |
|---|---|---|

## 7. Steps
1. <What to do>. After this: <what is true>.

## 8. Technical choices
- <What the architect decided alone>: <why>.

## 9. Not included
- <What this ticket leaves out.>
```

For v1, the opening lines read "First version" and name who asked for the ticket.
An empty section says "None", so nobody wonders whether it was forgotten.
