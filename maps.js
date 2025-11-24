console.log("🧠 maps.js injected and running");

injectOverlayUI();
waitForInitialListings().then(() => {
  scrapeLeads(false).then(() => {
    enrichLeadsWithClickDetails();
  });
  startObservingNewListings();
});

// ===== UI Overlay =====

function injectOverlayUI() {
  if (document.getElementById('lead-overlay-ui')) return;

  const overlay = document.createElement('div');
  overlay.id = 'lead-overlay-ui';
  overlay.innerHTML = `
    <div style="
      position: fixed;
      top: 20px;
      right: 20px;
      background: #ffffff;
      border: 1px solid #ccc;
      border-radius: 8px;
      padding: 16px 20px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.1);
      z-index: 999999;
      font-family: sans-serif;
      font-size: 14px;
      color: #222;
      width: 240px;
    ">
      <div style="margin-bottom: 10px;">
        <strong>Listings Collected:</strong> <span id="lead-count" style="font-weight: bold;">0</span>
      </div>
      <div style="display: flex; gap: 10px;">
        <button id="start-over-btn" style="
          flex: 1;
          padding: 8px 10px;
          font-size: 13px;
          background-color: #979594;
          color: white;
          border: none;
          border-radius: 4px;
          cursor: pointer;
        ">Start Over</button>
        <button id="done-btn" style="
          flex: 1;
          padding: 8px 10px;
          font-size: 13px;
          background-color: #4caf50;
          color: white;
          border: none;
          border-radius: 4px;
          cursor: pointer;
        ">Done ✅</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);


  document.getElementById("start-over-btn").addEventListener("click", () => {
    console.log("Start over pressed")
    localStorage.removeItem("leads");
    //scrapeLeads(false);
    // Also notify background to close this tab and go back to popup
    chrome.runtime.sendMessage({ action: "resetAndReturn" });
  });

  document.getElementById('done-btn').addEventListener('click', () => {
    const leads = JSON.parse(localStorage.getItem("leads") || "[]");
    chrome.storage.local.set({ leads }, () => {
      chrome.runtime.sendMessage({ action: 'doneCollecting' });
    });
  });
}

function updateLeadCount(n) {
  const counter = document.getElementById("lead-count");
  if (counter) counter.textContent = n;
}

// ===== Scraping Logic =====

function waitForInitialListings() {
  return new Promise(resolve => {
    const check = () => {
      const cards = document.querySelectorAll('div[role="article"], div.Nv2PK');
      if (cards.length > 0) {
        console.log(`🧱 Initial cards found: ${cards.length}`);
        resolve();
      } else {
        setTimeout(check, 500);
      }
    };
    check();
  });
}

async function scrapeLeads(merge = false) {
  const cards = document.querySelectorAll('div[role="article"], div.Nv2PK');
  const newLeads = [];

  for (const card of cards) {
    const name = card.querySelector("div.qBF1Pd")?.innerText?.split("\n")[0] || "Unnamed";
    const profile = card.querySelector("a.hfpxzc")?.href || "";
    const website = Array.from(card.querySelectorAll("a")).find(a => a.innerText.toLowerCase().includes("website"))?.href || "";
    const phone = card.querySelector("span.UsdlK")?.innerText || "";

    newLeads.push({ name, profile, website, phone });
  }

  if (merge) {
    const existing = JSON.parse(localStorage.getItem("leads") || "[]");
    const combined = [...existing];

    for (const lead of newLeads) {
      if (!existing.some(e => e.name === lead.name && e.phone === lead.phone)) {
        combined.push(lead);
      }
    }

    localStorage.setItem("leads", JSON.stringify(combined));
    updateLeadCount(combined.length);
    console.log(`➕ Merged new leads — total now ${combined.length}`);
  } else {
    localStorage.setItem("leads", JSON.stringify(newLeads));
    updateLeadCount(newLeads.length);
    console.log(`✅ Initial scrape — found ${newLeads.length} leads`);
  }

  chrome.runtime.sendMessage({ type: "leadsUpdated" });
}

// ===== Auto-Click Listings for More Info =====

async function enrichLeadsWithClickDetails() {
  const cards = Array.from(document.querySelectorAll('div[role="article"], div.Nv2PK'));

  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    const existingLeads = JSON.parse(localStorage.getItem("leads") || "[]");
    const lead = existingLeads[i];

    if (!lead || (lead.website && lead.phone)) continue;

    // Simulate a click to open side panel
    card.click();
    console.log(`🖱️ Clicked ${lead.name} for enrichment`);

    await new Promise(r => setTimeout(r, 2000)); // wait for sidebar to load

    // Scrape sidebar
    const sidebar = document.querySelector('div[role="region"]');
    if (sidebar) {
      const website = Array.from(sidebar.querySelectorAll("a")).find(a => a.innerText.toLowerCase().includes("website"))?.href || "";
      const phone = Array.from(sidebar.querySelectorAll("span")).find(s => s.innerText?.match(/\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/))?.innerText || "";

      lead.website = lead.website || website;
      lead.phone = lead.phone || phone;

      localStorage.setItem("leads", JSON.stringify(existingLeads));
      updateLeadCount(existingLeads.length);
    }
  }

  console.log("🧼 Enrichment complete");
}

// ===== Detect New Listings on Scroll =====

function startObservingNewListings() {
  const feed = document.querySelector('[role="feed"]');
  if (!feed) {
    console.warn("❌ No feed container found to observe.");
    return;
  }

  const observer = new MutationObserver(() => {
    console.log("📦 New listings added — re-scraping...");
    scrapeLeads(true);
  });

  observer.observe(feed, { childList: true, subtree: true });
}
