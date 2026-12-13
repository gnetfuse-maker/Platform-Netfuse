/* NetFuse admin portal: sign up / sign in / password reset, approval flow,
   resource publishing (50 MB limit), message inbox and team management. */
(() => {
  const { $, $$, db, cfg, MAX_UPLOAD, esc, fmtSize, fmtDate, safeUrl, toast, icons } = window.NF;
  const views = ["authView", "pendingView", "recoveryView", "dashView"];
  const show = id => views.forEach(v => { $("#" + v).hidden = v !== id; });
  let me = null, resources = [], messages = [], team = [], busy = false;

  const say = (el, text, kind = "err") => { el.textContent = text; el.className = "msg " + kind; };
  const loading = (btn, on, label) => { if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin"></span> ' + label; } else { btn.disabled = false; btn.innerHTML = btn.dataset.label || btn.innerHTML; } };

  if (!db) { $("#setupWarn").hidden = false; show("authView"); }

  /* ---------- auth tabs ---------- */
  function authTab(name) {
    $$(".tab").forEach(t => { t.classList.toggle("on", t.dataset.tab === name); t.setAttribute("aria-selected", t.dataset.tab === name); });
    ["signin", "signup", "forgot"].forEach(p => { $("#pane-" + p).hidden = p !== name; });
    $(".tabs").hidden = name === "forgot";
  }
  $$(".tab").forEach(t => t.addEventListener("click", () => authTab(t.dataset.tab)));
  $("#toForgot").addEventListener("click", () => authTab("forgot"));
  $("#backSignin").addEventListener("click", () => authTab("signin"));
  if (location.hash === "#signup") authTab("signup");

  $("#signinForm").addEventListener("submit", async e => {
    e.preventDefault(); const m = $("#signinMsg"), b = e.submitter; m.textContent = "";
    if (!db) return say(m, "Connect Supabase in config.js first (see README).");
    loading(b, true, "Signing in");
    const { error } = await db.auth.signInWithPassword({ email: $("#siEmail").value.trim(), password: $("#siPass").value });
    loading(b, false);
    if (error) say(m, /confirm/i.test(error.message) ? "Confirm your email first. Check your inbox for the link." : "Email or password is incorrect.");
  });

  $("#signupForm").addEventListener("submit", async e => {
    e.preventDefault(); const m = $("#signupMsg"), b = e.submitter; m.textContent = "";
    if (!db) return say(m, "Connect Supabase in config.js first (see README).");
    const pass = $("#suPass").value;
    if (pass.length < 10) return say(m, "Use a password of at least 10 characters.");
    if (pass !== $("#suPass2").value) return say(m, "The two passwords do not match.");
    loading(b, true, "Creating account");
    const { data, error } = await db.auth.signUp({ email: $("#suEmail").value.trim(), password: pass, options: { data: { invite_code: $("#suCode").value.trim() }, emailRedirectTo: location.origin + location.pathname } });
    loading(b, false);
    if (error) return say(m, /database error/i.test(error.message) ? "That invite code is not valid, or admin sign-up is closed." : error.message);
    if (data.session) return; // auto-confirmed: onAuthStateChange routes them
    say(m, "Account created. Open the confirmation email, then sign in here.", "ok"); $("#signupForm").reset();
  });

  $("#forgotForm").addEventListener("submit", async e => {
    e.preventDefault(); const m = $("#forgotMsg"), b = e.submitter; if (!db) return say(m, "Connect Supabase in config.js first.");
    loading(b, true, "Sending");
    const { error } = await db.auth.resetPasswordForEmail($("#fgEmail").value.trim(), { redirectTo: location.origin + location.pathname });
    loading(b, false); error ? say(m, error.message) : say(m, "If that email has an account, a reset link is on its way.", "ok");
  });

  $("#recoveryForm").addEventListener("submit", async e => {
    e.preventDefault(); const m = $("#recoveryMsg"); const p = $("#rcPass").value;
    if (p.length < 10) return say(m, "Use a password of at least 10 characters.");
    const { error } = await db.auth.updateUser({ password: p });
    if (error) return say(m, error.message);
    toast("Password updated."); history.replaceState(null, "", location.pathname); route();
  });
  $$("[data-signout]").forEach(b => b.addEventListener("click", async () => { await db.auth.signOut(); toast("Signed out."); }));

  /* ---------- routing by account state ---------- */
  async function route() {
    const { data: { session } } = await db.auth.getSession();
    if (!session) { me = null; show("authView"); return; }
    const { data: prof } = await db.from("admin_profiles").select("*").eq("user_id", session.user.id).maybeSingle();
    me = { id: session.user.id, email: session.user.email, status: prof ? prof.status : "none" };
    if (me.status === "approved") { $("#who").textContent = me.email; show("dashView"); refreshAll(); return; }
    $("#pendingText").textContent = me.status === "pending" ? "Your account is waiting for approval from an existing administrator. You can close this page and come back later." : me.status === "revoked" ? "Administrator access for this account has been removed." : "This account is not registered as an administrator.";
    $("#pendingTitle").textContent = me.status === "pending" ? "Waiting for approval" : "No admin access";
    show("pendingView");
  }
  if (db) {
    db.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") show("recoveryView"); else if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "INITIAL_SESSION") setTimeout(route, 0); });
  }

  /* ---------- dashboard tabs ---------- */
  function dashTab(name) { $$(".dtab").forEach(t => t.classList.toggle("on", t.dataset.d === name)); $$(".dpane").forEach(p => { p.hidden = p.id !== "d-" + name; }); }
  $$(".dtab").forEach(t => t.addEventListener("click", () => dashTab(t.dataset.d)));
  async function refreshAll() { await Promise.all([loadResources(), loadMessages(), loadTeam()]); stats(); }
  function stats() {
    $("#sRes").textContent = resources.length;
    $("#sDl").textContent = resources.reduce((a, r) => a + (r.download_count || 0), 0);
    const un = messages.filter(m => !m.is_read).length, pe = team.filter(t => t.status === "pending").length;
    $("#sMsg").textContent = un; $("#sTeam").textContent = pe;
    $("#bMsg").textContent = un; $("#bMsg").hidden = !un; $("#bTeam").textContent = pe; $("#bTeam").hidden = !pe;
  }

  /* ---------- resources ---------- */
  async function loadResources() {
    const { data, error } = await db.from("resources").select("*").order("created_at", { ascending: false });
    if (error) { $("#resList").innerHTML = '<p class="msg err">Could not load resources. Check that supabase-setup.sql has been run.</p>'; return; }
    resources = data; renderResources(); stats();
  }
  function renderResources() {
    $("#resList").innerHTML = resources.length ? resources.map(r => `<div class="row"><div class="t"><b>${esc(r.title)}</b><small>${esc(r.category)}${r.version ? " · v" + esc(r.version) : ""} · ${fmtSize(r.file_size)} · ${r.download_count || 0} downloads · ${fmtDate(r.created_at)}</small></div>
      <div class="acts"><span class="tag ${r.is_published ? "ok" : "warn"}">${r.is_published ? "Published" : "Hidden"}</span>
      <button class="btn btn-line btn-sm" data-edit="${esc(r.id)}">Edit</button><button class="btn btn-line btn-sm" data-copy="${esc(r.id)}">Copy link</button><button class="btn btn-danger btn-sm" data-del="${esc(r.id)}">Delete</button></div></div>`).join("") : '<p class="muted" style="color:var(--muted)">Nothing published yet. Upload your first file.</p>';
  }
  $("#resList").addEventListener("click", async e => {
    const id = (e.target.closest("[data-edit],[data-copy],[data-del]") || {}).dataset; if (!id) return;
    const r = resources.find(x => x.id === (id.edit || id.copy || id.del));
    if (id.edit) { const f = $("#editForm"); f.id.value = r.id; f.title.value = r.title; f.description.value = r.description || ""; f.category.value = r.category; f.version.value = r.version || ""; f.published.checked = r.is_published; $("#editDlg").showModal(); }
    if (id.copy) { try { await navigator.clipboard.writeText(r.public_url); toast("Download link copied."); } catch { toast("Copy failed. Select the link manually."); } }
    if (id.del && confirm(`Delete “${r.title}”? Visitors will no longer be able to download it.`)) {
      const { error } = await db.from("resources").delete().eq("id", r.id); if (error) return toast(error.message);
      await db.storage.from("downloads").remove([r.file_path]); toast("Deleted."); loadResources();
    }
  });
  $("#editForm").addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target;
    const { error } = await db.from("resources").update({ title: f.title.value.trim(), description: f.description.value.trim(), category: f.category.value, version: f.version.value.trim() || null, is_published: f.published.checked }).eq("id", f.id.value);
    if (error) return toast(error.message); $("#editDlg").close(); toast("Saved."); loadResources();
  });
  $("#editCancel").addEventListener("click", () => $("#editDlg").close());

  const fileIn = $("#file"), drop = $("#drop");
  const pick = f => { $("#dropName").textContent = f ? `${f.name} · ${fmtSize(f.size)}` : "Choose a file or drop it here"; };
  fileIn.addEventListener("change", () => pick(fileIn.files[0]));
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => { if (e.dataTransfer.files[0]) { fileIn.files = e.dataTransfer.files; pick(fileIn.files[0]); } });

  function xhrUpload(path, file, token, onProgress) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open("POST", `${cfg.SUPABASE_URL}/storage/v1/object/downloads/${encodeURIComponent(path)}`);
      x.setRequestHeader("apikey", cfg.SUPABASE_ANON_KEY); x.setRequestHeader("Authorization", "Bearer " + token);
      x.setRequestHeader("x-upsert", "false"); x.setRequestHeader("Content-Type", file.type || "application/octet-stream");
      x.upload.onprogress = e => e.lengthComputable && onProgress(e.loaded / e.total);
      x.onload = () => { if (x.status < 300) return resolve(); let msg = "Upload failed."; try { msg = JSON.parse(x.responseText).message || msg; } catch {} reject(new Error(msg)); };
      x.onerror = () => reject(new Error("Network error during upload.")); x.send(file);
    });
  }
  $("#uploadForm").addEventListener("submit", async e => {
    e.preventDefault(); if (busy) return; const m = $("#upMsg"), b = e.submitter, f = fileIn.files[0], bar = $("#barWrap"), fill = $("#barFill"); m.textContent = "";
    if (!f) return say(m, "Choose a file to upload.");
    if (f.size > MAX_UPLOAD) return say(m, `This file is ${fmtSize(f.size)}. The upload limit is 50 MB. Compress it as a .zip or reduce its size.`);
    busy = true; loading(b, true, "Uploading"); bar.classList.add("on"); fill.style.width = "0";
    try {
      const { data: { session } } = await db.auth.getSession();
      const safe = f.name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-90);
      const path = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safe}`;
      await xhrUpload(path, f, session.access_token, p => { fill.style.width = Math.round(p * 100) + "%"; });
      const { data: { publicUrl } } = db.storage.from("downloads").getPublicUrl(path);
      const { error } = await db.from("resources").insert({ title: $("#upTitle").value.trim(), description: $("#upDesc").value.trim(), category: $("#upCat").value, version: $("#upVer").value.trim() || null, file_path: path, public_url: publicUrl, file_size: f.size, is_published: $("#upPub").checked });
      if (error) { await db.storage.from("downloads").remove([path]); throw error; }
      e.target.reset(); pick(null); say(m, "Published.", "ok"); toast("Published."); loadResources();
    } catch (err) { say(m, err.message || "Upload failed."); }
    busy = false; loading(b, false); bar.classList.remove("on");
  });

  /* ---------- messages ---------- */
  async function loadMessages() {
    const { data, error } = await db.from("messages").select("*").order("created_at", { ascending: false });
    if (error) { $("#msgList").innerHTML = '<p class="msg err">Could not load messages.</p>'; return; }
    messages = data; renderMessages(); stats();
  }
  function renderMessages() {
    $("#msgList").innerHTML = messages.length ? messages.map(m => `<div class="msg-item ${m.is_read ? "" : "unread"}" data-id="${esc(m.id)}"><button aria-expanded="false"><span><b>${esc(m.name)}</b> <small style="color:var(--muted)">${esc(m.email)}</small><br>${esc(m.subject || "(no subject)")}</span><small style="color:var(--muted);white-space:nowrap">${fmtDate(m.created_at)}</small></button>
      <div class="msg-body" hidden>${esc(m.message)}<div class="acts"><a class="btn btn-blue btn-sm" href="mailto:${esc(m.email)}?subject=${encodeURIComponent("Re: " + (m.subject || "Your message to NetFuse"))}">Reply by email</a><button class="btn btn-line btn-sm" data-toggle-read>${m.is_read ? "Mark unread" : "Mark read"}</button><button class="btn btn-danger btn-sm" data-del-msg>Delete</button></div></div></div>`).join("") : '<p style="color:var(--muted)">No messages yet. Messages from the contact form appear here.</p>';
  }
  $("#msgList").addEventListener("click", async e => {
    const item = e.target.closest(".msg-item"); if (!item) return; const m = messages.find(x => x.id === item.dataset.id);
    if (e.target.closest("[data-del-msg]")) { if (!confirm("Delete this message?")) return; const { error } = await db.from("messages").delete().eq("id", m.id); if (error) return toast(error.message); toast("Deleted."); return loadMessages(); }
    if (e.target.closest("[data-toggle-read]")) { await db.from("messages").update({ is_read: !m.is_read }).eq("id", m.id); return loadMessages(); }
    const head = e.target.closest(".msg-item>button"); if (head) {
      const body = item.querySelector(".msg-body"); body.hidden = !body.hidden; head.setAttribute("aria-expanded", !body.hidden);
      if (!body.hidden && !m.is_read) { m.is_read = true; item.classList.remove("unread"); db.from("messages").update({ is_read: true }).eq("id", m.id).then(stats); stats(); }
    }
  });

  /* ---------- team ---------- */
  async function loadTeam() {
    const { data, error } = await db.from("admin_profiles").select("*").order("created_at");
    if (error) { $("#teamList").innerHTML = '<p class="msg err">Could not load team.</p>'; return; }
    team = data; renderTeam(); stats();
  }
  function renderTeam() {
    const cls = { approved: "ok", pending: "warn", revoked: "bad" };
    $("#teamList").innerHTML = team.map(t => { const self = t.user_id === me.id; return `<div class="row"><div class="t"><b>${esc(t.email || "Unknown")}${self ? " (you)" : ""}</b><small>Requested ${fmtDate(t.created_at)}</small></div><div class="acts"><span class="tag ${cls[t.status] || "blue"}">${esc(t.status)}</span>${self ? "" : t.status !== "approved" ? `<button class="btn btn-blue btn-sm" data-s="approved" data-u="${esc(t.user_id)}">Approve</button>` : ""}${self || t.status === "revoked" ? "" : `<button class="btn btn-danger btn-sm" data-s="revoked" data-u="${esc(t.user_id)}">${t.status === "pending" ? "Reject" : "Revoke access"}</button>`}</div></div>`; }).join("");
  }
  $("#teamList").addEventListener("click", async e => {
    const b = e.target.closest("[data-s]"); if (!b) return;
    const { error } = await db.rpc("set_admin_status", { target: b.dataset.u, new_status: b.dataset.s });
    if (error) return toast(error.message); toast(b.dataset.s === "approved" ? "Approved." : "Access removed."); loadTeam();
  });
})();
