const task = await createTaskSpace("npm trusted publishers for other packages");
const page = task.page("p1");
for (const name of ["dsh-cindy-host", "@veewo%2Fclaw-core", "@veewo%2Fclaw", "@veewo%2Fdsh-claw-kit", "@veewo%2Fclaw-client", "@veewo%2Fdsh-adapter", "game-graph"]) {
  await page.goto(`https://www.npmjs.com/package/${name}/access`);
  const t = await page.snapshot({ scope: "full_page" });
  const lines = t.split("\n").map(l => l.trim().slice(0, 160));
  const i = lines.findIndex(l => /text "Trusted Publisher"/.test(l));
  const body = [];
  for (const l of lines.slice(i, i + 60)) if (/text "/.test(l) && !/Learn more|OpenID|Establish a trust|Select your publisher|Add Trusted/.test(l)) body.push(l.slice(6, -1));
  console.log("== " + decodeURIComponent(name) + " :: " + (await page.url()) + "\n  " + (i < 0 ? "NO SETTINGS PANEL: " + lines.filter(l => /text "/.test(l)).slice(0, 8).join(" | ") : body.join(" | ")));
}
