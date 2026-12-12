# Getting started

Install Codex Plus, trust its work plan hooks and reload the VS Code window, as [The first start](#the-first-start) describes. You'll then see its additions in your Codex conversations, on their tabs and in Agent Plus.

## Requirements

You need VS Code 1.96 or later on Linux, macOS or Windows. A few features work only on Linux, such as finding the commands a conversation left running detached; see [Known limits](known-limits.md).

Codex Plus requires Codex, OpenAI's VS Code extension (`openai.chatgpt`). Codex ships a build about every week. Each Codex Plus release is checked against particular Codex builds. Codex Plus can patch an untested build too, as long as it finds the one place in Codex's code that the patch needs. See [Patching Codex](patch.md#a-codex-version-not-supported-yet).

Agent Plus (`xnervwang.agent-plus`) is the companion extension that provides the session list, the Work plan view and the Conversations view.

For the work plan, you need Python 3.7 or later on the machine where Codex runs. On Windows, Codex Plus can download a copy for you. See [The work plan in Codex](work-plan.md#python).

In a Remote-SSH window, Codex runs on the remote machine. Install Codex Plus and Agent Plus there too.

## Install

Install Codex Plus from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.codex-plus) or [Open VSX](https://open-vsx.org/extension/xnervwang/codex-plus). You can find it by searching for "Codex Plus" in VS Code's Extensions view. Codex and Agent Plus are dependencies, so VS Code installs either extension if it's missing.

### From .vsix files

If the marketplace your editor uses does not have Agent Plus (`xnervwang.agent-plus`), install Agent Plus's `.vsix` first. Then build Codex Plus from a clone of [its repository](https://github.com/xnervwang/vscode-codex-plus) and install it:

```sh
code --install-extension xnervwang.agent-plus-<version>.vsix
bash build/pack.sh
code --install-extension build/xnervwang.codex-plus-<version>.vsix
```

## The first start

When Codex Plus starts, it installs its work plan plugin into Codex and patches Codex's installed files without asking. See [Patching Codex](patch.md). In Restricted Mode, where you haven't trusted the workspace in VS Code, Codex Plus installs nothing into Codex and doesn't patch it.

Choose `Trust them` in the "Trust the work plan hooks in Codex?" dialog. See [Trusting the plugin's hooks](work-plan.md#trusting-the-plugins-hooks).

When Codex Plus offers to reload the window, accept the prompt. The additions to Codex's page appear only after Codex Plus applies the patch and the window reloads.

## Your first conversation

Open a new Codex conversation in a tab using the Codex button on the editor's tab bar. You can also choose `New in tab` in the Conversations sidebar, where Agent Plus shows its session list. See [Tabs](tabs.md). Write to Codex as usual.

## Where you see Codex Plus

![A Codex conversation beside its work plan in Agent Plus](../images/shots/codex-plus-work-plan.png)

In Agent Plus, your conversation appears in the [session list](session-list.md) in the Conversations sidebar and in the Conversations view in the panel. Once Codex keeps a work plan for the conversation, the Work plan view shows it. See [The work plan in Codex](work-plan.md).

In the conversation, each message and reply has its [time](times.md) above it. [The rail of your messages](message-rail.md) runs along the right edge. [The message box's toolbar](message-box-toolbar.md) has an information button, a note button and a context meter. Once the conversation has a plan, [the plan bar](plan-bar.md) appears just above the message box.

On the conversation's tab, a dot on Codex's logo is green while a turn runs. It becomes a green ring while only work the conversation started is still running. The dot is red while Codex waits for your permission or an answer. An envelope appears after the tab title while a reply is unread. See [Tabs](tabs.md).

### Commands

Run `Codex Plus: Show Status` to see what's installed, what's patched and what's registered with Agent Plus. The command writes to the Codex Plus output channel. See [Show Status and what runs in the background](status.md).

`Codex Plus: Settings` opens VS Code's Settings editor with the filter set to Codex Plus. [Settings and commands](settings.md) lists each setting with the chapter that explains it.

To turn off Codex Plus's additions, run `Codex Plus: Turn Off` ([Patching Codex](patch.md#turning-the-additions-off)). To stop Codex Plus from adding anything to what Codex sends the model, set Agent Plus's token mode to `Interface features` ([What it costs in tokens](token-costs.md)).
