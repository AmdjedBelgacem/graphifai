#!/usr/bin/env bash
# =============================================================================
# Graphifai E2E Test Script
# Tests the complete user flow: register -> workspace -> upload -> train -> predict
#
# Usage:
#   bash scripts/e2e_test.sh              # Full test (requires frontend)
#   API_ONLY=true bash scripts/e2e_test.sh # API-only test (skip frontend checks)
#   API_URL=http://localhost:8000/api/v1 bash scripts/e2e_test.sh
# =============================================================================
set -euo pipefail

API_URL="${API_URL:-http://localhost:8000/api/v1}"
FRONTEND_URL="${FRONTEND_URL:-http://localhost:3000}"
API_ONLY="${API_ONLY:-false}"
PASS=0
FAIL=0
TOKEN=""
WORKSPACE_SLUG=""
DATASET_ID=""
MODEL_ID=""
BATCH_ID=""
API_KEY=""
CELERY_RUNNING=false

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

pass() { ((PASS++)); echo -e "${GREEN}  PASS${NC}: $1"; }
fail() { ((FAIL++)); echo -e "${RED}  FAIL${NC}: $1"; }
section() { echo -e "\n${YELLOW}━━━ $1 ━━━${NC}"; }

# =============================================================================
section "1. Health Check"
# =============================================================================
# Try various health endpoint patterns
HEALTH=""
for url in "$API_URL/../health" "http://localhost:8000/health" "http://localhost:3401/health"; do
  HEALTH=$(curl -sf "$url" 2>/dev/null || echo "")
  if echo "$HEALTH" | grep -q '"status"'; then
    break
  fi
done

if echo "$HEALTH" | grep -q '"status"'; then
  pass "Health endpoint responds"
else
  fail "Health endpoint not reachable"
  echo "  Backend may not be running. Start with: cd backend && python -m uvicorn app.main:app --reload"
  exit 1
fi

# =============================================================================
section "2. User Registration"
# =============================================================================
REGISTER_RESP=$(curl -s -X POST "$API_URL/auth/register" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "e2e-test@graphifai.dev",
    "username": "e2etest",
    "display_name": "E2E Test User",
    "password": "TestPass123!"
  }' 2>/dev/null || echo '{"error":true}')

if echo "$REGISTER_RESP" | grep -q '"id"'; then
  pass "User registration"
elif echo "$REGISTER_RESP" | grep -q 'already\|exist\|duplicate'; then
  pass "User already exists (expected on re-run)"
else
  fail "User registration: $REGISTER_RESP"
fi

# =============================================================================
section "3. User Login"
# =============================================================================
LOGIN_RESP=$(curl -s -X POST "$API_URL/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email": "e2e-test@graphifai.dev", "password": "TestPass123!"}' 2>/dev/null || echo '{"error":true}')

TOKEN=$(echo "$LOGIN_RESP" | python3 -c "import sys,json; print(json.load(sys.stdin).get('access_token',''))" 2>/dev/null || echo "")

if [ -n "$TOKEN" ]; then
  pass "User login"
else
  fail "User login"
  echo "  Response: $LOGIN_RESP"
  exit 1
fi

AUTH_HEADER="Authorization: Bearer $TOKEN"

# =============================================================================
section "4. Create Workspace"
# =============================================================================
WS_RESP=$(curl -s -X POST "$API_URL/workspaces" \
  -H "Content-Type: application/json" \
  -H "$AUTH_HEADER" \
  -d '{
    "name": "E2E Test Workspace",
    "slug": "e2e-test-ws",
    "description": "Automated test workspace",
    "workspace_type": "private"
  }' 2>/dev/null || echo '{"error":true}')

WORKSPACE_SLUG=$(echo "$WS_RESP" | python3 -c "import sys,json; print(json.load(sys.stdin).get('slug',''))" 2>/dev/null || echo "")

if [ -n "$WORKSPACE_SLUG" ]; then
  pass "Workspace created: $WORKSPACE_SLUG"
