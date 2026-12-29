let allContacts = [];
let selectedJid = null;
let botEnabled = true;

// --- Tab Navigation ---
function switchTab(tabName) {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${tabName}`);
  });
}

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

document.getElementById("btn-go-profile").addEventListener("click", () => switchTab("accounts"));
const goPlatBtn = document.getElementById("btn-go-platforms");
if (goPlatBtn) goPlatBtn.addEventListener("click", () => switchTab("platforms"));

function platformBadgeHtml(plat) {
  const p = String(plat || "whatsapp").toLowerCase();
  const labels = {
    whatsapp: "WA",
    messenger: "MSG",
    instagram: "IG",
    x: "X",
    imo: "IMO",
    telegram: "TG",
    sms: "SMS",
  };
  const cls = labels[p] ? `plat-${p}` : "plat-messenger";
  return `<span class="plat-badge ${cls}">${esc(labels[p] || p.toUpperCase())}</span>`;
}

// --- Escape HTML ---
function esc(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// --- Poll Status ---
async function refreshStatus() {
  try {
    const res = await fetch("/api/status");
    const data = await res.json();

    botEnabled = data.botEnabled;
    const toggleBtn = document.getElementById("btn-toggle-bot");
    toggleBtn.textContent = botEnabled ? "Auto-Reply: ON" : "Auto-Reply: PAUSED";
    toggleBtn.classList.toggle("paused", !botEnabled);

    document.getElementById("api-key-banner").classList.toggle("hidden", data.hasApiKey);
    document.getElementById("nav-contact-count").textContent = data.totalContacts;
    if (Array.isArray(data.activePlatforms)) {
      const navPlat = document.getElementById("nav-platform-count");
      if (navPlat) navPlat.textContent = data.activePlatforms.length;
    }
    document.getElementById("stat-contacts").textContent = data.totalContacts;
    document.getElementById("stat-messages").textContent = data.totalMessages;
    document.getElementById("stat-delay").textContent = `${data.replyDelaySec}s`;
    document.getElementById("stat-model").textContent = data.model;

    const pill = document.getElementById("sidebar-status");
    const pillText = document.getElementById("sidebar-status-text");
    const statConn = document.getElementById("stat-conn");
    const statPhone = document.getElementById("stat-phone");
    const qrArea = document.getElementById("qr-area");

    pill.classList.remove("online", "offline");
    if (data.connectionStatus === "open") {
      pill.classList.add("online");
      pillText.textContent = "WhatsApp Connected";
      statConn.textContent = "Connected";
      statPhone.textContent = data.connectedPhone ? `+${data.connectedPhone}` : "Active";
      qrArea.innerHTML = `<div class="connected-badge">WhatsApp Connected &amp; Ready!</div>
        <p class="muted">Personal message aslei ${data.replyDelaySec}s por Banglish-e reply dibe.<br/>Group chat strictly ignored.</p>`;
    } else if (data.connectionStatus === "qr" && data.qrDataUrl) {
      pillText.textContent = "Scan QR Code";
      statConn.textContent = "Scan QR";
      statPhone.textContent = "Linked Devices diye scan koro";
      qrArea.innerHTML = `<img src="${data.qrDataUrl}" alt="WhatsApp QR" />
        <p class="muted">Phone-er <strong>WhatsApp &gt; Linked Devices</strong> diye QR scan koro</p>`;
    } else if (data.connectionStatus === "logged_out") {
      pill.classList.add("offline");
      pillText.textContent = "Logged Out";
      statConn.textContent = "Logged Out";
      statPhone.textContent = "Reset Login click koro";
      qrArea.innerHTML = `<p class="muted">WhatsApp logged out hoyeche. Uporer <strong>Reset WhatsApp Login</strong> button-e click koro.</p>`;
    } else {
      pillText.textContent = "Connecting...";
      statConn.textContent = "Connecting...";
      statPhone.textContent = "";
      qrArea.innerHTML = `<p class="muted">WhatsApp connect hocche, ektu wait koro...</p>`;
    }

    const logsEl = document.getElementById("live-logs");
    if (data.logs && data.logs.length) {
      logsEl.innerHTML = data.logs
        .map(
          (l) =>
            `<div class="log-item ${esc(l.level)}"><span class="log-time">${esc(l.time)}</span>${esc(l.text)}</div>`
        )
        .join("");
    }
  } catch {
    // Ignore transient poll errors
  }
}

// --- Contacts & Summaries ---
async function refreshContacts() {
  try {
    const res = await fetch("/api/contacts");
    allContacts = await res.json();
    renderContactList();
    if (selectedJid) {
      const found = allContacts.find((c) => c.jid === selectedJid);
      if (found) renderContactDetail(found, false);
    }
  } catch {}
}

function renderContactList() {
  const query = (document.getElementById("contact-search").value || "").toLowerCase().trim();
  const platFilter = (document.getElementById("contact-platform-filter")?.value || "all").toLowerCase();
  const listEl = document.getElementById("contact-list");

  const filtered = allContacts.filter((c) => {
    const cPlat = String(c.platform || "whatsapp").toLowerCase();
    if (platFilter !== "all" && cPlat !== platFilter) return false;
    return (
      (c.name || "").toLowerCase().includes(query) ||
      (c.phone || "").toLowerCase().includes(query) ||
      (c.summary || "").toLowerCase().includes(query)
    );
  });

  if (!filtered.length) {
    listEl.innerHTML = `<p class="muted empty-state">Kono contact pawa jayni.</p>`;
    return;
  }

  listEl.innerHTML = filtered
    .map(
      (c) => `
      <div class="contact-row ${c.jid === selectedJid ? "selected" : ""}" data-jid="${esc(c.jid)}">
        <div class="contact-row-top">
          <span class="contact-name">${platformBadgeHtml(c.platform)}${esc(c.name)} ${c.funMode ? "😄" : ""} ${c.muted ? "🔇" : ""}</span>
          <span class="contact-phone">${esc(c.phone)}</span>
        </div>
        <div class="contact-preview">${esc(c.summary || (c.messages?.at(-1)?.text ?? "No summary yet"))}</div>
      </div>`
    )
    .join("");

  listEl.querySelectorAll(".contact-row").forEach((row) => {
    row.addEventListener("click", () => {
      selectedJid = row.dataset.jid;
      const contact = allContacts.find((c) => c.jid === selectedJid);
      renderContactList();
      if (contact) renderContactDetail(contact, true);
    });
  });
}

function renderSessionsHtml(sessions, entityType, jid) {
  if (!Array.isArray(sessions) || !sessions.length) {
    return `<p class="muted">Notun conversation shuru hole ekhane time-wise (koita theke koita) summary segment dekha jabe.</p>`;
  }
  return [...sessions]
    .reverse()
    .map(
      (s, i) => `
      <div class="session-card">
        <div class="session-meta">
          <span>${esc(s.date)} • ${esc(s.startLabel)} – ${esc(s.endLabel)}</span>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="muted" style="font-weight:400;">Session #${sessions.length - i} (${s.messageCount || 0} msgs)</span>
            <button class="btn-outline" style="padding:2px 8px;font-size:11px;color:var(--danger);" data-del-session="${esc(s.id)}" data-del-type="${esc(entityType)}" data-del-jid="${esc(jid)}">Delete</button>
          </div>
        </div>
        <div class="session-summary">${esc(s.summary || "Summary toiri hocche...")}</div>
      </div>`
    )
    .join("");
}

function bindSessionDeleteButtons(container) {
  container.querySelectorAll("[data-del-session]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Ei session summary-ta delete korbe?")) return;
      const type = btn.dataset.delType;
      const jid = btn.dataset.delJid;
      const sid = btn.dataset.delSession;
      await fetch(`/api/${type}/${encodeURIComponent(jid)}/sessions/${encodeURIComponent(sid)}`, {
        method: "DELETE",
      });
      if (type === "contacts") refreshContacts();
      else refreshGroups();
    });
  });
}

function renderContactDetail(c, forceResetInputs) {
  const detailEl = document.getElementById("contact-detail");
  const isSameRendered = detailEl.dataset.jid === c.jid;

  // Avoid wiping text while user is typing in manualNote
  if (isSameRendered && !forceResetInputs) {
    const summaryEl = document.getElementById("detail-summary-text");
    const sessionsEl = document.getElementById("detail-sessions-list");
    const chatEl = document.getElementById("detail-chat-history");
    if (summaryEl) summaryEl.textContent = c.summary || "Kotha bolle AI ekhane automatic summary likhe rakhbe.";
    if (sessionsEl) {
      sessionsEl.innerHTML = renderSessionsHtml(c.sessions, "contacts", c.jid);
      bindSessionDeleteButtons(sessionsEl);
    }
    if (chatEl) {
      chatEl.innerHTML = renderBubbles(c.messages || []);
    }
    return;
  }

  detailEl.dataset.jid = c.jid;
  detailEl.innerHTML = `
    <div class="detail-header">
      <div>
        <h3>${platformBadgeHtml(c.platform)}${esc(c.name)}</h3>
        <span class="muted">${esc(c.phone)} • ${c.messageCount || 0} messages</span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="${c.funMode ? "btn-primary" : "btn-outline"}" id="btn-funmode-contact" style="padding:7px 12px;font-size:12px;">
          ${c.funMode ? "Moja Mode: ON 😄" : "Mode: Formal (Click for Moja)"}
        </button>
        <button class="btn-outline" id="btn-mute-contact">
          ${c.muted ? "Unmute Auto-Reply" : "Mute Auto-Reply"}
        </button>
        <button class="btn-outline" id="btn-delete-contact" style="color:var(--danger);border-color:rgba(239,68,68,0.45);">
          Delete Contact
        </button>
      </div>
    </div>

    <div class="summary-box">
      <h4>Latest Summary</h4>
      <p id="detail-summary-text">${esc(c.summary || "Kotha bolle AI ekhane automatic summary likhe rakhbe.")}</p>
    </div>

    <div>
      <h4 style="font-size:13px;margin-bottom:8px;color:var(--muted);">Conversation Sessions (Koita Theke Koita Kotha Hoyeche)</h4>
      <div class="sessions-list" id="detail-sessions-list">
        ${renderSessionsHtml(c.sessions, "contacts", c.jid)}
      </div>
    </div>

    <label class="field">
      <span>Tomar Personal Note (ei manush-ke niye kichu likhe rakhte chaile)</span>
      <textarea id="inp-contact-note" rows="2" placeholder="e.g. Amar college friend / client — taka pabe 500...">${esc(c.manualNote || "")}</textarea>
      <div class="form-actions">
        <button class="btn-primary" id="btn-save-contact-note">Save Note</button>
        <span class="save-msg" id="contact-save-msg"></span>
      </div>
    </label>

    <div>
      <h4 style="font-size:13px;margin-bottom:8px;color:var(--muted);">Chat History</h4>
      <div class="chat-history" id="detail-chat-history">
        ${renderBubbles(c.messages || [])}
      </div>
    </div>
  `;

  const chatEl = document.getElementById("detail-chat-history");
  if (chatEl) chatEl.scrollTop = chatEl.scrollHeight;
  bindSessionDeleteButtons(detailEl);

  document.getElementById("btn-delete-contact").addEventListener("click", async () => {
    if (!confirm(`"${c.name}"-er puro summary ar chat history delete korbe?`)) return;
    await fetch(`/api/contacts/${encodeURIComponent(c.jid)}`, { method: "DELETE" });
    selectedJid = null;
    detailEl.dataset.jid = "";
    detailEl.innerHTML = `<div class="empty-detail"><h3>Contact deleted</h3><p class="muted">Bam pasher list theke onno contact select koro.</p></div>`;
    refreshContacts();
    refreshStatus();
  });

  document.getElementById("btn-funmode-contact").addEventListener("click", async () => {
    await fetch(`/api/contacts/${encodeURIComponent(c.jid)}/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ funMode: !c.funMode }),
    });
    await refreshContacts();
    const updated = allContacts.find((x) => x.jid === c.jid);
    if (updated) renderContactDetail(updated, true);
  });

  document.getElementById("btn-mute-contact").addEventListener("click", async () => {
    await fetch(`/api/contacts/${encodeURIComponent(c.jid)}/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ muted: !c.muted }),
    });
    await refreshContacts();
    const updated = allContacts.find((x) => x.jid === c.jid);
    if (updated) renderContactDetail(updated, true);
  });

  document.getElementById("btn-save-contact-note").addEventListener("click", async () => {
    const note = document.getElementById("inp-contact-note").value;
    await fetch(`/api/contacts/${encodeURIComponent(c.jid)}/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manualNote: note }),
    });
    const msgEl = document.getElementById("contact-save-msg");
    msgEl.textContent = "Saved!";
    setTimeout(() => (msgEl.textContent = ""), 2500);
    refreshContacts();
  });
}

