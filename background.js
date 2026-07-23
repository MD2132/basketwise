// Background service worker - performs API calls on behalf of the content script.
const DEFAULT_API_URL = 'http://localhost:5000/api';

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['apiUrl'], (result) => {
    if (!result.apiUrl) {
      chrome.storage.local.set({ apiUrl: DEFAULT_API_URL });
    }
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type !== 'BW_RUN_WORKFLOW') return;

  (async () => {
    try {
      const { apiUrl } = await chrome.storage.local.get(['apiUrl']);
      const API_URL = apiUrl || DEFAULT_API_URL;
      const { rawText, branch } = message.payload;

      // Step 1: Parse
      const parseRes = await fetch(`${API_URL}/parse-list`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText })
      });
      if (!parseRes.ok) throw new Error('Parse request failed (' + parseRes.status + ')');
      const parseData = await parseRes.json();

      // Step 2: Match
      const matchRes = await fetch(`${API_URL}/match-products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: parseData.items, branch })
      });
      if (!matchRes.ok) throw new Error('Match request failed (' + matchRes.status + ')');
      const matchData = await matchRes.json();

      // Step 3: Optimize
      const itemsForOpt = matchData.matches.map(m => ({ matched: m.matched, parsed: m.parsed }));
      const optRes = await fetch(`${API_URL}/optimize-basket`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: itemsForOpt, branch })
      });
      if (!optRes.ok) throw new Error('Optimize request failed (' + optRes.status + ')');
      const optData = await optRes.json();

      sendResponse({ success: true, matches: matchData.matches, optimization: optData.optimization });
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
  })();

  return true; // keep the message channel open for async response
});