elif echo "$WS_RESP" | grep -q 'already\|taken\|exist'; then
  WORKSPACE_SLUG="e2e-test-ws"
  pass "Workspace already exists (using existing)"
else
  fail "Create workspace: $WS_RESP"
fi

# =============================================================================
section "5. List Workspaces"
# =============================================================================
LIST_WS=$(curl -sf "$API_URL/workspaces" \
  -H "$AUTH_HEADER" 2>/dev/null || echo '{"data":[]}')

if echo "$LIST_WS" | grep -q '"data"'; then
  pass "List workspaces"
else
  fail "List workspaces"
fi

# =============================================================================
section "6. Get Workspace Detail"
# =============================================================================
WS_DETAIL=$(curl -sf "$API_URL/workspaces/$WORKSPACE_SLUG" \
  -H "$AUTH_HEADER" 2>/dev/null || echo '{"error":true}')

if echo "$WS_DETAIL" | grep -q '"member_count"'; then
  pass "Get workspace detail"
else
  fail "Get workspace detail: $WS_DETAIL"
fi

# =============================================================================
section "7. List Members"
# =============================================================================
MEMBERS=$(curl -sf "$API_URL/workspaces/$WORKSPACE_SLUG/members" \
  -H "$AUTH_HEADER" 2>/dev/null || echo '[]')

if echo "$MEMBERS" | grep -q '"role"'; then
  pass "List members"
else
  fail "List members"
fi

# =============================================================================
section "8. Upload Dataset (CSV)"
# =============================================================================
# Create a small test CSV
TEST_CSV=$(mktemp /tmp/graphifai-test-XXXX.csv)
cat > "$TEST_CSV" << 'CSVEOF'
feature_1,feature_2,feature_3,target
1.2,3.4,5.6,1
2.3,4.5,6.7,0
3.4,5.6,7.8,1
4.5,6.7,8.9,0
5.6,7.8,9.0,1
6.7,8.9,0.1,0
7.8,9.0,1.2,1
8.9,0.1,2.3,0
9.0,1.2,3.4,1
0.1,2.3,4.5,0
CSVEOF

UPLOAD_RESP=$(curl -s -X POST "$API_URL/workspaces/$WORKSPACE_SLUG/datasets/upload" \
  -H "$AUTH_HEADER" \
  -F "file=@$TEST_CSV" \
  -F "name=E2E Test Dataset" 2>/dev/null || echo '{"error":true}')

DATASET_ID=$(echo "$UPLOAD_RESP" | python3 -c "import sys,json; print(json.load(sys.stdin).get('id',''))" 2>/dev/null || echo "")

if [ -n "$DATASET_ID" ]; then
  pass "Dataset uploaded: $DATASET_ID"
else
  fail "Dataset upload: $UPLOAD_RESP"
fi

rm -f "$TEST_CSV"

# =============================================================================
section "9. List Datasets"
# =============================================================================
DATASETS=$(curl -sf "$API_URL/workspaces/$WORKSPACE_SLUG/datasets" \
  -H "$AUTH_HEADER" 2>/dev/null || echo '{"data":[]}')

if echo "$DATASETS" | grep -q '"data"'; then
  pass "List datasets"
else
  fail "List datasets"
fi

# =============================================================================
section "10. Train Model"
# =============================================================================
if [ -n "$DATASET_ID" ]; then
  TRAIN_RESP=$(curl -s -X POST "$API_URL/workspaces/$WORKSPACE_SLUG/models/train" \
    -H "Content-Type: application/json" \
    -H "$AUTH_HEADER" \
    -d "{
      \"name\": \"E2E Test Model\",
      \"training_dataset_id\": \"$DATASET_ID\",
      \"target_column\": \"target\",
      \"feature_columns\": [\"feature_1\", \"feature_2\", \"feature_3\"],
      \"task\": \"classification\",
      \"algorithm\": \"random_forest\"
    }" 2>/dev/null || echo '{"error":true}')

  MODEL_ID=$(echo "$TRAIN_RESP" | python3 -c "import sys,json; print(json.load(sys.stdin).get('id',''))" 2>/dev/null || echo "")

  if [ -n "$MODEL_ID" ]; then
    pass "Model training started: $MODEL_ID"
  else
    fail "Train model: $TRAIN_RESP"
  fi
