(function scrapeProfile() {
  const websiteAnchor = document.querySelector('a.CsEnBe');
  const website = websiteAnchor?.href || null;

  const text = document.body.innerText;

  // Match international numbers (e.g. +44 20 8455 0465, +359 89 912 8852)
  const intlRegex = /\+?\d[\d\s\-()]{7,20}\d/g;

  // Match US-style numbers (e.g. (123) 456-7890)
  const usRegex = /\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g;

  // Try both patterns
  const intlMatches = text.match(intlRegex) || [];
  const usMatches = text.match(usRegex) || [];

  // Merge, normalize, and deduplicate
  const allMatches = [...new Set([...intlMatches, ...usMatches])];

  // Choose the most likely phone (longest number with digits)
  let phone = null;
  if (allMatches.length > 0) {
    phone = allMatches
    .map(p => {
      const cleaned = p.replace(/[^\d+]/g, "");

      // If it's a US number (10 digits, no country code), add +1
      if (/^\d{10}$/.test(cleaned)) {
        return `+1${cleaned}`;
      }

      return cleaned;
    })
    .filter(p => /^\+?\d{10,15}$/.test(p))
    .sort((a, b) => b.length - a.length)[0];
  }

  chrome.runtime.sendMessage({
    action: "profileDataExtracted",
    data: {
      website,
      phone,
      url: window.location.href
    }
  });
})();
