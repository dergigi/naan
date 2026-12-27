const $ = (id) => document.getElementById(id);
if (location.hash) {
  sessionStorage.setItem("token", location.hash.slice(1));
  history.replaceState(null, "", "/");
}
const token = sessionStorage.getItem("token");
async function api(path, body, signal) {
  const res = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw Error(await res.text());
  return path.startsWith("files/") ? res.blob() : res.json();
}
function error(e) {
  $("error").textContent = e.message;
}
function add(parent, tag, value) {
  const el = document.createElement(tag);
  el.textContent = value;
  parent.append(el);
  return el;
}
async function download(j) {
  try {
    const object = URL.createObjectURL(await api("files/" + j.ID));
    const a = document.createElement("a");
    a.href = object;
    a.download = new URL(j.URL).hostname + ".html";
    a.click();
    setTimeout(() => URL.revokeObjectURL(object), 30000);
  } catch (e) {
    error(e);
  }
}
let previous = "",
  statusData;
function render(s) {
  statusData = s;
  $("node-name").textContent = s.Name;
  $("settings-label").textContent = firstVisit(s) ? "Set up node" : "Settings";
  $("customize").hidden = false;
  $("panel").hidden = false;
  const local = s.Settings.Policy === "local";
  $("state").textContent = local
    ? "Local only"
    : s.Message
      ? "Check relays"
      : "Public · " +
        (s.Settings.Policy === "follows"
          ? "My follows"
          : policies[s.Settings.Policy]);
  $("state").classList.toggle("attention", !local && !!s.Message);
  $("stats").textContent = s.Pending
    ? s.Pending + " pending"
    : s.Saved
      ? s.Saved + " saved"
      : "";
  $("key").textContent = s.Identity;
  $("location").textContent = s.Directory + "/archives";
  $("current").textContent =
    s.Settings.Policy === "local"
      ? "Relay monitoring is off. You can still save websites here."
      : s.Reachable +
        " of " +
        s.Relays +
        " relays answered the last check. " +
        s.Message;
  $("pause").hidden = s.Settings.Policy === "local";
  if (!wizardPage.hidden && page === "example" && exampleJob) {
    const current = s.Jobs?.find((job) => job.ID === exampleJob.ID);
    if (current && current.State !== exampleJob.State) showJob(current);
  }
  if (previous === JSON.stringify(s.Jobs)) return;
  previous = JSON.stringify(s.Jobs);
  const jobs = $("jobs");
  jobs.replaceChildren();
  if (!s.Jobs?.length) add(jobs, "p", "Your first capture will appear here.");
  for (const j of s.Jobs ?? []) {
    const line = add(jobs, "article", "");
    const info = add(line, "details", "");
    const summary = add(info, "summary", "");
    const host = new URL(j.URL).hostname;
    add(summary, "b", j.Title || host);
    const status = add(
      summary,
      "small",
      (j.Title ? host + " · " : "") + j.State,
    );
    if (j.Error) status.className = "attention";
    add(info, "p", j.URL);
    if (j.Error) add(info, "p", j.Error).className = "attention";
    if (j.Path) {
      const button = $("download").content.firstElementChild.cloneNode(true);
      button.title = "Download HTML";
      button.setAttribute(
        "aria-label",
        "Download HTML for " + (j.Title || host),
      );
      button.onclick = () => download(j);
      line.append(button);
    }
  }
  showJobs();
}
function showJobs() {
  const more = $("more");
  const expanded = more.getAttribute("aria-expanded") === "true";
  const rows = [...$("jobs").querySelectorAll("article")];
  rows.forEach((row, i) => (row.hidden = !expanded && i >= 3));
  const errors = rows
    .slice(3)
    .filter((row) => row.querySelector(".attention")).length;
  more.hidden = rows.length <= 3;
  more.textContent = expanded
    ? "Show fewer"
    : "Show " +
      (rows.length - 3) +
      " more" +
      (errors ? " (" + errors + " with issues)" : "");
}
$("more").onclick = () => {
  $("more").setAttribute(
    "aria-expanded",
    $("more").getAttribute("aria-expanded") !== "true",
  );
  showJobs();
};
async function refresh() {
  try {
    render(await api("status"));
  } catch (e) {
    $("state").textContent = "Disconnected";
    $("panel").hidden = true;
    $("customize").hidden = true;
    error(e);
  }
}
async function action(path, body) {
  $("error").textContent = "";
  try {
    await api(path, body);
    await refresh();
    return true;
  } catch (e) {
    error(e);
  }
}
$("save").onsubmit = async (e) => {
  e.preventDefault();
  if (await action("archive", { URL: $("url").value })) $("url").value = "";
};
if (token) {
  refresh();
  setInterval(refresh, 3000);
} else {
  $("state").textContent = "Locked";
  $("error").textContent =
    "Run naan dashboard in your terminal and open the private link.";
}