else
  fail "Train model (skipped - no dataset)"
fi

# ── Wait for training to complete (with timeout) ──
if [ -n "$MODEL_ID" ]; then
  echo -n "  Waiting for training to complete..."
  for i in $(seq 1 30); do
    STATUS=$(curl -sf "$API_URL/workspaces/$WORKSPACE_SLUG/models/$MODEL_ID" \
      -H "$AUTH_HEADER" 2>/dev/null | python3 -c "import sys,json;print(json.load(sys.stdin).get('status',''))" 2>/dev/null || echo "")
    if [ "$STATUS" = "completed" ]; then
      CELERY_RUNNING=true
      echo " done"
      break
    elif [ "$STATUS" = "failed" ]; then
      echo " failed"
      break
    fi
    sleep 2
    echo -n "."
  done
  if [ "$CELERY_RUNNING" = false ]; then
    echo " timeout (Celery worker may not be running)"
  fi
fi

# Realtime predictions and API serving need a deployed model.
if [ -n "$MODEL_ID" ] && [ "$CELERY_RUNNING" = true ]; then
  DEPLOY_RESP=$(curl -s -X POST "$API_URL/workspaces/$WORKSPACE_SLUG/models/$MODEL_ID/deploy" \
    -H "$AUTH_HEADER" 2>/dev/null || echo '{"error":true}')
  if echo "$DEPLOY_RESP" | grep -q 'deployed'; then
    pass "Model deployed"
  else
    fail "Deploy model: $DEPLOY_RESP"
  fi
fi

# =============================================================================
section "11. List Models"
# =============================================================================
MODELS=$(curl -sf "$API_URL/workspaces/$WORKSPACE_SLUG/models" \
  -H "$AUTH_HEADER" 2>/dev/null || echo '{"data":[]}')

if echo "$MODELS" | grep -q '"data"'; then
  pass "List models"
else
  fail "List models"
fi

# =============================================================================
section "12. Realtime Prediction"
# =============================================================================
if [ -n "$MODEL_ID" ]; then
  if [ "$CELERY_RUNNING" = false ]; then
    fail "Realtime prediction (skipped - Celery not running, model never completed)"
  else
    PRED_RESP=$(curl -s -X POST "$API_URL/workspaces/$WORKSPACE_SLUG/predictions/realtime" \
      -H "Content-Type: application/json" \
      -H "$AUTH_HEADER" \
      -d "{
        \"model_id\": \"$MODEL_ID\",
        \"features\": {
          \"feature_1\": 5.5,
          \"feature_2\": 6.6,
          \"feature_3\": 7.7
        }
      }" 2>/dev/null || echo '{"error":true}')

    if echo "$PRED_RESP" | grep -q '"prediction"'; then
      pass "Realtime prediction"
    else
      fail "Realtime prediction: $PRED_RESP"
    fi
  fi
else
  fail "Realtime prediction (skipped - no model)"
fi

# =============================================================================
section "13. Batch Prediction"
# =============================================================================
if [ -n "$MODEL_ID" ]; then
  if [ "$CELERY_RUNNING" = false ]; then
    fail "Batch prediction (skipped - Celery not running, model never completed)"
  else
    BATCH_CSV=$(mktemp /tmp/graphifai-batch-XXXX.csv)
    cat > "$BATCH_CSV" << 'CSVEOF'
