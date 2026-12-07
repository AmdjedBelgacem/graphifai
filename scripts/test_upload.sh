#!/bin/bash
set -euo pipefail

BASE_URL="${API_URL:-http://localhost:8000/api/v1}"
SAMPLE_CSV="$(dirname "$0")/sample_data/iris.csv"

echo "=== Step 1: Register ==="
REGISTER=$(curl -s -X POST "$BASE_URL/auth/register" \
  -H "Content-Type: application/json" \
  -d '{"email":"test@graphifai.com","password":"Test123!","display_name":"Test User"}')
echo "$REGISTER" | python3 -m json.tool 2>/dev/null || echo "$REGISTER"

echo ""
echo "=== Step 2: Login ==="
LOGIN=$(curl -s -X POST "$BASE_URL/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"test@graphifai.com","password":"Test123!"}')
echo "$LOGIN" | python3 -m json.tool 2>/dev/null || echo "$LOGIN"
TOKEN=$(echo "$LOGIN" | python3 -c "import sys,json; print(json.load(sys.stdin).get('access_token',''))" 2>/dev/null)
if [ -z "$TOKEN" ]; then
  echo "Login failed"
  exit 1
fi
echo "Token: ${TOKEN:0:20}..."

echo ""
echo "=== Step 3: Create Workspace ==="
WS=$(curl -s -X POST "$BASE_URL/workspaces" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"name":"Test Workspace","slug":"test-workspace","description":"Testing the upload flow","workspace_type":"public"}')
WS_ID=$(echo "$WS" | python3 -c "import sys,json; print(json.load(sys.stdin).get('id',''))" 2>/dev/null)
if [ -z "$WS_ID" ]; then
  # Slug may be taken — list workspaces to find it
  echo "Workspace may already exist, fetching..."
  WS_LIST=$(curl -s "$BASE_URL/workspaces" -H "Authorization: Bearer $TOKEN")
  WS_ID=$(echo "$WS_LIST" | python3 -c "import sys,json; ws=[w for w in json.load(sys.stdin).get('data',[]) if w['slug']=='test-workspace']; print(ws[0]['id'] if ws else '')" 2>/dev/null)
  if [ -z "$WS_ID" ]; then
    echo "Failed to get workspace"
    echo "$WS" | python3 -m json.tool 2>/dev/null || echo "$WS"
    exit 1
  fi
  echo "Reusing existing workspace: $WS_ID"
else
  echo "$WS" | python3 -m json.tool 2>/dev/null || echo "$WS"
  echo "Workspace ID: $WS_ID"
fi

echo ""
echo "=== Step 4: Upload CSV Dataset ==="
UPLOAD=$(curl -s -X POST "$BASE_URL/workspaces/$WS_ID/datasets/upload" \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@$SAMPLE_CSV" \
  -F "name=Iris Dataset" \
  -F "is_training=true")
echo "$UPLOAD" | python3 -m json.tool 2>/dev/null || echo "$UPLOAD"
DS_ID=$(echo "$UPLOAD" | python3 -c "import sys,json; print(json.load(sys.stdin).get('id',''))" 2>/dev/null)
if [ -z "$DS_ID" ]; then
  echo "Upload failed"
  exit 1
fi
echo "Dataset ID: $DS_ID"

echo ""
echo "=== Step 5: Poll Dataset Status ==="
for i in $(seq 1 10); do
  STATUS=$(curl -s "$BASE_URL/workspaces/$WS_ID/datasets/$DS_ID" \
    -H "Authorization: Bearer $TOKEN")
  STATE=$(echo "$STATUS" | python3 -c "import sys,json; print(json.load(sys.stdin).get('status',''))" 2>/dev/null)
  echo "Poll $i: status=$STATE"
  if [ "$STATE" = "completed" ]; then
    echo "Analysis complete!"
    break
  elif [ "$STATE" = "failed" ]; then
    echo "Analysis failed!"
    echo "$STATUS" | python3 -m json.tool 2>/dev/null || echo "$STATUS"
    exit 1
  fi
  sleep 3
done

echo ""
echo "=== Step 6: View Data Preview ==="
curl -s "$BASE_URL/workspaces/$WS_ID/datasets/$DS_ID/preview?rows=5" \
  -H "Authorization: Bearer $TOKEN" | python3 -m json.tool 2>/dev/null

echo ""
echo "=== Step 7: View Full Dataset Detail ==="
DETAIL=$(curl -s "$BASE_URL/workspaces/$WS_ID/datasets/$DS_ID" \
  -H "Authorization: Bearer $TOKEN")
echo "Row count: $(echo "$DETAIL" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('row_count'))" 2>/dev/null)"
echo "Col count: $(echo "$DETAIL" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('column_count'))" 2>/dev/null)"
PROFILE_KEYS=$(echo "$DETAIL" | python3 -c "import sys,json; d=json.load(sys.stdin); print(list(d.get('profile',{}).keys()))" 2>/dev/null)
echo "Profile sections: $PROFILE_KEYS"
CLEANING_KEYS=$(echo "$DETAIL" | python3 -c "import sys,json; d=json.load(sys.stdin); print(list(d.get('cleaning_report',{}).keys()))" 2>/dev/null)
echo "Cleaning report sections: $CLEANING_KEYS"
AI_SUMMARY=$(echo "$DETAIL" | python3 -c "import sys,json; d=json.load(sys.stdin); s=d.get('ai_summary',{}); print(s.get('summary','N/A'))" 2>/dev/null)
echo "AI Summary: ${AI_SUMMARY:0:120}"
VIZ_COUNT=$(echo "$DETAIL" | python3 -c "import sys,json; d=json.load(sys.stdin); v=d.get('ai_summary',{}).get('visualizations',[]); print(len(v))" 2>/dev/null)
echo "Charts generated: $VIZ_COUNT"

echo ""
echo "=== FULL FLOW COMPLETE ==="
