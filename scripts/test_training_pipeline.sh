#!/usr/bin/env bash
set -euo pipefail

BASE="http://localhost:8000/api/v1"
EMAIL="test@graphifai.com"
PASS="Test123!"

echo "=== Graphifier Training & Prediction Pipeline Test ==="
echo ""

# 1. Login
echo "--- Login ---"
TOKEN=$(curl -s -X POST "$BASE/auth/login" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}" | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")
echo "Token obtained: ${TOKEN:0:20}..."

# 2. Get workspace
echo ""
echo "--- Workspace ---"
WSID=$(curl -s http://localhost:8000/api/v1/workspaces \
  -H "Authorization: Bearer $TOKEN" | python3 -c "import sys,json; print(json.load(sys.stdin)['data'][0]['id'])")
WSNAME=$(curl -s http://localhost:8000/api/v1/workspaces \
  -H "Authorization: Bearer $TOKEN" | python3 -c "import sys,json; print(json.load(sys.stdin)['data'][0]['name'])")
echo "Workspace: $WSNAME ($WSID)"

# 3. List datasets
echo ""
echo "--- Datasets ---"
DATASETS=$(curl -s "http://localhost:8000/api/v1/workspaces/${WSID}/datasets" \
  -H "Authorization: Bearer $TOKEN")
DSID=$(echo "$DATASETS" | python3 -c "import sys,json; ds=json.load(sys.stdin).get('data',[]); print(ds[0]['id'] if ds else '')")
DSNAME=$(echo "$DATASETS" | python3 -c "import sys,json; ds=json.load(sys.stdin).get('data',[]); print(ds[0]['name'] if ds else 'None')")
echo "Dataset: $DSNAME ($DSID)"

if [ -z "$DSID" ]; then
  echo "ERROR: No datasets found. Run seed.py first."
  exit 1
fi

# 4. Train Random Forest model
echo ""
echo "--- Training Random Forest ---"
TRAIN_RES=$(curl -s -X POST "http://localhost:8000/api/v1/workspaces/${WSID}/models/train" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{
    \"name\": \"Pipeline Test RF\",
    \"training_dataset_id\": \"${DSID}\",
    \"target_column\": \"species\",
    \"task\": \"classification\",
    \"algorithm\": \"random_forest\",
    \"hyperparameters\": {\"n_estimators\": 50, \"max_depth\": 5}
  }")
MID=$(echo "$TRAIN_RES" | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")
echo "Model ID: $MID"

# 5. Poll until completed
echo ""
echo "--- Training Progress ---"
for i in $(seq 1 30); do
  DATA=$(curl -s "http://localhost:8000/api/v1/workspaces/${WSID}/models/${MID}" \
    -H "Authorization: Bearer $TOKEN")
  STATUS=$(echo "$DATA" | python3 -c "import sys,json; print(json.load(sys.stdin).get('status','unknown'))")
  echo "  Poll $i: $STATUS"
  if [ "$STATUS" = "completed" ]; then
    ACCURACY=$(echo "$DATA" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['metrics'].get('accuracy','?'))")
    FEATURES=$(echo "$DATA" | python3 -c "import sys,json; d=json.load(sys.stdin); print(list(d.get('feature_importance',{}).keys()))")
    echo "  Accuracy: $ACCURACY"
    echo "  Features: $FEATURES"
    break
  fi
  if [ "$STATUS" = "failed" ]; then
    echo "  TRAINING FAILED!"
    tail -5 /tmp/celery.log
    exit 1
  fi
  sleep 3
done

# 6. Deploy model
echo ""
echo "--- Deploy ---"
DEPLOY_RES=$(curl -s -X POST "http://localhost:8000/api/v1/workspaces/${WSID}/models/${MID}/deploy" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{}')
echo "Deploy: $(echo "$DEPLOY_RES" | python3 -c "import sys,json; print(json.load(sys.stdin).get('message',''))")"

# 7. Real-time prediction
echo ""
echo "--- Real-time Prediction ---"
PRED_RES=$(curl -s -X POST "http://localhost:8000/api/v1/workspaces/${WSID}/predictions/realtime" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{
    \"model_id\": \"${MID}\",
    \"features\": {\"sepal_length\": 5.1, \"sepal_width\": 3.5, \"petal_length\": 1.4, \"petal_width\": 0.2}
  }")
PRED=$(echo "$PRED_RES" | python3 -c "import sys,json; print(json.load(sys.stdin)['output_data']['prediction'])")
CONF=$(echo "$PRED_RES" | python3 -c "import sys,json; print(json.load(sys.stdin).get('confidence','N/A'))")
echo "Setosa prediction: $PRED (confidence: $CONF)"

PRED2=$(curl -s -X POST "http://localhost:8000/api/v1/workspaces/${WSID}/predictions/realtime" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{
    \"model_id\": \"${MID}\",
    \"features\": {\"sepal_length\": 6.3, \"sepal_width\": 3.3, \"petal_length\": 6.0, \"petal_width\": 2.5}
  }" | python3 -c "import sys,json; print(json.load(sys.stdin)['output_data']['prediction'])")
echo "Virginica prediction: $PRED2"

# 8. Batch prediction
echo ""
echo "--- Batch Prediction ---"
cat > /tmp/test_batch.csv << 'EOF'
sepal_length,sepal_width,petal_length,petal_width
5.1,3.5,1.4,0.2
6.3,3.3,6.0,2.5
5.9,3.0,5.1,1.8
EOF

BATCH_RES=$(curl -s -X POST "http://localhost:8000/api/v1/workspaces/${WSID}/predictions/batch" \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@/tmp/test_batch.csv" \
  -F "model_id=${MID}" \
  -F "name=Pipeline Test Batch")
BID=$(echo "$BATCH_RES" | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")
echo "Batch ID: $BID"

echo "  Polling..."
for i in $(seq 1 15); do
  BDATA=$(curl -s "http://localhost:8000/api/v1/workspaces/${WSID}/predictions/batches/${BID}" \
    -H "Authorization: Bearer $TOKEN")
  BSTATUS=$(echo "$BDATA" | python3 -c "import sys,json; print(json.load(sys.stdin).get('status','unknown'))" 2>/dev/null)
  echo "  Poll $i: $BSTATUS"
  if [ "$BSTATUS" = "completed" ]; then
    ROWS=$(echo "$BDATA" | python3 -c "import sys,json; print(json.load(sys.stdin)['row_count'])")
    echo "  Rows processed: $ROWS"
    echo "  Results:"
    echo "$BDATA" | python3 -c "
import sys,json
d=json.load(sys.stdin)
for p in d.get('predictions',[]):
    print(f'    Pred={p[\"output_data\"][\"prediction\"]} conf={p[\"confidence\"]}')
"
    break
  fi
  if [ "$BSTATUS" = "failed" ]; then
    echo "  BATCH FAILED!"
    tail -5 /tmp/celery.log
    exit 1
  fi
  sleep 3
done

# 9. List members
echo ""
echo "--- Members ---"
curl -s "http://localhost:8000/api/v1/workspaces/${WSID}/members" \
  -H "Authorization: Bearer $TOKEN" | python3 -c "
import sys,json
for m in json.load(sys.stdin):
    print(f'  {m[\"user_id\"][:8]}... role={m[\"role\"]}')"

echo ""
echo "=== ALL TESTS PASSED ==="
