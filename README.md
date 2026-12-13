# Archland

Editor e visualizador web de plantas baixas escritas em **ArchLang** (`.arch`),
a linguagem declarativa de plantas de [archlang.uk](https://archlang.uk).
Usa o **compilador oficial** [`@chanmeng666/archlang`](https://www.npmjs.com/package/@chanmeng666/archlang)
(o mesmo do playground) e roda inteiro no navegador: site estático, sem servidor, pronto para o GitHub Pages.

- **Código à esquerda, desenho à direita**, recompilando enquanto você digita.
- Clique num elemento do desenho para ir à linha do código; erros e avisos marcados nas linhas, com o
  código do erro, as dicas e a correção sugerida pelo compilador.
- Plantas com vários pavimentos (`level`): uma página por pavimento.
- `import` de bibliotecas `.arch` (do site ou salvas no navegador).
- Abas **Dados** (`describe` oficial: áreas, esquadrias, quantitativos, áreas externas, zonas, lote e
  JSON completo), **Diagnósticos**, **Módulos** e **Referência** da linguagem.
- Arquivos salvos no próprio navegador; abrir e baixar `.arch`; exportar SVG, PNG, JSON e CSV;
  link de compartilhamento com o código embutido na URL.
- Exemplos em `examples/` cobrindo os recursos da linguagem, todos sem erros nem avisos no compilador oficial.

## Publicar no GitHub Pages

1. No GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**.
2. Escolha o branch `main` e a pasta **`/ (root)`** → **Save**.
3. Em 1–2 minutos o site fica em `https://<usuário>.github.io/archland/`.

O arquivo `.nojekyll` faz o Pages servir os arquivos como estão.

## Rodar localmente

Os módulos JavaScript precisam ser servidos por HTTP (abrir o `index.html` direto do disco não funciona):

```bash
python3 -m http.server 8000      # depois abra http://localhost:8000
node tests/run.mjs               # testes (Node 20+, sem npm install)
```

## Compilador oficial

O compilador fica em `vendor/archlang/`: os módulos ES do pacote npm que o navegador usa, minificados,
com `LICENSE` (MIT, Chan Meng), `THIRD-PARTY-NOTICES.md` e `VERSION.json` (versão e hash de cada arquivo;
os testes conferem). Para atualizar:

```bash
npm install -D -E @chanmeng666/archlang@<versão>
npm run vendor                   # regenera vendor/archlang/
npm test
```

`js/app/engine.js` é a ponte com a API oficial: lê os `import` recursivamente e monta o *World*
(`makeVirtualWorld`), compila com `annotate` (posições `data-span` para o clique-para-código), roda o
`describe` com quantitativos e converte os diagnósticos (`diagnosticToJson`).

## Exemplos

| Arquivo | Recursos |
|---|---|
| `00-introducao.arch` | cômodos relativos, `walls from rooms`, portas/janelas por borda, mobiliário por âncora |
| `01-paredes.arch` | polilinhas, `close`, materiais, altura, `status`, arrimo, arcos, `dim radius` |
| `02-comodos.arch` | absoluto, relativo com `align`/`gap`, polígono, arco, círculo, `strip`, pisos, varanda externa, `except`/`open`/`between … thickness`, `around`, paredes por pontos |
| `03-portas-janelas.arch` | todos os tipos de porta e janela, dobradiça, sentido, `slide`, `open`, `sill`, `head`, vãos, posições, `set door` |
| `04-mobiliario.arch` | catálogo, `anchor`/`flush`/`inset`, `against`, `rotate`, `facing`, `mirror`, itens fora do catálogo |
| `05-cotas-eixos.arch` | `dims auto`, `dim faces/clear/text`, raio, diâmetro, `axes`, `axis.N`, pilares, `keep` |
| `06-circulacao-vertical.arch` | `level`, `height`/`slab`/`clear`, `datum level`, escada em L com leque, elevador em 3 níveis, vazio com guarda-corpo, terraço |
| `07-implantacao.arch` | `site` (lote, rua, hemisfério, cota, terreno), áreas externas, cercas, rotas, cobertura, cortes, norte girado |
| `08-script.arch` | `let`, funções, `for`, `if`/`else`, if-expressão, `set`, arrays, interpolação, `zone`, componentes, `place`, `import` |
| `09-folha.arch` | papel, escala, carimbo, quadros de áreas e esquadrias, legenda, notas, `sheet text` em português, `accTitle` |
| `10-temas.arch` | `theme` (paletas, chaves) e `style` |
| `11-reforma.arch` | paredes existentes, a demolir e novas |
| `casa-terrea.arch` | exemplo integrador: casa de 3 quartos em lote 12 × 30 m, folha A2 |

`examples/lib/` contém as bibliotecas importadas pelo exemplo 08 (um módulo é um `plan` comum; só os
componentes são exportados).

## Estrutura

```
index.html, css/app.css      interface
js/app/engine.js             ponte com o compilador oficial (imports, compile, describe, diagnósticos)
js/app/                      editor, visualizador, painéis, armazenamento local, referência
vendor/archlang/             compilador oficial (gerado por scripts/vendor-archlang.mjs)
js/modules/registry.js       registro dos módulos de análise (quantitativos, urbanismo, …)
examples/                    exemplos .arch + index.json
tests/run.mjs                testes (compilador incluído, exemplos, integração)
```

O **modelo** (`result.model`, visível na aba Dados → JSON) é o `describe()` oficial: cômodos (área no
eixo, área útil, usos, adjacências), portas, janelas e vãos, quantitativos (paredes por categoria,
perímetros, esquadrias por tipo e largura), áreas externas, zonas, lote, alturas e acessos; por pavimento
em `result.levels`.

## Próximos passos

Recursos avançados do compilador oficial, em issues próprias:

- Exportações DXF, PDF, Plan JSON, ASCII e quantitativos; vistas axonométricas (#2).
- Verificação: lint por perfil, programa de necessidades (intent), pontuação e impacto de alterações (#3).
- Assistência de edição: autocompletar, hover, definição, renomear, correções rápidas e formatador (#4).

Módulos planejados em `js/modules/registry.js`, lendo o modelo acima: quantitativos com vínculo SINAPI,
parâmetros urbanísticos, geração automática de plantas e projetos complementares.

## Limitações

- Áreas e quantitativos vêm da geometria declarada; confira-os contra o projeto e a legislação antes de
  usar em documento oficial.
- O compilador está em inglês: mensagens de erro e textos fixos da folha saem em inglês, exceto os que o
  arquivo traduz com `sheet text`.