$("pause").onclick = async () => {
  if (saving) return;
  setSaving(true);
  try {
    await api("settings", { Policy: "local" });
    setup.close();
    await refresh();
  } catch (err) {
    issue(err.message);
  } finally {
    setSaving(false);
  }
};
const setup = $("setup"),
  wizardPage = $("wizard-page"),
  form = $("configure");
function firstVisit(s) {
  return !s.Settings.Profile && !localStorage.getItem("setupSkipped");
}
const policies = {
  local: "Local only",
  self: "Only me",
  follows: "Me and people I follow",
  everyone: "Everyone",
};
const policy = () => form.elements.policy.value;
let page,
  original,
  initial,
  draft,
  selected,
  wizard,
  saving = false;
let lookup, resolvedOwner;
const ownerInput = () =>
  $("owner")
    .value.trim()
    .replace(/^nostr:/i, "");
function needsLookup() {
  return !$("identity").hidden && /[.@]/.test(ownerInput());
}
function resetLookup() {
  lookup?.abort();
  lookup = null;
  resolvedOwner = null;
  $("lookup").hidden = true;
  $("owner-note").classList.remove("sr-only");
  if (page !== "access") return;
  $("next").disabled = false;
  $("owner-note").textContent = needsLookup()
    ? "The node will ask this domain for the public key."
    : "Use your personal identity. The node signs with its own key.";
  $("next").textContent = needsLookup()
    ? "Look up"
    : wizard && !editingRow
      ? "Continue"
      : "Review";
  issue("");
}
$("owner").oninput = resetLookup;
setup.onclose = () => {
  if (!wizard) resetLookup();
};
async function lookupOwner() {
  const request = new AbortController();
  const address = ownerInput();
  lookup = request;
  issue("");
  $("next").disabled = true;
  $("owner-note").textContent = "Looking up your public key…";
  try {
    const { Owner } = await api(
      "resolve-owner",
      { Owner: address },
      request.signal,
    );
    if (request.signal.aborted) return;
    if (!/^npub1[a-z0-9]{58}$/.test(Owner)) throw Error("No public key found.");
    resolvedOwner = { address, npub: Owner };
    $("lookup").hidden = false;
    $("owner-note").classList.add("sr-only");
    $("owner-note").textContent = "NIP-05 lookup successful.";
    $("next").textContent = wizard && !editingRow ? "Continue" : "Review";
  } catch (e) {
    if (request.signal.aborted) return;
    $("owner-note").textContent = "";
    issue(e.message);
  } finally {
    if (lookup === request) {
      lookup = null;
      $("next").disabled = false;
    }
  }
}

