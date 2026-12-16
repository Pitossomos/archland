// Registro de módulos de análise que leem o resultado da compilação.
//
// Contrato de um módulo:
//   {
//     id: 'quantitativos',            // identificador estável
//     title: 'Quantitativos',          // nome exibido
//     status: 'planejado' | 'prévia' | 'estável',
//     description: '…',
//     run(result, ctx) → { html, data } // opcional, recalculado a cada compilação; ou
//     mount(el, ctx) → { update(result) } // interface própria, montada uma vez (ex.: quantitativos.js)
//                                      // result = saída de compilePlan() (js/app/engine.js):
//                                      //   result.model  — describe() oficial (cômodos, portas, janelas,
//                                      //                   quantitativos, lote, zonas…)
//                                      //   result.levels — describe por pavimento (planta com level)
//                                      //   result.pages  — SVG e paredes (pages[].walls) por pavimento
//                                      //   ctx.Arch      — API completa do compilador oficial
//                                      //   ctx.toast, ctx.download, ctx.fileName, ctx.baseName, ctx.persist
//   }
//
// Para criar um módulo: escreva js/modules/<id>.js exportando o objeto acima e
// acrescente-o à lista MODULES. A aba "Módulos" chama run() ou update() a cada compilação.

import { quantitativosModule } from './quantitativos.js';

export const MODULES = [
  quantitativosModule,
  {
    id: 'urbanismo',
    title: 'Parâmetros urbanísticos',
    status: 'planejado',
    description: 'Verificação de taxa de ocupação, coeficiente de aproveitamento, taxa de permeabilidade, recuos e gabarito a partir do lote (site) e da implantação, com perfis por município (ex.: Plano Diretor de Goiânia) configuráveis.',
  },
  {
    id: 'plantas-automaticas',
    title: 'Geração automática de plantas',
    status: 'planejado',
    description: 'Geração de alternativas de planta (código .arch) a partir de um programa de necessidades e do lote, respeitando dimensões mínimas e restrições (keep).',
  },
  {
    id: 'complementares',
    title: 'Projetos complementares',
    status: 'planejado',
    description: 'Camadas de instalações elétricas, hidrossanitárias e estruturais derivadas da arquitetura (pontos por ambiente, prumadas, eixos e pilares).',
  },
];