function renderBubbles(messages) {
  if (!messages.length) return `<p class="muted">No messages yet.</p>`;
  return messages
    .map(
      (m) => `
      <div class="bubble ${m.role === "bot" || m.role === "owner" ? "bot" : "user"}">
        ${esc(m.text)}
        <small>${m.role === "bot" ? "AI Bot" : m.role === "owner" ? "You (Owner)" : "Contact"} • ${new Date(m.timestamp).toLocaleTimeString()}</small>
      </div>`
    )
    .join("");
}

document.getElementById("contact-search").addEventListener("input", renderContactList);
document.getElementById("contact-platform-filter")?.addEventListener("change", renderContactList);

// --- Profile Form ---
async function loadProfile() {
  const res = await fetch("/api/profile");
  const p = await res.json();
  document.getElementById("inp-ownerName").value = p.ownerName || "";
  document.getElementById("inp-currentStatus").value = p.currentStatus || "";
  document.getElementById("inp-aboutMe").value = p.aboutMe || "";
  document.getElementById("inp-speakingStyle").value = p.speakingStyle || "";
  document.getElementById("inp-missedCallMessage").value = p.missedCallMessage || "";
  document.getElementById("inp-replyDelaySec").value = p.replyDelaySec || 5;
  document.getElementById("inp-geminiModel").value = p.geminiModel || "gemini-3.5-flash-lite";
  document.getElementById("inp-ignoredNumbers").value = p.ignoredNumbers || "";
  const keyStatusText = p.hasApiKey
    ? `Saved key: ${p.geminiApiKey} (change korte notun key paste koro)`
    : "Ekhono API key save kora hoyni!";
  document.getElementById("api-key-status").textContent = keyStatusText;
  const accKeyStatus = document.getElementById("acc-apikey-status");
  if (accKeyStatus) accKeyStatus.textContent = keyStatusText;
}

