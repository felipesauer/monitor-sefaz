# @monitor-sefaz/cli

O status dos webservices da SEFAZ no terminal, lido do
[Monitor SEFAZ](https://felipesauer.github.io/monitor-sefaz/). Sem instalar nada:

    npx @monitor-sefaz/cli status MT

    SEFAZ-MT · atualizado às 13:00 (Brasília)
      ● NF-e   Operacional
      ● NFC-e  Operacional
      ● CT-e   Indisponível  cStat 109
      ● MDF-e  Operacional
      ● DC-e   Operacional
      ● NFCom  Operacional

Aparecem os documentos que o monitor lê naquela UF; o BP-e e o NF3e do MT, que não têm
fonte pública, ficam de fora.

Sem a UF, lista só os estados com algum serviço fora do normal:

    npx @monitor-sefaz/cli status

Com `--doc`, só um documento (`nfe`, `nfce`, `cte`, `mdfe`, `dce`, `bpe`, `nfcom`, `nf3e`;
com ou sem hífen):

    npx @monitor-sefaz/cli status MT --doc nfe

## Vigiando

`watch` lê o status de novo a cada minuto e fica esperando. A primeira leitura mostra o
quadro; depois, só aparece o que mudou. Ele sai com `2` assim que algum serviço vigiado sai
do normal, e na hora, se já estiver fora:

    npx @monitor-sefaz/cli watch MT --doc nfe

    SEFAZ-MT · atualizado às 13:00 (Brasília)
      ● NF-e  Operacional
    SEFAZ-MT NF-e: Operacional → Indisponível (cStat 108) · atualizado às 13:20 (Brasília)

Com `--until-ok`, faz o contrário: espera tudo voltar ao normal e sai com `0`. Serve para
segurar um lote até a SEFAZ voltar:

    npx @monitor-sefaz/cli watch SP --until-ok --max-wait 60 && ./emitir-lote.sh

| Opção do `watch`   | O que faz                                                                    |
| ------------------ | ---------------------------------------------------------------------------- |
| `--interval <s>`   | Segundos entre leituras. Padrão 60, mínimo 30 (o site muda a cada 5 minutos) |
| `--until-ok`       | Espera voltar ao normal em vez de esperar cair                               |
| `--max-wait <min>` | Desiste depois desse tempo: sai com `0` vigiando, `2` com `--until-ok`       |

Uma leitura que falha vai para o stderr e o `watch` tenta de novo; depois de 3 falhas
seguidas, sai com `1`. As mensagens de andamento vão para o stderr, e o quadro e as
mudanças, para o stdout.

## Opções

| Opção               | O que faz                                    |
| ------------------- | -------------------------------------------- |
| `--doc <documento>` | Só um documento                              |
| `--json`            | Imprime os serviços em JSON (só no `status`) |
| `--url <site>`      | Lê de outra instância do Monitor SEFAZ       |
| `-h`, `--help`      | Ajuda                                        |
| `-v`                | Versão                                       |

## Em scripts

O código de saída diz como está a SEFAZ, então dá para usar antes de uma rotina
de emissão:

| Código | Significado                                                                    |
| ------ | ------------------------------------------------------------------------------ |
| `0`    | Tudo operacional                                                               |
| `2`    | Algum serviço fora do normal (queda, contingência, instabilidade ou sem dados) |
| `1`    | Erro de uso ou o site não respondeu                                            |

    npx @monitor-sefaz/cli status SP || echo "SEFAZ-SP com problema, adiando o lote"

Num pipeline, o `watch` com `--max-wait` vira um portão com prazo:

    # Falha o job se a NF-e de SP cair durante os 30 minutos da janela de emissão
    npx @monitor-sefaz/cli watch SP --doc nfe --max-wait 30

Os dados são os mesmos do site, atualizados a cada 5 minutos. Requer Node 20 ou mais novo.

## Uso como biblioteca

```ts
import { fetchStatus, servicesOf } from '@monitor-sefaz/cli';

const snapshot = await fetchStatus('https://felipesauer.github.io/monitor-sefaz/');
console.log(servicesOf(snapshot, 'MT'));
```

## Licença

[MIT](LICENSE) © Felipe Sauer
