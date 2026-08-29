# DshOmniFile (dsh-omnifile)

> A file-adaptation plugin for DSH: **drag & drop / paste / multi-select / official `@file`** to attach local files, parse documents with anydoc, recognize images with a multimodal model, and feed the results to your main model.
>
> English | **[中文](README.md)**

## Features

- **File intake**: drag files onto the window, paste them into the composer, or use the **Upload** button to multi-select. Files are inserted as 📂-icon chips with a shortened name at the front of the composer; the composer is re-focused automatically and multiple files at once are supported.
- **Official `@` reuse**: no separate `@` source anymore — it adopts DSH's built-in `@file` completion (`@path` / `@"path with spaces"`) instead. The picked file is parsed/recognized to md in the background right away, and shows the usual expandable card + 📂 open-source in chat; no extra marker text is injected into the message, so the official `@` model-side behavior is unchanged.
- **Document parsing**: supports common formats — Office docs, PDF, spreadsheets, EPUB, CSV, etc. (`.doc/.docx/.ppt/.pptx/.xls/.xlsx/.pdf/.odt/.ods/.odp/.rtf/.epub/.csv` and variants) plus plain text (`.json/.txt/.md/.html/.shtml`); image-only/scanned PDFs are recognized page by page.
- **Multimodal image recognition**: images, document-embedded images and scanned PDFs are turned into text descriptions by your configured multimodal model; identical images are cached by content to avoid repeated calls.
- **Background parsing + send-wait**: parsing starts immediately on selection; clicking send waits for any in-flight files to finish before dispatching the message. Progress is shown live, and you may remove any file freely without affecting the send.
- **File cards in chat**: each user message shows a one-line file card (icon + name); click to expand/collapse the parsed full text, or the 📂 button to open the source file with your default app.
- **Text-only main model enhancement**: for models without image input, image blocks are automatically rewritten into multimodal text descriptions (informed by your current question) at send time; image-capable models see the images directly.
- **omnifile tool**: the main model can parse local files on demand.
- **Message navigation**: a compact dot bar on the right of the chat lets you jump back to each user message.

## Prerequisites

- DSH **0.1.2-alpha.1 or newer** (Desktop or Web).
- A **multimodal model that accepts image input**, configured under Settings → Models (see Configuration).

## Deployment

Install with the DSH plugin command (pulls the GitHub repo, installs and enables the bundle):

```bash
dsh plugin --profile web add github:zuuky/dsh-omnifile
```

After installing:

1. Add an `omnifile:` section to `$DSH_HOME/settings.yaml` (see Configuration); if your main model is text-only, point `agent-default-model.provider` to the matching `omnifile-*` variant (skip for image-capable main models).
2. **Restart DSH Desktop** (or dsh web).

## Configuration

Pick a multimodal model in DSH Settings → Models, then select it in this plugin's settings page to save a single `providerRef` reference (the dropdown annotates image capability: 🖼 image input / 📝 text-only; choose a 🖼 model — text-only models fail for recognition).

Common keys you can override in `settings.yaml`:

```yaml
omnifile:
  providerRef: llm-pi-ai/vision/general-model   # unique ref of the multimodal model picked in Settings → Models
  describePrompt: '请按要求描述这张图片。'      # fixed prompt sent to the multimodal model for recognition
  timeoutMs: 60000            # per multimodal call timeout (ms)
  maxFileBytes: 52428800      # max single-file size (50MB)
  maxBatchFiles: 20           # total files allowed per upload (images are files too; trims beyond with a notice)
  concurrency: 1              # multimodal recognition concurrency (queues beyond the limit, never rejects)
  temperature: 0.7            # sampling temperature (0-2)
  maxTokens: 8192             # max output tokens per recognition call
```

Other options (sampling top_p, thinking mode, filename length, document image/char limits, etc.) stay at sensible defaults — no need to configure.

## Usage

1. Add files via **drag & drop / paste / upload button / official `@file` (`@path` or `@"path with spaces"`)** — the composer shows file chips (multiple at once; images use DSH native attachments) and is re-focused automatically so you can keep typing or picking.
2. Parsing starts **immediately** in the background; progress appears on the chip, and a collapsible file card is generated in the chat once done.
3. Click **send**: if files are still parsing it waits first (progress line at the bottom of the conversation), then dispatches the message and the model answers.
4. On a chat card, click 📂 to open the **source file**, or click the row to expand the parsed full text.

## Architecture

The plugin source is organized by feature, split into host/client sides at runtime:

```text
src/core/      shared layer: constants/markers/utils, host config/paths/HTTP/limiters, etc.
src/host/      host composition root (apply entry that wires each feature's services & routes)
src/client/    client composition root (apply entry that wires each feature's UI installers)
src/features/  feature modules:
               file-intake   file intake (drag/paste/upload, official-@ adoption, chips, send-wait)
               file-parsing  document parsing (anydoc + plain-text decode)
               vision        multimodal recognition (model enumeration, provider resolve, content cache, concurrency)
               variants      text-only main-model enhancement (omnifile-* image variants)
               omnifile-tool the tool the main model can call
               chat-card     file cards in chat (parse markers + official @file mentions)
               navigation    message navigation in a session
               settings      settings panel
```

Build outputs keep three entry points (host / client / shared); layout and dependency conventions are detailed in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Limitations

- **`@` relies on DSH's official @file**: the `@` completion is provided by the host (dsh-client-ui-reference / file-reference service); if the host lacks it, `@` is unavailable, while drag/drop/paste/upload still work.
- **Recognition depends on a multimodal model**: you must pick an image-capable (🖼-annotated) model in Settings → Models, or image / document-image / scanned-PDF recognition will fail; the built-in DSH DeepSeek is text-only and cannot recognize images.
- **Document content is never truncated**: the parsed Markdown is handed to the main model in full; a very large document may exceed the model's context (handled by the model itself), but the plugin will not cut content and lose meaning.
- **Counts / concurrency**: the number of files per upload is capped by `maxBatchFiles` (trims beyond with a notice); recognition of many images is queued by `concurrency`.
- The plugin never sends your content to third-party clouds; multimodal calls go only to the endpoint you configure (local/private).

## License

MIT