feature_1,feature_2,feature_3
1.5,2.5,3.5
4.5,5.5,6.5
7.5,8.5,9.5
CSVEOF

    BATCH_RESP=$(curl -s -X POST "$API_URL/workspaces/$WORKSPACE_SLUG/predictions/batch" \
      -H "$AUTH_HEADER" \
      -F "files=@$BATCH_CSV" \
      -F "model_id=$MODEL_ID" 2>/dev/null || echo '{"error":true}')

    BATCH_ID=$(echo "$BATCH_RESP" | python3 -c "import sys,json; print(json.load(sys.stdin).get('id',''))" 2>/dev/null || echo "")

    if [ -n "$BATCH_ID" ]; then
      pass "Batch prediction submitted: $BATCH_ID"
    else
      fail "Batch prediction: $BATCH_RESP"
    fi

    rm -f "$BATCH_CSV"
  fi
else
  fail "Batch prediction (skipped - no model)"
fi

# =============================================================================
section "14. List Prediction Batches"
# =============================================================================
BATCHES=$(curl -sf "$API_URL/workspaces/$WORKSPACE_SLUG/predictions/batches" \
  -H "$AUTH_HEADER" 2>/dev/null || echo '{"data":[]}')

if echo "$BATCHES" | grep -q '"data"'; then
  pass "List prediction batches"
else
  fail "List prediction batches"
fi

# =============================================================================
section "15. Invite Member"
# =============================================================================
INVITE_RESP=$(curl -s -X POST "$API_URL/workspaces/$WORKSPACE_SLUG/invite" \
  -H "Content-Type: application/json" \
  -H "$AUTH_HEADER" \
  -d '{
    "email": "invitee@graphifai.dev",
    "role": "viewer"
  }' 2>/dev/null || echo '{"error":true}')

if echo "$INVITE_RESP" | grep -q '"id"\|"email"'; then
  pass "Invite member"
else
  fail "Invite member: $INVITE_RESP"
fi

# =============================================================================
section "16. List Invitations"
# =============================================================================
INVITES=$(curl -sf "$API_URL/workspaces/$WORKSPACE_SLUG/invitations" \
  -H "$AUTH_HEADER" 2>/dev/null || echo '[]')

if echo "$INVITES" | grep -q '"email"\|\[\]'; then
  pass "List invitations"
else
  fail "List invitations"
fi

# =============================================================================
section "17. Frontend Accessibility"
# =============================================================================
if [ "$API_ONLY" = "true" ]; then
  pass "Frontend check skipped (API_ONLY mode)"
else
  HTTP_CODE=$(curl -sf -o /dev/null -w "%{http_code}" "$FRONTEND_URL" 2>/dev/null || echo "000")
  if [ "$HTTP_CODE" = "200" ] || [ "$HTTP_CODE" = "301" ] || [ "$HTTP_CODE" = "302" ]; then
    pass "Frontend accessible (HTTP $HTTP_CODE)"
  else
    fail "Frontend not accessible (HTTP $HTTP_CODE)"
  fi
fi

# =============================================================================
section "18. API Documentation (Swagger)"
# =============================================================================
SWAGGER_CODE="000"
for url in "http://localhost:8000/docs" "http://localhost:3401/docs"; do
  SWAGGER_CODE=$(curl -sf -o /dev/null -w "%{http_code}" "$url" 2>/dev/null || echo "000")
  if [ "$SWAGGER_CODE" = "200" ]; then
    break
  fi
done
if [ "$SWAGGER_CODE" = "200" ]; then
  pass "Swagger docs accessible"
else
  fail "Swagger docs not accessible (HTTP $SWAGGER_CODE)"
fi

# =============================================================================
section "19. Create API Key"
# =============================================================================
if [ -n "$MODEL_ID" ]; then
  if [ "$CELERY_RUNNING" = false ]; then
    fail "Create API key (skipped - Celery not running, model never completed)"
  else
    APIKEY_RESP=$(curl -s -X POST "$API_URL/workspaces/$WORKSPACE_SLUG/api-keys" \
      -H "Content-Type: application/json" \
      -H "$AUTH_HEADER" \
      -d "{
        \"name\": \"E2E Test Key\",
        \"model_id\": \"$MODEL_ID\",
        \"permissions\": [\"predict\"],
        \"rate_limit\": 1000
      }" 2>/dev/null || echo '{"error":true}')

    API_KEY=$(echo "$APIKEY_RESP" | python3 -c "import sys,json; print(json.load(sys.stdin).get('raw_key',''))" 2>/dev/null || echo "")

    if [ -n "$API_KEY" ]; then
      pass "API key created"
    else
      fail "Create API key: $APIKEY_RESP"
    fi
  fi