function policyView() {
  $("identity").hidden = !["self", "follows"].includes(policy());
  resetLookup();
  $("policy-note").textContent = {
    local: "Save pages on this node. Ignore public requests.",
    self: "Publish pages you request with a 📚 reaction.",
    follows: "Publish pages requested with 📚 by you or anyone you follow.",
    everyone: "Anyone can ask your node to fetch and publish a page.",
  }[policy()];
}
form.onchange = (event) => {
  if (event.target.name === "policy") {
    issue("");
    policyView();
  }
};
function issue(text) {
  $("setup-error").textContent = text;
  if (text) $("setup-error").scrollIntoView({ block: "nearest" });
}
function servers(key) {
  const box = $(key),
    scheme = key === "Relays" ? "wss" : "https";

  box.replaceChildren();
  const list = add(box, "div", "");
  list.className = "choices";
  for (const address of new Set([...statusData.Defaults[key], ...selected])) {
    const label = add(list, "label", "");
    const check = add(label, "input", "");
    check.type = "checkbox";
    check.checked = selected.includes(address);
    add(label, "span", address);
    check.onchange = () => {
      if (check.checked && selected.length >= 8) {
        check.checked = false;
        return issue("Choose up to eight addresses.");
      }
      if (check.checked) selected.push(address);
      else selected.splice(selected.indexOf(address), 1);
      issue("");
    };
  }
  const entry = add(box, "div", "");
  entry.className = "entry";
  const input = add(entry, "input", "");
  input.type = "url";
  input.placeholder =
    scheme + "://" + (key === "Relays" ? "relay" : "blossom") + ".example.org";
  input.setAttribute(
    "aria-label",
    key === "Relays" ? "Custom relay" : "Custom Blossom server",
  );
  input.autocomplete = "off";
  input.spellcheck = false;
  const button = add(entry, "button", "Add");
  button.type = "button";
  button.className = "secondary";
  button.onclick = () => {
    try {
      const url = new URL(input.value.trim());
      if (
        url.protocol !== scheme + ":" ||
        url.username ||
        url.password ||
        url.port ||
        url.href.includes("?") ||
        url.href.includes("#") ||
        !url.hostname.includes(".") ||
        url.hostname.includes(":") ||
        /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) ||
        (key === "Mirrors" && url.pathname !== "/")
      )
        throw Error();
      const value = url.origin + (url.pathname === "/" ? "" : url.pathname);
      if (selected.includes(value))
        return issue("That address is already selected.");
      if (selected.length >= 8) return issue("Choose up to eight addresses.");
      selected.push(value);
      servers(key);
      issue("");
      $(key).querySelector(".entry input").focus();
    } catch {
      issue(
        "Enter a public " +
          scheme +
          ":// address without credentials, custom ports or query parameters." +
          (key === "Mirrors" ? " Leave off the path." : ""),
      );
    }
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      button.click();
    }
  };
  const reset = add(box, "button", "Restore defaults");
  reset.type = "button";
  reset.className = "plain";
  reset.onclick = () => {
    selected = [...statusData.Defaults[key]];
    servers(key);
    issue("");
  };
  if (draft.Policy === "local")
    add(box, "p", "Inactive while your node is local only.");
}

const serverKey = { relay: "Relays", blossom: "Mirrors" };
function changed() {
  return JSON.stringify(draft) !== JSON.stringify(initial);
}

function networkChanged() {
  return Object.values(serverKey).some(
    (key) =>
      JSON.stringify(draft.Profile[key]) !==
      JSON.stringify(initial.Profile[key]),
  );
}

function needsConfirmation() {
  return (
    draft.Policy !== "local" &&
    (draft.Policy !== initial.Policy ||
      draft.Owner !== initial.Owner ||
      networkChanged())
  );
}

function overview() {
  const dirty = changed();
  $("heading").textContent = wizard ? "Review setup" : "Node settings";
  $("effect").textContent = dirty
    ? "Review your changes before saving."
    : wizard
      ? "Your current settings will stay in place."
      : "";
  $("settings-tools").hidden = wizard || dirty;
  $("confirm-label").hidden = !needsConfirmation();
  $("confirm").checked = false;
  $("back").textContent = wizard ? "Back" : dirty ? "Discard" : "Done";
  $("next").hidden = !wizard && !dirty;
  $("next").textContent = dirty ? "Save changes" : "Continue";
  const list = $("review");
  list.replaceChildren();
  const rows = [
    ["access", "Archive scope", policies[draft.Policy]],
    ["label", "Node name", draft.Profile.Name],
  ];
  if (!wizard || draft.Policy !== "local" || networkChanged()) {
    rows.push(
      ["relay", "Nostr relays", draft.Profile.Relays.length],
      ["blossom", "Blossom servers", draft.Profile.Mirrors.length],
    );
  }
  for (const [key, title, value] of rows) {
    const row = add(list, "button", "");
    row.type = "button";
    row.onclick = () => {
      if (!saving) show(key, true);
    };
    add(row, "span", title);
    const detail = add(row, "small", value);
    if (key === "access" && draft.Owner) {
      add(
        detail,
        "span",
        draft.Owner.slice(0, 9) + "…" + draft.Owner.slice(-6),
      );
    }
  }
}

