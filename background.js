let uiTabId = null;
let over = false;

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") });
});

chrome.runtime.onInstalled.addListener(() => {
  console.log("🎯 Extension installed");
});

let registeredTabId = null;



function fetchWithTimeout(resource, options = {}, timeout = 12000) {
  return Promise.race([
    fetch(resource, options),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Fetch timed out")), timeout)
    )
  ]);
}



function deobfuscateEmailText(text) {
  let t = text;
  // common obfuscations
  t = t.replace(/\s*\[at\]\s*|\s*\(at\)\s*|\s+at\s+/gi, "@");
  t = t.replace(/\s*\[dot\]\s*|\s*\(dot\)\s*|\s+dot\s+/gi, ".");
  // remove spaces around @ and .
  t = t.replace(/\s*@\s*/g, "@");
  t = t.replace(/\s*\.\s*/g, ".");
  // replace "( at )" / "( dot )" variants
  t = t.replace(/\(\s*at\s*\)/gi, "@");
  t = t.replace(/\(\s*dot\s*\)/gi, ".");
  return t;
}

function extractEmailsFromText(raw) {
  const text = deobfuscateEmailText(raw);
  const emailRegex = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const matches = text.match(emailRegex) || [];
  const ASSET_EXT = ["jpg","jpeg","png","gif","svg","webp","pdf","css","js"];
  const clean = matches
    .map(e => e.replace(/[.,;]+$/g, "")) // trim trailing punctuation
    .filter(e => !ASSET_EXT.some(ext => e.toLowerCase().endsWith("."+ext)));
  return new Set(clean);
}

