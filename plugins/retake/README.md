# Retake

Your app changed. The walkthrough you recorded last week did not.

Retake lets Claude Code perform a real browser walkthrough, save the steps, and record it again after the UI changes. You get a silent MP4, scene stills and a proof log. It records a running website, not AI-generated video.

## What you can ask

- “Record a short walkthrough of the search flow in my local demo app. Use sample data and keep it silent.”
- “Rerun the saved onboarding walkthrough after these button changes. Fix selectors against the live page first.”
- “Change the captions on the current preview, then render the final video without another browser recording.”

## Requirements and installation

Use Claude Code on a machine with Node.js 20+ and `npx` on PATH, in the project folder that should hold the recordings. The app must already be running and accessible without a new sign-in. Use a demo account and sample data, never production customer records.

Once this change is published to the repository's default branch, install from GitHub in Claude Code:

```text
/plugin install retake --marketplace glebbogachev00/retake
```

Or add the catalog, then install its plugin:

```text
/plugin marketplace add glebbogachev00/retake
/plugin install retake@retake-tools
```

This is the project's own catalog, not an approved Anthropic directory listing. It does not depend on Anthropic organization verification.

For a local checkout, start Claude Code with `claude --plugin-dir ./plugins/retake`. Run `/retake:demo` or ask for a walkthrough. The directory listing is intended for Claude Code; this package has not been qualified for browser chat, Cowork, Windows or native mobile recording.

Burned-in captions need an FFmpeg build with the `drawtext` filter. The bundled Linux binary in Retake 0.18.0 lacks that filter. The plugin prefers a compatible `ffmpeg` already on PATH, or respects an explicit `FFMPEG_BIN` path; it never installs a system package for you. If neither is available, use the bundled renderer without burned-in captions or install a full FFmpeg build before enabling them.

The plugin launches its readable `server.mjs` adapter, which starts the exact npm release named in `backend.json`. `npx` downloads that package and its dependencies on first use. The launcher uses a temporary npm working folder to avoid confusing the pinned release with a project package of the same name; Retake still reads and writes the real project workspace, and the temporary folder is removed when the backend exits. Retake can download Chromium and ffmpeg when needed, and applies its documented local recorder patches. Allow disk space and network access for these first-use downloads. No global Retake installation or separate `retake install` command is required.

## What this plugin exposes

Nine local MCP tools: inspect a web page; list, read and write demo manifests; dry-run steps; record a take; render it; read receipts; inspect scene frames. The included skill prepares a manifest, checks its steps without recording, records a preview, checks the visible result and then renders the final take. The default workspace is `.retake/claude/` inside the project. Within it, manifests go in `demos/` and videos and logs in `outputs/`. `RETAKE_ROOT` can select another dedicated workspace. The launcher refuses a workspace containing a `.env` file and does not read the project root's `.env`. Use literal sample data; environment-variable interpolation in manifests is rejected.

Retake 0.18.0 permits caption-only rerenders while a preview cycle is open, then one final render. Its MCP server refuses further edits to an already-finalized cycle; this plugin does not bypass that restriction. Finish caption changes before finalizing.

This directory profile only accepts JSON-form manifests, saved with Retake's `.yaml` extension. JSON is valid YAML. Before executing a manifest, the adapter checks it again. Existing handwritten YAML needs review and conversion before it can run through this profile.

The adapter excludes Retake's separate model-drafting, AI-judging, Watch, native-app, process-starting, login and sharing tools. It rejects narration, music, scripted steps, seed commands, uploads and downloads. It disables Retake's model-provider selection for this server and does not forward arbitrary parent environment variables. The backend is launched only in that dedicated, dotenv-free workspace; ordinary package-manager configuration can still apply to dependency downloads. These are enforced limits in this adapter, not just a request to Claude. The wider Retake CLI has additional capabilities that are not part of this plugin. This adapter is not a filesystem or operating-system sandbox.

## Data and network access

Claude receives requested page text/selectors, manifest contents, proof logs and any scene images returned by the tools. Browser actions contact the app you chose and any resources that app loads. This profile does not request credentials or read the project's `.env`; it refuses a recording workspace that contains one. Installing packages and browser/media dependencies contacts their distributors. Recordings and manifests remain local unless you deliberately move or upload them. Do not assume recording a page removes sensitive information from it.

There is no Retake-hosted service for this plugin. See [the privacy policy](PRIVACY.md) for storage, retention and third-party handling. Claude plan usage still follows Anthropic's terms; this profile does not initiate a separate AI-provider call or synthesize speech.

## Troubleshooting and support

If the tools do not appear, reload plugins or restart Claude Code and inspect `/mcp`. Check `node --version` and `npx --version`. If the app cannot be reached, start it yourself and provide its actual URL. A failed dry run needs corrected selectors or waits before recording. If a package/browser download fails, resolve the network or Node installation problem and retry; do not substitute an unpinned package version.

Report product or security concerns to [the maintainer on GitHub](https://github.com/glebbogachev00) or [open a GitHub issue](https://github.com/glebbogachev00/retake/issues) without credentials or private recordings. Source code is [MIT-licensed](LICENSE).
