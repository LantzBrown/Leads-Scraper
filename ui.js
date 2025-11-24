console.log("🧠 ui.js loaded");

let cancelled = false;

function updateProgress(current, total) {
  const container = document.getElementById("progressContainer");
  const bar = document.getElementById("progressBar");
  if (cancelled) {
    // 🔻 Hide and reset progress bar immediately if cancelled
    container.style.display = "none";
    bar.style.width = "0%";
    return;
  }

  // Show and update progress
  container.style.display = "block";
  const percent = Math.round((current / total) * 100);
  bar.style.width = percent + "%";

  // If done and not cancelled, hide after short delay
  if (current >= total) {
    setTimeout(() => {
      if (!cancelled) {
        container.style.display = "none";
        bar.style.width = "0%";
      }
    }, 800);
  }
}


document.addEventListener("DOMContentLoaded", () => {
  chrome.runtime.sendMessage({ action: "registerUITab" });

  const searchBtn = document.getElementById("search-btn");
  const nicheInput = document.getElementById("niche");
  const cityInput = document.getElementById("location");

  if (searchBtn && nicheInput && cityInput) {
    searchBtn.addEventListener("click", () => {
      cancelled = false;
      const niche = nicheInput.value.trim();
      const city = cityInput.value.trim();
      if (!niche || !city) {
        alert("Please enter both niche and city.");
        return;
      }
      const query = encodeURIComponent(`${niche} in ${city}`);
      const mapsURL = `https://www.google.com/maps/search/${query}`;
      chrome.runtime.sendMessage({ action: "openMaps", url: mapsURL });
    });
  }

  function fetchLeadProfileHTML(url) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "fetchHTML", url }, (response) => {
      resolve(response.html || "");
    });
  });
}

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "showLeads" && Array.isArray(request.leads)) {
      console.log("📥 Received showLeads message");
      const section = document.getElementById("leadsSection");
      const tableBody = document.getElementById("leadsTableTBody");

      section.style.display = "block";
      tableBody.innerHTML = "";

      request.leads.forEach(lead => {
        const row = document.createElement("tr");
        row.innerHTML = `
          <td>${lead.name}</td>
          <td><a href="${lead.profile}" target="_blank">View</a></td>
          <td style="word-break: break-word; max-width: 200px; white-space: normal;"><a href="${lead.website}" target="_blank">${lead.website || "--"}</a></td>
          <td>${lead.phone || "--"}</td>
          <td>${Array.isArray(lead.email) ? lead.email.join(', ') : (lead.email || "-")}</td>
        `;
        tableBody.appendChild(row);
      });
    }
  });

//Start the email search
document.addEventListener("DOMContentLoaded", () => {
  const emailBtn = document.getElementById("add-emails-btn");
  if (emailBtn) {
    emailBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ action: "addEmails" });
    });
  }
});

  // Respond to message to display spreadsheet
  chrome.runtime.onMessage.addListener((request) => {
    if (request.action === "showSpreadsheet") {
      console.log(request);
      chrome.storage.local.set({ leads: request.leads }, () => {
        displayLeadsTable();
      });
    }
  });
});

