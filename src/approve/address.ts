/** Which addresses Screening opens by itself: one on this computer, or a test space the person named.
    Its own module, so the recorder of a run and the gate that calls it do not import each other. */
import { hostName, isLocalHost, isTestSpace, originOf } from "../watch/spaces.js";

/** Why Retake will not open this address, in one sentence, or null. Nothing here can be overridden: a person who
    wants a remote app pictured says it is a test space, the one question Watch already asks. */
export function refuseAddress(root: string, url: string): string | null {
  const origin = originOf(url);
  if (!origin) return `"${url}" is not a web address Retake can open (http or https).`;
  let host = "";
  try { host = new URL(origin).hostname; } catch { /* checked below */ }
  if (!isLocalHost(host) && !isTestSpace(root, origin)) return `${hostName(origin)} is not on this computer and not marked as a test space, so Retake won't open it. Give an address on this computer, or a picture.`;
  return null;
}