// Opening a row from review edits only that row, then returns to review.
let editingRow;
function show(key, edit = false) {
  if (page === "access") resetLookup();
  editingRow = edit;
  page = key;
  issue("");
  for (const section of form.querySelectorAll("section"))
    section.hidden = section.id !== key;
  const guided = wizard && !editingRow;
  $("progress").hidden = !wizard;
  const step = edit ? 3 : { access: 1, label: 2, overview: 3, example: 4 }[key];
  $("progress").textContent = wizard ? "Step " + step + " of 4" : "";
  if (wizard) wizardPage.dataset.step = step;
  $("skip").hidden = !(guided && key === "label");
  $("close").setAttribute(
    "aria-label",
    key === "example" ? "Close" : "Close without saving",
  );
  if (key === "overview") overview();
  else if (key === "example") startExample();
  else {
    $("heading").textContent = $(key).dataset.title;
    $("back").textContent = !guided
      ? "Cancel"
      : key === "access"
        ? "Skip for now"
        : "Back";
    $("next").textContent = guided && key === "access" ? "Continue" : "Review";
    $("next").hidden = false;
    if (key === "label") {
      $("name").value = draft.Profile.Name;
      $("roll").setAttribute("aria-label", "Roll another name");
      $("label").querySelector("details").open = false;
    } else if (key === "access") {
      $("owner").value = draft.Owner || initial.Owner;
      form.elements.policy.value = draft.Policy;
      policyView();
    } else {
      selected = [...draft.Profile[serverKey[key]]];
      servers(serverKey[key]);
    }
  }
  $("heading").focus({ preventScroll: true });
  if (wizard) {
    document.title = $("heading").textContent + " · NAAN";
    window.scrollTo(0, 0);
  } else setup.scrollTop = 0;
}

let exampleJob;
function startExample() {
  exampleJob = null;
  $("wizard-notice").hidden = !changed();
  $("heading").textContent = $("example").dataset.title;
  $("example-intro").hidden = false;
  $("example-url").disabled = false;
  $("example-url").value = $("example-url").defaultValue;
  $("example-status").textContent = "";
  $("example-download").hidden = true;
  $("back").textContent = "Skip";
  $("next").hidden = false;
  $("next").textContent = "Archive locally";
}
function showJob(job) {
  exampleJob = job;
  $("example-intro").hidden = true;
  $("example-url").disabled = true;
  $("next").hidden = true;
  $("back").textContent = "Done";
  $("example-download").hidden = !job.Path;
  $("example-status").textContent = job.Path
    ? "Saved on this node. You can open the HTML file offline."
    : job.State === "failed"
      ? "Capture failed. " + job.Error
      : job.State === "retry"
        ? "The node will retry. " + job.Error
        : "Queued for local capture. You can follow progress in Recent activity.";
}
$("example-download").onclick = () => download(exampleJob);
async function createExample() {
  const input = $("example-url");
  if (exampleJob || !input.reportValidity()) return;
  issue("");
  setSaving(true);
  input.disabled = true;
  $("example-status").textContent = "Sending to your node…";
  try {
    showJob(await api("archive", { URL: input.value.trim() }));
    await refresh();
  } catch (err) {
    input.disabled = false;
    $("example-status").textContent = "";
    issue(err.message);
  } finally {
    setSaving(false);
  }
}
function setSaving(busy) {
  saving = busy;
  $("next").disabled = $("back").disabled = $("close").disabled = busy;
}

$("roll").onclick = () => {
  const { Adjectives, Breads } = statusData.NameOptions;
  const pick = (items) => items[Math.floor(Math.random() * items.length)];
  const current = $("name").value;
  const adjective = pick(
    Adjectives.filter((word) => !current.startsWith(word + " ")),
  );
  const number = 100 + Math.floor(Math.random() * 900);
  $("name").value = [adjective, pick(Breads), number].join(" ");
  $("roll").setAttribute(
    "aria-label",
    "Roll another name. Current name is " + $("name").value,
  );
  issue("");
};

