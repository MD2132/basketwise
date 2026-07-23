// BasketWise content script - injects a floating widget into alfatah.pk pages.
(function () {
  if (document.getElementById('bw-launcher')) return;

  const launcher = document.createElement('button');
  launcher.id = 'bw-launcher';
  launcher.title = 'BasketWise - Find best prices';
  launcher.textContent = '🛒';
  document.body.appendChild(launcher);

  const panel = document.createElement('div');
  panel.id = 'bw-panel';
  panel.innerHTML = `
    <div class="bw-header">
      <div>
        <div class="bw-title">BasketWise</div>
        <div class="bw-sub">Al Fateh Price Optimizer</div>
      </div>
      <button class="bw-close" id="bw-close">✕</button>
    </div>
    <div class="bw-body">
      <select id="bw-branch">
        <option value="Gulberg III, Lahore">Gulberg III, Lahore</option>
        <option value="DHA Phase 5, Lahore">DHA Phase 5, Lahore</option>
        <option value="Johar Town, Lahore">Johar Town, Lahore</option>
      </select>
      <textarea id="bw-input" placeholder="2 gallons milk&#10;1 lb ground beef&#10;1 bread"></textarea>
      <button class="bw-primary" id="bw-parse-btn">Parse & Find Best Prices</button>
      <div id="bw-error"></div>
      <div id="bw-results"></div>
    </div>
  `;
  document.body.appendChild(panel);

  launcher.addEventListener('click', () => {
    panel.classList.toggle('bw-open');
  });
  panel.querySelector('#bw-close').addEventListener('click', () => {
    panel.classList.remove('bw-open');
  });

  const parseBtn = panel.querySelector('#bw-parse-btn');
  const input = panel.querySelector('#bw-input');
  const branchSelect = panel.querySelector('#bw-branch');
  const errorBox = panel.querySelector('#bw-error');
  const resultsBox = panel.querySelector('#bw-results');

  parseBtn.addEventListener('click', async () => {
    const rawText = input.value.trim();
    errorBox.innerHTML = '';
    resultsBox.innerHTML = '';

    if (!rawText) {
      errorBox.innerHTML = `<div class="bw-error">Please paste a grocery list first.</div>`;
      return;
    }

    setLoading(true);

    try {
      // 1. Ask our backend to parse the text into neat items
      const parseRes = await fetch('http://localhost:5000/api/parse-list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText })
      });
      const parseData = await parseRes.json();

      // 2. Loop through each parsed item and run the Autopilot!
      let addedCount = 0;
      for (const item of parseData.items) {
        const { name, qty, unit } = item.parsed;
        const success = await processGroceryItem(name, qty, unit);
        if (success) addedCount++;
      }

      setLoading(false);

      // 3. Show success and refresh the page to show the updated cart
      resultsBox.innerHTML = `
        <div class="bw-summary" style="padding: 15px; text-align: center; color: green; font-weight: bold;">
          Successfully added ${addedCount} out of ${parseData.items.length} items to your Al Fatah cart!<br>
          Refreshing page...
        </div>
      `;

      setTimeout(() => window.location.reload(), 2000);

    } catch (err) {
      setLoading(false);
      errorBox.innerHTML = `<div class="bw-error">Error: ${err.message}</div>`;
    }
  });

  function setLoading(isLoading) {
    parseBtn.disabled = isLoading;
    parseBtn.textContent = isLoading ? 'Processing...' : 'Parse & Find Best Prices';
  }

  function renderResults(matches, opt, branch) {
    let html = `
      <div class="bw-summary">
        <div class="bw-sc bw-blue">
          <div class="bw-label">Items</div>
          <div class="bw-value">${opt.totalItems}</div>
        </div>
        <div class="bw-sc bw-green">
          <div class="bw-label">Match %</div>
          <div class="bw-value">${opt.completenessScore}%</div>
        </div>
        <div class="bw-sc bw-amber">
          <div class="bw-label">Savings</div>
          <div class="bw-value">${opt.savings}</div>
        </div>
      </div>
      <div class="bw-items">
    `;

    matches.forEach(item => {
      if (item.matched) {
        html += `
          <div class="bw-item-row">
            <div>
              <div class="bw-item-name">${escapeHtml(item.matched.name)}</div>
              <div class="bw-item-meta">${escapeHtml(item.matched.brand)} • ${item.parsed.qty} ${escapeHtml(item.parsed.unit)} • Aisle ${escapeHtml(item.matched.aisle)}</div>
            </div>
            <div class="bw-item-price">PKR ${(item.matched.price * item.parsed.qty).toLocaleString()}</div>
          </div>
        `;
      } else {
        html += `
          <div class="bw-item-row bw-unmatched">
            <div>
              <div class="bw-item-name">${escapeHtml(item.parsed.name)}</div>
              <div class="bw-item-meta">Not found in ${escapeHtml(branch)}</div>
            </div>
          </div>
        `;
      }
    });

    html += `</div>`;
    html += `
      <div class="bw-total-row">
        <span>Final Total (incl. delivery):</span>
        <span class="bw-final-total">PKR ${opt.finalTotal.toLocaleString()}</span>
      </div>
    `;

    resultsBox.innerHTML = html;
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  /**
   * Step 1: Search Shopify storefront for matching products
   * @param {string} query - Item name extracted by parser (e.g., "lemon", "milk")
   * @returns {Promise<Array>} List of product result objects from Shopify
   */
  async function searchShopifyProducts(query) {
    try {
      const encodedQuery = encodeURIComponent(query);
      // Because this runs in content.js on alfatah.pk, it hits their real API
      const searchUrl = `/search/suggest.json?q=${encodedQuery}&resources[type]=product`;

      const response = await fetch(searchUrl, {
        method: 'GET',
        headers: {
          'Accept': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error(`Search request failed with status: ${response.status}`);
      }

      const data = await response.json();
      const products = data.resources?.results?.products || [];

      return products;
    } catch (error) {
      console.error('Error fetching products from Shopify search:', error);
      return [];
    }
  }

  /**
   * Step 2: Normalize weights and calculate the exact quantity needed
   * @param {number} targetQty - The number requested by user (e.g., 1)
   * @param {string} targetUnit - The unit requested by user (e.g., "kg")
   * @param {string} productTitle - The name of the item from Shopify (e.g., "Fresh Lemon 500g")
   * @returns {number} The exact number of packs to add to the cart
   */
  function calculateCartQuantity(targetQty, targetUnit, productTitle) {
    // 1. Convert the user's requested amount to grams for easy math
    let targetGrams = targetQty;
    if (targetUnit && targetUnit.toLowerCase() === 'kg') {
      targetGrams = targetQty * 1000;
    }

    // 2. Look for weight inside the Shopify product title (e.g., "500g" or "1.5kg")
    const weightRegex = /(\d+(?:\.\d+)?)\s*(g|kg|gram|grams)/i;
    const match = productTitle.match(weightRegex);

    // If no weight is found in the title, we assume the item is sold by 1kg default
    let packWeightGrams = 1000;

    if (match) {
      const num = parseFloat(match[1]);
      const unit = match[2].toLowerCase();
      packWeightGrams = (unit.includes('kg')) ? num * 1000 : num;
    }

    // 3. Divide user's target by the pack weight to get the quantity
    const quantityNeeded = Math.round(targetGrams / packWeightGrams);

    // 4. Make sure we always add at least 1 item to the cart
    return Math.max(1, quantityNeeded);
  }

  /**
   * Step 3: Add the calculated item to the Al Fatah Shopify cart
   * @param {number|string} variantId - The specific ID of the product variant
   * @param {number} quantity - The calculated number of packs to add
   * @returns {Promise<boolean>} True if successful, false if it failed
   */
  async function addToShopifyCart(variantId, quantity) {
    try {
      console.log(`⏳ Attempting to add Variant ID: ${variantId} (Qty: ${quantity}) to cart...`);

      const cartUrl = '/cart/add.js';
      const response = await fetch(cartUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest' // Crucial for Shopify themes
        },
        body: JSON.stringify({
          items: [
            {
              id: variantId,
              quantity: quantity
            }
          ]
        })
      });

      const data = await response.json(); // Read Shopify's exact response

      if (!response.ok) {
        console.error('❌ Shopify rejected the cart addition:', data);
        throw new Error(data.description || `Shopify Status: ${response.status}`);
      }

      console.log(`✅ Successfully added to cart! Shopify response:`, data);
      return true;
    } catch (error) {
      console.error('🚨 Error adding item to Shopify cart:', error);
      return false;
    }
  }

  /**
   * Step 4: The Master Autopilot
   * Combines searching, calculating, and adding to cart.
   * @param {string} itemName - The parsed name (e.g., "lemon")
   * @param {number} targetQty - The parsed quantity (e.g., 1)
   * @param {string} targetUnit - The parsed unit (e.g., "kg")
   * @returns {Promise<boolean>}
   */
  async function processGroceryItem(itemName, targetQty, targetUnit) {
    console.log(`🛒 BasketWise Autopilot triggered for: ${targetQty} ${targetUnit} ${itemName}`);

    // 1. Search for the item
    const products = await searchShopifyProducts(itemName);

    if (products.length === 0) {
      console.warn(`❌ Could not find any matches for: ${itemName}`);
      return false;
    }

    // 2. Grab the best match (first result)
    const bestMatch = products[0];
    let variantId;
    let productTitle = bestMatch.title;

    // FIX: Handle missing variant IDs in Shopify's search response
    try {
      if (bestMatch.variants && bestMatch.variants.length > 0) {
        // Scenario A: The search result included the variant ID
        variantId = bestMatch.variants[0].id;
      } else if (bestMatch.url) {
        // Scenario B: We need to fetch the full product JSON using its URL
        console.log(`Fetching full details for ${productTitle}...`);
        const detailRes = await fetch(bestMatch.url + '.js');
        const detailData = await detailRes.json();
        variantId = detailData.variants[0].id;
      } else {
        // Scenario C: Absolute fallback 
        variantId = bestMatch.id;
      }
    } catch (err) {
      console.error(`Failed to find a valid Variant ID for ${productTitle}`, err);
      return false;
    }

    // 3. Calculate the exact quantity
    const exactQuantity = calculateCartQuantity(targetQty, targetUnit, productTitle);
    console.log(`✅ Found ${productTitle}. Need to add ${exactQuantity} packs.`);

    // 4. Add to cart
    const success = await addToShopifyCart(variantId, exactQuantity);
    return success;
  }
})();