document.getElementById("profile-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    ownerName: document.getElementById("inp-ownerName").value,
    currentStatus: document.getElementById("inp-currentStatus").value,
    aboutMe: document.getElementById("inp-aboutMe").value,
    speakingStyle: document.getElementById("inp-speakingStyle").value,
    missedCallMessage: document.getElementById("inp-missedCallMessage").value,
    replyDelaySec: Number(document.getElementById("inp-replyDelaySec").value) || 5,
    geminiModel: document.getElementById("inp-geminiModel").value,
    ignoredNumbers: document.getElementById("inp-ignoredNumbers").value,
    geminiApiKey: document.getElementById("inp-geminiApiKey").value,
  };

  const res = await fetch("/api/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (res.ok) {
    document.getElementById("inp-geminiApiKey").value = "";
    const msg = document.getElementById("profile-save-msg");
    msg.textContent = "Sob information save hoyeche!";
    setTimeout(() => (msg.textContent = ""), 3000);
    await loadProfile();
    await refreshStatus();
  }
});

// --- Bot Controls ---
document.getElementById("btn-toggle-bot").addEventListener("click", async () => {
  await fetch("/api/toggle-bot", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: !botEnabled }),
  });
  refreshStatus();
});

document.getElementById("btn-test-reply").addEventListener("click", async () => {
  const out = document.getElementById("test-reply-output");
  const msg = document.getElementById("inp-test-msg").value.trim() || "Hi, kemon acho?";
  out.textContent = "AI reply check korchi...";
  try {
    const res = await fetch("/api/test-reply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: msg }),
    });
    const data = await res.json();
    if (data.ok) {
      out.style.color = "var(--accent)";
      out.textContent = `AI Reply: ${data.reply}`;
    } else {
      out.style.color = "var(--danger)";
      out.textContent = `Error: ${data.error}`;
    }
  } catch (err) {
    out.style.color = "var(--danger)";
    out.textContent = `Error: ${err.message}`;
  }
});

document.getElementById("btn-reset-auth").addEventListener("click", async () => {
  if (!confirm("WhatsApp login reset korbe? Notun kore QR scan korte hobe.")) return;
  await fetch("/api/reset-auth", { method: "POST" });
  refreshStatus();
});

// --- AI Self-Upgrade ---
let autoUpgradeEnabled = true;

async function loadLearning(updateInputs = true) {
  try {
    const res = await fetch("/api/learning");
    const l = await res.json();
    autoUpgradeEnabled = Boolean(l.autoUpgradeEnabled);

    document.getElementById("nav-upgrade-level").textContent = `Lv.${l.upgradeCount || 0}`;
    document.getElementById("stat-upgrade-count").textContent = `Lv. ${l.upgradeCount || 0}`;
    document.getElementById("stat-upgrade-last").textContent = l.lastUpgradedAt
      ? `Last: ${new Date(l.lastUpgradedAt).toLocaleTimeString()}`
      : "Ekhono upgrade hoyni";
    document.getElementById("stat-owner-samples").textContent = l.ownerSamplesStudied || 0;
    document.getElementById("stat-pending-samples").textContent = `${(l.pendingOwnerSamples || []).length} / 3`;

    const autoBtn = document.getElementById("btn-toggle-autoupgrade");
    autoBtn.textContent = autoUpgradeEnabled ? "Auto-Upgrade: ON" : "Auto-Upgrade: OFF";

    if (updateInputs) {
      document.getElementById("inp-learnedStyle").value = l.learnedStyle || "";
      document.getElementById("inp-learnedFacts").value = l.learnedFacts || "";
    }

    const logEl = document.getElementById("upgrade-log");
    if (l.upgradeLog && l.upgradeLog.length) {
      logEl.innerHTML = l.upgradeLog
        .map((item) => `<div class="log-item replied"><span class="log-time">${esc(item.time)}</span>${esc(item.note)}</div>`)
        .join("");
    }
  } catch {}
}

document.getElementById("btn-toggle-autoupgrade").addEventListener("click", async () => {
  await fetch("/api/learning", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ autoUpgradeEnabled: !autoUpgradeEnabled }),
  });
  loadLearning(false);
});

document.getElementById("btn-save-learning").addEventListener("click", async () => {
  const res = await fetch("/api/learning", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      learnedStyle: document.getElementById("inp-learnedStyle").value,
      learnedFacts: document.getElementById("inp-learnedFacts").value,
    }),
  });
  if (res.ok) {
    const msg = document.getElementById("learning-save-msg");
    msg.textContent = "Memory saved!";
    setTimeout(() => (msg.textContent = ""), 2500);
  }
});

document.getElementById("btn-upgrade-now").addEventListener("click", async () => {
  const msg = document.getElementById("learning-save-msg");
  msg.textContent = "AI nijeke upgrade korche...";
  const res = await fetch("/api/learning/upgrade-now", { method: "POST" });
  const data = await res.json();
  if (data.ok) {
    msg.textContent = "AI Self-Upgrade complete!";
    loadLearning(true);
    refreshStatus();
  } else {
    msg.textContent = data.error || "Upgrade hoyni.";
  }
  setTimeout(() => (msg.textContent = ""), 4000);
});

