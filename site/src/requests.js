import { archiveLink } from "./routes.js";
import {
  finalizeEvent,
  generateSecretKey,
  verifyEvent,
} from "nostr-tools/pure";
import {
  requestEvent,
  publicURL,
  publish,
  collect,
  now,
  windowSeconds,
} from "./request-protocol.js";
import { parse } from "./archive.js";

const $ = (selector) => document.querySelector(selector);
const dialog = $("#request"),
  form = $("#request-form"),
  input = $("#request-url"),
  submit = form.querySelector("button"),
  account = $("#use-signer input"),
  message = $("#request-message"),
  result = $("#request-result"),
  check = $("#check-request"),
  open = $("#open-request");
const storage = "naan.lastRequest";
let last;

function showLast() {
  $("#latest").hidden = false;
  $("#requested-url").textContent = last.url;
  check.hidden = false;
  open.hidden = true;
  result.textContent = "Check for a signed receipt from an archiving node.";
}
try {
  last = JSON.parse(localStorage.getItem(storage));
  if (
    last &&
    publicURL(last.url) === last.url &&
    Number.isSafeInteger(last.created_at) &&
    /^[a-f0-9]{64}$/.test(last.id)
  )
    showLast();
} catch {
  /* Local storage may be disabled. */
}

function signingNote() {
  $("#signing-note").textContent = account.checked
    ? "Your public key will be linked to this request."
    : "NAAN will sign with a one-time key in this browser. No account needed.";
}
$("#request-open").onclick = () => {
  if (!submit.disabled) {
    input.value = publicURL($('input[type="search"]').value.trim()) || "";
    $("#use-signer").hidden = typeof window.nostr?.signEvent !== "function";
    account.checked = false;
    signingNote();
    message.textContent = "";
  }
  dialog.showModal();
  dialog.scrollTop = 0;
};
account.onchange = signingNote;
$("#request .close").onclick = () => dialog.close();

form.onsubmit = async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  const url = publicURL(input.value.trim());
  if (!url) {
    message.textContent =
      "Use a public http or https URL without a password, IP address or custom port.";
    input.focus();
    return;
  }
  input.value = url;
  submit.disabled = input.disabled = account.disabled = true;
  try {
    const draft = requestEvent(url);
    const expected = JSON.stringify(draft.tags);
    let signed;
    if (account.checked) {
      message.textContent = "Waiting for your Nostr signer…";
      signed = JSON.parse(
        JSON.stringify(await window.nostr.signEvent(structuredClone(draft))),
      );
      if (
        signed.kind !== draft.kind ||
        signed.created_at !== draft.created_at ||
        signed.content !== draft.content ||
        JSON.stringify(signed.tags) !== expected ||
        !verifyEvent(signed)
      )
        throw Error();
    } else signed = finalizeEvent(draft, generateSecretKey());
    message.textContent = "Waiting for relay confirmation…";
    const count = await publish(signed);
    if (!count) {
      message.textContent =
        "No relay confirmed the request. Try again later or use a Nostr signer.";
      return;
    }
    last = { id: signed.id, created_at: signed.created_at, url };
    try {
      localStorage.setItem(storage, JSON.stringify(last));
    } catch {}
    showLast();
    result.textContent =
      count +
      " " +
      (count === 1 ? "relay accepted" : "relays accepted") +
      " your request. Waiting for a node to save the page.";
    input.value = "";
    message.textContent = "";
    check.focus();
  } catch {
    message.textContent =
      "Could not sign or send the request. Check your signer and connection.";
  } finally {
    submit.disabled = input.disabled = account.disabled = false;
  }
};
check.onclick = async () => {
  const current = last;
  check.disabled = true;
  result.textContent = "Looking for signed receipts…";
  try {
    const events = await collect({
      kinds: [4554, 30041],
      "#r": [current.url],
      since: current.created_at,
      limit: 30,
    });
    if (current !== last) return;
    const match = events
      .map(parse)
      .filter(
        (item) =>
          item?.source === current.url &&
          item.date.getTime() >= current.created_at * 1000,
      )
      .sort((a, b) => b.date - a.date)[0];
    if (match) {
      const linked = match.e.tags.some(
        (t) => t[0] === "e" && t[1] === current.id,
      );
      result.textContent = linked
        ? "A node published a receipt for your request."
        : "A capture has been published since your request.";
      open.href = archiveLink(match.e.id);
      open.onclick = () => dialog.close();
      open.hidden = false;
      check.hidden = true;
    } else
      result.textContent =
        now() - current.created_at > windowSeconds
          ? "No new capture found within the usual request window. You can request it again."
          : "No new receipt found yet. Check again in a few minutes.";
  } catch {
    if (current === last)
      result.textContent = "Could not reach the relays. Try again later.";
  } finally {
    check.disabled = false;
  }
};
