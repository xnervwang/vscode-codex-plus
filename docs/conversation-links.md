# Links to your other conversations

When a reply names another of your conversations, Codex Plus shows the name as a link in the theme's link colour. Agent Plus supplies conversations from every agent it knows, including Claude Code. Codex Plus leaves the reply unchanged while Codex writes it and adds links about half a second after the reply is complete, once Codex has drawn it again.

## What becomes a link

A whole title between 「 and 」 matches if it has at least 4 characters or at least 2 Chinese, Japanese or Korean characters. Without brackets, the whole title must be at least 10 characters wide (a Chinese, Japanese or Korean character counts as two), with no letter or digit immediately before or after it. These minimums keep short titles from matching ordinary words. A full conversation ID also matches, as do its first 8 characters if no other conversation's ID starts with them.

Codex Plus skips the conversation the reply belongs to, placeholder titles such as "untitled" and "New chat", code blocks and text that is already a link. Only conversation IDs can become links in inline code, and an ID stays unlinked wherever it appears next to a slash or is followed by a file extension.

## Opening a linked conversation

Hover over a link to see the conversation's title, its agent, the first 8 characters of its ID and how long ago it was active. If several conversations have the same title, the link opens the one that was active most recently, and the hover lists the others.

Clicking a link opens the conversation through Agent Plus. A VS Code window already showing the conversation brings it to the front; otherwise, Agent Plus follows its usual rule for that agent, which for Codex offers "Open it here".

`codexPlus.conversationLinks` is on by default. The links add nothing to what Codex sends the model.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.conversationLinks` | `true` | Links in replies to your other conversations |