// --- WhatsApp Accounts & API Key Tab ---
async function refreshAccounts() {
  try {
    const res = await fetch("/api/accounts");
    const data = await res.json();

    const qrArea = document.getElementById("acc-qr-area");
    if (qrArea) {
      if (data.connectionStatus === "open") {
        qrArea.innerHTML = `<div class="connected-badge">Connected (+${esc(data.connectedPhone || "Active")})</div>
          <p class="muted">Logout ba Switch Account korte pasher buttons use koro.</p>`;
      } else if (data.connectionStatus === "qr" && data.qrDataUrl) {
        qrArea.innerHTML = `<img src="${data.qrDataUrl}" alt="WhatsApp QR" />
          <p class="muted">Phone-er <strong>WhatsApp &gt; Linked Devices</strong> diye scan koro</p>`;
      } else if (data.connectionStatus === "logged_out") {
        qrArea.innerHTML = `<p class="muted">Logged out ache. <strong>Login / Show QR</strong> click kore notun kore login koro.</p>`;
      } else {
        qrArea.innerHTML = `<p class="muted">Connecting...</p>`;
      }
    }

    const listEl = document.getElementById("accounts-list");
    if (!listEl) return;

    listEl.innerHTML = (data.accounts || [])
      .map((acc) => {
        const isActive = acc.id === data.activeAccountId;
        return `
        <div class="contact-row ${isActive ? "selected" : ""}" style="cursor:default;">
          <div class="contact-row-top">
            <div>
              <span class="contact-name">${esc(acc.label)} ${isActive ? " (Active)" : ""}</span>
              <div class="contact-phone">${acc.phone ? `+${esc(acc.phone)}` : acc.hasSavedSession ? "Session saved" : "Not logged in"}</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${!isActive ? `<button class="btn-primary" style="padding:6px 10px;font-size:12px;" data-switch="${esc(acc.id)}">Switch</button>` : ""}
              <button class="btn-outline" style="padding:5px 9px;font-size:12px;" data-logout="${esc(acc.id)}">Logout</button>
              ${data.accounts.length > 1 ? `<button class="btn-outline" style="padding:5px 9px;font-size:12px;color:var(--danger);" data-delete="${esc(acc.id)}">Delete</button>` : ""}
            </div>
          </div>
        </div>`;
      })
      .join("");

    listEl.querySelectorAll("[data-switch]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await fetch("/api/accounts/switch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: btn.dataset.switch }),
        });
        refreshAccounts();
        refreshStatus();
      });
    });

    listEl.querySelectorAll("[data-logout]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Ei WhatsApp account theke logout korbe?")) return;
        await fetch("/api/accounts/logout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: btn.dataset.logout }),
        });
        refreshAccounts();
        refreshStatus();
      });
    });

    listEl.querySelectorAll("[data-delete]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Ei saved account-ta delete korbe?")) return;
        await fetch("/api/accounts/delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: btn.dataset.delete }),
        });
        refreshAccounts();
        refreshStatus();
      });
    });
  } catch {}
}

document.getElementById("btn-save-apikey").addEventListener("click", async () => {
  const key = document.getElementById("inp-acc-apikey").value.trim();
  const msg = document.getElementById("acc-apikey-msg");
  if (!key) {
    msg.textContent = "Age API key paste koro!";
    return;
  }
  const res = await fetch("/api/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ geminiApiKey: key }),
  });
  if (res.ok) {
    document.getElementById("inp-acc-apikey").value = "";
    msg.textContent = "API Key saved!";
    await loadProfile();
    await refreshStatus();
    setTimeout(() => (msg.textContent = ""), 3000);
  }
});

document.getElementById("btn-test-apikey").addEventListener("click", async () => {
  const msg = document.getElementById("acc-apikey-msg");
  msg.textContent = "Testing API Key...";
  const res = await fetch("/api/test-reply", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Hi" }),
  });
  const data = await res.json();
  msg.textContent = data.ok ? "API Key OK! Kaj korche." : `Error: ${data.error}`;
});

document.getElementById("btn-add-account").addEventListener("click", async () => {
  const inp = document.getElementById("inp-new-acc-label");
  const label = inp.value.trim();
  await fetch("/api/accounts/add", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label }),
  });
  inp.value = "";
  refreshAccounts();
  refreshStatus();
});

