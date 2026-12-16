# Archland

Editor e visualizador web de plantas baixas escritas em **ArchLang** (`.arch`),
a linguagem declarativa de plantas de [archlang.uk](https://archlang.uk).
Usa o **compilador oficial** [`@chanmeng666/archlang`](https://www.npmjs.com/package/@chanmeng666/archlang)
(o mesmo do playground) e roda inteiro no navegador: site estático, sem servidor, pronto para o GitHub Pages.

- **Código à esquerda, desenho à direita**, recompilando enquanto você digita.
- Editor **CodeMirror 6**: realce da linguagem, dobra de blocos `{ … }`, indentação automática,
  procurar e substituir (`Ctrl+F`), desfazer/refazer, várias seleções, mover linhas (`Alt+↑/↓`).
- Clique num elemento do desenho para ir à linha do código; erros e avisos sublinhados no próprio código
  e marcados na margem, com o código do erro, as dicas, a explicação do catálogo oficial e o botão
  *Corrigir* quando o compilador traz a correção.
- **Assistência de edição** com os serviços de linguagem do compilador:
  - autocompletar ao digitar ou com `Ctrl+Espaço`, com a documentação de cada item;
  - documentação ao parar o mouse sobre palavras-chave e variáveis;
  - assinatura de funções e componentes ao abrir parênteses;
  - ir à definição (`F12` ou `Ctrl+clique`, inclusive de `id=`);
  - renomear (`F2`), conferindo que a planta continua compilando;
  - correções rápidas (`Ctrl+.`);
  - formatador oficial (`Shift+Alt+F`);
  - em *⋯*, reparar mobiliário (`repair`) e completar mobiliário e folha (`finish`), com confirmação.
- Plantas com vários pavimentos (`level`): uma página por pavimento.
- `import` de bibliotecas `.arch` (do site ou salvas no navegador).
- Abas **Dados** (`describe` oficial: áreas, esquadrias, quantitativos, áreas externas, zonas, lote e
  JSON completo), **Diagnósticos**, **Verificação**, **Módulos** e **Referência** da linguagem.
- Aba **Verificação**, com as análises do compilador oficial:
  - lint por perfil (básico, acessibilidade e os perfis consultivos de China, Reino Unido e EUA), com a
    norma e o item que sustentam cada aviso e a cobertura de cada família de regras;
  - pontuação de qualidade do partido (circulação, zoneamento, iluminação, geometria, mobiliário, fachada);
  - sugestões de topologia (cômodo inalcançável, sem janela) inseridas no código com um clique;
  - programa de necessidades em JSON (`intent`: cômodos, áreas, janelas, adjacências, dimensões mínimas),
    verificado item a item;
  - impacto de alterações contra uma versão de referência, o exemplo original ou outro arquivo: o que mudou,
    por quê, avisos que surgiram ou sumiram e variação de áreas e de percursos.
- **Temas de desenho** do compilador (Blueprint, Monocromático, Escuro, Apresentação, Renderizado) por
  cima do tema do arquivo, na tela e no SVG, PNG e PDF, sem mudar o código.
- Compilação num **Web Worker**: a interface não trava enquanto o compilador trabalha (sem Worker, compila
  no próprio thread). Fontes Inter e JetBrains Mono incluídas no site (`vendor/fonts/`, SIL OFL 1.1).
- **Interação na planta**: parar o mouse sobre um cômodo mostra área, área útil e dimensões; a opção
  *verificações* marca no desenho (moldura e “!”) os elementos com avisos do lint oficial, com a mensagem
  na dica; o seletor de pavimentos fica sobre o desenho (PageUp/PageDown trocam).
- **Ajustes** (knobs): um controle deslizante por variável numérica do plan (`let largura = 1800`,
  `let modulo = 1.2m`): arrastar reescreve o valor no código (mesma unidade) e recompila; um arraste é um
  passo de desfazer.
- **3D interativo** (three.js) pelo pacote oficial `@chanmeng666/archlang-3d`: a animação do playground
  (a planta sobe do desenho do compilador), câmera livre (girar, mover, ampliar), câmeras Iso, Topo,
  Norte, Leste, Sul e Oeste, linha do tempo, um pavimento ou todos, e avisos do 3D em português.
  Carregado só quando usado.
- Vistas **isométrica** e **axonométrica** (pavimentos empilhados) e sobreposição de **circulação**
  (caminhos da entrada a cada cômodo, gargalos e rotas).
- Arquivos salvos no próprio navegador; abrir e baixar `.arch`; link de compartilhamento com o código
  embutido na URL, no mesmo formato do playground oficial (e botão para abrir o arquivo lá).
- **Painéis**: *Código*, *Lado a lado* ou *Desenho* (quem chega pela primeira vez vê o desenho); no celular,
  um painel por vez, barra compacta (Novo, Abrir e Baixar no menu ⋯) e ajustes num painel inferior.
- **Galeria** de exemplos e arquivos com miniaturas da planta (compiladas num worker próprio) e filtro.
- **Histórico de versões** por arquivo, no navegador: versões automáticas (ao abrir, a cada 5 min de edição
  e antes de ações que trocam o código) e com rótulo, com miniatura, diferença por linhas, restaurar
  (desfazível) e excluir; até 40 versões por arquivo e ~1 milhão de caracteres no total.
- **Incorporar**: *Compartilhar → Incorporar em outra página* gera um `<iframe>` com `?embed`, que mostra só
  o desenho (vista e tema escolhidos) e não grava nada no navegador de quem vê.

### Quantitativos e orçamento (aba Módulos)

- **Memória de cálculo** a partir do modelo oficial, por pavimento, com a conta de cada parcela:
  - paredes por categoria, espessura e material (cena oficial): comprimento pelo eixo × altura − vãos;
    em reforma (`status new`/`demolish`), só as paredes novas entram como alvenaria e as demolidas viram
    demolição (as faces dos cômodos ao longo delas saem dos revestimentos);
  - chapisco, emboço (paredes com cerâmica), massa única (paredes pintadas) e faces externas;
    revestimento cerâmico em banhos, cozinhas e serviço (altura configurável; cômodos de uso misto contam
    como secos); contrapiso, pisos, rodapé, soleiras, teto e pintura;
  - portas e janelas por tipo e dimensão (un e m²) e peitoris.
  Os vãos da cena são casados com portas, janelas e vãos do `describe` pela largura e pela posição.
  Quando a planta não declara pé-direito (`height`) ou alturas de vãos (`head`, `sill`), o módulo pede o
  valor e deixa a linha pendente: não usa padrões.
- **Tabela de referência** carregada pelo usuário: XLSX, CSV (`;` ou `,`, UTF-8 ou Windows-1252) ou o ZIP
  baixado da CAIXA, com detecção do cabeçalho e das colunas e escolha manual (inclusive a coluna da UF).
  Tabelas de preços dão a busca e os custos; o analítico (composição → itens com coeficiente) dá as CPUs.
  Nenhum código ou preço vem embutido no site; a tabela fica no navegador (IndexedDB).
- **Vínculo** de cada serviço a uma composição por busca (código ou palavras), com conferência de unidade
  (a quantidade segue a unidade da composição: un ou m², m² ou m³), ou informado à mão (cotação). Os
  vínculos valem para todas as plantas e podem ser exportados e importados em JSON; *Atualizar preços*
  refaz custos e CPUs pela tabela carregada.
- **BDI** informado pelo usuário; preço com BDI e total arredondados a 2 casas.
- **Exportação**: memória de cálculo (CSV) e orçamento XLSX com as abas **Sintético** (Item, Código,
  Banco, Descrição, Und, Quant., Valor Unit, Valor Unit com BDI, Total; etapas sem código e sem unidade),
  **CPUs** (um bloco por composição, auxiliares incluídas, com a linha “Valor do BDI =>”) e **Memória**.
  Fórmulas com o valor já calculado, para leitores que não recalculam.

### Parâmetros urbanísticos (aba Módulos)

- **Perfis** por município e zona, preenchidos pelo usuário a partir da lei (Plano Diretor, Lei de Uso e
  Ocupação do Solo, Código de Obras): lote e testada mínimos, TO máxima, CA básico e máximo, TP mínima,
  recuos frontal, lateral e de fundos (valor fixo e, opcionalmente, altura ÷ n), altura e pavimentos
  máximos, cada um com o artigo de origem. **Nenhum índice vem preenchido.** As regras que mudam de lei
  para lei também ficam no perfil: tipos de `outdoor` permeáveis, se a área sem revestimento declarado
  conta como permeável, se varandas e beirais entram na projeção, se varandas entram no CA e que usos de
  cômodo não são computáveis. Perfis valem para todas as plantas e são exportados/importados em JSON.
- **Índices da planta**, com a conta de cada um:
  - lote: polígono de `site { boundary … }`; frente, laterais e fundos pela rua (`street`) — a normal
    externa da divisa a até 45° da rua é frente, a oposta é fundos; frentes extras para lote de esquina;
  - projeção e área fechada por pavimento: cômodos + paredes pela face externa (muros `garden` e paredes a
    demolir ficam fora), mais varandas e beirais conforme o perfil;
  - TO = projeção ÷ lote; CA = área computável ÷ lote (pavimentos desmarcados e usos não computáveis
    saem); TP = áreas permeáveis no lote fora da projeção ÷ lote (um tipo impermeável desenhado por cima,
    como piscina sobre gramado, prevalece);
  - recuos: menor distância de cada grupo de divisas à face da edificação, em qualquer pavimento (e a do
    beiral, informativa); altura do piso do pavimento mais baixo (cota ≥ 0) ao topo do último, ou
    informada à mão; pavimentos com cômodos.
- **Desenho** da implantação com as cotas dos recuos e **quadro de áreas e índices** (CSV/XLSX).

### Instalações elétricas — NBR 5410 (aba Módulos)

- **Previsão mínima por cômodo** pela ABNT NBR 5410:2004, 9.5.2 (habitações), com área e perímetro
  úteis do `describe`:
  - um ponto de luz no teto com interruptor (9.5.2.1.1); carga de iluminação de 100 VA até 6 m² e
    +60 VA a cada 4 m² inteiros (9.5.2.1.2);
  - pontos de tomada pelo uso (9.5.2.2.1): banheiro ≥ 1 (junto ao lavatório); cozinha e serviço 1 a
    cada 3,5 m ou fração de perímetro (duas tomadas sobre a bancada); salas e dormitórios 1 a cada 5 m;
    demais cômodos pela área (até 6 m²: 1; acima: 1 a cada 5 m); varanda (`outdoor balcony`) ≥ 1;
    cômodo de uso misto segue o critério mais exigente;
  - potências (9.5.2.2.2): 600 VA nos três primeiros pontos de banheiros, cozinhas e serviço (dois, se
    o conjunto passa de seis pontos, por opção) e 100 VA nos demais; pontos adotados editáveis.
- **Equipamentos (TUE)** informados pelo usuário (com sugestões a partir dos aparelhos desenhados, sem
  potência pronta); com a tensão, os acima de 10 A pedem circuito independente (9.5.3.1).
- **Divisão mínima**: TUG de cozinha e serviço em circuitos exclusivos (9.5.3.2); iluminação e tomadas
  separadas ou circuito comum nas condições de 9.5.3.3.
- **Camada de pontos** sobre o desenho oficial (luz no centro do cômodo, interruptor junto à porta,
  tomadas pelo perímetro fora dos vãos e dos cantos, no lavatório e na bancada), exportável em SVG, e
  **quadro de previsão de cargas** em CSV/XLSX.

### Projetos complementares — hidrossanitário e pilares (aba Módulos)

- **Hidrossanitário**, a partir dos aparelhos desenhados (`wc`, `basin`, `shower`, `bathtub`, `bidet`,
  `kitchen_sink`, `laundry_sink`, `washer`): ponto de água fria por aparelho (e de água quente, por
  opção, em chuveiro, lavatório, pia, banheira e bidê) na parede mais próxima; esgoto com as UHC e o DN
  mínimo do ramal de descarga de cada aparelho (ABNT NBR 8160:1999, Tabela 3) e o DN mínimo do ramal de
  esgoto do ambiente pela soma das UHC (Tabela 5). Aparelhos fora da Tabela 3 (`dishwasher`, `urinal`)
  ficam como "estimar UHC" (Tabela 4). Avisa ambiente molhado sem aparelhos e área molhada de pavimento
  superior sem área molhada abaixo.
- **Pré-lançamento de pilares**: um pilar em cada canto, encontro (L, T, X) e extremidade livre de
  parede (paredes a demolir e muros `garden` ficam de fora) e intermediários quando o trecho passa do vão
  máximo informado (critério do projetista, não é limite normativo), afastados das portas e janelas.
  A seção informada é conferida pela ABNT NBR 6118:2014, 13.2.3: menor dimensão ≥ 19 cm (de 14 a 19 cm,
  esforços × γn = 1,95 − 0,05·b, Tabela 13.1) e área ≥ 360 cm². Com vários pavimentos, marca o pilar
  sem pilar abaixo (transição).
- **Camadas** hidrossanitária e de pilares sobre o desenho oficial (SVG) e quadros em CSV/XLSX
  (coordenadas dos pilares em metros, no sistema da planta).

### Geração automática de plantas (aba Módulos)

- **Entrada**: lote (testada × profundidade, rua ao sul do desenho), recuos (digitados ou do perfil do
  módulo de parâmetros urbanísticos), largura da circulação, pé-direito e o **programa de necessidades**
  (ambiente, quantidade, área útil mínima e menor lado). Os valores iniciais são um exemplo editável.
- **Partidos**: faixas transversais (íntima ao fundo, circulação, social e serviço à frente) e corredor
  longitudinal desde a fachada, com os ambientes empilhados dos dois lados. As variações combinam a
  ordem dos ambientes, a largura da casa (100 %, 85 % e 70 % da área edificável) e o alinhamento no lote.
- **Código gerado**: cômodos com `uses`, `walls from rooms`, portas por adjacência (entrada, suíte → banho,
  cozinha → serviço, porta externa do serviço), janelas nas fachadas, aparelhos de banho, cozinha e
  serviço, jardins e acesso no lote.
- **Avaliação** de cada alternativa, compilada pelo compilador oficial: áreas úteis do `describe` contra
  o programa; TO, CA, TP e recuos do perfil escolhido; avisos de validade e nota de qualidade do `taste`
  oficial; módulos elétrico (porta para o interruptor), hidrossanitário (ambiente molhado sem aparelhos) e
  de pilares (pilar em vão). As melhores aparecem com miniatura, sem repetir espelhamentos, e abrem como
  novo arquivo (com o mobiliário do `finish furnish` oficial) ou são baixadas em `.arch`.

### Endereços

| Parâmetro | Efeito |
|---|---|
| `#z=…` | código comprimido no link (formato do playground oficial); abre como arquivo novo |
| `?ex=00-introducao.arch` | abre um exemplo (a sua cópia editada, se houver uma neste navegador; no `?embed`, sempre o publicado) |
| `?embed` | só o desenho, para `<iframe>` (com `#z=…` ou `?ex=…`) |
| `?view=plan\|3d\|iso\|axon`, `?theme=blueprint\|mono\|dark\|presentation\|rendered` | vista e tema do desenho |
| `?layout=code\|split\|view` | painéis |

### Exportações

Todas geradas pelo compilador oficial, no navegador:

| Formato | Conteúdo |
|---|---|
| SVG, PNG | desenho do pavimento (ou da vista isométrica/axonométrica) exibido; na vista 3D interativa, o PNG é o quadro na tela |
| GLB | edifício inteiro em glTF binário (`writeGlb` do archlang-3d, os mesmos bytes do `archlang3d build`): Blender, three.js, visualizadores glTF |
| PDF | impressão na folha e escala declaradas (`paper`/`scale`), sem margens: escolha “Salvar como PDF” |
| DXF | AutoCAD 2000 (ASCII), com camadas e blocos para portas, janelas, louças e cotas; um pavimento ou todos (.zip) |
| TXT | planta em texto de largura fixa |
| Quadro de áreas, esquadrias e quantitativos (CSV) | `;` e vírgula decimal (Excel pt-BR); quantitativos = `takeoffCsv` oficial |
| Plan JSON | formato de intercâmbio oficial, um pavimento por arquivo (volta a `.arch` com `planJsonToArch`) |
| Modelo describe (JSON) | saída completa do `describe` oficial |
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
npm run vendor                   # regenera vendor/archlang/, vendor/codemirror/, vendor/archlang3d/ e vendor/fonts/
npm test
```

O editor (CodeMirror 6, MIT) fica em `vendor/codemirror/`: um módulo ES empacotado com esbuild a partir
de `scripts/entries/codemirror.mjs`, com as licenças de cada pacote em `LICENSES.md` e as versões em
`VERSION.json` (conferidas pelos testes e pelo CI). Para atualizar, troque as versões em `package.json`
(`npm install -D -E @codemirror/<pacote>@<versão>`) e rode `npm run vendor`.

O 3D (`@chanmeng666/archlang-3d`, MIT, com three.js e earcut) fica em `vendor/archlang3d/`: `view.js`
(vista) e `glb.js` (exportação), com o código comum num *chunk*. O compilador não entra nesse pacote: o
import é trocado por `../archlang/index.js`, a mesma instância que o site usa. Os avisos de terceiros que o
pacote traz (glTF-Transform) vão para `LICENSES.md`.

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
js/app/engine.js             ponte com o compilador oficial (imports, compile, describe, diagnósticos, vistas)
js/app/exports.js            exportações (DXF, TXT, Plan JSON, CSVs, ZIP, documento de impressão)
js/app/editor.js             editor (CodeMirror 6); arch-mode.js: realce, indentação e dobra da linguagem
js/app/plan-tools.js         knobs, medidas do cômodo e marcas das verificações (funções puras)
js/app/history.js            histórico de versões (funções puras); history-ui.js: janela do histórico
js/app/gallery.js            galeria e miniaturas; launch.js: parâmetros do endereço e incorporação
js/app/assist.js             assistência de edição (funções puras); assist-ui.js: ligação ao editor
js/app/                      visualizador, painéis, verificação, armazenamento local, referência
vendor/archlang/             compilador oficial (gerado por scripts/vendor-archlang.mjs)
vendor/codemirror/           editor CodeMirror 6 empacotado (gerado por scripts/vendor-libs.mjs)
vendor/fonts/                Inter e JetBrains Mono (subconjuntos latinos), idem
js/app/compile-worker.js     Web Worker de compilação; compile-client.js: fila e retorno ao thread principal
vendor/archlang3d/           3D oficial (archlang-3d + three.js), idem; js/app/view3d.js: vista e GLB
js/modules/registry.js       registro dos módulos de análise (quantitativos, urbanismo, …)
js/modules/takeoff.js        quantitativos e memória de cálculo (funções puras)
js/modules/referencias.js    tabelas de referência: colunas, preços, analítico, busca
js/modules/orcamento.js      orçamento com BDI e abas Sintético, CPUs e Memória
js/modules/xlsx.js           leitura (XLSX, ZIP, CSV) e gravação de XLSX, sem dependências
js/modules/quantitativos.js  interface do módulo (aba Módulos)
js/modules/urbanismo.js      índices urbanísticos e verificação (funções puras); urbanismo-ui.js: interface
js/modules/eletrico.js       previsão elétrica pela NBR 5410 (funções puras); eletrico-ui.js: interface
js/modules/hidro.js          pontos hidrossanitários e ramais pela NBR 8160 (funções puras)
js/modules/pilares.js        pré-lançamento de pilares e seção pela NBR 6118 (funções puras)
js/modules/complementares-ui.js  interface dos complementares; camada.js: camadas sobre o desenho
js/modules/plantas.js        geração e avaliação de alternativas (funções puras); plantas-ui.js: interface
examples/                    exemplos .arch + index.json
tests/run.mjs                testes (compilador incluído, exemplos, integração)
```

O **modelo** (`result.model`, visível na aba Dados → JSON) é o `describe()` oficial: cômodos (área no
eixo, área útil, usos, adjacências), portas, janelas e vãos, quantitativos (paredes por categoria,
perímetros, esquadrias por tipo e largura), áreas externas, zonas, lote, alturas e acessos; por pavimento
em `result.levels`.

## Próximos passos

Os quatro módulos do roteiro estão publicados como prévia (quantitativos e orçamento, parâmetros
urbanísticos, complementares e geração de plantas). Próximos refinamentos: orientação da rua e norte
livres na geração, sobrados, dimensionamento de condutores e de água fria, e vigas no pré-lançamento estrutural.

## Limitações

- Áreas e quantitativos vêm da geometria declarada; confira-os contra o projeto e a legislação antes de
  usar em documento oficial. Os critérios de medição (descontos de vãos, alturas de revestimento) são
  parâmetros: ajuste-os ao caderno técnico de cada composição escolhida. Não há fundações, estrutura,
  cobertura nem instalações no levantamento.
- Verificação: o compilador não tem perfil de norma brasileira (NBR, código de obras, plano diretor); os
  perfis estrangeiros são consultivos e servem só de referência. Os índices urbanísticos locais são
  conferidos no módulo de parâmetros urbanísticos, com os valores que o usuário digita da lei.
- Parâmetros urbanísticos: áreas de união (projeção, permeável) medidas numa malha de 10 a 200 mm
  alinhada a múltiplos de 100 mm (exatas para lados nessa modulação; erro de poucos cm² em diagonais e
  arcos); a rua é um lado cardeal da planta (`street`), sem testadas inclinadas; regras como recuo
  escalonado por pavimento, afastamento entre blocos, cota de soleira ou altura medida do meio-fio não são
  calculadas (a altura pode ser informada).
- Elétrico: só os mínimos de 9.5.2 e a divisão de 9.5.3 para habitações; não dimensiona condutores,
  proteções, quadro nem queda de tensão, nem verifica os volumes do banheiro (9.1). As posições dos
  pontos são sugestão para o projeto.
- Hidrossanitário: não dimensiona vazões nem diâmetros de água fria e quente (NBR 5626), tubos de queda,
  subcoletores, caixas nem ventilação; os pontos dependem dos aparelhos desenhados.
- Geração de plantas: térreas, em lote retangular com a rua ao sul do desenho; dois partidos e
  ambientes retangulares; as dimensões mínimas e as aberturas devem ser conferidas com o código de obras
  do município (o módulo usa só o que o usuário informa e os avisos do compilador).
- Pilares: pré-lançamento geométrico, sem cargas, vigas, lajes nem cálculo; a posição segue os eixos das
  paredes e não considera vãos livres de lajes.
- Renomear: o compilador renomeia variáveis, parâmetros e componentes, mas não ids de cômodos, e deixa
  de fora usos em `place` de componente e em textos interpolados (`"{…}"`); nesses casos o site recusa a
  troca, que quebraria a planta. `repair` vale só para arquivos sem `import`.
- Os textos dos serviços de linguagem (documentação, correções, motivos do repair/finish) vêm do
  compilador, em inglês.
- Programa de necessidades: os conceitos de ambiente casam rótulos em português pelo uso declarado
  (`uses`); alguns, como suíte, só reconhecem rótulos em inglês.
- PDF: o `toPdf` oficial depende de bibliotecas do Node (pdfkit e fontes), então o site imprime o SVG
  na folha declarada; o navegador arredonda o tamanho da página ao pixel (menos de 0,1% em A3).
- 3D interativo: prévia do pacote oficial (paredes, aberturas, pisos, escadas, mobiliário, superfícies
  externas e cercas em cores simples); ainda sem telhados inclinados nem guarda-corpos; não é corte,
  fachada nem BIM. Precisa de WebGL. Vistas isométrica e axonométrica: ilustrativas (o compilador oficial
  as marca como descontinuadas na 2.0); só paredes explícitas (`wall`) são extrudadas, não as de
  `walls from rooms`. Plan JSON recusa plantas que importam
  componentes com paredes derivadas (`E_JSON_DERIVED_IN_INSTANCE`), e o motivo aparece na tela.
- O compilador está em inglês: mensagens de erro e textos fixos da folha saem em inglês, exceto os que o
  arquivo traduz com `sheet text`.
