// Referência rápida da linguagem (aba "Ajuda"), conforme a gramática do compilador oficial.

const ROWS = [
  ['Estrutura', 'plan "Título" { … }', 'Um plano por arquivo. Medidas em mm; origem no canto superior esquerdo; +y para baixo.'],
  ['Configuração', 'units mm · grid 50 · north up|down|left|right|<graus> [hidden]', 'Unidades, grade e norte.'],
  ['', 'paper A4…A0 [landscape|portrait] · scale 1:N [hidden]', 'Folha e escala (com paper e sem scale, escolhe 1:50, 1:100, 1:200 ou 1:500).'],
  ['', 'dims auto overall|rooms|walls|all', 'Cotas automáticas em cadeia.'],
  ['', 'height <mm> · datum level <n> · site { ground <mm> }', 'Pé-direito padrão, pavimento ±0 (só com level) e nível do terreno.'],
  ['', 'title { project "…" drawn_by "…" date "…" number "…" revision "…" } · title hidden', 'Carimbo.'],
  ['', 'schedule rooms [net] · schedule openings [sizes] · schedule outdoor · legend [all] · notes "…" "…"', 'Quadros (um por linha), legenda e notas.'],
  ['', 'sheet text { decimal "," chave "texto" … }', 'Traduz os textos fixos da folha (até 40 caracteres cada).'],
  ['', 'theme <nome> { chave: valor } · theme from "#hex" · style <tipo> { chave: valor }', 'Aparência: uma chave por linha, sem vírgulas. Temas: blueprint, mono, dark, presentation, rendered.'],
  ['Cômodos', 'room id=a at (x,y) size LxA [label "…" [at (x,y)]] [uses …] [floor …]', 'Retângulo absoluto. Pisos: tile, paving, deck, concrete, timber, carpeting, stone.'],
  ['', 'room id=b right-of|left-of|below|above a [align …] [gap mm] size LxA', 'Relativo: align vem antes de size (top|middle|bottom ou left|center|right).'],
  ['', 'uses living kitchen dining bedroom bath wc hall circulation storage utility office entry garage', 'Usos aceitos. Varanda e terraço são outdoor, não room.'],
  ['', 'room polygon (x,y) … [arc (x,y) radius R [cw] [major]] · room circle at (x,y) radius R', 'Formas livres (área exata).'],
  ['', 'strip right|left|down|up at (x,y) gap g [height|width h] { room id=… size L [label] [uses] … }', 'Faixa de cômodos encadeados.'],
  ['Paredes', 'walls from rooms exterior 200 partition 100 { except … · open between A and B [width] · between A and B thickness t }', 'Deriva todas as paredes de cômodos que formam um piso contínuo (retângulos e polígonos ortogonais).'],
  ['', 'wall [id=] <categoria> thickness t [material …] [height h] [status existing|demolish|new] [retaining left|right] { (x,y) … [close] }', 'Parede por pontos, com arcos (arc (x,y) radius R [cw] [major]).'],
  ['', 'wall … between A and B · wall … around [A B …]', 'Parede pelas bordas de cômodos retangulares.'],
  ['Aberturas', 'door [tipo] (at (x,y) | on <parede|cômodo.borda> at <pos> | between A and B at <pos>) width w', 'Tipos: hinged, double, sliding, pocket, barn, bifold, garage, glazed_sliding.'],
  ['', '[hinge left|right|near start|near end] [swing in|out|inward|outward|into <cômodo>] [slide left|right] [open 0..1] [head mm]', 'Cláusulas por tipo de porta.'],
  ['', 'window [tipo] … width w [sill mm] [head mm] · opening … width w', 'Janelas (fixed, casement, sliding, tilt, tilt_turn; nunca between) e vãos sem esquadria.'],
  ['', '<pos> por cômodos: center · 600 from start|end|<cômodo>.<borda> · axis 2', 'Em parede nomeada também valem 1200 e 40%.'],
  ['Mobiliário', 'furniture <tipo> at (x,y) | in <cômodo> centered|anchor <âncora> [flush] [inset]', 'Âncoras: top-left, top, …, bottom-right. at = canto superior esquerdo.'],
  ['', 'furniture <tipo> against <cômodo>.<borda> [offset mm] · against wall <id> [segment n]', 'Encostado na parede (rotação derivada).'],
  ['', '[size LxP] [label "…"] [rotate 0|90|180|270] [facing <id>] [mirror] [clear front|sides mm]', 'Tipos sem tamanho de catálogo (sofa, desk, chair…) exigem size.'],
  ['Anotações', 'dim [faces|clear] (x,y) -> (x,y) [offset mm] [text "…"] · dim radius <parede> · dim diameter <cômodo>', 'Cotas.'],
  ['', 'axes { x at … y at … } · keep align|equal|offset|min clear|on axis|stacked|fixed … [hard|soft|advisory]', 'Eixos e restrições verificadas (nunca movem nada).'],
  ['', 'section A (x,y) -> (x,y) look north|south|east|west', 'Marca de corte.'],
  ['Vertical', 'level n "nome" [height h] [slab s] [clear c] { … }', 'Pavimentos (uma página por nível); ajustes, let e import ficam fora.'],
  ['', 'stair at (x,y) size LxC dir up|down · stair dir up width w { flight … landing … [winders n] flight … }', 'Escadas; o mesmo id em dois níveis liga os pavimentos.'],
  ['', 'elevator at … size … · escalator at … size … dir … · void (at … size … | polygon …) [rail …]', 'Elevador, escada rolante e vazio no piso.'],
  ['Externo', 'site { street … hemisphere … boundary … ground … datum … terrain { tri … } }', 'Lote.'],
  ['', 'outdoor <tipo> at … size … | polygon … [label] [rail …] · fence picket|panel|post { … }', 'Áreas externas (lawn, planting, paving, deck, gravel, water, driveway, patio, balcony, sand, soil) e cercas.'],
  ['', 'roof overhang mm | roof polygon … · route ped|veh|fire|service (x,y)… · show route <tipo>', 'Cobertura e rotas (show route uma vez por tipo).'],
  ['Script', 'let x = 3m · let f(a,b) = a*b · for i in 0..n { } · if c { } else { }', 'Variáveis, funções e controle (sem else if; while está obsoleto).'],
  ['', 'if c { a } else { b } (expressão) · [a, b][i] · "{expr}" · min max abs sqrt floor ceil round len str', 'Expressões; tamanhos calculados com espaços: size w x h.'],
  ['', 'set door(swing: out) · component nome(p) { } · place nome(args) as id at (x,y) [rotate] [mirror x|y]', 'Padrões e componentes.'],
  ['', 'import "lib/x.arch": nome1, nome2 · import "lib/x.arch" as nome · zone id "rótulo" { }', 'Módulos (dentro do plan) e zonas.'],
];

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function renderHelp(el, compiler = {}) {
  const ver = compiler.version ? ` v${esc(compiler.version)}` : '';
  let h = '<div class="panel-inner">';
  h += `<h2>Sobre</h2>
<p>O Archland edita e visualiza plantas escritas em <strong>ArchLang</strong> (<code>.arch</code>), uma linguagem declarativa de plantas baixas
(<a href="https://archlang.uk" target="_blank" rel="noopener">archlang.uk</a>). A compilação usa o <strong>compilador oficial</strong>
<code>@chanmeng666/archlang</code>${ver} (licença MIT), incluído no site: tudo roda no seu navegador, sem servidor.</p>
<p><strong>Editor</strong> (CodeMirror 6): <code>Ctrl+Enter</code> compila · <code>Ctrl+S</code> salva no navegador · <code>Ctrl+Z</code>/<code>Ctrl+Y</code> desfaz e refaz ·
<code>Ctrl+F</code> procura e substitui (<code>F3</code> próxima, <code>Ctrl+D</code> seleciona a próxima ocorrência) · <code>Ctrl+Alt+G</code> vai para a linha ·
<code>Ctrl+/</code> comenta · <code>Tab</code>/<code>Shift+Tab</code> indenta (<code>Esc</code> e depois <code>Tab</code> sai do editor) · <code>Alt+↑</code>/<code>Alt+↓</code> move a linha ·
<code>Ctrl+Shift+[</code>/<code>]</code> dobra e desdobra o bloco (ou clique em ▾ na margem) · <code>F8</code> vai ao próximo diagnóstico · <code>Ctrl+Shift+M</code> lista os diagnósticos.
Erros e avisos ficam sublinhados no código e marcados na margem; parar o mouse sobre eles mostra a mensagem e o botão <em>Corrigir</em>, quando houver.
No desenho: arraste para mover, role para ampliar, duplo clique enquadra, clique num elemento para ir à linha do código.</p>
<p><strong>Tema do desenho</strong>: troca as cores do desenho pelas de um tema do compilador (Blueprint, Monocromático, Escuro, Apresentação, Renderizado), por cima do <code>theme</code> do arquivo; vale para a tela e para SVG, PNG e PDF e não muda o código. A compilação roda em segundo plano (Web Worker): a interface segue respondendo.</p>
<p><strong>Na planta</strong>: parar o mouse sobre um cômodo mostra área, área útil e dimensões · <em>verificações</em> marca os elementos com avisos do lint (os mesmos da aba Verificação; a mensagem aparece na dica) ·
<em>circulação</em> desenha os caminhos da entrada a cada cômodo · em plantas com pavimentos, o seletor fica no canto do desenho (<code>PageUp</code>/<code>PageDown</code> trocam) ·
<em>Ajustes</em> aparece quando o plan tem variáveis numéricas (<code>let largura = 1800</code>): cada uma ganha um controle deslizante que reescreve o valor no código e recompila (<code>Ctrl+Z</code> desfaz o arraste inteiro).</p>
<p><strong>3D interativo</strong> (pacote oficial <code>@chanmeng666/archlang-3d</code>, three.js): escolha <em>3D interativo</em> na vista. ▶ toca a animação (a planta sobe do desenho), a barra percorre a linha do tempo ·
arraste para girar, botão direito ou dois dedos para mover, role para ampliar; com a vista em foco, setas giram e <code>+</code>/<code>−</code> ampliam ·
Iso, Topo, Norte, Leste, Sul e Oeste são câmeras prontas; <em>Reiniciar</em> volta à câmera da animação · em plantas com pavimentos, escolha um ou todos.
Ao editar o código, a câmera escolhida é mantida. <em>Exportar → Modelo 3D — GLB</em> baixa o edifício inteiro em glTF binário.</p>
<p><strong>Assistência de edição</strong> (serviços de linguagem do compilador oficial): <code>Ctrl+Espaço</code> sugere (também aparece ao digitar; <code>Enter</code>/<code>Tab</code> aceita; ao lado, a documentação do item) ·
parar o mouse sobre uma palavra-chave ou variável mostra a documentação · ao abrir parênteses de função ou componente aparece a assinatura ·
<code>F12</code> ou <code>Ctrl+clique</code> vai à definição (também de <code>id=</code>) · <code>F2</code> renomeia variável, parâmetro ou componente ·
<code>Ctrl+.</code> lista as correções do compilador para o trecho · <code>Shift+Alt+F</code> formata.
Em <em>⋯</em>: formatar, reparar mobiliário (<code>repair</code>) e completar mobiliário e folha (<code>finish</code>), sempre com confirmação e desfazíveis com <code>Ctrl+Z</code>.
Na aba Diagnósticos, cada código tem a explicação do catálogo oficial e, quando houver, o botão <em>Corrigir</em>.</p>
<p><strong>Vistas e exportações:</strong> acima do desenho, escolha Planta, Isométrica ou Axonométrica e ligue a sobreposição de circulação.
Em <em>Exportar</em>: SVG, PNG, PDF (impressão na folha e escala do <code>paper</code>/<code>scale</code>), DXF para CAD, TXT, quadros de áreas e de esquadrias,
quantitativos (CSV em pt-BR), Plan JSON e o modelo completo.</p>
<p><strong>Quantitativos e orçamento</strong> (aba Módulos): memória de cálculo por serviço (paredes por espessura e material com vãos descontados, revestimentos, pisos, rodapés, tetos, pintura e esquadrias), com a conta de cada parcela ao clicar no serviço.
Se a planta não declara pé-direito ou alturas de portas e janelas, informe-as em <em>Parâmetros da medição</em> (ou declare <code>height</code>, <code>head</code> e <code>sill</code> no código).
<em>Carregar tabela de referência</em> lê XLSX, CSV ou o ZIP da CAIXA (SINAPI ou outro banco); <em>Vincular…</em> busca a composição por código ou palavras; informe o BDI e exporte a memória (CSV) ou o orçamento (XLSX com Sintético, CPUs e Memória).
Nenhum preço vem embutido: valem os da tabela que você carregar.</p>
<p><strong>Parâmetros urbanísticos</strong> (aba Módulos): crie um perfil com os índices da lei do município e da zona (cada um com o artigo), e o módulo calcula TO, CA, TP, recuos, altura e pavimentos do lote (<code>site</code>) e da implantação, com desenho dos recuos e quadro de áreas em CSV/XLSX. Nenhum índice vem preenchido.</p>
<p><strong>Instalações elétricas</strong> (aba Módulos): pontos mínimos de luz, interruptores e tomadas por cômodo e previsão de cargas pela ABNT NBR 5410 (9.5.2), divisão mínima de circuitos (9.5.3), equipamentos com a potência que você informar e a camada de pontos sobre a planta (SVG), com o quadro em CSV/XLSX.</p>
<p><strong>Projetos complementares</strong> (aba Módulos): pontos de água fria e quente e de esgoto por aparelho desenhado, com UHC e DN mínimo dos ramais pela ABNT NBR 8160 (Tabelas 3 e 5), e pré-lançamento de pilares nos cantos, encontros e pelo vão máximo que você informar, com a seção conferida pela ABNT NBR 6118 (13.2.3); camadas sobre a planta (SVG) e quadros em CSV/XLSX.</p>
<p><strong>Geração automática de plantas</strong> (aba Módulos): informe o lote, os recuos (ou um perfil urbanístico) e o programa de necessidades; o módulo gera alternativas em dois partidos, compila cada uma com o compilador oficial e mostra as melhores pelo programa, pelos parâmetros urbanísticos, pela nota de qualidade (<code>taste</code>) e pelos módulos complementares. A escolhida abre como novo arquivo, já mobiliada.</p>
<p><strong>Painéis, galeria e histórico:</strong> no alto, <em>Código</em>, <em>Lado a lado</em> e <em>Desenho</em> escolhem o que fica na tela (no celular, um painel por vez; clicar num diagnóstico mostra o código) ·
<em>Galeria</em> mostra exemplos e arquivos com miniatura, com filtro por texto ·
<em>⋯ → Histórico de versões</em> guarda o código deste arquivo neste navegador: ao abrir, a cada 5 minutos de edição, antes de restaurar um exemplo, de reparar/completar e de restaurar uma versão, além das versões que você guardar com rótulo; cada versão tem miniatura, diferença para o código atual, <em>Restaurar</em> (desfazível com <code>Ctrl+Z</code>) e <em>Excluir</em>.</p>
<p><strong>Compartilhar:</strong> <em>Copiar link</em> leva o código na própria URL (mesmo formato do playground oficial) · <em>Incorporar em outra página</em> gera um <code>&lt;iframe&gt;</code> que mostra só o desenho (<code>?embed</code>, com a vista e o tema escolhidos e o link <em>Abrir no Archland</em>), sem gravar nada no navegador de quem vê ·
<em>Abrir no playground oficial</em> leva o arquivo atual ao playground. Endereços úteis: <code>?ex=00-introducao.arch</code> abre um exemplo; <code>?view=3d</code>, <code>?theme=dark</code> e <code>?layout=code</code> escolhem vista, tema e painéis.</p>
<p><strong>Verificação:</strong> lint por perfil (os estrangeiros são consultivos; não há perfil de norma brasileira), pontuação do partido,
sugestões que entram no código com <em>Inserir</em> (desfaça com <code>Ctrl+Z</code>), programa de necessidades em JSON (<em>Modelo</em> traz um exemplo)
e impacto das alterações contra uma versão marcada, o exemplo original ou outro arquivo.</p>
<p>Os exemplos do menu cobrem os recursos da linguagem; ao editar um exemplo, a cópia fica salva neste navegador (use <em>⋯ → Restaurar exemplo original</em> para voltar).
Referência completa: <a href="https://archlang.uk" target="_blank" rel="noopener">documentação oficial</a>.</p>`;
  h += '<h2>Referência rápida</h2><div class="table-wrap"><table class="data"><thead><tr><th>Grupo</th><th>Sintaxe</th><th>Notas</th></tr></thead><tbody>';
  for (const [g, s, n] of ROWS) h += `<tr><td><strong>${esc(g)}</strong></td><td><code>${esc(s)}</code></td><td>${esc(n)}</td></tr>`;
  h += '</tbody></table></div>';
  h += `<h2>Convenções</h2>
<ul>
<li>Medidas em milímetros; aceita sufixos <code>mm cm m ft in</code> (ex.: <code>3.5m</code>).</li>
<li>Em <code>room</code>, <code>furniture</code>, <code>stair</code> e <code>column</code>, <code>at (x,y)</code> é o canto superior esquerdo.</li>
<li><code>swing in</code> = lado direito do sentido em que a parede foi desenhada; prefira <code>inward</code>, <code>outward</code> ou <code>into &lt;cômodo&gt;</code>.</li>
<li>Arcos curvam por padrão para a esquerda do sentido de percurso (na tela); <code>cw</code> inverte e <code>major</code> pega o arco maior.</li>
<li>Áreas: “área” é medida nos eixos das paredes; “útil” desconta as paredes.</li>
<li>Uma porta precisa de pelo menos 100 mm de parede até a face da parede que encontra (o compilador recusa e sugere a posição válida).</li>
</ul>`;
  h += '</div>';
  el.innerHTML = h;
}