document.getElementById("btn-acc-login").addEventListener("click", async () => {
  await fetch("/api/accounts/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  refreshAccounts();
  refreshStatus();
});

document.getElementById("btn-acc-logout").addEventListener("click", async () => {
  if (!confirm("Current WhatsApp account theke logout korbe?")) return;
  await fetch("/api/accounts/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  refreshAccounts();
  refreshStatus();
});

// --- Daily Updates (1, 2, 3, 4, 5...) ---
let dailyList = [];

async function loadDaily() {
  try {
    const res = await fetch("/api/daily");
    dailyList = await res.json();
    renderDailyList();
  } catch {}
}

function renderDailyList() {
  document.getElementById("nav-daily-count").textContent = dailyList.length;
  document.getElementById("daily-total-label").textContent = dailyList.length;
  const listEl = document.getElementById("daily-list");

  if (!dailyList.length) {
    listEl.innerHTML = `<p class="muted">Ekhono kono daily update add kora hoyni. Uporer box-e likhe "+ Add Update" click koro!</p>`;
    return;
  }

  listEl.innerHTML = dailyList
    .map(
      (item, idx) => `
      <div class="contact-row" style="cursor:default;display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <div style="display:flex;align-items:flex-start;gap:12px;flex:1;">
          <span class="badge" style="background:rgba(37,211,102,0.18);color:var(--accent);font-weight:700;font-size:13px;padding:4px 10px;">${idx + 1}</span>
          <div>
            <div style="font-size:14px;line-height:1.45;">${esc(item.text)}</div>
            <div class="contact-phone" style="margin-top:2px;">${new Date(item.createdAt).toLocaleTimeString()}</div>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          <button class="btn-outline" style="padding:5px 10px;font-size:12px;" data-daily-edit="${esc(item.id)}">Edit</button>
          <button class="btn-outline" style="padding:5px 10px;font-size:12px;color:var(--danger);" data-daily-del="${esc(item.id)}">Delete</button>
        </div>
      </div>`
    )
    .join("");

  listEl.querySelectorAll("[data-daily-edit]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.dailyEdit;
      const current = dailyList.find((d) => d.id === id);
      const next = prompt("Update-ta edit koro:", current?.text || "");
      if (next === null || !next.trim()) return;
      await fetch(`/api/daily/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: next.trim() }),
      });
      loadDaily();
    });
  });

  listEl.querySelectorAll("[data-daily-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await fetch(`/api/daily/${encodeURIComponent(btn.dataset.dailyDel)}`, { method: "DELETE" });
      loadDaily();
    });
  });
}

document.getElementById("daily-add-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const inp = document.getElementById("inp-daily-text");
  const text = inp.value.trim();
  if (!text) return;
  try {
    const res = await fetch("/api/daily", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (res.ok) {
      inp.value = "";
      loadDaily();
    } else if (res.status === 404) {
      alert("Purono server cholche! Kalo terminal window close kore abar start-windows.bat double-click koro.");
    } else {
      const errData = await res.json().catch(() => ({}));
      alert(errData.error || "Add korte problem hoyeche.");
    }
  } catch {
    alert("Server-er sathe connect hoyni! start-windows.bat double-click koro.");
  }
});

document.getElementById("btn-clear-daily").addEventListener("click", async () => {
  if (!confirm("Sob daily updates clear korbe?")) return;
  await fetch("/api/daily/clear", { method: "POST" });
  loadDaily();
});

// --- Group Summaries (Read-Only) ---
let allGroups = [];
let selectedGroupJid = null;

async function refreshGroups() {
  try {
    const res = await fetch("/api/groups");
    allGroups = await res.json();
    document.getElementById("nav-group-count").textContent = allGroups.length;
    renderGroupList();
    if (selectedGroupJid) {
      const found = allGroups.find((g) => g.jid === selectedGroupJid);
      if (found) renderGroupDetail(found);
    }
  } catch {}
}

function renderGroupList() {
  const query = (document.getElementById("group-search").value || "").toLowerCase().trim();
  const listEl = document.getElementById("group-list");

  const filtered = allGroups.filter(
    (g) =>
      (g.name || "").toLowerCase().includes(query) ||
      (g.summary || "").toLowerCase().includes(query)
  );

  if (!filtered.length) {
    listEl.innerHTML = `<p class="muted empty-state">Kono group message ekhono record hoyni.</p>`;
    return;
  }

  listEl.innerHTML = filtered
    .map(
      (g) => `
      <div class="contact-row ${g.jid === selectedGroupJid ? "selected" : ""}" data-gjid="${esc(g.jid)}">
        <div class="contact-row-top">
          <span class="contact-name">${platformBadgeHtml(g.platform)}${esc(g.name)}</span>
          <span class="contact-phone">${g.messageCount || 0} msgs</span>
        </div>
        <div class="contact-preview">${esc(g.summary || (g.messages?.at(-1)?.text ?? "Summarizing..."))}</div>
      </div>`
    )
    .join("");

  listEl.querySelectorAll(".contact-row").forEach((row) => {
    row.addEventListener("click", () => {
      selectedGroupJid = row.dataset.gjid;
      const group = allGroups.find((g) => g.jid === selectedGroupJid);
      renderGroupList();
      if (group) renderGroupDetail(group);
    });
  });
}

function renderGroupDetail(g) {
  const detailEl = document.getElementById("group-detail");
  detailEl.innerHTML = `
    <div class="detail-header">
      <div>
        <h3>${esc(g.name)}</h3>
        <span class="muted">READ-ONLY (No Auto-Reply) • ${g.messageCount || 0} messages recorded</span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn-primary" id="btn-group-summarize" type="button">Summarize Now</button>
        <button class="btn-outline" id="btn-delete-group" type="button" style="color:var(--danger);border-color:rgba(239,68,68,0.45);">Delete Group</button>
      </div>
    </div>

    <div class="summary-box">
      <h4>Latest Group Summary</h4>
      <p id="group-summary-text">${esc(g.summary || "Message ashar koyek second por AI ekhane summary toiri korbe...")}</p>
    </div>

    <div>
      <h4 style="font-size:13px;margin-bottom:8px;color:var(--muted);">Group Sessions (Koita Theke Koita Alochona Hoyeche)</h4>
      <div class="sessions-list">
        ${renderSessionsHtml(g.sessions, "groups", g.jid)}
      </div>
    </div>

    <div>
      <h4 style="font-size:13px;margin-bottom:8px;color:var(--muted);">Recent Group Messages</h4>
      <div class="chat-history" id="group-chat-history">
        ${
          (g.messages || []).length
            ? g.messages
                .map(
                  (m) => `
                <div class="bubble user" style="max-width:92%;">
                  <strong style="color:var(--accent);font-size:12px;">${esc(m.sender)}</strong><br/>
                  ${esc(m.text)}
                  <small>${new Date(m.timestamp).toLocaleTimeString()}</small>
                </div>`
                )
                .join("")
            : `<p class="muted">No messages yet.</p>`
        }
      </div>
    </div>
  `;

  const chatEl = document.getElementById("group-chat-history");
  if (chatEl) chatEl.scrollTop = chatEl.scrollHeight;
  bindSessionDeleteButtons(detailEl);

  document.getElementById("btn-delete-group").addEventListener("click", async () => {
    if (!confirm(`"${g.name}" group-er summary ar history delete korbe?`)) return;
    await fetch(`/api/groups/${encodeURIComponent(g.jid)}`, { method: "DELETE" });
    selectedGroupJid = null;
    detailEl.innerHTML = `<div class="empty-detail"><h3>Group deleted</h3><p class="muted">Bam pasher list theke onno group select koro.</p></div>`;
    refreshGroups();
  });

  document.getElementById("btn-group-summarize").addEventListener("click", async () => {
    const btn = document.getElementById("btn-group-summarize");
    btn.textContent = "Summarizing...";
    await fetch(`/api/groups/${encodeURIComponent(g.jid)}/summarize`, { method: "POST" });
    await refreshGroups();
  });
}

document.getElementById("group-search").addEventListener("input", renderGroupList);

// --- Teach Bot (Custom Rules: When -> What to say) ---
let rulesList = [];

async function loadRules() {
  try {
    const res = await fetch("/api/rules");
    if (!res.ok) return;
    rulesList = await res.json();
    renderRulesList();
  } catch {}
}

function renderRulesList() {
  document.getElementById("nav-rules-count").textContent = rulesList.length;
  document.getElementById("rules-total-label").textContent = rulesList.length;
  const listEl = document.getElementById("rules-list");

  if (!rulesList.length) {
    listEl.innerHTML = `<p class="muted">Ekhono kono rule shikhano hoyni. Upore "Kokhon" ar "Ki bolbe" likhe "+ Teach Bot" click koro!</p>`;
    return;
  }

  listEl.innerHTML = rulesList
    .map(
      (r, idx) => `
      <div class="contact-row" style="cursor:default;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;">
        <div style="display:flex;align-items:flex-start;gap:12px;flex:1;">
          <span class="badge" style="background:rgba(37,211,102,0.18);color:var(--accent);font-weight:700;font-size:13px;padding:4px 10px;">${idx + 1}</span>
          <div style="font-size:13px;line-height:1.5;">
            <div><strong style="color:var(--warn);">Kokhon:</strong> ${esc(r.when)}</div>
            <div><strong style="color:var(--accent);">Ki bolbe:</strong> ${esc(r.reply)}</div>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          <button class="btn-outline" style="padding:5px 10px;font-size:12px;" data-rule-edit="${esc(r.id)}">Edit</button>
          <button class="btn-outline" style="padding:5px 10px;font-size:12px;color:var(--danger);" data-rule-del="${esc(r.id)}">Delete</button>
        </div>
      </div>`
    )
    .join("");

  listEl.querySelectorAll("[data-rule-edit]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.ruleEdit;
      const cur = rulesList.find((r) => r.id === id);
      const nextWhen = prompt("Kokhon? (Situation):", cur?.when || "");
      if (nextWhen === null || !nextWhen.trim()) return;
      const nextReply = prompt("Ki bolbe? (Reply):", cur?.reply || "");
      if (nextReply === null || !nextReply.trim()) return;
      await fetch(`/api/rules/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ when: nextWhen.trim(), reply: nextReply.trim() }),
      });
      loadRules();
    });
  });

  listEl.querySelectorAll("[data-rule-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await fetch(`/api/rules/${encodeURIComponent(btn.dataset.ruleDel)}`, { method: "DELETE" });
      loadRules();
    });
  });
}

