const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

// ============================================
// MOCK DATABASE - Al Fateh Grocery Inventory
// ============================================
const mockGroceryDB = {
  "Gulberg III, Lahore": [
    // Dairy
    { sku: "D001", name: "Whole Milk 1L", brand: "Nestle", price: 280, unit: "L", qty: 1, category: "Dairy", aisle: "A1", confidence: 95 },
    { sku: "D002", name: "Whole Milk 2L", brand: "Nestle", price: 520, unit: "L", qty: 2, category: "Dairy", aisle: "A1", confidence: 95 },
    { sku: "D003", name: "Greek Yogurt 500g", brand: "Pavel", price: 450, unit: "g", qty: 500, category: "Dairy", aisle: "A2", confidence: 90 },
    // Meat
    { sku: "M001", name: "Ground Beef 80/20 1kg", brand: "Local Farm", price: 1200, unit: "kg", qty: 1, category: "Meat", aisle: "B1", confidence: 98 },
    { sku: "M002", name: "Ground Beef 500g", brand: "Local Farm", price: 620, unit: "g", qty: 500, category: "Meat", aisle: "B1", confidence: 98 },
    { sku: "M003", name: "Chicken Breast 1kg", brand: "Local Farm", price: 850, unit: "kg", qty: 1, category: "Meat", aisle: "B2", confidence: 97 },
    // Bread & Bakery
    { sku: "B001", name: "Sourdough Bread 400g", brand: "Aroma", price: 180, unit: "g", qty: 400, category: "Bakery", aisle: "C1", confidence: 85 },
    { sku: "B002", name: "Whole Wheat Bread 400g", brand: "Aroma", price: 150, unit: "g", qty: 400, category: "Bakery", aisle: "C1", confidence: 88 },
    { sku: "B003", name: "White Bread 400g", brand: "Candyland", price: 130, unit: "g", qty: 400, category: "Bakery", aisle: "C2", confidence: 92 },
    // Vegetables
    { sku: "V001", name: "Tomatoes Fresh 1kg", brand: "Local", price: 120, unit: "kg", qty: 1, category: "Vegetables", aisle: "D1", confidence: 90 },
    { sku: "V002", name: "Onions 1kg", brand: "Local", price: 80, unit: "kg", qty: 1, category: "Vegetables", aisle: "D1", confidence: 92 },
    { sku: "V003", name: "Garlic 250g", brand: "Local", price: 90, unit: "g", qty: 250, category: "Vegetables", aisle: "D2", confidence: 95 },
    // Pantry
    { sku: "P001", name: "Olive Oil 500ml", brand: "Bertolli", price: 850, unit: "ml", qty: 500, category: "Pantry", aisle: "E1", confidence: 94 },
    { sku: "P002", name: "Salt 1kg", brand: "Himalayan", price: 180, unit: "kg", qty: 1, category: "Pantry", aisle: "E2", confidence: 98 },
    { sku: "P003", name: "Black Pepper 100g", brand: "Everest", price: 220, unit: "g", qty: 100, category: "Pantry", aisle: "E3", confidence: 96 },
    { sku: "P004", name: "Rice Basmati 5kg", brand: "Super Basmati", price: 950, unit: "kg", qty: 5, category: "Pantry", aisle: "E1", confidence: 97 },
    { sku: "P005", name: "Flour 2kg", brand: "Candyland", price: 320, unit: "kg", qty: 2, category: "Pantry", aisle: "E2", confidence: 96 },
  ],
  "DHA Phase 5, Lahore": [
    { sku: "D101", name: "Whole Milk 1L", brand: "Nestle", price: 290, unit: "L", qty: 1, category: "Dairy", aisle: "A1", confidence: 95 },
    { sku: "D102", name: "Whole Milk 2L", brand: "Nestle", price: 540, unit: "L", qty: 2, category: "Dairy", aisle: "A1", confidence: 95 },
    { sku: "M101", name: "Ground Beef 80/20 1kg", brand: "Local Farm", price: 1250, unit: "kg", qty: 1, category: "Meat", aisle: "B1", confidence: 98 },
    { sku: "B101", name: "Sourdough Bread 400g", brand: "Aroma", price: 190, unit: "g", qty: 400, category: "Bakery", aisle: "C1", confidence: 85 },
    { sku: "V101", name: "Tomatoes Fresh 1kg", brand: "Local", price: 130, unit: "kg", qty: 1, category: "Vegetables", aisle: "D1", confidence: 90 },
  ],
  "Johar Town, Lahore": [
    { sku: "D201", name: "Whole Milk 1L", brand: "Nestle", price: 275, unit: "L", qty: 1, category: "Dairy", aisle: "A1", confidence: 95 },
    { sku: "M201", name: "Ground Beef 80/20 1kg", brand: "Local Farm", price: 1180, unit: "kg", qty: 1, category: "Meat", aisle: "B1", confidence: 98 },
    { sku: "B201", name: "Sourdough Bread 400g", brand: "Aroma", price: 175, unit: "g", qty: 400, category: "Bakery", aisle: "C1", confidence: 85 },
  ]
};

// ============================================
// UTILITY FUNCTIONS
// ============================================

