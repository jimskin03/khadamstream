export function configurePage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Debrify Pencuri</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font: 16px/1.5 "Segoe UI", sans-serif;
      background: #101218;
      color: #f4f1ea;
    }
    main {
      width: min(720px, calc(100% - 32px));
      margin: 48px auto;
    }
    h1 { margin: 0 0 8px; font-size: 32px; }
    p { color: #c8c2b6; }
    form, .result {
      margin-top: 24px;
      padding: 20px;
      border: 1px solid #2c3140;
      border-radius: 16px;
      background: #181c27;
    }
    label { display: block; font-weight: 650; margin-bottom: 8px; }
    .row { display: flex; gap: 8px; }
    input {
      flex: 1;
      min-width: 0;
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid #3a4154;
      background: #0e1118;
      color: inherit;
    }
    button, .link {
      border: 0;
      border-radius: 10px;
      padding: 12px 16px;
      background: #e8b15a;
      color: #1b1408;
      font-weight: 700;
      text-decoration: none;
      cursor: pointer;
    }
    button.ghost { background: #2a3142; color: #f4f1ea; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
    .hint { margin: 8px 0 0; font-size: 14px; }
    code, .url {
      display: block;
      margin-top: 8px;
      padding: 10px 12px;
      overflow-wrap: anywhere;
      border-radius: 10px;
      background: #0e1118;
      color: #f4f1ea;
    }
    .ok { color: #9ddeaf; }
    .bad { color: #ffb4a8; }
  </style>
</head>
<body>
  <main>
    <h1>Debrify Pencuri</h1>
    <p>Movie source for <a href="https://pencurimoviesubmalay26.site/">Pencuri Movie Submalay</a>. Leave the TorBox key empty to use the site's embed players. Add a key to also send the movie's file-host links through TorBox.</p>
    <form id="config">
      <label for="tbKey">TorBox API key</label>
      <div class="row">
        <input id="tbKey" name="tbKey" type="password" autocomplete="off" placeholder="Optional">
        <button type="button" class="ghost" id="toggle">Show</button>
      </div>
      <p class="hint" id="check"></p>
      <div class="actions">
        <button type="submit">Save</button>
        <button type="button" class="ghost" id="test">Test key</button>
        <button type="button" class="ghost" id="clear">Use embeds only</button>
      </div>
    </form>
    <section class="result">
      <strong>Install in Debrify</strong>
      <p class="hint">Addons → add a Stremio addon, then paste this manifest URL.</p>
      <code id="manifest"></code>
      <div class="actions">
        <button type="button" id="copy">Copy manifest URL</button>
        <a class="link" id="stremio" href="#">Install in Stremio</a>
      </div>
    </section>
  </main>
  <script>
    const keyInput = document.getElementById("tbKey");
    const manifestNode = document.getElementById("manifest");
    const stremio = document.getElementById("stremio");
    const check = document.getElementById("check");
    const origin = location.origin;

    function encodeConfig(tbKey) {
      const key = tbKey.trim();
      if (!key) return "";
      const json = JSON.stringify({ tbKey: key });
      const bytes = new TextEncoder().encode(json);
      let binary = "";
      bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
      return btoa(binary).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/g, "");
    }

    function decodeConfig(segment) {
      if (!segment) return "";
      try {
        const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
        const binary = atob(padded);
        const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
        const parsed = JSON.parse(new TextDecoder().decode(bytes));
        return typeof parsed.tbKey === "string" ? parsed.tbKey : "";
      } catch {
        return "";
      }
    }

    function manifestUrl(tbKey) {
      const encoded = encodeConfig(tbKey);
      return encoded ? origin + "/" + encoded + "/manifest.json" : origin + "/manifest.json";
    }

    function render(tbKey) {
      const url = manifestUrl(tbKey);
      manifestNode.textContent = url;
      stremio.href = url.replace(/^https?:\\/\\//, "stremio://");
    }

    const segment = location.pathname.split("/").filter(Boolean)[0];
    const initial = segment && segment !== "configure" ? decodeConfig(segment) : "";
    keyInput.value = initial;
    render(initial);

    document.getElementById("toggle").addEventListener("click", () => {
      const hidden = keyInput.type === "password";
      keyInput.type = hidden ? "text" : "password";
      document.getElementById("toggle").textContent = hidden ? "Hide" : "Show";
    });

    document.getElementById("config").addEventListener("submit", (event) => {
      event.preventDefault();
      const encoded = encodeConfig(keyInput.value);
      location.assign(encoded ? "/" + encoded + "/configure" : "/configure");
    });

    document.getElementById("clear").addEventListener("click", () => {
      keyInput.value = "";
      location.assign("/configure");
    });

    document.getElementById("copy").addEventListener("click", async () => {
      await navigator.clipboard.writeText(manifestNode.textContent);
      document.getElementById("copy").textContent = "Copied";
    });

    document.getElementById("test").addEventListener("click", async () => {
      check.className = "hint";
      check.textContent = "Checking TorBox…";
      const response = await fetch("/api/torbox/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tbKey: keyInput.value })
      });
      const body = await response.json();
      check.className = body.ok ? "hint ok" : "hint bad";
      check.textContent = body.message || "No response";
    });
  </script>
</body>
</html>`;
}
