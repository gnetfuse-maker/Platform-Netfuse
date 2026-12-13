/* NetFuse shared behaviour: navigation, page transitions, live network canvas,
   resource library, contact form. Supabase keys live in config.js (anon key only). */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const cfg = window.NETFUSE_CONFIG || {};
  const MAX_UPLOAD = 50 * 1024 * 1024; // 50 MB — matches the storage bucket limit in supabase-setup.sql
  const placeholder = /YOUR[-_]/i.test((cfg.SUPABASE_URL || "") + (cfg.SUPABASE_ANON_KEY || ""));
  const db = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && !placeholder && window.supabase
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
    : null;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const esc = (v = "") => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtSize = n => !n ? "" : n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(1) + " MB";
  const fmtDate = d => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const safeUrl = u => /^https:\/\//i.test(u || "") ? u : "#";
  let toastTimer;
  function toast(msg) { const t = $("#toast"); if (!t) return; t.textContent = msg; t.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 3200); }
  window.NF = { $, $$, db, cfg, MAX_UPLOAD, esc, fmtSize, fmtDate, safeUrl, toast, reduced };

  /* ---- header, mobile menu ---- */
  const header = $(".site-header"), toggle = $("#menuToggle"), nav = $("#nav");
  addEventListener("scroll", () => header && header.classList.toggle("scrolled", scrollY > 8), { passive: true });
  toggle && toggle.addEventListener("click", () => { const o = nav.classList.toggle("open"); toggle.setAttribute("aria-expanded", o); });
  addEventListener("keydown", e => { if (e.key === "Escape" && nav) { nav.classList.remove("open"); toggle && toggle.setAttribute("aria-expanded", "false"); } });
  const y = $("#year"); if (y) y.textContent = new Date().getFullYear();

  /* ---- page transitions between pages ---- */
  document.addEventListener("click", e => {
    const a = e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute("download") || reduced) return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || (u.pathname === location.pathname && u.hash)) return;
    e.preventDefault(); document.body.classList.add("leaving");
    setTimeout(() => { location.href = a.href; }, 560);
  });
  addEventListener("pageshow", () => document.body.classList.remove("leaving"));

  /* ---- reveal on scroll ---- */
  const rev = $$("[data-reveal],[data-slide]");
  if ("IntersectionObserver" in window && !reduced) {
    const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } }), { threshold: .12 });
    rev.forEach(el => io.observe(el));
  } else rev.forEach(el => el.classList.add("in"));

  /* ---- animated network canvas: nodes that connect and "fuse" near the pointer ---- */
  window.NFNetwork = function (canvas, opts = {}) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d"); let w, h, dpr, nodes = [], mouse = { x: -999, y: -999 }, raf = 0, visible = true;
    const host = canvas.parentElement;
    const size = () => { dpr = Math.min(devicePixelRatio || 1, 2); w = host.clientWidth; h = host.clientHeight; canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); const n = Math.min(opts.max || 70, Math.round(w * h / 15000)); nodes = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - .5) * .35, vy: (Math.random() - .5) * .35, r: Math.random() * 1.8 + 1, o: Math.random() < .2 })); };
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      for (const n of nodes) {
        if (!reduced) { n.x += n.vx; n.y += n.vy; if (n.x < 0 || n.x > w) n.vx *= -1; if (n.y < 0 || n.y > h) n.vy *= -1; }
        const dx = mouse.x - n.x, dy = mouse.y - n.y, d = Math.hypot(dx, dy);
        if (d < 170 && !reduced) { n.x += dx * .006; n.y += dy * .006; ctx.strokeStyle = `rgba(255,140,60,${(1 - d / 170) * .8})`; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(n.x, n.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke(); }
      }
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 125) { ctx.strokeStyle = `rgba(110,170,255,${(1 - d / 125) * .38})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      }
      for (const n of nodes) { ctx.fillStyle = n.o ? "#ff7a2e" : "#8ec0ff"; ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 6.3); ctx.fill(); }
      if (!reduced && visible) raf = requestAnimationFrame(draw);
    };
    size(); draw();
    addEventListener("resize", () => { size(); if (reduced) draw(); });
    host.addEventListener("pointermove", e => { const r = host.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; });
    host.addEventListener("pointerleave", () => { mouse.x = mouse.y = -999; });
    if ("IntersectionObserver" in window) new IntersectionObserver(([en]) => { visible = en.isIntersecting; cancelAnimationFrame(raf); if (visible && !reduced) draw(); }).observe(host);
  };
  $$("canvas[data-network]").forEach(c => window.NFNetwork(c, { max: +c.dataset.network || 70 }));

  /* ---- resource library (home: latest 3, downloads page: full list) ---- */
  const icons = {
    APK: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3" width="12" height="18" rx="3"/><path d="M10 18h4"/></svg>',
    Document: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
    Software: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/></svg>',
    Other: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>'
  };
  const dl = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14"/></svg>';
  window.NF.icons = icons;
  const card = (r, i) => { const c = icons[r.category] ? r.category : "Other"; return `<article class="card res" data-reveal style="--i:${i % 6}">
    <div class="top"><span class="ico ${c}">${icons[c]}</span><span class="pill">${esc(c === "APK" ? "Android app" : c)}</span></div>
    <h3>${esc(r.title)}</h3><p>${esc(r.description || "Published by NetFuse Platforms and Software.")}</p>
    <div class="meta">${r.version ? `<span>Version ${esc(r.version)}</span>` : ""}${r.file_size ? `<span>${fmtSize(r.file_size)}</span>` : ""}<span>${fmtDate(r.created_at)}</span>${r.download_count ? `<span>${r.download_count} download${r.download_count === 1 ? "" : "s"}</span>` : ""}</div>
    <a class="btn btn-primary" href="${esc(safeUrl(r.public_url))}" target="_blank" rel="noopener" download data-track="${esc(r.id)}">Download ${dl}</a></article>`; };
  const emptyMsg = (t, s) => `<div class="empty"><b>${t}</b>${s}</div>`;
  const skeleton = n => Array.from({ length: n }, () => '<div class="skeleton"></div>').join("");
  document.addEventListener("click", e => { const a = e.target.closest("[data-track]"); if (a && db) db.rpc("track_download", { rid: a.dataset.track }).then(() => {}, () => {}); });
  async function load(limit) {
    if (!db) return { err: "setup" };
    let q = db.from("resources").select("*").eq("is_published", true).order("created_at", { ascending: false });
    if (limit) q = q.limit(limit);
    const { data, error } = await q; return error ? { err: "load" } : { data: data || [] };
  }
  const latest = $("#latestGrid");
  if (latest) { latest.innerHTML = skeleton(3); load(3).then(({ data, err }) => { latest.innerHTML = err ? emptyMsg("Downloads are coming soon", "The resource centre is being prepared.") : data.length ? data.map(card).join("") : emptyMsg("New downloads will appear here", "Check back soon."); $$("[data-reveal],[data-slide]", latest).forEach(el => setTimeout(() => el.classList.add("in"), 50)); }); }
  const grid = $("#resGrid");
  if (grid) {
    let all = [], cat = "all"; const q = $("#q"), count = $("#count");
    const render = () => {
      const t = q.value.trim().toLowerCase();
      const list = all.filter(r => (cat === "all" || r.category === cat) && (r.title + " " + (r.description || "")).toLowerCase().includes(t));
      count.textContent = all.length ? `${list.length} of ${all.length} resource${all.length === 1 ? "" : "s"}` : "";
      grid.innerHTML = list.length ? list.map(card).join("") : emptyMsg(all.length ? "No matches" : "Nothing published yet", all.length ? "Try a different search or category." : "New files and apps will appear here once they are published.");
      $$("[data-reveal]", grid).forEach(el => setTimeout(() => el.classList.add("in"), 40));
    };
    grid.innerHTML = skeleton(6);
    load().then(({ data, err }) => { if (err) { grid.innerHTML = emptyMsg(err === "setup" ? "The resource library is being prepared" : "Downloads could not be loaded", err === "setup" ? "Please check back soon." : "Refresh the page or try again later."); return; } all = data; render(); });
    q.addEventListener("input", render);
    $$(".chip").forEach(b => b.addEventListener("click", () => { $$(".chip").forEach(x => x.classList.remove("on")); b.classList.add("on"); cat = b.dataset.cat; render(); }));
  }

  /* ---- contact form ---- */
  const form = $("#contactForm");
  if (form) form.addEventListener("submit", async e => {
    e.preventDefault(); const m = $("#contactMsg"), btn = form.querySelector("button[type=submit]"), f = new FormData(form);
    m.className = "msg"; m.textContent = "";
    if (f.get("website")) return; // honeypot
    const rec = { name: f.get("name").trim(), email: f.get("email").trim(), subject: (f.get("subject") || "").trim() || null, message: f.get("message").trim() };
    if (rec.message.length < 5) { m.className = "msg err"; m.textContent = "Please write a few more words so we can help."; return; }
    if (!db) { location.href = `mailto:gnetfuse@gmail.com?subject=${encodeURIComponent(rec.subject || "Website enquiry")}&body=${encodeURIComponent(rec.message + "\n\n" + rec.name + " (" + rec.email + ")")}`; return; }
    btn.disabled = true; const label = btn.innerHTML; btn.innerHTML = '<span class="spin"></span> Sending';
    const { error } = await db.from("messages").insert(rec);
    btn.disabled = false; btn.innerHTML = label;
    if (error) { m.className = "msg err"; m.textContent = "Your message could not be sent. Please email gnetfuse@gmail.com instead."; return; }
    form.outerHTML = '<div class="sent"><svg viewBox="0 0 90 90" fill="none"><circle cx="45" cy="45" r="40" fill="#e1f6ea"/><path d="M27 46l12 12 25-27" stroke="#12a150" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg><h3>Message sent</h3><p>Thank you. We will reply to the email address you provided.</p></div>';
  });
  /* ================= v3 enhancements ================= */
  // headline word-by-word reveal
  $$("[data-split]").forEach(h => { const t = h.textContent.trim(); h.setAttribute("aria-label", t); h.innerHTML = t.split(/\s+/).map((w, i) => `<span class="w" aria-hidden="true"><span style="--d:${i}">${esc(w)}</span></span> `).join(""); });
  // scroll progress + back to top
  const prog = $("#progress"), top = $("#toTop");
  const onScroll = () => { const m = document.documentElement.scrollHeight - innerHeight; if (prog) prog.style.transform = `scaleX(${m > 0 ? scrollY / m : 0})`; if (top) top.classList.toggle("show", scrollY > 600); };
  addEventListener("scroll", onScroll, { passive: true }); onScroll();
  top && top.addEventListener("click", () => scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" }));
  // card spotlight
  document.addEventListener("pointermove", e => { const c = e.target.closest && e.target.closest(".card"); if (c) { const r = c.getBoundingClientRect(); c.style.setProperty("--mx", e.clientX - r.left + "px"); c.style.setProperty("--my", e.clientY - r.top + "px"); } }, { passive: true });
  // hero parallax
  const par = $("[data-parallax]");
  if (par && !reduced) { const hero = par.closest(".hero"); hero.addEventListener("pointermove", e => { const r = hero.getBoundingClientRect(); hero.style.setProperty("--px", ((e.clientX - r.left) / r.width - .5).toFixed(3)); hero.style.setProperty("--py", ((e.clientY - r.top) / r.height - .5).toFixed(3)); }); hero.addEventListener("pointerleave", () => { hero.style.setProperty("--px", 0); hero.style.setProperty("--py", 0); }); }
  // slider: advances right -> left
  const sl = $("#slider");
  if (sl) {
    const track = $(".track", sl), slides = $$(".slide", sl), dots = $("#sDots"); let i = 0, timer, touchX = null;
    const per = () => (matchMedia("(max-width:980px)").matches ? 1 : 2), max = () => Math.max(0, slides.length - per());
    dots.innerHTML = slides.map((_, k) => `<button aria-label="Go to slide ${k + 1}"></button>`).join("");
    const go = n => { i = n > max() ? 0 : n < 0 ? max() : n; const w = slides[0].getBoundingClientRect().width + parseFloat(getComputedStyle(track).columnGap || 24); track.style.transform = `translateX(${-i * w}px)`; $$("button", dots).forEach((b, k) => b.classList.toggle("on", k === i)); $$("button", dots).forEach((b, k) => { b.style.display = k > max() ? "none" : ""; }); };
    const auto = () => { clearInterval(timer); if (!reduced) timer = setInterval(() => go(i + 1), 4800); };
    $("#sNext").addEventListener("click", () => { go(i + 1); auto(); }); $("#sPrev").addEventListener("click", () => { go(i - 1); auto(); });
    dots.addEventListener("click", e => { const k = [...dots.children].indexOf(e.target.closest("button")); if (k > -1) { go(k); auto(); } });
    sl.addEventListener("pointerenter", () => clearInterval(timer)); sl.addEventListener("pointerleave", auto);
    sl.addEventListener("touchstart", e => { touchX = e.touches[0].clientX; clearInterval(timer); }, { passive: true });
    sl.addEventListener("touchend", e => { if (touchX !== null) { const dx = e.changedTouches[0].clientX - touchX; if (Math.abs(dx) > 40) go(i + (dx < 0 ? 1 : -1)); touchX = null; auto(); } });
    addEventListener("resize", () => go(Math.min(i, max()))); go(0); auto();
  }
  // live counters (real data from Supabase; hidden if not connected)
  const ls = $("#liveStats");
  if (ls && db) db.from("resources").select("download_count").eq("is_published", true).then(({ data, error }) => {
    if (error || !data || !data.length) return; ls.hidden = false;
    const vals = { files: data.length, dl: data.reduce((a, r) => a + (r.download_count || 0), 0) };
    $$("[data-count]", ls).forEach(el => { const end = vals[el.dataset.count], t0 = performance.now(); const tick = t => { const p = Math.min(1, (t - t0) / 1400); el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))); if (p < 1 && !reduced) requestAnimationFrame(tick); else el.textContent = end; }; requestAnimationFrame(tick); });
  });
})();