document.getElementById("rule-add-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const whenInp = document.getElementById("inp-rule-when");
  const replyInp = document.getElementById("inp-rule-reply");
  const msg = document.getElementById("rule-save-msg");
  const when = whenInp.value.trim();
  const reply = replyInp.value.trim();
  if (!when || !reply) {
    msg.textContent = "'Kokhon' ar 'Ki bolbe' duitai likho!";
    return;
  }
  try {
    const res = await fetch("/api/rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ when, reply }),
    });
    if (res.ok) {
      whenInp.value = "";
      replyInp.value = "";
      msg.textContent = "Bot eta shikhe niyeche!";
      setTimeout(() => (msg.textContent = ""), 2500);
      loadRules();
    } else if (res.status === 404) {
      alert("Server restart korte hobe! start-windows.bat double-click koro.");
    } else {
      const data = await res.json().catch(() => ({}));
      msg.textContent = data.error || "Save hoyni.";
    }
  } catch {
    alert("Server-er sathe connect hoyni! start-windows.bat double-click koro.");
  }
});

// --- Per-Person Style & WhatsApp Export Chat Import ---
let personGuidesList = [];
let uploadedChatText = "";
let uploadedChatFileName = "";

document.getElementById("inp-pg-file").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  const infoEl = document.getElementById("pg-file-info");
  if (!file) {
    uploadedChatText = "";
    uploadedChatFileName = "";
    return;
  }
  uploadedChatFileName = file.name;
  const reader = new FileReader();
  reader.onload = () => {
    uploadedChatText = String(reader.result || "");
    const lines = uploadedChatText.split(/\r?\n/).filter(Boolean).length;
    infoEl.textContent = `Loaded: ${file.name} (${lines} lines ready for AI analysis!)`;
    infoEl.style.color = "var(--accent)";
  };
  reader.readAsText(file, "utf-8");
});

async function loadPersonGuides() {
  try {
    const res = await fetch("/api/person-guides");
    if (!res.ok) return;
    personGuidesList = await res.json();
    renderPersonGuides();
  } catch {}
}

function renderPersonGuides() {
  document.getElementById("pg-total-label").textContent = personGuidesList.length;
  const listEl = document.getElementById("person-guides-list");

  if (!personGuidesList.length) {
    listEl.innerHTML = `<p class="muted">Ekhono kono specific manush-er guide add kora hoyni.</p>`;
    return;
  }

  listEl.innerHTML = personGuidesList
    .map(
      (g) => `
      <div class="session-card">
        <div class="session-meta">
          <span>${esc(g.personName)} ${g.phone ? `(+${esc(g.phone)})` : ""} ${g.funMode ? "😄 Moja Mode" : "• Formal"}</span>
          <div style="display:flex;align-items:center;gap:8px;">
            ${g.importedFileName ? `<span class="badge">${esc(g.importedFileName)} (${g.importedLineCount || 0} lines)</span>` : ""}
            <button class="btn-outline" style="padding:4px 9px;font-size:11px;color:var(--danger);" data-pg-del="${esc(g.id)}">Delete</button>
          </div>
        </div>
        ${g.relationAndStyle ? `<div class="session-summary" style="margin-bottom:6px;"><strong style="color:var(--warn);">Instruction:</strong> ${esc(g.relationAndStyle)}</div>` : ""}
        ${g.aiLearnedStyleFromChat ? `<div class="session-summary" style="white-space:pre-line;"><strong style="color:var(--accent);">AI Learned from Chat:</strong>\n${esc(g.aiLearnedStyleFromChat)}</div>` : ""}
      </div>`
    )
    .join("");

  listEl.querySelectorAll("[data-pg-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Ei person guide-ta delete korbe?")) return;
      await fetch(`/api/person-guides/${encodeURIComponent(btn.dataset.pgDel)}`, { method: "DELETE" });
      loadPersonGuides();
    });
  });
}

document.getElementById("person-guide-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const nameInp = document.getElementById("inp-pg-name");
  const phoneInp = document.getElementById("inp-pg-phone");
  const styleInp = document.getElementById("inp-pg-style");
  const chatInp = document.getElementById("inp-pg-chat");
  const fileInp = document.getElementById("inp-pg-file");
  const msg = document.getElementById("pg-save-msg");
  const btn = document.getElementById("btn-save-pg");

  const personName = nameInp.value.trim();
  const phone = phoneInp.value.trim();
  const relationAndStyle = styleInp.value.trim();
  const funMode = Boolean(document.getElementById("inp-pg-funmode")?.checked);
  const chatText = uploadedChatText || chatInp.value.trim();

  if (!personName) {
    msg.textContent = "Manush-tar nam likho!";
    return;
  }
  if (!relationAndStyle && !chatText) {
    msg.textContent = "Instruction likho ba WhatsApp chat (.txt) upload koro!";
    return;
  }

  btn.disabled = true;
  msg.textContent = chatText ? "AI exported chat pore bujhe nicche, ektu wait koro..." : "Saving...";

  try {
    const res = await fetch("/api/person-guides", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        personName,
        phone,
        relationAndStyle,
        funMode,
        chatText,
        importedFileName: uploadedChatFileName,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      nameInp.value = "";
      phoneInp.value = "";
      styleInp.value = "";
      chatInp.value = "";
      fileInp.value = "";
      uploadedChatText = "";
      uploadedChatFileName = "";
      document.getElementById("pg-file-info").textContent =
        "WhatsApp → Chat Open → 3 Dots → More → Export Chat → Without Media (.txt file select koro)";
      document.getElementById("pg-file-info").style.color = "";
      msg.textContent = "Saved! Bot ei manush-er sathe kotha bolar dhoron shikhe niyeche!";
      setTimeout(() => (msg.textContent = ""), 4000);
      loadPersonGuides();
    } else if (res.status === 404) {
      alert("Server restart korte hobe! start-windows.bat double-click koro.");
    } else {
      msg.textContent = data.error || "Save korte problem hoyeche.";
    }
  } catch {
    alert("Server-er sathe connect hoyni! start-windows.bat double-click koro.");
  } finally {
    btn.disabled = false;
  }
});

