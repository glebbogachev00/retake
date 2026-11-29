# Retake Claude plugin privacy policy

Prepared 29 November 2026. This policy covers the Retake directory plugin in this folder, not unrelated Retake CLI features. Maintainer: Gleb Bogachev, https://github.com/glebbogachev00.

## Data used

On your request, the local tools inspect the demo page, receive walkthrough instructions as a manifest, perform browser actions and save recordings. This can include page text, names or email addresses visible in the app, selectors, screenshots, video frames and step logs. Use sample data and an app you are authorized to record. The plugin does not deliberately collect customer records, but it cannot know whether a visible page contains personal information.

Unlike the full Retake CLI, this profile uses a separate `.retake/claude/` workspace by default and refuses to start if the selected recording workspace contains a `.env` file. It does not read the project root's `.env`. It also rejects environment-variable interpolation in manifests and does not offer login/secret-entry tools, enable model-provider selection or require credentials. The plugin is not an operating-system sandbox and its Node process has the permissions of the account running it.

## Where data goes

Manifests are written under the local workspace's `demos/` folder. Recordings, stills and proof logs are written under `outputs/` or an explicitly configured output location. Retake can also keep browser/media dependencies in local cache folders. The launcher creates a temporary folder containing only npm launcher metadata, separate from the project, and removes it when the backend exits. Tool responses send the requested text, logs and images back to Claude; Anthropic handles them under your Claude agreement and privacy settings.

The browser contacts the app URL you supplied and the resources that page loads. Those services receive ordinary browser requests and are governed by their own policies. `npx` contacts the npm registry to download the pinned Retake release and dependencies; Chromium and ffmpeg may be downloaded from their distributors. The adapter does not configure a remote Retake backend, a public upload endpoint or a Retake UI connection.

This profile blocks AI narration, model drafting and AI image judging. It does not call those providers on your behalf. It does not scrape Claude memory, chat history or unrelated conversations. It does not create an advertising profile.

## Retention and control

There is no developer-operated retention service for this plugin. Local artifacts remain on your computer until you delete them; there is no automatic expiry. Delete the relevant `demos/` and `outputs/` entries when no longer needed, along with any copies you made elsewhere. Removing the plugin does not itself delete your recordings. Anthropic and the app being recorded have their own retention policies, outside this plugin's control.

The maintainer does not automatically receive your recordings, manifests or tool responses. If you choose to send a support report, send only the minimum non-sensitive details. For product or privacy concerns, contact the maintainer at https://github.com/glebbogachev00 or use https://github.com/glebbogachev00/retake/issues without posting secrets or private recordings.
