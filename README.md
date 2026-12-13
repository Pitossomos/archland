# Archland

Editor e visualizador web de plantas baixas escritas em **ArchLang** (`.arch`) —
a linguagem declarativa de plantas de [archlang.uk](https://archlang.uk).
Roda inteiro no navegador (site estático, sem servidor), pronto para o GitHub Pages.

- **Código à esquerda, desenho à direita**, recompilando enquanto você digita.
- Clique num elemento do desenho para ir à linha do código; erros e avisos marcados nas linhas.
- Abas **Dados** (áreas, esquadrias, paredes, áreas externas, modelo JSON), **Diagnósticos**,
  **Módulos** e **Referência** da linguagem.
- Arquivos salvos no próprio navegador; abrir/baixar `.arch`; exportar SVG, PNG, JSON e CSV;
  link de compartilhamento com o código embutido na URL.
- Exemplos em `examples/` cobrindo todos os recursos da linguagem.

## Publicar no GitHub Pages

1. No GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**.
2. Escolha o branch (o deste trabalho, ou `main` depois do merge) e a pasta **`/ (root)`** → **Save**.
3. Em 1–2 minutos o site fica em `https://<usuário>.github.io/archland/`.

O arquivo `.nojekyll` faz o Pages servir os arquivos como estão. Em repositório **privado**, o Pages
exige plano pago (Pro/Team); no plano gratuito, o repositório precisa ser público.

## Rodar localmente

Os módulos JavaScript precisam ser servidos por HTTP (abrir o `index.html` direto do disco não funciona):

```bash
python3 -m http.server 8000      # depois abra http://localhost:8000
node tests/run.mjs               # testes do compilador (Node 20+)
```

## Exemplos

| Arquivo | Recursos |
|---|---|
| `00-introducao.arch` | cômodos relativos, `walls from rooms`, portas/janelas por borda, mobiliário por âncora |
| `01-paredes.arch` | polilinhas, `close`, materiais, altura, `status`, arrimo, arcos, `dim radius` |
| `02-comodos.arch` | absoluto, relativo com `align`/`gap`, polígono, arco, círculo, `strip`, pisos, `except`/`open`/`between … thickness`, `around` |
| `03-portas-janelas.arch` | todos os tipos de porta e janela, dobradiça, sentido, `slide`, `open`, `sill`, `head`, vãos, posições, `set door` |
| `04-mobiliario.arch` | catálogo, `anchor`/`flush`/`inset`, `against`, `rotate`, `facing`, `mirror`, itens fora do catálogo |
| `05-cotas-eixos.arch` | `dims auto`, `dim faces/clear/text`, raio, diâmetro, `axes`, `axis.N`, `keep` |
| `06-circulacao-vertical.arch` | `level`, escadas reta e em L com leque, elevador, escada rolante, vazio com guarda-corpo, alturas |
| `07-implantacao.arch` | `site` (lote, rua, hemisfério, cota, terreno), áreas externas, cercas, rotas, cobertura, cortes, norte girado |
| `08-script.arch` | `let`, funções, `for`, `if`/`else if`, if-expressão, `while`, `set`, arrays, interpolação, componentes, `place`, `import`, `zone` |
| `09-folha.arch` | papel, escala, carimbo, quadros de áreas e esquadrias, legenda, notas, `sheet text` em português, `accTitle` |
| `10-temas.arch` | `theme` (paletas, chaves, `from`) e `style` |
| `11-reforma.arch` | paredes existentes, a demolir e novas |
| `casa-terrea.arch` | exemplo integrador: casa de 3 quartos em lote 12 × 30 m |

`examples/lib/` contém as bibliotecas importadas pelo exemplo 08.

## Estrutura

```
index.html, css/app.css      interface
js/app/                      editor, visualizador, painéis, armazenamento local
js/archlang/                 compilador ArchLang
  lexer.js → parser.js → evaluator.js → resolver.js → describe.js / render.js
  index.js                   API: compile(src, { modules, path }) → { pages[].svg, model, diagnostics }
js/modules/registry.js       registro dos módulos de análise (quantitativos, urbanismo, …)
examples/                    exemplos .arch + index.json
tests/run.mjs                testes do compilador
```

O **modelo** (`result.model`, visível na aba Dados → JSON) traz, por pavimento, cômodos (área no eixo,
área útil, perímetro, usos, piso, zona), paredes (comprimento, espessura, material, situação, área de face
bruta e líquida), esquadrias (tipo, largura, peitoril, verga), mobiliário, áreas externas, adjacências e
acessos, além do lote e de indicadores prévios (taxa de ocupação e coeficiente de aproveitamento).

## Próximos módulos

Planejados em `js/modules/registry.js`, todos lendo o modelo acima:

- **Quantitativos** — alvenaria por espessura/material descontando vãos, pisos e revestimentos por ambiente,
  esquadrias, rodapés, forro e pintura; exportação para planilha e vínculo a composições SINAPI.
- **Parâmetros urbanísticos** — TO, CA, permeabilidade, recuos e gabarito por perfil municipal.
- **Geração automática de plantas** — alternativas `.arch` a partir de programa de necessidades e lote.
- **Projetos complementares** — elétrica, hidrossanitário e estrutura derivados da arquitetura.

## Limitações

- O compilador é uma implementação própria a partir da especificação pública da linguagem; o desenho
  pode diferir em detalhes do compilador oficial, e alguns recursos avançados (intents, `score`,
  exportação DXF/PDF, 3D) não estão implementados.
- Áreas e indicadores são calculados a partir da geometria declarada; confira-os contra o projeto e a
  legislação antes de usar em documento oficial.
