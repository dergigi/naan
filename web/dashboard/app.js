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
let previous = "";
function render(s) {
  $("panel").hidden = false;
  $("state").textContent =
    s.Settings.Policy === "local"
      ? "Local only"
      : "Public · " + s.Settings.Policy;
  $("stats").textContent = s.Saved + " saved · " + s.Pending + " pending";
  $("key").textContent = s.Identity;
  $("location").textContent = "Saved in " + s.Directory + "/archives";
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
  for (const j of s.Jobs) {
    const line = add(jobs, "article", "");
    const text = add(line, "div", "");
    add(text, "b", j.Title || new URL(j.URL).hostname);
    add(text, "small", j.URL);
    if (j.Error) add(text, "small", j.Error);
    add(line, "span", j.State);
    if (j.Path) add(line, "button", "Save as…").onclick = () => download(j);
  }
}
async function refresh() {
  try {
    render(await api("status"));
  } catch (e) {
    $("state").textContent = "Disconnected";
    $("panel").hidden = true;
    error(e);
  }
}
async function action(path, body) {
  $("error").textContent = "";
  try {
    await api(path, body);
    $("settings").open = false;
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
const policy = () => $("configure").elements.policy.value;
$("configure").onchange = () => {
  $("identity").hidden = $("owner").disabled = policy() === "everyone";
};
$("configure").onsubmit = (e) => {
  e.preventDefault();
  action("settings", { Policy: policy(), Owner: $("owner").value.trim() });
};
$("pause").onclick = () => action("settings", { Policy: "local" });
if (token) {
  refresh();
  setInterval(refresh, 3000);
} else {
  $("state").textContent = "Locked";
  $("error").textContent =
    "Run naan dashboard in your terminal and open the private link.";
}
