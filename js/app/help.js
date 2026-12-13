// Referência rápida da linguagem (aba "Referência").

const ROWS = [
  ['Estrutura', 'plan "Título" { … }', 'Um plano por arquivo. Unidades em mm; origem no canto superior esquerdo; +y para baixo.'],
  ['Configuração', 'units mm · grid 50 · north up|down|left|right|<graus> [hidden]', 'Unidades, grade e norte.'],
  ['', 'paper A4…A0 [landscape|portrait] · scale 1:N [hidden]', 'Folha e escala (sem scale, escolhe a menor escala que cabe).'],
  ['', 'dims auto overall|rooms|walls|all', 'Cotas automáticas em cadeia.'],
  ['', 'height <mm> [clear <mm>] · datum level <n>', 'Pé-direito padrão e pavimento de referência.'],
  ['', 'title { project "…" drawn_by "…" date "…" number "…" revision "…" } · title hidden', 'Carimbo.'],
  ['', 'schedule rooms [net] openings [sizes] outdoor · legend [all] · notes "…" "…"', 'Quadros, legenda e notas.'],
  ['', 'sheet text { chave "texto" … }', 'Traduz os textos fixos da folha.'],
  ['', 'theme <nome> [{ chave: valor }] · theme from "#hex" · style <tipo> { chave: valor }', 'Aparência.'],
  ['Cômodos', 'room id=a at (x,y) size LxA [label "…"] [uses …] [floor …]', 'Retângulo absoluto.'],
  ['', 'room id=b right-of|left-of|below|above a size LxA [align …] [gap mm]', 'Relativo (align top|middle|bottom ou left|center|right).'],
  ['', 'room polygon (x,y) … [arc (x,y) radius R [cw] [major]] · room circle at (x,y) radius R', 'Formas livres.'],
  ['', 'strip right|left|down|up at (x,y) height H { room id=… size L … }', 'Faixa de cômodos encadeados.'],
  ['Paredes', 'walls from rooms exterior 200 partition 100 { except … · open between A and B [width] · between A and B thickness t }', 'Paredes derivadas dos cômodos.'],
  ['', 'wall [id=] <categoria> thickness t [material …] [height h] [status …] [retaining left|right] { (x,y) … [close] }', 'Parede explícita (polilinha, arcos).'],
  ['', 'wall … between A and B · wall … around [A B …]', 'Parede pelas bordas dos cômodos.'],
  ['Aberturas', 'door [tipo] on <parede|cômodo.borda> at <pos> width w [hinge …] [swing …]', 'Tipos: hinged, double, sliding, pocket, barn, bifold, garage, glazed_sliding.'],
  ['', 'door … between A and B at <pos> · door … at (x,y)', 'Pelo par de cômodos ou pela coordenada.'],
  ['', 'window [tipo] … [sill mm] [head mm] · opening …', 'Janelas (fixed, casement, sliding, tilt, tilt_turn) e vãos.'],
  ['', '<pos>: center · 40% · 1200 · 600 from start|end|<cômodo>.<borda> · axis 2', 'Posição ao longo da parede.'],
  ['Mobiliário', 'furniture <cat> at (x,y) | in <cômodo> centered|anchor <âncora> [flush] [inset]', 'Âncoras: top-left, top, …, bottom-right.'],
  ['', 'furniture <cat> against <cômodo>.<borda> [offset mm] · against wall <id> [segment n]', 'Encostado.'],
  ['', '[size LxP] [label "…"] [rotate g] [facing <id>] [mirror]', 'Itens fora do catálogo exigem size.'],
  ['Anotações', 'dim [faces|clear] (x,y) -> (x,y) [offset mm] [text "…"] · dim radius <parede> · dim diameter <cômodo>', 'Cotas.'],
  ['', 'axes { x at … y at … } · keep …', 'Eixos e restrições verificadas.'],
  ['', 'section A (x,y) -> (x,y) look north|south|east|west', 'Marca de corte.'],
  ['Vertical', 'level n "nome" [height h] [slab s] { … }', 'Pavimentos (uma página por nível).'],
  ['', 'stair at (x,y) size LxC dir up|down · stair dir up width w { flight … landing … [winders n] }', 'Escadas reta e com patamar.'],
  ['', 'elevator at … size … · escalator at … size … dir … · void at … size … [rail …]', 'Elevador, escada rolante e vazio.'],
  ['Externo', 'site { street … hemisphere … boundary … ground … datum … terrain { tri … } }', 'Lote.'],
  ['', 'outdoor <tipo> at … size … | polygon … [label] [rail …] · fence picket|panel|post { … }', 'Áreas externas e cercas.'],
  ['', 'roof overhang mm | roof polygon … · route ped|veh|fire|service (x,y)… · show route', 'Cobertura e rotas.'],
  ['Script', 'let x = 3m · let f(a,b) = a*b · for i in 0..n { } · if c { } else { } · while c { }', 'Variáveis, funções e controle.'],
  ['', 'if c { a } else { b } (expressão) · [a, b][i] · "{expr}" · min max abs sqrt floor ceil round len str', 'Expressões.'],
  ['', 'set door(swing: out) · component nome(p) { } · place nome(args) as id at (x,y) [rotate] [mirror x|y]', 'Padrões e componentes.'],
  ['', 'import "lib/x.arch": nome1, nome2 · import "lib/x.arch" as nome · zone id "rótulo" { }', 'Módulos e zonas.'],
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function renderHelp(el) {
  let h = '<div class="panel-inner">';
  h += `<h2>Sobre</h2>
<p>O Archland edita e visualiza plantas escritas em <strong>ArchLang</strong> (<code>.arch</code>), uma linguagem declarativa de plantas baixas
(<a href="https://archlang.uk" target="_blank" rel="noopener">archlang.uk</a>). O compilador deste site é uma implementação própria em JavaScript,
sem servidor: tudo roda no seu navegador. O desenho pode diferir em detalhes do compilador oficial.</p>
<p><strong>Atalhos:</strong> <code>Ctrl+Enter</code> compila · <code>Ctrl+S</code> salva no navegador · <code>Ctrl+/</code> comenta · <code>Tab</code>/<code>Shift+Tab</code> indenta.
No desenho: arraste para mover, role para ampliar, duplo clique enquadra, clique num elemento para ir à linha do código.</p>
<p>Os exemplos do menu cobrem todos os recursos; ao editar um exemplo, a cópia fica salva neste navegador (use <em>⋯ → Restaurar exemplo original</em> para voltar).</p>`;
  h += '<h2>Referência rápida</h2><table class="data"><thead><tr><th>Grupo</th><th>Sintaxe</th><th>Notas</th></tr></thead><tbody>';
  for (const [g, s, n] of ROWS) h += `<tr><td><strong>${esc(g)}</strong></td><td><code>${esc(s)}</code></td><td>${esc(n)}</td></tr>`;
  h += '</tbody></table>';
  h += `<h2>Convenções</h2>
<ul>
<li>Medidas em milímetros; aceita sufixos <code>mm cm m ft in</code> (ex.: <code>3.5m</code>).</li>
<li><code>swing in</code> = lado direito do sentido em que a parede foi desenhada; prefira <code>inward</code>, <code>outward</code> ou <code>into &lt;cômodo&gt;</code>.</li>
<li>Arcos curvam por padrão à esquerda do sentido de percurso; <code>cw</code> inverte e <code>major</code> pega o arco maior.</li>
<li>Áreas: “área” é medida nos eixos das paredes; “útil” desconta metade da espessura de cada parede de borda.</li>
</ul>`;
  h += '</div>';
  el.innerHTML = h;
}
