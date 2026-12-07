#!/usr/bin/env bash
set -euo pipefail

# ── Graphifai Demo Setup ──
# Seeds the database and guides you through the demo flow.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$SCRIPT_DIR/../backend"
SAMPLE_DATA="$SCRIPT_DIR/sample_data/iris.csv"

echo "═══ Graphifai Demo Setup ═══"
echo ""

# ── Check services ──
echo "1. Checking services..."
if curl -sf http://localhost:8000/health > /dev/null 2>&1; then
  echo "   ✓ Backend is running (http://localhost:8000)"
else
  echo "   ✗ Backend not reachable. Start it first:"
  echo "     cd backend && python3 -m uvicorn app.main:app --reload"
  echo ""
  read -rp "   Continue anyway? [y/N] " yn
  [[ "$yn" =~ ^[Yy]$ ]] || exit 1
fi

# ── Seed database ──
echo ""
echo "2. Seeding database..."
cd "$BACKEND_DIR" && PYTHONPATH=. python3 ../scripts/seed.py && echo "   ✓ Database seeded"

# ── Sample data ──
echo ""
echo "3. Sample data ready at: $SAMPLE_DATA"
echo "   (Iris dataset — 24 rows, 3 classes)"
echo ""

# ── Instructions ──
echo "═══ Next Steps ═══"
echo ""
echo "   Open http://localhost:3000 and log in:"
echo ""
echo "     Email:    admin@graphifai.com"
echo "     Password: Admin123!"
echo ""
echo "   Then in the Demo Workspace:"
echo "     1. Data → Upload Data → select $SAMPLE_DATA"
echo "     2. Click Analyze"
echo "     3. Models → Train → pick Random Forest"
echo "     4. Deploy the model → make predictions"
echo ""
echo "   Or log in as a viewer:"
echo "     Email:    user@graphifai.com"
echo "     Password: User123!"
echo ""
