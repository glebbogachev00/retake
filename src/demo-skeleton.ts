/**
 * `retake demo new <name> <url>`: a demo to start from, every part a first demo uses written out and
 * explained where it is used. An agent with no MCP tools used to go looking through Retake's installed
 * files for an example manifest, one permission prompt per look.
 */
import fs from "node:fs";
import path from "node:path";

export const demoName = (name: string) => {
  const n = name.trim().toLowerCase().replace(/\.ya?ml$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!n) throw new Error(`“${name}” can't name a demo: use letters, digits and dashes, such as first-invoice`);
  return n;
};

export function demoSkeleton(name: string, title: string, url: string): string {
  return `# ${title}: a Retake demo. Check it with \`retake demo validate demos/${name}.yaml\`, then
# \`retake demo dry demos/${name}.yaml\` until every step passes, then
# \`retake demo run demos/${name}.yaml --preset preview-fast\` for the first, silent take.
name: ${name}
title: ${JSON.stringify(title)}
url: ${url}
mode: demo                 # a walkthrough of how it works; "launch" only for a public launch cut
captions: false            # silent, no captions, unless the person asks

# Behind a login? Retake fills these from the test account the person saved in the Retake window;
# a missing one stops the dry run at once and opens that form. Never a password in this file.
# auth:
#   storageState: ../.auth/${name}.json
#   setup:
#     - { action: fill, selector: "#email", text: "\${LOGIN_USER}", secret: true }
#     - { action: fill, selector: "#password", text: "\${LOGIN_PASSWORD}", secret: true }
#     - { action: click, selector: "button[type=submit]" }

steps:
  # A scene at each beat: its label names the still and the line in the proof log.
  - { action: scene, label: start, caption: "Where it starts." }
  - { action: waitFor, selector: "body" }        # wait for the result, not a fixed time
  - { action: wait, ms: 1500 }                    # a breath to see it
  # - { action: click, selector: "button:has-text('New invoice')" }
  # - { action: type, selector: "#customer", text: "Northwind Bakery (fictional)" }
  # - { action: click, selector: "button[type=submit]" }
  # - { action: waitFor, selector: "text=Invoice created" }
  - { action: scene, label: result, caption: "What the viewer should see at the end." }
  - { action: wait, ms: 2500 }

outputs:
  thumbnail: { scene: result }
`;
}

/** Write demos/<name>.yaml; never over one that is there. */
export function writeDemoSkeleton(root: string, name: string, url: string): string {
  const n = demoName(name);
  const file = path.join(root, "demos", `${n}.yaml`);
  if (fs.existsSync(file)) throw new Error(`demos/${n}.yaml is already there: change that one, or pick another name`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const title = name.trim().replace(/\.ya?ml$/, "").replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
  fs.writeFileSync(file, demoSkeleton(n, title, url));
  return file;
}