// --- Reset Buttons ---
async function handleResetLearning() {
  if (!confirm("AI-er shob shikha memory (Self-Upgrade Lv.0) reset korbe?")) return;
  await fetch("/api/reset/learning", { method: "POST" });
  loadLearning(true);
  refreshStatus();
}

document.getElementById("btn-reset-learning").addEventListener("click", handleResetLearning);
document.getElementById("btn-reset-learning-top").addEventListener("click", handleResetLearning);

document.getElementById("btn-reset-chats").addEventListener("click", async () => {
  if (!confirm("Sob contact & group summaries + chat history delete korbe?")) return;
  await fetch("/api/reset/chats", { method: "POST" });
  selectedJid = null;
  selectedGroupJid = null;
  refreshContacts();
  refreshGroups();
  refreshStatus();
});

document.getElementById("btn-reset-factory").addEventListener("click", async () => {
  if (!confirm("FULL FACTORY RESET korbe? Sob data, summaries, daily updates, rules, ar WhatsApp login clear hoye jabe (sudhu API key save thakbe).")) return;
  await fetch("/api/reset/factory", { method: "POST" });
  selectedJid = null;
  selectedGroupJid = null;
  loadProfile();
  loadPlatforms();
  loadDaily();
  loadRules();
  loadPersonGuides();
  loadLearning(true);
  refreshContacts();
  refreshGroups();
  refreshAccounts();
  refreshStatus();
  alert("Factory Reset complete! Ekhon Dashboard & QR theke notun kore WhatsApp scan koro.");
});

// --- Brain & Instructions (Direct Memory Box) ---
let brainData = { memoryPoints: [], history: [] };

async function loadBrainMemory() {
  try {
    const res = await fetch("/api/brain-memory");
    if (!res.ok) return;
    brainData = await res.json();
    renderBrainMemory();
  } catch {}
}

