// Shows what is new without losing something the project owner is writing.
const version = async () => {
  const answer = await fetch(location.href, { credentials: "same-origin" });
  // Tailscale answers by itself when the dashboard behind it is off.
  if (answer.status >= 500) throw new Error("out of reach");
  return answer.redirected ? "signed out" : answer.headers.get("x-version");
};
let used = false;
for (const event of ["input", "change", "toggle"])
  document.addEventListener(event, () => (used = true), true);
const look = async () => {
  if (document.hidden) return;
  try {
    const now = await version();
    document.getElementById("offline").hidden = true;
    if (now === document.body.dataset.version) return;
    if (used) document.getElementById("news").hidden = false;
    else location.reload();
  } catch {
    document.getElementById("offline").hidden = false;
  }
};
void look();
setInterval(look, 5000);
document.addEventListener("visibilitychange", look);
document
  .getElementById("reload")
  .addEventListener("click", () => location.reload());
