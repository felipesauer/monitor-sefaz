#!/usr/bin/env bash
# Baixa os JSONs que estão publicados no GitHub Pages para <pasta>.
#
# Reserva para quando o cache do Actions não tem o estado da última coleta (o
# primeiro run, ou um cache despejado). O Pages serve os arquivos atrás de CDN,
# então o parâmetro ?t= pede uma cópia fresca.
#
# Só o 404 quer dizer que o arquivo não existe no site. Qualquer outra falha (503,
# timeout, conteúdo que não é JSON) é tentada de novo e, se continuar, o script
# falha: seguir sem o arquivo faria a coleta recomeçar aquele histórico do zero e
# publicar isso por cima do site. A rodada seguinte, 5 minutos depois, tenta outra vez
# (ou acha o cache, e aí este script nem roda).
#
# history.json, technical-notes.json e monthly-reports.json são obrigatórios: num site
# publicado, o 404 deles também falha. Com 404 em tudo, inclusive na página inicial,
# não há site publicado (um fork na primeira coleta), e a coleta começa do zero.
#
# Uso: restore-published-data.sh <pasta> [url-base]
#   url-base padrão: https://<dono>.github.io/<repo>/ (de GITHUB_REPOSITORY)
#   RESTORE_RETRY_SECONDS: espera antes da 2ª tentativa, que dobra a cada uma (padrão 5)
set -euo pipefail

dest="$1"
base="${2:-https://${GITHUB_REPOSITORY%%/*}.github.io/${GITHUB_REPOSITORY#*/}/}"
stamp="$(date +%s)"
attempts=4
retry_seconds="${RESTORE_RETRY_SECONDS:-5}"
mkdir -p "$dest"
# Fora da pasta de dados, que é publicada inteira.
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

required=(history.json technical-notes.json monthly-reports.json)
optional=(
  last-state.json notifier-state.json status.json summary.json history-compact.json news.json
  news-retry.json news-sources.json pdf-failures.json uptime-daily.json latency-window.json incidents.json
  brazil-latency.json brazil-latency-window.json nfse.json nfse-window.json
  nfse-daily.json nfse-municipalities.json nfse-municipalities-state.json globalping-memory.json
  sefapr-breaker.json sefazms-reading.json details.json cclasstrib.json maintenance.json maintenance-state.json
)

# Baixa $1 (caminho no site) para $tmp e deixa em $result: "ok" ou "404". Conferir
# que é JSON é com $2 = json. Qualquer outra resposta, depois das tentativas, falha.
get() {
  local wait="$retry_seconds" code n
  for ((n = 1; ; n++)); do
    code="$(curl --silent --show-error --max-time 60 -o "$tmp" -w '%{http_code}' "${base}$1?t=${stamp}")" ||
      code="sem resposta"
    if [ "$code" = 404 ]; then
      result=404
      return
    fi
    if [ "$code" = 200 ]; then
      if [ "${2:-}" != json ] ||
        node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$tmp" 2>/dev/null; then
        result=ok
        return
      fi
      code="200, mas o conteúdo não é JSON"
    fi
    if ((n >= attempts)); then
      echo "::error::$1: $code depois de $attempts tentativas. Coleta interrompida para não publicar por cima do que está no site." >&2
      exit 1
    fi
    echo "$1: $code; nova tentativa em ${wait}s" >&2
    sleep "$wait"
    wait=$((wait * 2))
  done
}

missing_required=()
found=0
for f in "${required[@]}" "${optional[@]}"; do
  get "data/$f" json
  if [ "$result" = ok ]; then
    # cat, e não mv: o arquivo do mktemp só o dono lê.
    cat "$tmp" >"$dest/$f"
    found=$((found + 1))
    echo "restaurado: $f"
    continue
  fi
  echo "ausente no site: $f"
  if [[ " ${required[*]} " == *" $f "* ]]; then missing_required+=("$f"); fi
done

if ((${#missing_required[@]} > 0)); then
  if ((found == 0)); then
    get ""
    if [ "$result" = 404 ]; then
      echo "Nada publicado em $base: primeira coleta, começando do zero."
      exit 0
    fi
  fi
  echo "::error::O site está publicado, mas sem ${missing_required[*]}. Coleta interrompida para não recomeçar o histórico do zero." >&2
  exit 1
fi