function renderBrainMemory() {
  const pts = brainData.memoryPoints || [];
  document.getElementById("nav-brain-count").textContent = pts.length;
  document.getElementById("brain-total-label").textContent = pts.length;
  const listEl = document.getElementById("brain-memory-list");

  if (!pts.length) {
    listEl.innerHTML = `<p class="muted">Ekhono kono instruction dewa hoyni. Uporer box-e likhe "Update Memory" click koro!</p>`;
    return;
  }

  listEl.innerHTML = pts
    .map(
      (m, idx) => `
      <div class="contact-row" style="cursor:default;display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <div style="display:flex;align-items:flex-start;gap:12px;flex:1;">
          <span class="badge" style="background:rgba(37,211,102,0.18);color:var(--accent);font-weight:700;font-size:13px;padding:4px 10px;">${idx + 1}</span>
          <div style="font-size:14px;line-height:1.45;">${esc(m.text)}</div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          <button class="btn-outline" style="padding:5px 10px;font-size:12px;" data-brain-edit="${esc(m.id)}">Edit</button>
          <button class="btn-outline" style="padding:5px 10px;font-size:12px;color:var(--danger);" data-brain-del="${esc(m.id)}">Delete</button>
        </div>
      </div>`
    )
    .join("");

  listEl.querySelectorAll("[data-brain-edit]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.brainEdit;
      const cur = pts.find((m) => m.id === id);
      const next = prompt("Memory instruction edit koro:", cur?.text || "");
      if (next === null || !next.trim()) return;
      await fetch(`/api/brain-memory/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: next.trim() }),
      });
      loadBrainMemory();
    });
  });

  listEl.querySelectorAll("[data-brain-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await fetch(`/api/brain-memory/${encodeURIComponent(btn.dataset.brainDel)}`, { method: "DELETE" });
      loadBrainMemory();
    });
  });
}

document.getElementById("brain-add-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const inp = document.getElementById("inp-brain-instruction");
  const msg = document.getElementById("brain-save-msg");
  const btn = document.getElementById("btn-save-brain");
  const instruction = inp.value.trim();
  if (!instruction) {
    msg.textContent = "Box-e kichu likho age!";
    return;
  }
  btn.disabled = true;
  msg.textContent = "Bot bujhe memory-te update korche...";
  try {
    const res = await fetch("/api/brain-memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      inp.value = "";
      msg.textContent = `Memory updated! (${(data.added || []).length} point saved)`;
      setTimeout(() => (msg.textContent = ""), 3500);
      loadBrainMemory();
    } else {
      msg.textContent = data.error || "Update hoyni.";
    }
  } catch {
    msg.textContent = "Server-er sathe connect hoyni.";
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("btn-clear-brain").addEventListener("click", async () => {
  if (!confirm("Brain Memory sob clear korbe?")) return;
  await fetch("/api/brain-memory/clear", { method: "POST" });
  loadBrainMemory();
});

// --- All Platforms Connect Hub ---
async function loadPlatforms() {
  try {
    const res = await fetch("/api/platforms");
    if (!res.ok) return;
    const p = await res.json();

    document.getElementById("inp-bridge-enabled").checked = Boolean(p.bridge?.enabled);
    const urls = p.bridge?.urls || [];
    const bestUrl = urls.find((u) => !u.includes("127.0.0.1")) || urls[0] || "http://127.0.0.1:3456/api/bridge/incoming";
    document.getElementById("inp-bridge-url").value = bestUrl;
    document.getElementById("bridge-all-urls").textContent =
      urls.length > 1 ? `Available URLs: ${urls.join("  |  ")}` : "Same PC/Termux URL: " + bestUrl;
    document.getElementById("bridge-secret-status").textContent = p.bridge?.hasSecret
      ? `Saved secret: ${p.bridge.secretKey}`
      : "No secret key set (open on local Wi-Fi)";

    const waState = document.getElementById("plat-wa-state");
    if (waState) {
      waState.textContent =
        p.whatsapp?.connectionStatus === "open"
          ? `Connected (+${p.whatsapp.connectedPhone || "Active"})`
          : p.whatsapp?.connectionStatus || "Starting";
    }

    document.getElementById("inp-imo-enabled").checked = Boolean(p.imo?.enabled);

    document.getElementById("inp-msg-enabled").checked = Boolean(p.messenger?.enabled);
    document.getElementById("inp-msg-verify").value = p.messenger?.verifyToken || "omni_verify_token";
    document.getElementById("inp-msg-poll").checked = Boolean(p.messenger?.pollEnabled);
    document.getElementById("msg-token-status").textContent = p.messenger?.hasToken
      ? `Saved token: ${p.messenger.pageAccessToken} ${p.messenger.pageName ? `(${p.messenger.pageName})` : ""}`
      : "Personal ID hole uporer Phone Bridge use koro; Page hole token dao.";

    document.getElementById("inp-ig-enabled").checked = Boolean(p.instagram?.enabled);
    document.getElementById("inp-ig-id").value = p.instagram?.igAccountId || "";
    document.getElementById("inp-ig-poll").checked = Boolean(p.instagram?.pollEnabled);
    document.getElementById("ig-token-status").textContent = p.instagram?.hasToken
      ? `Saved token: ${p.instagram.accessToken} ${p.instagram.username ? `(@${p.instagram.username})` : ""}`
      : "Personal IG hole Phone Bridge use koro; Creator/Pro IG hole token dao.";

    document.getElementById("inp-x-enabled").checked = Boolean(p.x?.enabled);
    document.getElementById("x-token-status").textContent = p.x?.hasToken
      ? `Saved token: ${p.x.userAccessToken} ${p.x.username ? `(@${p.x.username})` : ""}`
      : "Phone Bridge diye free-tei X DM reply cholbe, athoba X API v2 token dao.";

    document.getElementById("inp-tg-enabled").checked = Boolean(p.telegram?.enabled);
    document.getElementById("tg-token-status").textContent = p.telegram?.hasToken
      ? `Saved token: ${p.telegram.botToken} ${p.telegram.botUsername ? `(@${p.telegram.botUsername})` : ""}`
      : "100% free instant polling — kono webhook lage na!";
  } catch {}
}

async function savePlatformsConfig() {
  const payload = {
    bridge: {
      enabled: document.getElementById("inp-bridge-enabled").checked,
    },
    imo: {
      enabled: document.getElementById("inp-imo-enabled").checked,
    },
    messenger: {
      enabled: document.getElementById("inp-msg-enabled").checked,
      verifyToken: document.getElementById("inp-msg-verify").value.trim(),
      pollEnabled: document.getElementById("inp-msg-poll").checked,
    },
    instagram: {
      enabled: document.getElementById("inp-ig-enabled").checked,
      igAccountId: document.getElementById("inp-ig-id").value.trim(),
      pollEnabled: document.getElementById("inp-ig-poll").checked,
    },
    x: {
      enabled: document.getElementById("inp-x-enabled").checked,
    },
    telegram: {
      enabled: document.getElementById("inp-tg-enabled").checked,
    },
  };

  const bSec = document.getElementById("inp-bridge-secret").value.trim();
  if (bSec) payload.bridge.secretKey = bSec;
  const mTok = document.getElementById("inp-msg-token").value.trim();
  if (mTok) payload.messenger.pageAccessToken = mTok;
  const igTok = document.getElementById("inp-ig-token").value.trim();
  if (igTok) payload.instagram.accessToken = igTok;
  const xTok = document.getElementById("inp-x-token").value.trim();
  if (xTok) payload.x.userAccessToken = xTok;
  const tgTok = document.getElementById("inp-tg-token").value.trim();
  if (tgTok) payload.telegram.botToken = tgTok;

  const res = await fetch("/api/platforms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    ["inp-bridge-secret", "inp-msg-token", "inp-ig-token", "inp-x-token", "inp-tg-token"].forEach((id) => {
      document.getElementById(id).value = "";
    });
    const msg = document.getElementById("platforms-save-msg");
    msg.textContent = "All platform settings saved!";
    setTimeout(() => (msg.textContent = ""), 3000);
    await loadPlatforms();
    await refreshStatus();
  }
}

document.getElementById("btn-save-platforms")?.addEventListener("click", savePlatformsConfig);
document.getElementById("btn-save-platforms-top")?.addEventListener("click", savePlatformsConfig);
document.getElementById("btn-plat-open-wa")?.addEventListener("click", () => switchTab("accounts"));

document.getElementById("btn-copy-bridge-url")?.addEventListener("click", async () => {
  const val = document.getElementById("inp-bridge-url").value;
  try {
    await navigator.clipboard.writeText(val);
    const btn = document.getElementById("btn-copy-bridge-url");
    btn.textContent = "Copied!";
    setTimeout(() => (btn.textContent = "Copy URL"), 2000);
  } catch {}
});

document.querySelectorAll("[data-verify-plat]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const plat = btn.dataset.verifyPlat;
    const msgEl = document.getElementById(`verify-msg-${plat}`);
    await savePlatformsConfig();
    if (msgEl) msgEl.textContent = "Verifying...";
    const res = await fetch(`/api/platforms/verify/${encodeURIComponent(plat)}`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (msgEl) {
      msgEl.style.color = data.ok ? "var(--accent)" : "var(--danger)";
      msgEl.textContent = data.ok ? data.info : data.error || "Failed";
    }
    loadPlatforms();
  });
});

document.getElementById("btn-sim-send")?.addEventListener("click", async () => {
  const platform = document.getElementById("sim-platform").value;
  const sender = document.getElementById("sim-sender").value.trim() || "Test Friend";
  const message = document.getElementById("sim-message").value.trim();
  const out = document.getElementById("sim-result");
  if (!message) {
    out.textContent = "Age ekta test message likho!";
    return;
  }
  out.style.color = "var(--muted)";
  out.textContent = `[${platform.toUpperCase()}] AI reply toiri korche...`;
  try {
    const res = await fetch("/api/bridge/incoming", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        platform,
        sender,
        senderId: sender.toLowerCase().replace(/\s+/g, "_"),
        message,
        skipDelay: true,
        fromDashboard: true,
      }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      out.style.color = "var(--accent)";
      out.textContent = data.reply
        ? `[${platform.toUpperCase()}] Reply -> ${sender}: "${data.reply}" (Contacts & Summary-te save hoyeche!)`
        : `[${platform.toUpperCase()}] Skipped (${data.skipped || "paused/no reply"})`;
      refreshContacts();
      refreshStatus();
    } else {
      out.style.color = "var(--danger)";
      out.textContent = `Error: ${data.error || "Test failed"}`;
    }
  } catch (err) {
    out.style.color = "var(--danger)";
    out.textContent = `Error: ${err.message}`;
  }
});

// --- Init ---
loadProfile();
loadPlatforms();
loadDaily();
loadBrainMemory();
loadRules();
loadPersonGuides();
loadLearning(true);
refreshStatus();
refreshContacts();
refreshGroups();
refreshAccounts();
setInterval(refreshStatus, 2500);
setInterval(refreshContacts, 4000);
setInterval(refreshGroups, 5000);
setInterval(refreshAccounts, 3500);
setInterval(() => loadLearning(false), 6000);
