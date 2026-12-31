#!/usr/bin/env bash
# Confere o Worker publicado: o status da rodada, o selo SVG e o servidor MCP
# (initialize, tools/list e uma chamada de cada ferramenta). Roda depois do
# deploy; um erro aqui deixa o run vermelho, com o passo que falhou no log.
set -euo pipefail

ORIGIN="${1:?uso: worker-smoke.sh https://<worker>}"
ORIGIN="${ORIGIN%/}"
fail() { echo "::error title=Worker no ar::$1"; exit 1; }

# Um deploy leva alguns segundos para chegar a todos os pontos da Cloudflare.
for i in 1 2 3 4 5 6; do
  code=$(curl -s -o /tmp/status.json -w '%{http_code}' "$ORIGIN/api/v1/status") || code=000
  [ "$code" = 200 ] && break
  sleep 10
done
[ "$code" = 200 ] || fail "/api/v1/status respondeu $code"
jq -e '(.services | length) > 0' /tmp/status.json >/dev/null || fail "/api/v1/status sem serviços"
echo "status: $(jq '.services | length' /tmp/status.json) serviços"

ctype=$(curl -s -o /tmp/badge.svg -w '%{content_type}' "$ORIGIN/api/v1/badge/MT.svg")
case "$ctype" in image/svg+xml*) ;; *) fail "selo com Content-Type $ctype" ;; esac
grep -q 'SEFAZ-MT' /tmp/badge.svg || fail "selo sem o rótulo SEFAZ-MT"
echo "selo: ok"

mcp() {
  curl -s -X POST "$ORIGIN/mcp" \
    -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
    -d "$1"
}

mcp '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}' >/tmp/init.json
jq -e '.result.serverInfo.name == "monitor-sefaz"' /tmp/init.json >/dev/null || { cat /tmp/init.json; fail "MCP initialize"; }

mcp '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' >/tmp/list.json
tools=$(jq -r '[.result.tools[].name] | sort | join(",")' /tmp/list.json)
[ "$tools" = "find_nfse_municipality,get_nfse_status,get_sefaz_status,get_sefaz_timeline,get_sefaz_uptime,get_svrs_maintenance,list_sefaz_changes,list_sefaz_incidents,list_sefaz_news" ] ||
  fail "MCP tools/list: $tools"
echo "mcp tools: $tools"

call() {
  local name="$1" args="$2"
  mcp "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"$name\",\"arguments\":$args}}" >/tmp/call.json
  if ! jq -e '.result.isError != true and (.result.content[0].text | length) > 0' /tmp/call.json >/dev/null; then
    cat /tmp/call.json
    fail "MCP $name"
  fi
  echo "mcp $name: $(jq -r '.result.content[0].text' /tmp/call.json | head -c 160 | tr '\n' ' ')"
}

call get_sefaz_status '{"uf":"MT"}'
call list_sefaz_incidents '{}'
call list_sefaz_news '{}'
call get_svrs_maintenance '{}'
call get_nfse_status '{}'
call find_nfse_municipality '{"name":"São Paulo","uf":"SP"}'
call list_sefaz_changes '{}'
call get_sefaz_timeline '{}'
call get_sefaz_uptime '{}'
echo "Worker no ar: tudo ok"
