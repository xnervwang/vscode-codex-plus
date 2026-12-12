# Images in replies

Codex Plus's [work plan plugin](work-plan.md) tells the model that your Codex panel can show images and asks it to save each image as a PNG or SVG in the conversation's folder and link to the file's absolute path in its reply. Codex limits the thumbnail to 10rem high. The [patch](patch.md) shows the image at its own size unless it needs to scale down to fit the panel.

![A Codex reply showing a bar chart the model saved as a PNG file](../images/shots/images-in-replies.png)

## What the model is told

Codex's VS Code panel shows images linked by absolute local paths, `file://` URLs or `data:` URLs. Relative paths do not display images.

When `codexPlus.replyImages` is on (the default), the plugin sends the model a note of about 450 characters explaining that the panel shows images. It asks the model to save a PNG or SVG with an ASCII name in the conversation's folder and link to its absolute path. For a web image, it asks the model to download the file into that folder first.

The folder is `$CODEX_HOME/scratch/<working directory>/<conversation ID>/` (`CODEX_HOME` is Codex's home folder, `~/.codex` unless you set it), with each character other than a letter or digit in the working directory replaced by `-`. The plugin sends the note when a panel conversation starts and after each compaction. It skips `codex exec`, terminal conversations and Codex builds that Codex Plus has not been checked against.

## How images show

In Codex, reply images are thumbnails up to 10rem high. The patch displays each image at its own size, scaling it down as needed to fit within 640 by 480 pixels and 70% of the panel's height.

Whether the setting is on or off, the patch shows a web image as a plain link. The link text is the image's alt text, or its address if there is no alt text. Codex Plus does not fetch the image. With a ChatGPT login, Codex checks the address with OpenAI's service and can load the image before the patch turns it into a link.

Turn `codexPlus.replyImages` off and the patch shows other images as `[Image]`, with the path on hover. If the plugin sent the note earlier in the conversation, it tells the model in the next message that the panel no longer shows images. The setting has no effect when `codexPlus.enabled` is off.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.replyImages` | `true` | The note to the model and images at their own size; off shows `[Image]` |

## See also

- [What it costs in tokens](token-costs.md)
