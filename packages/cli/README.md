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

## Opções

| Opção          | O que faz                              |
| -------------- | -------------------------------------- |
| `--json`       | Imprime os serviços em JSON            |
| `--url <site>` | Lê de outra instância do Monitor SEFAZ |
| `-h`, `--help` | Ajuda                                  |
| `-v`           | Versão                                 |

## Em scripts

O código de saída diz como está a SEFAZ, então dá para usar antes de uma rotina
de emissão:

| Código | Significado                                                                    |
| ------ | ------------------------------------------------------------------------------ |
| `0`    | Tudo operacional                                                               |
| `2`    | Algum serviço fora do normal (queda, contingência, instabilidade ou sem dados) |
| `1`    | Erro de uso ou o site não respondeu                                            |

    npx @monitor-sefaz/cli status SP || echo "SEFAZ-SP com problema, adiando o lote"

Os dados são os mesmos do site, atualizados a cada 5 minutos. Requer Node 20 ou mais novo.

## Uso como biblioteca

```ts
import { fetchStatus, servicesOf } from '@monitor-sefaz/cli';

const snapshot = await fetchStatus('https://felipesauer.github.io/monitor-sefaz/');
console.log(servicesOf(snapshot, 'MT'));
```

## Licença

[MIT](LICENSE) © Felipe Sauer
