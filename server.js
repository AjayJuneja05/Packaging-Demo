import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Calculation endpoint for custom boxes
app.post('/api/calculate-quote', (req, res) => {
  const { boxType, length, width, depth, quantity, material, finish } = req.body;
  
  // Base volume and area calculations
  const surfaceAreaSqIn = 2 * (length * width + length * depth + width * depth);
  
  // Base price per sq inch based on material
  const materialMultipliers = {
    'kraft-corrugated': 0.008,
    'white-corrugated': 0.0095,
    'sbs-premium': 0.012,
    'rigid-luxury': 0.022,
    'flexible-barrier': 0.007
  };

  const finishAddons = {
    'matte': 0.05,
    'gloss-uv': 0.12,
    'soft-touch': 0.22,
    'gold-foil': 0.35,
    'emboss': 0.28
  };

  const matRate = materialMultipliers[material] || 0.01;
  const finishRate = finishAddons[finish] || 0.05;

  let unitPrice = (surfaceAreaSqIn * matRate) + finishRate + 0.45;

  // Quantity volume discounts
  let discount = 1.0;
  if (quantity >= 5000) discount = 0.55;
  else if (quantity >= 2500) discount = 0.65;
  else if (quantity >= 1000) discount = 0.75;
  else if (quantity >= 500) discount = 0.85;

  unitPrice = Math.max(0.49, unitPrice * discount);
  const totalPrice = unitPrice * quantity;

  res.json({
    success: true,
    boxType,
    dimensions: `${length}" × ${width}" × ${depth}"`,
    quantity,
    unitPrice: unitPrice.toFixed(2),
    totalPrice: totalPrice.toFixed(2),
    productionTime: quantity > 2500 ? '5-7 Business Days' : '2-4 Business Days (NYC Rush Available)',
    turnaround: 'Free NYC Local Delivery'
  });
});

app.post('/api/request-samples', (req, res) => {
  const { name, email, company, address, boxStyles } = req.body;
  res.json({
    success: true,
    message: `Sample kit registered for ${company || name}! We are dispatching your kit to ${address}. Tracking will be emailed to ${email}.`
  });
});

// Fallback to index.html
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`🚀 Custom Boxes NYC Server running at http://localhost:${PORT}`);
});