function extractEmailsFromMailto(html) {
  const emails = new Set();
  const mailtoRegex = /mailto:([^"'\s?]+)/gi;
  let m;
  while ((m = mailtoRegex.exec(html)) !== null) {
    try {
      const addr = decodeURIComponent(m[1]);
      extractEmailsFromText(addr).forEach(e => emails.add(e));
    } catch { /* noop */ }
  }
  return emails;
}

function extractEmailsFromJsonLD(html) {
  const emails = new Set();
  const jsonEmailRegex = /["']email["']\s*:\s*["']([^"']+)["']/gi;
  let m;
  while ((m = jsonEmailRegex.exec(html)) !== null) {
    extractEmailsFromText(m[1]).forEach(e => emails.add(e));
  }
  return emails;
}

function resolveUrl(href, base) {
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}

function sameDomain(u1, u2) {
  try {
    const a = new URL(u1);
    const b = new URL(u2);
    return a.hostname.replace(/^www\./, "") === b.hostname.replace(/^www\./, "");
  } catch {
    return false;
  }
}

function collectCandidateLinks(html, baseUrl) {
  const hrefs = new Set();
  const anchorRegex = /<a[^>]+href=["']([^"']+)["'][^>]*>/gi;
  const keywordRegex = /(contact|about|team|staff|support|help|company|impressum|kontakt)/i;
  let m;
  while ((m = anchorRegex.exec(html)) !== null) {
    const rawHref = m[1];
    if (!rawHref) continue;
    // Skip obvious non-HTTP links except mailto (handled elsewhere)
    if (rawHref.startsWith("mailto:")) continue; // handled by extractEmailsFromMailto
    const abs = resolveUrl(rawHref, baseUrl);
    if (!abs) continue;
    if (!sameDomain(abs, baseUrl)) continue;
    if (keywordRegex.test(rawHref)) {
      hrefs.add(abs);
    }
  }
  // also try common direct paths if not found
  ["/contact","/contact-us","/about","/about-us","/team","/staff"].forEach(p => {
    const abs = resolveUrl(p, baseUrl);
    if (abs && sameDomain(abs, baseUrl)) hrefs.add(abs);
  });
  return Array.from(hrefs).slice(0, 8); // limit
}

async function fetchText(url) {
  try {
    const resp = await fetchWithTimeout(url);
    return await resp.text();
  } catch (err) {
    console.warn(`⚠️ fetchText failed for ${url}: ${err.message}`);
    return "";
  }
}

async function scrapeEmailFromWebsite(url) {
  // Robust multi-page scraper: homepage + key internal pages
  const collected = new Set();
  const visited = new Set();
  const queue = [];

  const startUrl = resolveUrl(url, url);
  if (!startUrl) return [];
  queue.push(startUrl);

  while (queue.length > 0 && visited.size < 6) { // limit depth to avoid abuse
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);

    console.log(`🔎 Fetching ${current}`);
    const html = await fetchText(current);
    if (!html) continue;

    // collect from whole HTML text
    extractEmailsFromText(html).forEach(e => collected.add(e));
    // collect mailto
    extractEmailsFromMailto(html).forEach(e => collected.add(e));
    // collect from JSON-LD
    extractEmailsFromJsonLD(html).forEach(e => collected.add(e));

    // enqueue candidate links
    const candidates = collectCandidateLinks(html, current);
    for (const link of candidates) {
      if (!visited.has(link)) queue.push(link);
    }
  }

  console.log(`📧 Found ${collected.size} emails for ${url}:`, Array.from(collected));
  return Array.from(collected);
}










chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "fetchHTML") {
    fetch(msg.url)
      .then(res => res.text())
      .then(html => sendResponse({ html }))
      .catch(err => sendResponse({ error: err.toString() }));
    return true; // keep channel open for async
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {


  if (message.action === "resetAndReturn") {

    console.log("START OVER MESSAGE RECIEVED");
    // Clear saved leads
    chrome.storage.local.clear(() => {
      console.log("🧹 Leads reset from storage");
    });

    // Close the Google Maps tab
    if (sender.tab?.id) {
      chrome.tabs.remove(sender.tab.id);
    }

    // Return to popup.html tab (UI tab)
    if (uiTabId !== null) {
      chrome.tabs.update(uiTabId, {
        active: true,
        url: chrome.runtime.getURL("popup.html")
      });
    } else {
      // Fallback: open new UI tab
      chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") });
    }
  }


  if (message.action === "registerTab") {
    registeredTabId = sender.tab?.id;
  }

  if (message.action === "registerUITab") {
    if (sender.tab?.id) {
      uiTabId = sender.tab.id;
      console.log("✅ UI tab registered:", uiTabId);
    }
  }

  if (message.action === "openMaps") {
    chrome.tabs.create({ url: message.url }, (tab) => {
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["maps.js"]
      });
    });
  }

  if (message.action === "doneCollecting") {
    console.log("✅ Received 'doneCollecting'");
    if (uiTabId !== null) {
      chrome.tabs.update(uiTabId, { active: true }, () => {
        chrome.tabs.sendMessage(uiTabId, { action: "showSpreadsheet" });
      });
    } else {
      // Fallback: open new UI tab and register it once it's ready
      chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") }, (tab) => {
        uiTabId = tab.id; // ✅ Set uiTabId so we don’t open more than one
        // Delay sending message until content script loads
        setTimeout(() => {
          chrome.tabs.sendMessage(uiTabId, { action: "showSpreadsheet" });
        }, 1500);
      });
    }
  }

  if (message.action === "reset") {
    over = true;
    console.log("setting it to true");
    chrome.storage.local.clear(() => {
      console.log("🧹 Storage cleared");
    });

    chrome.tabs.query({}, (tabs) => {
      tabs.forEach((tab) => {
        if (tab.url?.includes("google.com/maps")) {
          chrome.tabs.remove(tab.id);
        }
      });
    });

    if (uiTabId !== null) {
      chrome.tabs.update(uiTabId, { url: chrome.runtime.getURL("popup.html") });
    }
  }

  if (message.action === "addEmails") {
    console.log("🔍 Starting email scraping...");
    over=false;
    chrome.storage.local.get("leads", async ({ leads }) => {
      if (!Array.isArray(leads) || leads.length === 0) {
        console.warn("⚠️ No leads available for email scraping.");
        return;
      }
      const updatedLeads = [];

      for (const [index, lead] of leads.entries()) {
        if (over) {
          console.warn("❌ Process cancelled");
          break;
        }

        try {
          const hasWebsite = !!lead.website;
          let emails = [];

          if (hasWebsite) {
            emails = await scrapeEmailFromWebsite(lead.website);
          } else {
            console.info(`ℹ️ No website for ${lead.name}, skipping.`);
          }

          lead.email = emails; // store array of emails
          updatedLeads.push(lead); // always keep the lead

          chrome.runtime.sendMessage({
            action: "updateProgress",
            current: index + 1,
            total: leads.length
          });
        } catch (err) {
          console.error(`❌ Error scraping emails for ${lead.name}:`, err);
          // still push the lead to keep it in list
          lead.email = lead.email || [];
          updatedLeads.push(lead);
        }
      }

      console.log("💾 Saving email-enriched leads:", updatedLeads.length);
      chrome.storage.local.set({ leads: updatedLeads }, () => {
        if (uiTabId !== null) {
          chrome.tabs.sendMessage(uiTabId, { action: "showSpreadsheet", leads: updatedLeads });
        }
      });
      console.log("✅ All emails checked and saved");
    });
  }
});
