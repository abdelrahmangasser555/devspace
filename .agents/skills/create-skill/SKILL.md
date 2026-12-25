---
name: create-skill
description: Create or correct a repo skill and list it in AGENTS.md. Use when a procedure will be repeated or a skill is wrong.
---

# Create a skill

Skills live only in `.agents/skills/<name>/SKILL.md`. Claude Code reads the same folders through symlinks in `.claude/skills/`.

## Steps

1. Choose a short hyphenated name that matches the folder.
2. Write `.agents/skills/<name>/SKILL.md` with frontmatter `name` and `description`, then numbered steps, the commands to run, and how to know the work is done.
3. Link it for Claude Code:

   ```bash
   mkdir -p .claude/skills
   ln -sfn ../../.agents/skills/<name> .claude/skills/<name>
   ```

4. Add the skill name to the skills list in `AGENTS.md`.
5. If an existing skill is wrong, edit that skill immediately. Do not leave a second copy.
6. Run `pnpm lint`.

## Done when

The skill is listed, linked, and the agent-doc check passes.