function displayLeadsTable() {
  const container = document.getElementById("leadsSection");
  if (!container) return;

  chrome.storage.local.get("leads", (data) => {
    const leads = data.leads || [];
    if (leads.length === 0) {
      container.innerHTML = "<p>No leads collected.</p>";
      container.style.display = "block";
      return;
    }

    const table = document.createElement("table");
    table.innerHTML = `
      <tr>
        <th>Name</th>
        <th>Profile</th>
        <th>Website</th>
        <th>Phone</th>
        <th>Emails</th>
      </tr>
    `;

    leads.forEach((lead) => {
      const row = document.createElement("tr");
      row.innerHTML = `
        <td>${lead.name}</td>
        <td><a href="${lead.profile}" target="_blank">View</a></td>
        <td style="word-break: break-word; max-width: 200px; white-space: normal;"><a href="${lead.website}" target="_blank">${lead.website || "-"}</a></td>
        <td>${lead.phone || "-"}</td>
        <td>${Array.isArray(lead.email) ? lead.email.join(', ') : (lead.email || "-")}</td>
      `;
      table.appendChild(row);
    });

    container.innerHTML = "";
    container.appendChild(table);
    container.style.display = "block"; // ← show it


    const actionsDiv = document.createElement("div");
    actionsDiv.style.marginTop = "16px";

    actionsDiv.innerHTML = `
      <button id="enrichMissingLeads">Fill Missing Info</button>
      <button id="add-emails-btn">Add Emails</button>
      <button id="downloadCsvBtn">Download CSV</button>
    `;

    container.appendChild(actionsDiv);

    // Attach listeners again (if added dynamically)
    document.getElementById("add-emails-btn")?.addEventListener("click", () => {
      chrome.runtime.sendMessage({ action: "addEmails" });
    });


    document.getElementById("downloadCsvBtn")?.addEventListener("click", () => {
      const leadsToExport = (typeof data !== "undefined" && Array.isArray(data.leads)) ? data.leads : null;
      console.log("📦 Exporting leads count:", leads.length);
      if (leadsToExport && leadsToExport.length > 0) {
        exportCSV(leadsToExport);
      } else {
        chrome.storage.local.get("leads", ({ leads }) => {
          if (!leads || leads.length === 0) return;
          exportCSV(leads);
        });
      }
    });

    document.getElementById("enrichMissingLeads").addEventListener("click", async () => {
      console.log("Fill Missing Info Button pressed");

      const leads = data.leads;
      const leadsToUpdate = leads.filter(lead => !lead.phone || !lead.website);

      for (const lead of leadsToUpdate) {
        if(cancelled){
          console.warn("❌ Process cancelled");
          return;
        }
        await new Promise(resolve => {
          chrome.tabs.create({ url: lead.profile, active: false }, (tab) => {
            const tabId = tab.id;

            const cleanup = () => chrome.tabs.remove(tabId);

            chrome.scripting.executeScript({
              target: { tabId },
              files: ["profileScraper.js"]  // make sure this file exists in manifest.json
            }, () => {
              // listen for data from the tab
              const listener = (msg, sender) => {
                if (msg.action === "profileDataExtracted" && sender.tab.id === tabId) {
                  console.log(msg);
                  lead.phone = msg.data.phone || "-";
                  lead.website = msg.data.website || "-";
                  updateUI(lead);
                  const currentIndex = leadsToUpdate.indexOf(lead) + 1;
                  updateProgress(currentIndex, leadsToUpdate.length);
                  chrome.runtime.onMessage.removeListener(listener);
                  cleanup();
                  resolve();
                }
              };
              chrome.runtime.onMessage.addListener(listener);
            });
          });
        });

        await new Promise(r => setTimeout(r, 1000)); // throttle
      }
      console.log("💾 Saving updated leads:", leads.length);
      saveLeads(leads);
      // Reload from storage before re-rendering
      chrome.storage.local.get("leads", ({ leads }) => {
        data.leads = leads;            // sync the global in-memory data
        displayLeadsTable();           // re-render the table with updated data
      });
      console.log("Finished enriching all leads");
    });



  });
}


function exportCSV(leads) {
  function escapeCSV(value) {
    if (typeof value !== "string") value = value?.toString() ?? "";
    return `"${value.replace(/"/g, '""')}"`;
  }

  const header = "Name,Website,Phone,Profile,Emails";
  const rows = leads.map(l => {
    const emails = Array.isArray(l.email) ? l.email.join('; ') : (l.email || "");
    return [
      escapeCSV(l.name),
      escapeCSV(l.website),
      escapeCSV(l.phone),
      escapeCSV(l.profile),
      escapeCSV(emails)
    ].join(",");
  });

  const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", "leads.csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url); // cleanup
}


chrome.runtime.onMessage.addListener((request) => {
  if (request.action === "updateProgress") {
    updateProgress(request.current, request.total);
  }
});

document.getElementById("startOver").addEventListener("click", () => {
  // Clear storage
  chrome.storage.local.clear(() => {
    console.log("🔁 Storage cleared");
    updateProgress(100,100);
    console.log("resetsent")
    chrome.runtime.sendMessage({ action: "reset" });

    // Reset UI
    document.getElementById("leadsSection").style.display = "none";
    document.getElementById("progressContainer").style.display = "none";
    document.getElementById("progressBar").style.width = "0%";

    // Clear the table
    const table = document.querySelector("#leadsSection table tbody");
    if (table) table.innerHTML = "";

    // Optionally reset search inputs
    document.getElementById("niche").value = "";
    document.getElementById("location").value = "";
    cancelled = true;

    // Show search UI again
    // If you have a wrapper div for the search area, you could re-show that too
  });
});







function updateUI(updatedLead) {
  const rows = document.querySelectorAll("table tr");
  rows.forEach(row => {
    const cells = row.querySelectorAll("td");
    if (cells[0] && cells[0].textContent.trim() === updatedLead.name) {
      cells[2].textContent = updatedLead.website || "-";
      cells[3].textContent = updatedLead.phone || "-";
    }
  });
}


function saveLeads(leads) {
  chrome.storage.local.set({ leads }, () => {
    console.log("Updated leads saved.");
  });
}