$("customize").onclick = () => {
  const { Settings, Identity, Directory, Defaults } = statusData;
  $("notice").textContent = "";
  wizard = firstVisit(statusData);
  original = JSON.stringify(Settings);
  initial = {
    ...Settings,
    Profile: Settings.Profile || { Name: statusData.Name, ...Defaults },
  };
  draft = { ...initial, Profile: { ...initial.Profile } };
  $("npub").textContent = Identity;
  $("backup").textContent = Directory;
  $("node").open = false;
  if (wizard) return startWizard();
  setup.showModal();
  show("overview");
};

// The same controls live in a normal page for setup and a dialog for quick edits.
function startWizard() {
  if (saving) return;
  wizard = true;
  if (setup.open) setup.close();
  wizardPage.append(form);
  wizardPage.hidden = false;
  history.pushState({ wizard: true }, "");
  show("access");
}
function leaveWizard() {
  resetLookup();
  wizardPage.hidden = true;
  setup.append(form);
  wizard = false;
  document.title = "NAAN · Local node";
  $("customize").focus({ preventScroll: true });
}
function exitSetup() {
  if (!wizard) return setup.close();
  leaveWizard();
  if (history.state?.wizard) history.back();
}
window.addEventListener("popstate", () => {
  if (!wizardPage.hidden) {
    if (saving) history.pushState({ wizard: true }, "");
    else leaveWizard();
  }
});
wizardPage.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || saving) return;
  event.preventDefault();
  if (editingRow) show("overview");
  else exitSetup();
});
function finishSetup() {
  if (firstVisit(statusData)) {
    localStorage.setItem("setupSkipped", "1");
    $("settings-label").textContent = "Settings";
  }
  exitSetup();
}
$("run-setup").onclick = startWizard;
$("close").onclick = exitSetup;
$("skip").onclick = () => show("overview");
$("back").onclick = () => {
  if (editingRow) return show("overview");
  if (!wizard) return setup.close();
  if (page === "access" || page === "example") return finishSetup();
  show(page === "label" ? "access" : "label");
};
setup.oncancel = (event) => {
  if (saving || editingRow) event.preventDefault();
  if (!saving && editingRow) show("overview");
};
form.onsubmit = async (event) => {
  event.preventDefault();
  if (saving || lookup) return;
  if (page === "example") return createExample();
  if (page === "label") {
    const name = $("name").value.trim();
    if (!name || /nsec1/i.test(name))
      return issue("Choose a name without secret keys, or go back.");
    draft.Profile.Name = name;
  } else if (page === "access") {
    if (!$("identity").hidden && /nsec1/i.test(ownerInput()))
      return issue(
        "Keep your secret key private. Use an npub or NIP-05 address.",
      );
    if (needsLookup() && resolvedOwner?.address !== ownerInput())
      return lookupOwner();
    const owner = $("identity").hidden
      ? ""
      : needsLookup()
        ? resolvedOwner.npub
        : ownerInput().toLowerCase();
    if (!$("identity").hidden && !/^npub1[a-z0-9]{58}$/.test(owner))
      return issue("Enter your npub, a NIP-05 address or a domain.");
    draft.Policy = policy();
    draft.Owner = owner;
  } else if (page !== "overview") {
    const key = serverKey[page];
    if ($(key).querySelector(".entry input").value.trim())
      return issue("Add the address or clear the field to continue.");
    if (!selected.length) return issue("Select at least one address.");
    draft.Profile[key] = selected;
  }
  if (page === "access" && wizard && !editingRow) return show("label");
  if (page !== "overview") return show("overview");
  if (!changed()) return wizard ? show("example") : finishSetup();
  if (needsConfirmation() && !$("confirm").checked)
    return issue("Confirm public archiving before saving.");
  setSaving(true);
  try {
    const current = (await api("status")).Settings;
    if (JSON.stringify(current) !== original)
      return issue(
        "Settings changed elsewhere. Close and reopen to see the latest settings.",
      );
    await api("settings", draft);
    if (wizard) show("example");
    else {
      setup.close();
      $("notice").textContent = "Settings saved.";
      setTimeout(() => {
        $("notice").textContent = "";
      }, 4000);
    }
    await refresh();
  } catch (err) {
    issue(err.message);
  } finally {
    setSaving(false);
  }
};