// Simple NLP parsing - extracts quantity, unit, product name
function parseListItem(text) {
  const trimmed = text.trim();
  
  // Regex to extract quantity and unit
  const quantityUnitRegex = /^([\d./]+)\s*(lb|lbs|oz|g|kg|gallon|gal|ml|l|cup|cups|tsp|tbsp|count|pc|pcs)?/i;
  const match = trimmed.match(quantityUnitRegex);
  
  let qty = 1;
  let unit = 'count';
  let productName = trimmed;
  
  if (match) {
    qty = parseFloat(match[1]) || 1;
    unit = match[2] ? match[2].toLowerCase() : 'count';
    productName = trimmed.substring(match[0].length).trim();
  }
  
  return {
    qty,
    unit,
    name: productName || 'Unknown Item'
  };
}

// Fuzzy search - simple similarity scorer
function fuzzyMatch(query, dbItem) {
  const q = query.toLowerCase();
  const dbName = dbItem.name.toLowerCase();
  const brand = dbItem.brand.toLowerCase();
  
  // Exact match bonus
  if (dbName.includes(q)) return 100;
  if (brand.includes(q)) return 90;
  
  // Word overlap
  const queryWords = q.split(' ');
  const nameWords = dbName.split(' ');
  const matches = queryWords.filter(w => nameWords.some(nw => nw.startsWith(w)));
  
  return Math.round((matches.length / queryWords.length) * 85);
}

// ============================================
// API ENDPOINTS
// ============================================

// 1. PARSE LIST ENDPOINT
app.post('/api/parse-list', (req, res) => {
  const { rawText } = req.body;
  
  if (!rawText) {
    return res.status(400).json({ error: 'No text provided' });
  }
  
  // Split by newline and parse each line
  const items = rawText
    .split('\n')
    .filter(line => line.trim().length > 0)
    .map((line, idx) => {
      const parsed = parseListItem(line);
      return {
        id: `item-${idx}`,
        original: line,
        parsed: {
          qty: parsed.qty,
          unit: parsed.unit,
          name: parsed.name
        }
      };
    });
  
  res.json({
    success: true,
    itemCount: items.length,
    items: items
  });
});

// 2. MATCH PRODUCTS ENDPOINT
app.post('/api/match-products', (req, res) => {
  const { items, branch } = req.body;
  
  if (!items || !branch) {
    return res.status(400).json({ error: 'Items and branch required' });
  }
  
  const branchInventory = mockGroceryDB[branch] || mockGroceryDB["Gulberg III, Lahore"];
  
  const matches = items.map(item => {
    // Find best match for this parsed item
    const candidates = branchInventory
      .map(dbItem => ({
        ...dbItem,
        score: fuzzyMatch(item.parsed.name, dbItem)
      }))
      .filter(c => c.score >= 60) // Only candidates with 60%+ confidence
      .sort((a, b) => b.score - a.score)
      .slice(0, 5); // Top 5 candidates
    
    const bestMatch = candidates[0] || null;
    
    return {
      itemId: item.id,
      parsed: item.parsed,
      matched: bestMatch ? {
        sku: bestMatch.sku,
        name: bestMatch.name,
        brand: bestMatch.brand,
        price: bestMatch.price,
        aisle: bestMatch.aisle,
        confidence: bestMatch.score
      } : null,
      candidates: candidates.map(c => ({
        sku: c.sku,
        name: c.name,
        brand: c.brand,
        price: c.price,
        confidence: c.score,
        aisle: c.aisle
      }))
    };
  });
  
  res.json({
    success: true,
    branch: branch,
    matches: matches
  });
});

// 3. OPTIMIZE BASKET ENDPOINT
app.post('/api/optimize-basket', (req, res) => {
  const { items, branch } = req.body;
  
  if (!items || !branch) {
    return res.status(400).json({ error: 'Items and branch required' });
  }
  
  // Calculate total for selected items
  let totalCost = 0;
  let matchedCount = 0;
  
  items.forEach(item => {
    if (item.matched) {
      const itemTotal = item.matched.price * item.parsed.qty;
      totalCost += itemTotal;
      matchedCount++;
    }
  });
  
  // Calculate savings (mock: 10-15% for optimized basket)
  const savings = Math.round(totalCost * 0.12);
  const savingsPercentage = Math.round((savings / totalCost) * 100);
  const completenessScore = Math.round((matchedCount / items.length) * 100);
  
  res.json({
    success: true,
    optimization: {
      branch: branch,
      totalItems: items.length,
      matchedItems: matchedCount,
      completenessScore: completenessScore,
      subtotal: totalCost,
      savings: savings,
      savingsPercentage: savingsPercentage,
      grandTotal: totalCost - savings,
      deliveryFee: 150,
      finalTotal: totalCost - savings + 150
    }
  });
});

// 4. GET ALL BRANCHES
app.get('/api/branches', (req, res) => {
  res.json({
    success: true,
    branches: Object.keys(mockGroceryDB)
  });
});

// 5. HEALTH CHECK
app.get('/api/health', (req, res) => {
  res.json({ status: 'API is running' });
});

// ============================================
// ERROR HANDLING & SERVER START
// ============================================
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`
╔════════════════════════════════════════╗
║    BasketWise Backend API Running      ║
║    http://localhost:${PORT}              ║
╚════════════════════════════════════════╝
  `);
});