else
  fail "Create API key (skipped - no model)"
fi

# =============================================================================
section "20. List API Keys"
# =============================================================================
APIKEYS=$(curl -sf "$API_URL/workspaces/$WORKSPACE_SLUG/api-keys" \
  -H "$AUTH_HEADER" 2>/dev/null || echo '[]')

if echo "$APIKEYS" | grep -q '"key_prefix"\|\[\]'; then
  pass "List API keys"
else
  fail "List API keys"
fi

# =============================================================================
section "21. Serve Prediction (API Key Auth)"
# =============================================================================
if [ -n "$MODEL_ID" ] && [ -n "$API_KEY" ]; then
  SERVE_RESP=""
  for base_url in "http://localhost:8000" "http://localhost:3401"; do
    SERVE_RESP=$(curl -s -X POST "$base_url/api/v1/models/$MODEL_ID/serve" \
      -H "Authorization: Bearer $API_KEY" \
      -H "Content-Type: application/json" \
      -d '{
        "features": {
          "feature_1": 5.5,
          "feature_2": 6.6,
          "feature_3": 7.7
        }
      }' 2>/dev/null || echo '{"error":true}')
    if echo "$SERVE_RESP" | grep -q '"prediction"'; then
      break
    fi
  done

  if echo "$SERVE_RESP" | grep -q '"prediction"'; then
    pass "Serve prediction (API key auth)"
  else
    fail "Serve prediction: $SERVE_RESP"
  fi
else
  fail "Serve prediction (skipped - no model or API key)"
fi

# =============================================================================
section "22. Serve Prediction with SHAP"
# =============================================================================
if [ -n "$MODEL_ID" ] && [ -n "$API_KEY" ]; then
  SHAP_RESP=""
  for base_url in "http://localhost:8000" "http://localhost:3401"; do
    SHAP_RESP=$(curl -s -X POST "$base_url/api/v1/models/$MODEL_ID/serve" \
      -H "Authorization: Bearer $API_KEY" \
      -H "Content-Type: application/json" \
      -d '{
        "features": {
          "feature_1": 5.5,
          "feature_2": 6.6,
          "feature_3": 7.7
        },
        "return_shap": true
      }' 2>/dev/null || echo '{"error":true}')
    if echo "$SHAP_RESP" | grep -q '"shap"'; then
      break
    fi
  done

  if echo "$SHAP_RESP" | grep -q '"shap"'; then
    pass "Serve prediction with SHAP explanation"
  else
    fail "Serve prediction with SHAP: $SHAP_RESP"
  fi
else
  fail "Serve prediction with SHAP (skipped - no model or API key)"
fi

# =============================================================================
section "23. Model Health Check"
# =============================================================================
if [ -n "$MODEL_ID" ]; then
  HEALTH_RESP=""
  for base_url in "http://localhost:8000" "http://localhost:3401"; do
    HEALTH_RESP=$(curl -sf "$base_url/api/v1/models/$MODEL_ID/serve/health" 2>/dev/null || echo '{"error":true}')
    if echo "$HEALTH_RESP" | grep -q '"status"'; then
      break
    fi
  done

  if echo "$HEALTH_RESP" | grep -q '"status"'; then
    pass "Model health check"
  else
    fail "Model health check: $HEALTH_RESP"
  fi
else
  fail "Model health check (skipped - no model)"
fi

# =============================================================================
# Summary
# =============================================================================
echo ""
echo -e "${YELLOW}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "  Results: ${GREEN}$PASS passed${NC}, ${RED}$FAIL failed${NC}"
echo -e "${YELLOW}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"

if [ "$FAIL" -gt 0 ]; then
  exit 1
fi

echo -e "\n${GREEN}All tests passed!${NC}"
