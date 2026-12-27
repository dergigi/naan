const $ = (id) => document.getElementById(id);
if (location.hash) {
  sessionStorage.setItem("token", location.hash.slice(1));
  history.replaceState(null, "", "/");
}
const token = sessionStorage.getItem("token");
async function api(path, body) {
  const res = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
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
  const profile = s.Settings.Profile;
  $("node-name").textContent = profile?.Name || "NAAN";
  $("settings-label").textContent = profile ? "Settings" : "Set up node";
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

$("pause").onclick = () => action("settings", { Policy: "local" });
const setup = $("setup"),
  form = $("configure");
const steps = [...form.querySelectorAll(".step")];
const policies = {
  local: "Local only",
  self: "Only me",
  follows: "Me and people I follow",
  everyone: "Everyone",
};
const policy = () => form.elements.policy.value;
let page = 0,
  draft,
  initial,
  editing = false,
  saving = false;
function policyView() {
  $("identity").hidden = !["self", "follows"].includes(policy());
  $("public-warning").hidden = policy() === "local";
  $("confirm").checked = false;
}
form.onchange = (event) => {
  if (event.target.name === "policy") policyView();
};
function issue(text) {
  $("setup-error").textContent = text;
  if (text) $("setup-error").scrollIntoView({ block: "nearest" });
}
function servers(key) {
  const box = $(key),
    scheme = key === "Relays" ? "wss" : "https";
  const selected = draft[key];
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
    draft[key] = [...statusData.Defaults[key]];
    servers(key);
    issue("");
  };
  if (policy() === "local")
    add(
      box,
      "p",
      "Local only · These choices are saved for later. No connection will be made.",
    );
}
function review() {
  const local = policy() === "local";
  $("effect").textContent = local
    ? "Local captures stay on this computer. The node won’t start any new public jobs."
    : "The node will check for 📚 requests from the last 24 hours. Accepted requests make the URL, page and signed receipt public.";
  $("confirm-label").hidden = local;
  $("confirm").checked = false;
  const list = $("review");
  list.replaceChildren();
  for (const [label, value, target] of [
    ["Node name", $("name").value.trim(), 0],
    ["Access", policies[policy()], 1],
    ["Account", $("identity").hidden ? "" : $("owner").value.trim()],
    ["Nostr relays", draft.Relays.join("\n"), 2],
    ["Blossom servers", draft.Mirrors.join("\n"), 3],
  ]) {
    if (!value) continue;
    const term = add(list, "dt", label);
    if (target !== undefined) {
      const edit = add(term, "button", "Edit");
      edit.setAttribute("aria-label", "Edit " + label);
      edit.type = "button";
      edit.className = "plain";
      edit.onclick = () => {
        if (saving) return;
        editing = true;
        step(target);
      };
    }
    add(list, "dd", value);
  }
}
function step(i) {
  page = i;
  issue("");
  steps.forEach((s, j) => (s.hidden = i !== j));
  $("steps").hidden = editing;
  $("progress").textContent = editing
    ? "Node settings"
    : "Node setup · " + (i + 1) + " of " + steps.length;
  $("steps").replaceChildren();
  steps.forEach((_, j) =>
    add($("steps"), "span", "").classList.toggle("done", j <= i),
  );
  $("heading").textContent = steps[i].dataset.title;
  $("back").textContent = editing || i === 0 ? "Cancel" : "Back";
  $("next").textContent =
    i === 4
      ? policy() === "local"
        ? "Save settings"
        : "Enable archiving"
      : editing
        ? "Review"
        : "Continue";
  if (i === 2 || i === 3) servers(i === 2 ? "Relays" : "Mirrors");
  if (i === 4) review();
  $("heading").focus({ preventScroll: true });
  setup.scrollTop = 0;
}
$("customize").onclick = () => {
  const { Settings: s, Identity, Directory, Defaults } = statusData;
  initial = JSON.stringify(s);
  const p = s.Profile || Defaults;
  draft = { Relays: [...p.Relays], Mirrors: [...p.Mirrors] };
  $("name").value = s.Profile?.Name || "My archive";
  $("npub").textContent = Identity;
  $("backup").textContent = Directory;
  $("owner").value = s.Owner;
  form.elements.policy.value = s.Policy;
  policyView();
  editing = !!s.Profile;
  setup.showModal();
  step(editing ? 4 : 0);
};
$("close").onclick = () => setup.close();
$("back").onclick = () =>
  editing || page === 0 ? setup.close() : step(page - 1);
setup.oncancel = (e) => {
  if (saving) e.preventDefault();
};
form.onsubmit = async (e) => {
  e.preventDefault();
  if (saving) return;
  const name = $("name").value.trim();
  if (page === 0 && (!name || /nsec1/i.test(name)))
    return issue("Choose a name without secret keys.");
  if (
    page === 1 &&
    !$("identity").hidden &&
    !/^npub1[a-z0-9]{58}$/.test($("owner").value.trim())
  )
    return issue("Enter a valid personal npub.");
  if (page === 2 || page === 3) {
    const key = page === 2 ? "Relays" : "Mirrors";
    if ($(key).querySelector(".entry input").value.trim())
      return issue("Add the address or clear the field to continue.");
    if (!draft[key].length) return issue("Select at least one address.");
  }
  if (page < 4) return step(editing ? 4 : page + 1);
  if (policy() !== "local" && !$("confirm").checked)
    return issue("Confirm public archiving before saving.");
  if (initial !== JSON.stringify(statusData.Settings))
    return issue(
      "Settings changed elsewhere. Close setup and reopen it to see the latest settings.",
    );
  saving = true;
  $("next").disabled = $("back").disabled = $("close").disabled = true;
  try {
    await api("settings", {
      Policy: policy(),
      Owner: $("identity").hidden ? "" : $("owner").value.trim(),
      Profile: { Name: name, ...draft },
    });
    setup.close();
    $("notice").textContent = "Settings saved.";
    await refresh();
  } catch (err) {
    issue(err.message);
  } finally {
    saving = false;
    $("next").disabled = $("back").disabled = $("close").disabled = false;
  }
};
