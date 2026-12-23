# Subir o monitor num painel de Docker (EasyPanel, Coolify)

Este guia é para quem já tem um servidor com o EasyPanel ou o Coolify e quer rodar o próprio
monitor nele, sem usar o terminal para subir o serviço.

> Este guia foi escrito a partir do código do projeto e da documentação dos painéis, mas ainda não
> foi testado num painel de verdade: se algo estiver diferente aí, corrija por uma PR ou
> [abra uma issue](https://github.com/felipesauer/monitor-sefaz/issues).

## O que você vai subir

São dois serviços:

| Serviço | Imagem                                     | Porta interna | Para que serve                       |
| ------- | ------------------------------------------ | ------------- | ------------------------------------ |
| Monitor | `ghcr.io/felipesauer/monitor-sefaz:latest` | 3333          | O site, a API e a coleta             |
| Redis   | `redis:7-alpine`, ou o Redis do seu painel | 6379          | Guarda o último status e o histórico |

- A imagem é pública, então não precisa de login. Ela serve para servidores amd64 e arm64.
- O monitor precisa do Redis. Sem ele, o site abre, mas sem nenhum dado.
- Não precisa de certificado digital no modo padrão.
- O monitor não tem tela de login. Quem souber o endereço consegue ver o painel.

### Variáveis

Só a primeira é obrigatória. A segunda é recomendada atrás do proxy do painel. As outras são
opcionais.

| Variável        | Valor                                                                  |
| --------------- | ---------------------------------------------------------------------- |
| `REDIS_URL`     | O endereço do Redis, por exemplo `redis://redis:6379`                  |
| `TRUST_PROXY`   | `uniquelocal`. Veja [abaixo](#por-que-usar-o-trust_proxy)              |
| `STATUS_SOURCE` | Não precisa definir. O padrão é `hybrid`, que lê as fontes públicas    |
| `PORT`          | Não precisa definir. O padrão é `3333`                                 |
| `NOTIFY_*`      | Os canais de aviso (Discord, Slack, Telegram e outros), se você quiser |

A lista completa, com a explicação de cada uma, está no [`.env.example`](../.env.example). Os canais
de aviso estão na seção [Notificações](../README.md#notificações) do README.

### Por que usar o TRUST_PROXY

O painel põe um proxy na frente do monitor. Sem o `TRUST_PROXY`, todos os visitantes parecem vir do
mesmo endereço e dividem o mesmo limite de 120 requisições por minuto na API.

- Use `uniquelocal`. Ele vale para as redes privadas, como as do Docker.
- Também dá para informar o IP ou o CIDR do proxy, como `172.18.0.0/16`.
- Não use `true` nem um número, como `1`. O monitor recusa os dois e não sobe.

Deixe o monitor acessível só pelo domínio do painel. **Não publique a porta 3333 no servidor.** Quem
chega direto nela pode inventar um endereço e escapar do limite. Pelo mesmo motivo, não cole no
painel o `docker-compose.yml` do repositório: ele publica a porta.

## EasyPanel

1. Crie um projeto, por exemplo `monitor-sefaz`.
2. Dentro dele, crie um serviço **Redis**. Abra as credenciais (**Credentials**) e copie a URL de
   conexão **interna**. Ela já vem com a senha. Não exponha o Redis para fora.
3. Crie um serviço **App**. Na origem (**Source**), escolha a imagem Docker e informe
   `ghcr.io/felipesauer/monitor-sefaz:latest`. Deixe usuário e senha vazios.
4. Nas variáveis (**Environment**), cole as linhas abaixo. Troque a primeira pela URL que você
   copiou:

   ```bash
   REDIS_URL=cole-aqui-a-url-interna-do-redis
   TRUST_PROXY=uniquelocal
   ```

5. Em **Domains**, ponha o seu domínio e a porta de destino `3333`. Não use a opção de publicar
   portas (**Ports**).
6. Clique em **Deploy**. No EasyPanel, salvar não basta: a mudança só vale depois do deploy.

Documentação do EasyPanel: [App](https://easypanel.io/docs/services/app),
[Redis](https://easypanel.io/docs/services/redis).

## Coolify

No Coolify, dá para subir os dois serviços de uma vez.

1. Crie um projeto e adicione um recurso do tipo **Docker Compose Empty**.
2. Cole este conteúdo:

   ```yaml
   services:
     app:
       image: ghcr.io/felipesauer/monitor-sefaz:latest
       restart: unless-stopped
       depends_on:
         redis:
           condition: service_healthy
       environment:
         - SERVICE_URL_APP_3333
         - REDIS_URL=redis://redis:6379
         - TRUST_PROXY=uniquelocal

     redis:
       image: redis:7-alpine
       restart: unless-stopped
       command: redis-server --appendonly yes
       volumes:
         - redis-data:/data
       healthcheck:
         test: ['CMD', 'redis-cli', 'ping']
         interval: 5s
         timeout: 3s
         retries: 5

   volumes:
     redis-data:
   ```

   A linha `SERVICE_URL_APP_3333` pede ao Coolify um endereço que leva à porta 3333 do serviço
   `app`. Não há `ports:` de propósito: o acesso é só pelo proxy.

3. Para usar o seu domínio, abra o serviço `app` e troque o endereço em **Domains**, com a porta no
   fim: `https://sefaz.seudominio.com.br:3333`. A porta só diz ao proxy para onde mandar. Quem
   visita usa o endereço sem ela.
4. Clique em **Deploy**.

Para ligar um aviso, acrescente a variável em `environment`, sem o valor:

```yaml
- NOTIFY_DISCORD_WEBHOOK_URL=${NOTIFY_DISCORD_WEBHOOK_URL}
```

O Coolify cria o campo dela em **Environment Variables**. Preencha lá e faça o deploy de novo. Assim
a URL do canal não fica escrita no compose.

Documentação do Coolify:
[Docker Compose](https://coolify.io/docs/services/configuration/docker-compose),
[domínios](https://coolify.io/docs/core/networking/domains).

## Conferir se subiu

1. Abra `https://seu-dominio/api/v1/ready`. A resposta é `{"status":"ok"}`. Se vier um erro 503, o
   monitor subiu, mas não alcança o Redis: confira o `REDIS_URL`.
2. Abra o seu domínio. A primeira coleta começa assim que o monitor sobe, e os dados aparecem
   quando ela termina. Depois, ele coleta a cada 5 minutos.

A imagem já traz a checagem de saúde (`HEALTHCHECK`), a cada 30 segundos, em `/api/v1/ready`: além de
a API responder, ela confere o Redis. Você não precisa criar outra no painel. Se quiser criar, use
esse caminho e a porta `3333`.

## Certificado A1 (opcional)

O certificado só é usado com `STATUS_SOURCE=soap`, que consulta os webservices da SEFAZ direto. No
modo padrão, pule esta parte.

**Nunca ponha o certificado nem a senha dele num repositório.** O arquivo fica só no servidor, e o
monitor o lê por um volume. O monitor não roda como root: ele roda como o usuário de número (uid)
`1000`, que precisa conseguir ler o arquivo.

1. No terminal do servidor, guarde o arquivo e dê a permissão:

   ```bash
   sudo mkdir -p /opt/monitor-sefaz/certs
   sudo cp empresa.pfx /opt/monitor-sefaz/certs/
   sudo chown -R 1000:1000 /opt/monitor-sefaz/certs
   sudo chmod 700 /opt/monitor-sefaz/certs
   sudo chmod 400 /opt/monitor-sefaz/certs/empresa.pfx
   ```

2. Monte a pasta `/opt/monitor-sefaz/certs` do servidor em `/certs` no contêiner:
   - **EasyPanel**: no serviço App, na parte de armazenamento, crie uma montagem do tipo **Bind**.
   - **Coolify**: no compose, acrescente ao serviço `app`:

     ```yaml
     volumes:
       - /opt/monitor-sefaz/certs:/certs:ro
     ```

3. Defina as variáveis no painel. No Coolify, elas também precisam entrar em `environment`, como a do
   aviso acima:

   ```bash
   STATUS_SOURCE=soap
   SEFAZ_CERT_PATH=/certs/empresa.pfx
   SEFAZ_CERT_PASSPHRASE=a-senha-do-certificado
   ```

4. Faça o deploy de novo.

Com `soap` e sem um certificado válido, o monitor não sobe. O motivo aparece no log: arquivo não
encontrado, permissão negada, senha incorreta ou formato antigo.

Documentação dos painéis: [montagens no EasyPanel](https://easypanel.io/docs/services/app),
[montagens no Coolify](https://coolify.io/docs/core/persistent-storage/storage-mounts/bind-mounts).

## Atualizar e fixar a versão

A tag `latest` acompanha a versão mais nova do projeto. Ela não se atualiza sozinha no seu servidor:

- **EasyPanel**: clique em **Deploy** de novo. Se a versão não mudar, use a tag `sha-` explicada
  abaixo.
- **Coolify**: use **Pull Latest Images & Restart**. Só reiniciar não baixa a imagem nova. Veja
  [Update a Service](https://coolify.io/docs/services/operations/update-service).

Para ficar numa versão só, troque `latest` por `sha-` e o código completo do commit, com os 40
caracteres:

    ghcr.io/felipesauer/monitor-sefaz:sha-c02b32abdcca41e3699964bc4e1c5412e4623295

As versões publicadas estão na
[página da imagem](https://github.com/felipesauer/monitor-sefaz/pkgs/container/monitor-sefaz). Nem
todo commit tem imagem: ela só é gerada quando muda algo que entra nela. Para atualizar, ou para
voltar uma versão, troque a tag e faça o deploy.

O histórico fica no Redis, e não na imagem. Atualizar o monitor não apaga nada. Apagar o volume do
Redis apaga.

## Se algo der errado

| O que acontece                                         | O que olhar                                                                      |
| ------------------------------------------------------ | -------------------------------------------------------------------------------- |
| O site abre sem dados e o log fala de conexão recusada | O `REDIS_URL` está errado ou o Redis não subiu                                   |
| O log mostra `NOAUTH`                                  | O Redis tem senha, e o `REDIS_URL` está sem ela. Copie a URL inteira do painel   |
| O log mostra `TRUST_PROXY não aceita`                  | Troque `true` ou o número por `uniquelocal`                                      |
| O log mostra outra variável com `não aceita`           | O monitor não sobe com um valor inválido. A mensagem traz um exemplo do que vale |
| O painel diz que está no ar, mas o domínio dá erro     | A porta de destino do domínio precisa ser `3333`                                 |
| A API responde 429                                     | O `TRUST_PROXY` está vazio, e todos dividem o mesmo limite                       |
| `permissão de leitura negada` no certificado           | Refaça o `chown` e o `chmod` acima                                               |
